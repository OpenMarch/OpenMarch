/**
 * Bakes performer figures in the editor (ADR 0019): each look standing at attention, its piece
 * held as the look says, rendered straight down, alone, evenly lit, on a transparent background,
 * with a dark edge, at `FIGURE_PX_PER_METER`. Built from the 3D View's own marchers
 * (`MarcherBodies`: the bodies, uniforms, instruments, silks and plumes), so a figure is what the
 * 3D View draws.
 *
 * It runs on a WebGL renderer of its own, made for the bake and thrown away after, so the field's
 * renderer never changes. The editor runs it in a worker (`figureBake.worker.ts`), so the editor
 * never waits on it; where a worker can't draw, on the editor's main thread, one figure per turn.
 */
import {
    AmbientLight,
    DirectionalLight,
    HemisphereLight,
    OrthographicCamera,
    PMREMGenerator,
    SRGBColorSpace,
    NoToneMapping,
    Scene,
    type WebGLRenderTarget,
    WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { UniformLook } from "@/view3d/core/marchers/looks";
import { FIGURE_BODY } from "@/view3d/core/marchers/figureDress";
import { FRONT_HEADING } from "@/view3d/core/marchers/facing";
import { holdId } from "@/view3d/core/instruments/holds";
import {
    loadClassClips,
    loadOneBody,
} from "@/view3d/window/performers/marchers/marcherAssets";
import {
    MarcherBodies,
    bakeForBodies,
} from "@/view3d/window/performers/marchers/marcherBodies";
import {
    ClipSet,
    clipName,
} from "@/view3d/window/performers/marchers/useMarcherBodies";
import {
    holdRowName,
    hornPlay,
    hornRowSpec,
} from "@/view3d/window/performers/marchers/hornRows";
import { THIN_FLOOR_KEY } from "@/view3d/window/performers/marchers/instrumentGeometry";
import { lendFlagArtworks } from "@/view3d/window/performers/marchers/silkSet";
import {
    flagArtworkTiles,
    flagDesignKey,
    flagDesignOf,
    type FlagDesign,
} from "@/view3d/window/performers/marchers/flagDesigns";
import {
    disposeFlagArtworks,
    drawFlagArtworks,
    type FlagArtworks,
} from "@/view3d/window/performers/marchers/flagArtworkTexture";
import {
    flatsAtlasTexture,
    flatsLutTexture,
} from "@/view3d/window/performers/marchers/flatsTextures";
import type { FlatsResource } from "@/view3d/window/performers/marchers/marcherBodies";
import { FIGURE_EDGE_M, FIGURE_PX_PER_METER } from "./figureLooks";
import type { FigureFlatsArt } from "./figureBakeProtocol";

/** Where the performer stands in a figure's picture, and its scale. */
export interface FigureLayout {
    /** The picture's size, px */
    w: number;
    h: number;
    pxPerMeter: number;
    /** The performer's spot, px from the picture's top left */
    cx: number;
    cy: number;
}

export interface BakedFigure {
    /** WebP (PNG where the browser can't write WebP) */
    image: Uint8Array;
    layout: FigureLayout;
}

/** The square each figure renders in, m: room for a 6 ft flag held up. */
const SIZE_M = 3.2;
/** The square's side, px. */
const PX = Math.round(SIZE_M * FIGURE_PX_PER_METER);
/** Each picture renders this many times larger, then scales down, for smooth edges. */
const OVERSIZE = 2;
/**
 * The least width a long thin piece (a sabre's blade) draws at in a figure, m: about a rifle's
 * barrel, so it reads from above at the field's usual zoom. First take, 2026-12-14.
 */
const FIGURE_THIN_M = 0.045;
/**
 * A sabre's blade is polished steel: from above, on a white field, a pale line however wide it
 * is drawn. In its figure the pale gray parts no wider than this, m, are drawn as dark steel
 * (`steel`), so the blade reads as a rifle's dark parts do. The figure only: the 3D View's sabre
 * is as it was. First take, 2026-12-14.
 */
const STEEL_WIDTH_M = 0.07;
/** The dark steel, sRGB, and how far a pale thin part goes toward it. */
const STEEL = [52, 58, 72] as const;
const STEEL_MIX = 0.8;
/** How far apart the performers stand while baking, m: none reaches into another's square. */
const SPACING_M = 8;
/** A pixel counts as part of the figure from this alpha (of 255). */
const ALPHA_MIN = 3;

type Canvas2d = OffscreenCanvas | HTMLCanvasElement;

function canvas2d(w: number, h: number): Canvas2d {
    if (typeof OffscreenCanvas !== "undefined")
        return new OffscreenCanvas(w, h);
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
}

/** A 2D context; `read` keeps it in memory for `getImageData`, else it draws on the GPU. */
const context2d = (c: Canvas2d, read = false) =>
    c.getContext("2d", { willReadFrequently: read }) as
        | OffscreenCanvasRenderingContext2D
        | CanvasRenderingContext2D;

async function encode(c: Canvas2d): Promise<Uint8Array> {
    const blob =
        "convertToBlob" in c
            ? await c.convertToBlob({ type: "image/webp", quality: 0.9 })
            : await new Promise<Blob>((resolve, reject) =>
                  c.toBlob(
                      (b) => (b ? resolve(b) : reject(new Error("no picture"))),
                      "image/webp",
                      0.9,
                  ),
              );
    return new Uint8Array(await blob.arrayBuffer());
}

/** Lets the editor draw a frame between figures. */
const nextTurn = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const aborted = () => new DOMException("The figure bake stopped", "AbortError");

/** Where a bake's time went, for the console. */
export type BakeReport = (text: string) => void;

// eslint-disable-next-line no-console -- where a bake's time goes
const logReport: BakeReport = (text) => console.info(text);

/** The show flag designs `looks` paint their silks with, each once (`flagDesigns.ts`). */
export function figureFlagDesigns(looks: readonly UniformLook[]): FlagDesign[] {
    return flagArtworkTiles(
        looks.flatMap((l) => flagDesignOf(l.options.carry) ?? []),
    ).designs;
}

/**
 * Bakes a figure of each look, in order: null for a look that drew nothing, or whose show flag
 * design (`flagArtworks`, each design's PNG by its Artwork's hash) couldn't be read. A look that
 * wears a custom uniform wears its art from `flats` (composed by the editor). Stops with an
 * `AbortError` when `signal` aborts.
 */
// eslint-disable-next-line max-lines-per-function -- one bake, set up and torn down together
export async function bakeFigures(
    looks: readonly UniformLook[],
    signal?: AbortSignal,
    report: BakeReport = logReport,
    flagArtworks: ReadonlyMap<string, Uint8Array> = new Map(),
    flatsArt: readonly FigureFlatsArt[] = [],
): Promise<(BakedFigure | null)[]> {
    if (looks.length === 0) return [];
    const t0 = performance.now();
    // the longest stretch each step holds the main thread, ms
    const held: Record<string, number> = {};
    let since = t0;
    const wait = async <T>(step: string, p: Promise<T>): Promise<T> => {
        held[step] = Math.max(held[step] ?? 0, performance.now() - since);
        try {
            return await p;
        } finally {
            since = performance.now();
        }
    };
    const [body, classClips] = await Promise.all([
        loadOneBody(FIGURE_BODY.bodyType),
        loadClassClips(FIGURE_BODY.heightClass),
    ]);
    if (signal?.aborted) throw aborted();
    const t1 = performance.now();
    const bodies = new Map([[FIGURE_BODY.bodyType, body]]);
    const attention = clipName("attention", FIGURE_BODY.heightClass);
    const clip = new ClipSet(classClips, null).get(attention);
    if (!clip) throw new Error(`Performer figures: no ${attention} clip`);
    const holds = new Set<string>();
    for (const look of looks) {
        const carry = look.options.carry;
        if (carry)
            holds.add(holdRowName(holdId(carry.family, look.options.hold)));
    }
    await wait("clips", nextTurn());
    const bake = bakeForBodies(
        bodies,
        { [attention]: clip },
        "left",
        [...holds]
            .map((name) => hornRowSpec(name, body.mesh.skeleton))
            .filter((r) => r !== null),
        new Set([attention]),
    );

    const side = PX * OVERSIZE;
    const n = looks.length;
    let renderer: WebGLRenderer | null = null;
    let marchers: MarcherBodies | null = null;
    let pmrem: PMREMGenerator | null = null;
    let studio: WebGLRenderTarget | null = null;
    // the show flags' designs the looks hold: the silks' texture of this bake's own, as the 3D
    // View paints them
    const designs = figureFlagDesigns(looks);
    let flags: FlagArtworks | null = null;
    let giveBackFlags: (() => void) | null = null;
    // the custom uniforms' art, as the 3D View's marchers take it
    const flats = new Map<string, FlatsResource>();
    try {
        for (const art of flatsArt) {
            const texture = flatsAtlasTexture(art.atlas);
            flats.set(art.key, {
                atlas: {
                    texture,
                    rect: art.rect,
                    bytes: Math.round(
                        (art.atlas.width * art.atlas.height * 4 * 4) / 3,
                    ),
                },
                lut: flatsLutTexture(art.layout, art.lut.slice().buffer),
                layout: art.layout,
            });
        }
        if (designs.length > 0) {
            flags = await wait(
                "flags",
                drawFlagArtworks(designs, async (artwork) => {
                    const png = flagArtworks.get(artwork);
                    if (!png) throw new Error("not sent to the bake");
                    return png;
                }),
            );
            giveBackFlags = lendFlagArtworks(flags.texture, flags.grid);
        }
        const unread = new Set(flags?.unread.map(flagDesignKey));
        const tiles = flagArtworkTiles(designs).tiles;
        // drawn straight onto its own canvas, which the 2D canvases then scale down: nothing read back
        const canvas = canvas2d(side, side);
        renderer = new WebGLRenderer({
            canvas,
            alpha: true,
            premultipliedAlpha: false,
            preserveDrawingBuffer: true,
            antialias: false,
            powerPreference: "low-power",
        });
        // sRGB colors with no tone mapping: as the shipped figures were baked
        renderer.outputColorSpace = SRGBColorSpace;
        renderer.toneMapping = NoToneMapping;
        renderer.setSize(side, side, false);
        await wait("bodies", nextTurn());
        marchers = new MarcherBodies(
            bodies,
            bake,
            looks.map((uniform) => ({ body: FIGURE_BODY, uniform })),
            "high",
            flats,
            tiles,
        );
        const scene = new Scene();
        // a sabre's blade is 4 mm through its flat, which faces up at right flat: drawn to scale
        // it is a hairline. The instruments' own floor for thin pieces, at the figure's scale
        scene.userData[THIN_FLOOR_KEY] =
            FIGURE_THIN_M * FIGURE_PX_PER_METER * OVERSIZE;
        pmrem = new PMREMGenerator(renderer);
        // everyone at attention, holding their piece as their look says
        const feet = bake.rows[attention];
        if (!feet) throw new Error("Performer figures: attention isn't baked");
        const xz = new Float32Array(n * 2);
        for (let i = 0; i < n; i++) {
            marchers.setClip(i, {
                row: feet,
                row2: null,
                weight: 0,
                phase: 0,
                rate: 1,
                legYaw: 0,
            });
            const carry = looks[i].options.carry;
            if (carry)
                marchers.setHorn(
                    i,
                    hornPlay(
                        {
                            from: 0,
                            to: 0,
                            state: looks[i].options.hold,
                            fromState: null,
                        },
                        carry.family,
                        bake.rows,
                        0,
                    ),
                );
            xz[i * 2] = i * SPACING_M;
        }
        marchers.setFigureSilks(true);
        // still, and each silk laid out level beside its pole: hanging, it is a sheet on edge and
        // shows from above as a line. Null camera: every piece at full detail
        marchers.writeFrame(
            xz,
            new Float32Array(n).fill(FRONT_HEADING),
            new Uint8Array(n).fill(1),
            0,
            null,
            {
                seconds: 0,
                distance: new Float64Array(n),
            },
            null,
        );
        await wait("compose", nextTurn());
        marchers.compose(renderer, true);
        const contact = marchers.group.getObjectByName(
            "view3d-marcher-contact",
        );
        if (contact) contact.visible = false;
        scene.add(marchers.group);

        await wait("studio", nextTurn());
        // neutral studio reflections, and even light from overhead: no side the shading favors
        const room = new RoomEnvironment();
        studio = pmrem.fromScene(room, 0.04);
        room.dispose();
        scene.environment = studio.texture;
        scene.environmentIntensity = 1;
        const sun = new DirectionalLight(0xffffff, 1.4);
        sun.position.set(0, 10, 0);
        scene.add(
            new AmbientLight(0xffffff, 0.9),
            new HemisphereLight(0xffffff, 0x9a9a9a, 1.1),
            sun,
        );

        const half = SIZE_M / 2;
        const camera = new OrthographicCamera(
            -half,
            half,
            half,
            -half,
            0.1,
            100,
        );
        // screen up is the back sideline (-z), as on the 2D field
        camera.up.set(0, 0, -1);
        camera.layers.enableAll();
        const t2 = performance.now();
        await wait("lights", renderer.compileAsync(scene, camera));
        if (signal?.aborted) throw aborted();
        const t3 = performance.now();

        const small = canvas2d(PX, PX);
        const smallCtx = context2d(small);
        smallCtx.imageSmoothingQuality = "high";
        renderer.setClearAlpha(0);
        const out: (BakedFigure | null)[] = [];
        for (let i = 0; i < n; i++) {
            const design = flagDesignOf(looks[i].options.carry);
            if (design && unread.has(flagDesignKey(design))) {
                // a design that couldn't be read would bake a plain silk for good: none instead
                out.push(null);
                continue;
            }
            const x = xz[i * 2];
            camera.position.set(x, 30, 0);
            camera.lookAt(x, 0, 0);
            camera.updateMatrixWorld();
            camera.updateProjectionMatrix();
            renderer.clear(true, true, true);
            renderer.render(scene, camera);
            smallCtx.clearRect(0, 0, PX, PX);
            smallCtx.drawImage(canvas, 0, 0, PX, PX);
            if (looks[i].options.carry?.model === "sabre")
                steel(smallCtx, PX, (STEEL_WIDTH_M / 2) * FIGURE_PX_PER_METER);
            edge(smallCtx, PX, FIGURE_EDGE_M * FIGURE_PX_PER_METER);
            out.push(await wait("draw", cropped(smallCtx)));
            await wait("crop", nextTurn());
            if (signal?.aborted) throw aborted();
        }
        report(
            `Performer figures: load ${(t1 - t0).toFixed(0)} ms, set up ${(t2 - t1).toFixed(0)} ms, ` +
                `compile ${(t3 - t2).toFixed(0)} ms, draw ${(performance.now() - t3).toFixed(0)} ms; ` +
                `longest held ${JSON.stringify(Object.fromEntries(Object.entries(held).map(([k, v]) => [k, Math.round(v)])))}`,
        );
        return out;
    } finally {
        giveBackFlags?.();
        if (flags) disposeFlagArtworks(flags.texture);
        for (const art of flats.values()) {
            art.atlas.texture.dispose();
            art.lut.dispose();
        }
        studio?.dispose();
        marchers?.dispose();
        bake.texture.dispose();
        pmrem?.dispose();
        renderer?.dispose();
        renderer?.forceContextLoss();
    }
}

/** The figure cut to what it draws, and where its performer stands in it; null when empty. */
async function cropped(
    ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
): Promise<BakedFigure | null> {
    const read = canvas2d(PX, PX);
    const readCtx = context2d(read, true);
    readCtx.drawImage(ctx.canvas, 0, 0);
    const data = readCtx.getImageData(0, 0, PX, PX).data;
    let x0 = PX;
    let y0 = PX;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < PX; y++)
        for (let x = 0; x < PX; x++)
            if (data[(y * PX + x) * 4 + 3] >= ALPHA_MIN) {
                if (x < x0) x0 = x;
                if (x > x1) x1 = x;
                if (y < y0) y0 = y;
                if (y > y1) y1 = y;
            }
    if (x1 < 0) return null;
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    const cut = canvas2d(w, h);
    context2d(cut).drawImage(ctx.canvas, x0, y0, w, h, 0, 0, w, h);
    return {
        image: await encode(cut),
        layout: {
            w,
            h,
            pxPerMeter: FIGURE_PX_PER_METER,
            cx: PX / 2 - x0,
            cy: PX / 2 - y0,
        },
    };
}

