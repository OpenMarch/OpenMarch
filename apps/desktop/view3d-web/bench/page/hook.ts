/**
 * TEMPORARY, fork only (see ../../README.md). The measuring hooks the
 * benchmark driver (`../driver.mjs`) calls as `window.__bench`. Installed by
 * the bench page only, never by the preview or the app.
 *
 * - The renderer, scene and camera come from React Three Fiber's own root
 *   (`_roots`), and frames are drawn with the root's `advance`, so a frame
 *   runs every `useFrame` (performers, the camera rig, the post pass) as the
 *   window draws it.
 * - GPU time: k frames back to back, synced with a 1-pixel `readPixels`
 *   (docs/3d/findings.md, 2026-10-10). Timer queries are unusable on ANGLE
 *   Metal: back-to-back queries overlap.
 * - GPU memory: every texture, renderbuffer and buffer allocation is counted
 *   from the WebGL calls that make it (an estimate: the driver may pad).
 * - Draws: every `renderer.render` call is counted, for the idle check and
 *   the first frames after the venue loads.
 */
// cspell:ignore ifmt multisampled renderbuffers
import { _roots, type RootState } from "@react-three/fiber";
import type { WebGLRenderer } from "three";
import { useView3dSceneStore } from "@/view3d/window/sceneStore";
import { useCameraStore } from "@/view3d/window/camera/cameraStore";
import { wallNowMs } from "@/view3d/sync/protocol";
import type { ViewPose } from "@/view3d/core/cameraList";

type Host = (typeof import("../../host"))["host"];

// ---------------------------------------------------------------- memory

/** Bytes per texel of a WebGL internal format (unsized ones by `type`). */
const SIZED: Record<number, number> = {
    0x8058: 4, // RGBA8
    0x8c43: 4, // SRGB8_ALPHA8
    0x8051: 3, // RGB8
    0x8c41: 3, // SRGB8
    0x881a: 8, // RGBA16F
    0x881b: 6, // RGB16F
    0x8814: 16, // RGBA32F
    0x8815: 12, // RGB32F
    0x8229: 1, // R8
    0x822b: 2, // RG8
    0x822d: 2, // R16F
    0x822f: 4, // RG16F
    0x822e: 4, // R32F
    0x8230: 8, // RG32F
    0x8c3a: 4, // R11F_G11F_B10F
    0x8059: 4, // RGB10_A2
    0x8056: 2, // RGBA4
    0x8057: 2, // RGB5_A1
    0x8d62: 2, // RGB565
    0x81a5: 2, // DEPTH_COMPONENT16
    0x81a6: 4, // DEPTH_COMPONENT24
    0x8cac: 4, // DEPTH_COMPONENT32F
    0x88f0: 4, // DEPTH24_STENCIL8
    0x8cad: 8, // DEPTH32F_STENCIL8
    0x8d48: 1, // STENCIL_INDEX8
    0x8232: 1, // R8UI
    0x8234: 2, // R16UI
    0x8236: 4, // R32UI
    0x8235: 4, // R32I
    0x8d7c: 4, // RGBA8UI
    0x8d76: 8, // RGBA16UI
    0x8d70: 16, // RGBA32UI
};
const UNSIZED_CHANNELS: Record<number, number> = {
    0x1908: 4, // RGBA
    0x1907: 3, // RGB
    0x1906: 1, // ALPHA
    0x1909: 1, // LUMINANCE
    0x190a: 2, // LUMINANCE_ALPHA
    0x1903: 1, // RED
    0x8227: 2, // RG
    0x1902: 1, // DEPTH_COMPONENT
    0x84f9: 1, // DEPTH_STENCIL
};
const TYPE_BYTES: Record<number, number> = {
    0x1401: 1, // UNSIGNED_BYTE
    0x1400: 1, // BYTE
    0x1403: 2, // UNSIGNED_SHORT
    0x1402: 2, // SHORT
    0x1405: 4, // UNSIGNED_INT
    0x1404: 4, // INT
    0x1406: 4, // FLOAT
    0x140b: 2, // HALF_FLOAT
    0x8d61: 2, // HALF_FLOAT_OES
    0x84fa: 4, // UNSIGNED_INT_24_8
};

function texelBytes(internalFormat: number, type?: number): number {
    const sized = SIZED[internalFormat];
    if (sized) return sized;
    const channels = UNSIZED_CHANNELS[internalFormat];
    if (channels)
        return internalFormat === 0x1902 || internalFormat === 0x84f9
            ? 4
            : channels * (TYPE_BYTES[type ?? 0x1401] ?? 1);
    return 4;
}

const CUBE_FACE_0 = 0x8515; // TEXTURE_CUBE_MAP_POSITIVE_X
const TEXTURE_CUBE_MAP = 0x8513;

interface Tracked {
    /** "face:level" -> bytes */
    levels: Map<string, number>;
    bytes: number;
}

/** Counts what WebGL2 allocates, by object, from the calls that allocate it. */
class MemoryTracker {
    textures = new Map<WebGLTexture, Tracked>();
    renderbuffers = new Map<WebGLRenderbuffer, number>();
    buffers = new Map<WebGLBuffer, number>();
    private unit = 0;
    private bound = new Map<string, WebGLTexture | null>();
    private boundRb: WebGLRenderbuffer | null = null;
    private boundBuf = new Map<number, WebGLBuffer | null>();

    // eslint-disable-next-line max-lines-per-function -- one wrapper per WebGL call
    install() {
        // eslint-disable-next-line @typescript-eslint/no-this-alias
        const t = this;
        const proto = WebGL2RenderingContext.prototype as unknown as Record<
            string,
            (...args: unknown[]) => unknown
        >;
        const wrap = (
            name: string,
            after: (args: unknown[], result: unknown) => void,
        ) => {
            const original = proto[name];
            proto[name] = function (this: unknown, ...args: unknown[]) {
                const result = original.apply(this, args);
                try {
                    after(args, result);
                } catch {
                    // Counting must never break drawing.
                }
                return result;
            };
        };
        wrap("activeTexture", ([unit]) => (t.unit = unit as number));
        wrap("bindTexture", ([target, tex]) =>
            t.bound.set(`${t.unit}:${target}`, tex as WebGLTexture | null),
        );
        wrap("deleteTexture", ([tex]) =>
            t.textures.delete(tex as WebGLTexture),
        );
        const set = (target: number, level: number, bytes: number) => {
            const isFace = target >= CUBE_FACE_0 && target < CUBE_FACE_0 + 6;
            const bindTarget = isFace ? TEXTURE_CUBE_MAP : target;
            const tex = t.bound.get(`${t.unit}:${bindTarget}`);
            if (!tex) return;
            const entry = t.textures.get(tex) ?? {
                levels: new Map(),
                bytes: 0,
            };
            const key = `${isFace ? target - CUBE_FACE_0 : 0}:${level}`;
            entry.bytes += bytes - (entry.levels.get(key) ?? 0);
            entry.levels.set(key, bytes);
            t.textures.set(tex, entry);
        };
        wrap("texImage2D", (a) => {
            const [target, level, ifmt] = a as number[];
            if (a.length >= 9) {
                const [, , , w, h, , , type] = a as number[];
                set(target, level, w * h * texelBytes(ifmt, type));
            } else {
                const type = a[4] as number;
                const src = a[5] as {
                    width?: number;
                    height?: number;
                    videoWidth?: number;
                    videoHeight?: number;
                };
                const w = src?.videoWidth ?? src?.width ?? 0;
                const h = src?.videoHeight ?? src?.height ?? 0;
                set(target, level, w * h * texelBytes(ifmt, type));
            }
        });
        wrap("texImage3D", (a) => {
            const [target, level, ifmt, w, h, d, , , type] = a as number[];
            set(target, level, w * h * d * texelBytes(ifmt, type));
        });
        wrap("compressedTexImage2D", (a) => {
            const [target, level] = a as number[];
            const data = a[6] as ArrayBufferView | number | undefined;
            const bytes =
                typeof data === "number" ? data : (data?.byteLength ?? 0);
            set(target, level, bytes);
        });
        const storage = (
            target: number,
            levels: number,
            ifmt: number,
            w: number,
            h: number,
            d: number,
            mipDepth: boolean,
        ) => {
            const faces = target === TEXTURE_CUBE_MAP ? 6 : 1;
            for (let l = 0; l < levels; l++) {
                const lw = Math.max(1, w >> l);
                const lh = Math.max(1, h >> l);
                const ld = mipDepth ? Math.max(1, d >> l) : d;
                const bytes = lw * lh * ld * texelBytes(ifmt);
                for (let f = 0; f < faces; f++)
                    set(faces === 6 ? CUBE_FACE_0 + f : target, l, bytes);
            }
        };
        // Mip levels made on the GPU: each level a quarter of the one above.
        wrap("generateMipmap", ([target]) => {
            const tex = t.bound.get(`${t.unit}:${target}`);
            const entry = tex && t.textures.get(tex);
            if (!entry) return;
            const faces = target === TEXTURE_CUBE_MAP ? 6 : 1;
            for (let f = 0; f < faces; f++) {
                let bytes = entry.levels.get(`${f}:0`) ?? 0;
                for (let l = 1; bytes > 1; l++) {
                    bytes = Math.floor(bytes / 4);
                    const key = `${f}:${l}`;
                    entry.bytes += bytes - (entry.levels.get(key) ?? 0);
                    entry.levels.set(key, bytes);
                }
            }
        });
        wrap("texStorage2D", (a) => {
            const [target, levels, ifmt, w, h] = a as number[];
            storage(target, levels, ifmt, w, h, 1, false);
        });
        wrap("texStorage3D", (a) => {
            const [target, levels, ifmt, w, h, d] = a as number[];
            storage(target, levels, ifmt, w, h, d, target === 0x806f);
        });
        wrap("bindRenderbuffer", ([, rb]) => {
            t.boundRb = rb as WebGLRenderbuffer | null;
        });
        wrap("deleteRenderbuffer", ([rb]) =>
            t.renderbuffers.delete(rb as WebGLRenderbuffer),
        );
        wrap("renderbufferStorage", (a) => {
            const [, ifmt, w, h] = a as number[];
            if (t.boundRb)
                t.renderbuffers.set(t.boundRb, w * h * texelBytes(ifmt));
        });
        wrap("renderbufferStorageMultisample", (a) => {
            const [, samples, ifmt, w, h] = a as number[];
            if (t.boundRb)
                t.renderbuffers.set(
                    t.boundRb,
                    w * h * texelBytes(ifmt) * Math.max(1, samples),
                );
        });
        wrap("bindBuffer", ([target, buf]) =>
            t.boundBuf.set(target as number, buf as WebGLBuffer | null),
        );
        wrap("deleteBuffer", ([buf]) => t.buffers.delete(buf as WebGLBuffer));
        wrap("bufferData", (a) => {
            const [target, data] = a as [number, unknown];
            const buf = t.boundBuf.get(target);
            if (!buf) return;
            const bytes =
                typeof data === "number"
                    ? data
                    : ((data as ArrayBufferView | null)?.byteLength ?? 0);
            t.buffers.set(buf, bytes);
        });
    }