/**
 * Darkens the figure's thin pale parts to steel: the pixels a disk of `radius` pixels can't
 * reach from inside the figure (what an opening removes), where they are light and nearly gray.
 * Skin, cloth and anything a hand's width or more across stay as drawn.
 */
function steel(
    ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
    px: number,
    radius: number,
) {
    const read = canvas2d(px, px);
    const readCtx = context2d(read, true);
    readCtx.drawImage(ctx.canvas, 0, 0);
    const image = readCtx.getImageData(0, 0, px, px);
    const data = image.data;
    const r = Math.max(1, Math.round(radius));
    const inside = new Uint8Array(px * px);
    for (let k = 0; k < px * px; k++)
        inside[k] = data[k * 4 + 3] >= 128 ? 1 : 0;
    // an opening by a square of side 2r + 1: least, then most, along x then y
    const pass = (from: Uint8Array, least: boolean, step: number) => {
        const to = new Uint8Array(px * px);
        for (let y = 0; y < px; y++)
            for (let x = 0; x < px; x++) {
                const at = y * px + x;
                const along = step === 1 ? x : y;
                let v = least ? 1 : 0;
                for (let o = -r; o <= r; o++) {
                    const a = along + o;
                    const w = a < 0 || a >= px ? 0 : from[at + o * step];
                    if (least ? !w : w) {
                        v = least ? 0 : 1;
                        break;
                    }
                }
                to[at] = v;
            }
        return to;
    };
    const opened = pass(
        pass(pass(pass(inside, true, 1), true, px), false, 1),
        false,
        px,
    );
    for (let k = 0; k < px * px; k++) {
        if (!inside[k] || opened[k]) continue;
        const red = data[k * 4];
        const green = data[k * 4 + 1];
        const blue = data[k * 4 + 2];
        const most = Math.max(red, green, blue);
        const least = Math.min(red, green, blue);
        // light and nearly gray: polished metal
        if (most < 120 || most - least > 0.22 * most) continue;
        for (let c = 0; c < 3; c++)
            data[k * 4 + c] += (STEEL[c] - data[k * 4 + c]) * STEEL_MIX;
    }
    readCtx.putImageData(image, 0, 0);
    ctx.clearRect(0, 0, px, px);
    ctx.drawImage(read, 0, 0);
}

/**
 * Puts a dark edge behind the figure: its silhouette, spread by `width` pixels in every
 * direction, under the figure itself.
 */
function edge(
    ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
    px: number,
    width: number,
) {
    const figure = canvas2d(px, px);
    context2d(figure).drawImage(ctx.canvas, 0, 0);
    const spread = canvas2d(px, px);
    const e = context2d(spread);
    const steps = 16;
    for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        e.drawImage(figure, Math.cos(a) * width, Math.sin(a) * width);
    }
    e.globalCompositeOperation = "source-in";
    e.fillStyle = "rgba(20, 22, 26, 0.85)";
    e.fillRect(0, 0, px, px);
    ctx.clearRect(0, 0, px, px);
    ctx.drawImage(spread, 0, 0);
    ctx.drawImage(figure, 0, 0);
}