    totals() {
        let textures = 0;
        for (const e of this.textures.values()) textures += e.bytes;
        let renderbuffers = 0;
        for (const b of this.renderbuffers.values()) renderbuffers += b;
        let buffers = 0;
        for (const b of this.buffers.values()) buffers += b;
        const mb = (b: number) => Math.round((b / 2 ** 20) * 10) / 10;
        return {
            textureMB: mb(textures),
            textureCount: this.textures.size,
            renderBufferMB: mb(renderbuffers),
            bufferMB: mb(buffers),
        };
    }
}

// ---------------------------------------------------------------- draws

interface DrawRecord {
    /** ms since navigation start */
    t: number;
    /** CPU ms of the render call (shader compiles block inside it) */
    ms: number;
    programs: number;
    kit: boolean;
    marchers: boolean;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// eslint-disable-next-line max-lines-per-function -- the page's whole API
export function installBench(host: Host) {
    const memory = new MemoryTracker();
    memory.install();

    let root: RootState | null = null;
    let renders = 0;
    let lastRenderAt = 0;
    const firstDraws: DrawRecord[] = [];

    const state = (): RootState => {
        if (root) return root;
        for (const r of _roots.values()) {
            root = r.store.getState();
            break;
        }
        if (!root) throw new Error("bench: no React Three Fiber root yet");
        return root;
    };

    const wrapRenderer = (gl: WebGLRenderer) => {
        const render = gl.render.bind(gl);
        gl.render = (scene, camera) => {
            renders++;
            const t0 = performance.now();
            render(scene, camera);
            const t1 = performance.now();
            lastRenderAt = t1;
            if (firstDraws.length < 400)
                firstDraws.push({
                    t: t0,
                    ms: t1 - t0,
                    programs: gl.info.programs?.length ?? 0,
                    kit: !!useView3dSceneStore.getState().kit,
                    marchers: !!scene.getObjectByName("view3d-marchers"),
                });
        };
    };

    // Wrap the renderer as soon as the canvas exists, before its first frame.
    const watch = window.setInterval(() => {
        for (const r of _roots.values()) {
            window.clearInterval(watch);
            wrapRenderer(r.store.getState().gl);
            return;
        }
    }, 5);

    const ctx = () => state().gl.getContext() as WebGL2RenderingContext;
    const px = new Uint8Array(4);
    const sync = () => {
        const c = ctx();
        c.readPixels(0, 0, 1, 1, c.RGBA, c.UNSIGNED_BYTE, px);
    };
    /** One frame as the window draws it, run synchronously. */
    const frame = (shadows: boolean) => {
        const s = state();
        if (shadows) s.gl.shadowMap.needsUpdate = true;
        s.advance(performance.now());
    };

    const bench = {
        rendererString(): string {
            const c = ctx();
            const dbg = c.getExtension("WEBGL_debug_renderer_info");
            return dbg
                ? String(c.getParameter(dbg.UNMASKED_RENDERER_WEBGL))
                : String(c.getParameter(c.RENDERER));
        },

        /** What the scene has built, for the driver's wait. */
        status() {
            const scene = useView3dSceneStore.getState();
            let marchers = 0;
            let r: RootState | null = null;
            try {
                r = state();
            } catch {
                // not mounted yet
            }
            r?.scene.traverse((o) => {
                if (o.name === "view3d-marchers")
                    o.traverse((c) => {
                        const m = c as {
                            isInstancedMesh?: boolean;
                            count?: number;
                        };
                        if (m.isInstancedMesh)
                            marchers = Math.max(marchers, m.count ?? 0);
                    });
            });
            return {
                mounted: !!r,
                kitId: scene.kitId,
                lighting: scene.lighting,
                quality: scene.tier,
                buildQuality: scene.buildQuality,
                renderScale: scene.renderScale,
                softwareGl: scene.softwareGl,
                onBattery: scene.onBattery,
                marchers,
                programs: r?.gl.info.programs?.length ?? 0,
                sinceLastRenderMs: performance.now() - lastRenderAt,
                renders,
            };
        },

        /**
         * Holds the show paused `fraction` of the way through page `index`'s
         * move (pages in show order; a page's move runs from the previous
         * page's end to its own), with that page selected. Returns the time.
         */
        seek(index: number, fraction: number) {
            const h = host as unknown as {
                pages: { id: number; endMs: number }[];
                selectedPageId: number | null;
                setClock(playing: boolean, ms: number, wall: number): void;
                publish(): void;
            };
            if (typeof h.setClock !== "function" || !Array.isArray(h.pages))
                throw new Error("bench: host has no setClock/pages");
            const page = h.pages[index];
            if (!page || index < 1)
                throw new Error(`bench: no page ${index} of ${h.pages.length}`);
            const from = h.pages[index - 1].endMs;
            const showMs = from + fraction * (page.endMs - from);
            h.selectedPageId = page.id;
            h.setClock(false, showMs, wallNowMs());
            h.publish();
            return showMs;
        },

        cameras() {
            return useView3dSceneStore.getState().cameras.map((c) => ({
                id: c.id,
                position: c.position,
                target: c.target,
                fovDeg: c.fovDeg,
            }));
        },

        /** Automatic quality's rung (`qualityLadder.ts`), as a step makes it. */
        setRung(rung: number) {
            useView3dSceneStore.getState()._setRung(rung);
        },

        setPose(pose: ViewPose) {
            useCameraStore.getState().showPose(pose, null);
        },

        /**
         * Resolves once nothing has drawn for `quietMs`, or after `timeoutMs`.
         * Waits 250 ms first, so a change just made has started drawing.
         */
        async settle(quietMs: number, timeoutMs: number) {
            await sleep(250);
            const t0 = performance.now();
            while (performance.now() - t0 < timeoutMs) {
                if (performance.now() - lastRenderAt >= quietMs) return true;
                await sleep(50);
            }
            return false;
        },

        /** Render calls over `ms` with nothing changing: 0 when idle. */
        async idleDraws(ms: number) {
            const before = renders;
            await sleep(ms);
            return renders - before;
        },

        /**
         * `k` frames and a 1-pixel read: the CPU time to submit them and the
         * wall time until the GPU finished, per frame. Back to back (one read
         * at the end) measures throughput: the GPU may overlap one frame's
         * passes with the next one's. `syncEach` reads after every frame, so
         * frames never overlap, as at the display's rate; it adds the read's
         * round trip to every frame. `shadows` redraws the shadow map every
         * frame, as playback does.
         */
        timeFrames(k: number, shadows: boolean, syncEach = false) {
            frame(shadows);
            sync();
            const t0 = performance.now();
            let submit = 0;
            for (let i = 0; i < k; i++) {
                const f0 = performance.now();
                frame(shadows);
                submit += performance.now() - f0;
                if (syncEach) sync();
            }
            sync();
            const wallMs = (performance.now() - t0) / k;
            return { submitMs: submit / k, wallMs };
        },

        /**
         * renderer.info summed over one whole frame (the post pass draws in
         * several render calls), plus the allocation counts.
         */
        info() {
            const s = state();
            const c = ctx();
            const gi = s.gl.info;
            const counted = (shadows: boolean) => {
                gi.autoReset = false;
                gi.reset();
                try {
                    frame(shadows);
                    return { ...gi.render };
                } finally {
                    gi.autoReset = true;
                }
            };
            const still = counted(false);
            const withShadows = counted(true);
            const samples = Number(c.getParameter(c.SAMPLES)) || 0;
            const w = c.drawingBufferWidth;
            const h = c.drawingBufferHeight;
            // Color + depth-stencil, multisampled, plus the resolved color.
            const canvasBytes =
                w * h * 8 * Math.max(1, samples) + (samples ? w * h * 4 : 0);
            return {
                calls: still.calls,
                triangles: still.triangles,
                points: still.points,
                lines: still.lines,
                callsWithShadowPass: withShadows.calls,
                trianglesWithShadowPass: withShadows.triangles,
                geometries: gi.memory.geometries,
                textures: gi.memory.textures,
                programs: gi.programs?.length ?? 0,
                drawingBuffer: [w, h],
                ...memory.totals(),
                canvasMB: Math.round((canvasBytes / 2 ** 20) * 10) / 10,
                canvasSamples: samples,
            };
        },

        /** The canvas as a PNG data URL, right after drawing a frame. */
        capture(): string {
            frame(false);
            return state().gl.domElement.toDataURL("image/png");
        },

        firstDraws: () => firstDraws,

        /** React Three Fiber's root state, for experiments from the console. */
        root: () => state(),
        /** One frame as the window draws it (`advance`), unsynced. */
        frame,
    };
    (window as unknown as { __bench: typeof bench }).__bench = bench;
}
