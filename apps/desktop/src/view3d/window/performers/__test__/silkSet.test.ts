import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
    defaultPerformerBody,
    sectionUniform,
} from "@/view3d/core/marchers/looks";
import { buildCountClock, msAtCount } from "@/view3d/core/marchers/countClock";
import type { MarcherPlan } from "@/view3d/core/marchers/planner";
import { SILK_GRID } from "@/view3d/core/instruments/silkSheet";
import { SILK_SETTLE } from "@/view3d/core/instruments/silkSprings";
import { silkNetPoint } from "@/view3d/core/instruments/silkNet";
import type { Composer } from "@/view3d/render/composer";
import type { ChannelPlay, FeetPlay } from "@/view3d/render/channelState";
import {
    SILK_PATTERN_IDS,
    SILK_PATTERN_SIZE,
    SilkSet,
    type SilkBones,
    flagArtworkPattern,
    silkGrid,
    silkMaterial,
    silkPatternTexture,
} from "../marchers/silkSet";
import { UNIFORM_PRESETS } from "@/view3d/core/marchers/uniformPresets";
import { guardCarry } from "@/view3d/core/instruments/catalog";
import { SilkMotion, silkFrameFor, silksWait } from "../marchers/silkMotion";
import { SILK_SPREAD, type SilkHistory } from "../marchers/silkNets";
import type { ShowPlans } from "../marchers/marcherMotion";
import type { MarcherSlotLook } from "../marchers/marcherBodies";
import { flagArtworkTiles, type FlagTiles } from "../marchers/flagDesigns";

const root = path.resolve(__dirname, "../../../assets/om-pose");
async function skeleton() {
    const b = fs.readFileSync(path.join(root, "bodies/neutral-average.glb"));
    // a buffer from this realm: jsdom's ArrayBuffer isn't Node's
    const ab = new ArrayBuffer(b.byteLength);
    new Uint8Array(ab).set(b);
    const body = await new GLTFLoader().parseAsync(ab, "");
    let mesh: THREE.SkinnedMesh | null = null;
    body.scene.traverse((o) => {
        if ((o as THREE.SkinnedMesh).isSkinnedMesh)
            mesh = o as THREE.SkinnedMesh;
    });
    return mesh!.skeleton;
}

const look = (
    id: number,
    section: string,
    guard?: "swingFlag" | "doubleSwingFlag",
): MarcherSlotLook => ({
    body: defaultPerformerBody(id),
    uniform: sectionUniform(section, "up", undefined, guard),
    silkColor: 0xcc2233,
});

/** n slots in a line along +x, all placed, scale 1. */
function frame(n: number, spacing = 2) {
    const xz = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) xz[i * 2] = i * spacing;
    return {
        xz,
        heading: new Float32Array(n),
        placed: new Uint8Array(n).fill(1),
        scale: new Float32Array(n).fill(1),
    };
}

/**
 * A show of K counts at 120 bpm where slot i stands 4 counts, marches
 * along +z at a pace of its own, wheels its heading, then stands.
 */
function show(n: number, K = 48) {
    const beats = Array.from({ length: K }, (_, k) => ({
        id: k + 1,
        timestamp: k * 0.5,
        duration: 0.5,
    }));
    const clock = buildCountClock(beats);
    const positions: Float64Array[] = [];
    const plans: MarcherPlan[] = [];
    for (let i = 0; i < n; i++) {
        const p = new Float64Array((K + 1) * 2);
        const h = new Float64Array(K + 1);
        let z = 0;
        for (let k = 0; k <= K; k++) {
            if (k > 4 && k <= 36) z += 0.3 + 0.02 * i;
            p[k * 2] = i * 2;
            p[k * 2 + 1] = z;
            h[k] = k < 20 ? 0 : Math.min(k - 20, 8) * (Math.PI / 16);
        }
        positions.push(p);
        plans.push({ events: [], counts: K, headings: h });
    }
    const showPlans = {
        plans,
        planMs: 0,
        replanned: n,
        inputs: {
            positions,
            heightClasses: [],
            bpm: clock.bpm,
            ids: [],
            cues: null,
        },
    } as unknown as ShowPlans;
    return { clock, showPlans };
}

/** Everything a tier's mesh hands the GPU, copied. */
function snapshot(set: SilkSet) {
    return set.meshes.map((m) => ({
        count: m.count,
        matrices: Array.from(m.instanceMatrix.array),
        attributes: Object.fromEntries(
            Object.entries(m.geometry.attributes)
                .filter(
                    ([, a]) =>
                        (a as THREE.InstancedBufferAttribute)
                            .isInstancedBufferAttribute,
                )
                .map(([k, a]) => [k, Array.from(a.array as Float32Array)]),
        ),
    }));
}

/**
 * The silks' vertices in their bones' bind pose, from what the shader
 * reads: the surface (`silkNetPoint`) at each grid point, then the silk frame.
 */
function vertices(set: SilkSet) {
    const out: number[] = [];
    const p = [0, 0, 0];
    const n = [0, 0, 0];
    const { data, floats, springs } = set.nets!;
    for (const m of set.meshes) {
        const g = m.geometry;
        const pos = g.attributes.position;
        const a = (k: string) => g.attributes[k].array as Float32Array;
        for (let i = 0; i < m.count; i++) {
            const [fly, header, mirror] = a("aSilk").subarray(i * 4);
            const rows = [a("aFrame0"), a("aFrame1"), a("aFrame2")].map((r) =>
                r.subarray(i * 4, i * 4 + 4),
            );
            for (let v = 0; v < pos.count; v++) {
                silkNetPoint(
                    pos.getX(v),
                    pos.getY(v),
                    { fly, header, mirror },
                    data,
                    a("aSilkAt")[i] * floats,
                    springs.net,
                    p,
                    n,
                );
                for (const r of rows)
                    out.push(r[0] * p[0] + r[1] * p[1] + r[2] * p[2] + r[3]);
            }
        }
    }
    return out;
}

describe("silkGrid", () => {
    it.each([
        ["high", 24, 16],
        ["low", 12, 8],
    ] as const)("grids a %s silk %i × %i with UVs", (detail, fly, header) => {
        const { fly: f, header: h } = SILK_GRID[detail];
        expect([f, h]).toEqual([fly, header]);
        const g = silkGrid(f, h);
        expect(g.attributes.position.count).toBe((fly + 1) * (header + 1));
        expect(g.attributes.uv.count).toBe((fly + 1) * (header + 1));
        expect(g.index!.count / 3).toBe(2 * fly * header);
    });

    it("winds each triangle toward ∂u × ∂v (+Z on the flat grid)", () => {
        const g = silkGrid(3, 2);
        const p = g.attributes.position;
        const idx = g.index!;
        for (let t = 0; t < idx.count; t += 3) {
            const [a, b, c] = [0, 1, 2].map((k) =>
                new THREE.Vector3().fromBufferAttribute(p, idx.getX(t + k)),
            );
            const n = b.clone().sub(a).cross(c.clone().sub(a));
            expect(n.z).toBeGreaterThan(0);
        }
    });
});

describe("silkMaterial", () => {
    const composer = () => {
        const uniform = { value: null };
        return {
            uniform,
            bindUniforms: (u: Record<string, unknown>) => {
                u.uComposed = uniform;
            },
        } as unknown as Composer;
    };
    const compiled = (m: THREE.MeshStandardMaterial) => {
        const shader = {
            uniforms: {} as Record<string, unknown>,
            vertexShader: THREE.ShaderLib.standard.vertexShader,
            fragmentShader: THREE.ShaderLib.standard.fragmentShader,
        };
        m.onBeforeCompile(
            shader as unknown as THREE.WebGLProgramParametersWithUniforms,
            {} as THREE.WebGLRenderer,
        );
        return shader;
    };

    it.each(["high", "low"] as const)(
        "is cloth: not metal, double-sided, at %s quality",
        (quality) => {
            const m = silkMaterial(composer(), quality);
            expect(m.metalness).toBe(0);
            expect(m.side).toBe(THREE.DoubleSide);
            const shader = compiled(m);
            // the cloth's shape and the silk frame go in before skinning
            const vs = shader.vertexShader;
            expect(vs.indexOf("silkNetPoint(position.x")).toBeGreaterThan(0);
            expect(vs.indexOf("silkNetPoint(position.x")).toBeLessThan(
                vs.indexOf("transformed = (bakeSkin * (silkFrame"),
            );
            expect(vs).not.toContain("#include <skinning_vertex>");
            expect(shader.uniforms.uComposed).toBeDefined();
            // how it lies comes from a texture: the compiled program uses 14
            // of WebGL2's 16 guaranteed attribute slots (position, the
            // instance matrix's four, and these nine)
            expect(shader.uniforms.uSilks).toBeDefined();
            expect(vs).toContain("silkNetLoad(uSilks, int(aSilkAt + 0.5))");
            const own = vs.match(/^attribute \w+ a\w+;$/gm) ?? [];
            expect(own).toHaveLength(9);
            // a patterned silk samples its preset's band of the pattern texture
            expect(
                (shader.uniforms.uSilkPatterns as { value: unknown }).value,
            ).toBe(silkPatternTexture());
            expect(shader.fragmentShader).toContain("silkPatternColor(vSilkUv");
        },
    );

    it("is another program for each net, and for a figure's, which stops at the ground", () => {
        const all = [
            silkMaterial(composer(), "high"),
            silkMaterial(composer(), "low"),
            silkMaterial(composer(), "low", true),
        ];
        expect(new Set(all.map((m) => m.customProgramCacheKey())).size).toBe(3);
        const [high, , figure] = all.map((m) => compiled(m).vertexShader);
        expect(figure).toMatch(
            /transformed = \(bakeSkin[^;]+;\s+transformed\.y = max\(transformed\.y, 0\.020000\);/,
        );
        expect(figure).toContain("silkFigurePoint(uSilks");
        // the 3D View's silk already lies on it
        expect(high).not.toContain("transformed.y = max");
        expect(high).not.toContain("silkFigurePoint");
    });
});

describe("silkPatternTexture", () => {
    it("holds each preset's pattern in its own band, pole to fly and bottom to top", () => {
        const texture = silkPatternTexture();
        const { u: w, v: h } = SILK_PATTERN_SIZE;
        expect(SILK_PATTERN_IDS).toContain("sash");
        expect(texture.image.width).toBe(w);
        expect(texture.image.height).toBe(h * SILK_PATTERN_IDS.length);
        expect(texture.colorSpace).toBe(THREE.SRGBColorSpace);
        const data = texture.image.data as Uint8Array;
        SILK_PATTERN_IDS.forEach((id, k) => {
            const silk = UNIFORM_PRESETS[id].silk!;
            for (const [i, j] of [
                [0, 0],
                [w - 1, 0],
                [0, h - 1],
                [w - 1, h - 1],
                [w >> 1, h >> 2],
            ]) {
                const c = silk((i + 0.5) / w, (j + 0.5) / h);
                const o = ((k * h + j) * w + i) * 4;
                expect([...data.subarray(o, o + 3)]).toEqual([
                    (c >> 16) & 255,
                    (c >> 8) & 255,
                    c & 255,
                ]);
            }
        });
    });
});

describe("SilkSet", () => {
    it("draws 40 silks in one call per tier, and casts no shadows", async () => {
        const sk = await skeleton();
        const looks = [
            ...Array.from({ length: 30 }, (_, i) => look(i, "Color Guard")),
            ...Array.from({ length: 5 }, (_, i) =>
                look(30 + i, "Color Guard", "doubleSwingFlag"),
            ),
            look(40, "Trumpet"),
        ];
        const material = new THREE.MeshStandardMaterial();
        for (const [quality, tiers] of [
            ["high", 2],
            ["low", 1],
        ] as const) {
            const set = new SilkSet(sk, looks, quality, material);
            expect(set.count).toBe(40);
            expect(set.drawCalls).toBe(tiers);
            expect(set.slots).toHaveLength(35);
            for (const m of set.meshes) {
                expect(m.castShadow).toBe(false);
                expect(m.material).toBe(material);
            }
            const f = frame(looks.length);
            set.writeFrame(f.xz, f.heading, f.placed, f.scale, null);
            // every silk drawn, at full detail with no camera
            expect(set.meshes[0].count).toBe(40);
            set.dispose();
        }
    });

    it("draws a slot's silk only while it holds the flag (Equipment cues)", async () => {
        const sk = await skeleton();
        const withCarry = (
            section: string,
            carry: ReturnType<typeof guardCarry> | null,
        ) =>
            sectionUniform(
                section,
                "up",
                undefined,
                undefined,
                undefined,
                undefined,
                { carry },
            );
        const guard = look(1, "Color Guard");
        const trumpet = look(2, "Trumpet");
        const set = new SilkSet(
            sk,
            [
                // a guard who swaps the flag for a rifle
                {
                    ...guard,
                    held: [
                        guard.uniform,
                        withCarry("Color Guard", guardCarry("rifle")),
                    ],
                },
                // a trumpet who's given a flag
                {
                    ...trumpet,
                    held: [
                        trumpet.uniform,
                        withCarry("Trumpet", guardCarry("flag6")),
                    ],
                },
            ],
            "low",
            new THREE.MeshStandardMaterial(),
        );
        expect(set.count).toBe(2);
        expect(set.slots).toEqual([0, 1]);
        const f = frame(2);
        const drawn = (held: number[]) => {
            set.writeFrame(
                f.xz,
                f.heading,
                f.placed,
                f.scale,
                null,
                null,
                Uint8Array.from(held),
            );
            const slots = set.meshes[0].geometry.attributes.aSlot.array;
            return Array.from(slots.subarray(0, set.meshes[0].count));
        };
        expect(drawn([0, 0])).toEqual([0]);
        expect(drawn([1, 1])).toEqual([1]);
        expect(drawn([0, 1])).toEqual([0, 1]);
        set.dispose();
    });

    it("rides the prop bone, and the left hand for a double swing's second silk", async () => {
        const sk = await skeleton();
        const set = new SilkSet(
            sk,
            [look(1, "Color Guard", "doubleSwingFlag")],
            "low",
            new THREE.MeshStandardMaterial(),
        );
        const f = frame(1);
        set.writeFrame(f.xz, f.heading, f.placed, f.scale, null);
        const silk = set.meshes[0].geometry.attributes.aSilk.array;
        const handL = sk.bones.findIndex((b) => b.name === "DEF-handL");
        expect([silk[2], silk[3]]).toEqual([1, sk.bones.length]);
        expect([silk[6], silk[7]]).toEqual([-1, handL]);
        set.dispose();
    });

    it("paints a silk with its preset's pattern unless a Silk cue makes it plain", async () => {
        const sk = await skeleton();
        const guard = (): MarcherSlotLook => ({
            body: defaultPerformerBody(1),
            uniform: sectionUniform("Color Guard"),
        });
        const read = (l: MarcherSlotLook, tiles?: FlagTiles) => {
            const set = new SilkSet(
                sk,
                [l],
                "low",
                new THREE.MeshStandardMaterial(),
                tiles,
            );
            const f = frame(1);
            set.writeFrame(f.xz, f.heading, f.placed, f.scale, null);
            const g = set.meshes[0].geometry.attributes;
            const out = {
                pattern: g.aPattern.array[0],
                color: [...g.aColor.array.slice(0, 3)],
            };
            set.dispose();
            return out;
        };
        const linear = (hex: number) => {
            const c = new THREE.Color(hex);
            return [c.r, c.g, c.b].map((x) => expect.closeTo(x, 5));
        };
        // Royal Sash, the guard default, paints its diagonal
        expect(read(guard()).pattern).toBe(SILK_PATTERN_IDS.indexOf("sash"));
        // under the pattern, the uniform's color
        expect(read(guard()).color).toEqual(linear(UNIFORM_PRESETS.sash.carry));
        // a Silk cue's color is plain too
        const cued = read({ ...guard(), silkColor: 0xcc2233 });
        expect(cued.pattern).toBe(-1);
        expect(cued.color).toEqual(linear(0xcc2233));
        // one of the show's flags (fork #985) paints its own design: its tile in the flags' texture
        const hash = (c: string) => c.repeat(64);
        const { tiles } = flagArtworkTiles(
            ["d", "e", "f", "a"].map((c) => ({
                artwork: hash(c),
                shape: "rectangle" as const,
            })),
        );
        const showFlag = (artwork: string): MarcherSlotLook => ({
            body: defaultPerformerBody(1),
            uniform: sectionUniform(
                "Color Guard",
                "up",
                undefined,
                undefined,
                undefined,
                undefined,
                { carry: { ...guardCarry("flag6"), artwork } },
            ),
        });
        expect(read(showFlag(hash("d")), tiles).pattern).toBe(
            flagArtworkPattern(0),
        );
        expect(read(showFlag(hash("a")), tiles).pattern).toBe(
            flagArtworkPattern(3),
        );
        expect(flagArtworkPattern(3)).toBe(-5);
        // a design the view has no tile for stays plain
        expect(read(showFlag(hash("9")), tiles).pattern).toBe(-1);
        expect(read(showFlag(hash("d"))).pattern).toBe(-1);
    });

    it("splits near and far silks by distance from the camera", async () => {
        const sk = await skeleton();
        const looks = Array.from({ length: 4 }, (_, i) =>
            look(i, "Color Guard"),
        );
        const set = new SilkSet(
            sk,
            looks,
            "high",
            new THREE.MeshStandardMaterial(),
        );
        const f = frame(4, 20); // at x = 0, 20, 40, 60
        set.writeFrame(f.xz, f.heading, f.placed, f.scale, [0, 1.4, 0]);
        expect(set.meshes.map((m) => m.count)).toEqual([2, 2]);
        set.dispose();
    });

    it("draws the same silks at a count however the clock got there", async () => {
        const sk = await skeleton();
        const n = 12;
        const looks = Array.from({ length: n }, (_, i) =>
            look(i, "Color Guard", i % 3 === 0 ? "doubleSwingFlag" : undefined),
        );
        const set = new SilkSet(
            sk,
            looks,
            "high",
            new THREE.MeshStandardMaterial(),
        );
        const { clock, showPlans } = show(n);
        const motion = new SilkMotion(showPlans, clock, set.slots);
        const f = frame(n);
        const camera: [number, number, number] = [5, 3, -10];
        const bones = swinging();
        const at = (count: number) => {
            set.writeMotion(
                motion.update(count),
                bones,
                count,
                f.heading,
                f.scale,
            );
            set.writeFrame(f.xz, f.heading, f.placed, f.scale, camera);
            return {
                snap: snapshot(set),
                nets: Array.from(set.nets!.data),
                vertices: vertices(set),
            };
        };
        const first = at(12.37);
        // play on, scrub back past it, jump ahead, then return
        for (let c = 12.4; c < 30; c += 0.7) at(c);
        at(2);
        at(44.1);
        const again = at(12.37);
        expect(again.snap).toEqual(first.snap);
        expect(again.nets).toEqual(first.nets);
        expect(again.vertices).toEqual(first.vertices);
        // and the silks did move in between: not a frozen frame
        expect(at(30.5).vertices).not.toEqual(first.vertices);
        set.dispose();
    });

    it("feels the ground a smaller performer covers as more of their own lengths", async () => {
        const sk = await skeleton();
        /** The silk's springs for a performer at `scale` traveling at `speed` m/s. */
        const at = (scale: number, speed: number) => {
            const set = new SilkSet(
                sk,
                [look(1, "Color Guard")],
                "low",
                new THREE.MeshStandardMaterial(),
            );
            const history: SilkHistory = {
                countAt: (seconds) => seconds * 2,
                motionAt: (_slot, _count, out) => out.set([0, 0, speed]),
            };
            set.writeMotion(
                { seconds: 5, distance: [0], history },
                STILL,
                10,
                [0],
                [scale],
            );
            const out = Array.from(set.nets!.data);
            set.dispose();
            return out;
        };
        expect(at(0.5, 0.6)).toEqual(at(1, 1.2));
        expect(at(0.5, 0.6)).not.toEqual(at(1, 0.6));
        // and without a history their poles have always been where they are
        expect(at(1, 0)).toEqual(at(0.5, 0));
    });

    it("reads the show's past in time, whatever the tempo does between", () => {
        // 8 counts at 180 bpm, then 90 bpm
        const beats = Array.from({ length: 24 }, (_, k) => ({
            id: k + 1,
            timestamp: k < 8 ? k / 3 : 8 / 3 + ((k - 8) * 2) / 3,
            duration: k < 8 ? 1 / 3 : 2 / 3,
        }));
        const clock = buildCountClock(beats);
        const { showPlans } = show(1, 24);
        const motion = new SilkMotion(showPlans, clock, [0]);
        for (const c of [3, 7.9, 8, 8.05, 8.2, 8.44, 9, 15]) {
            const { seconds, history } = motion.update(c);
            for (const ago of [0, 0.12, 0.36, 0.9])
                expect(
                    msAtCount(clock, history!.countAt(seconds - ago)),
                ).toBeCloseTo((seconds - ago) * 1000, 6);
        }
        // just after the change the past is still in the fast counts: 0.36 s is 1.03 counts back, not 0.54
        const { seconds, history } = motion.update(8.05);
        expect(8.05 - history!.countAt(seconds - 0.36)).toBeGreaterThan(1);
    });

    it("knows how its performer faced and traveled then", () => {
        // marching from count 4 to 36, wheeling from 20 to 28
        const { clock, showPlans } = show(1);
        const { history, distance } = new SilkMotion(
            showPlans,
            clock,
            [0],
        ).update(40);
        const at = (count: number) => {
            const out = new Float64Array(3);
            history!.motionAt(0, count, out);
            return Array.from(out);
        };
        // 0.3 m a count at 120 bpm
        expect(at(10)).toEqual([0, 0, expect.closeTo(0.6, 4)]);
        expect(at(1)).toEqual([0, 0, 0]);
        expect(at(40)).toEqual([expect.closeTo(Math.PI / 2, 9), 0, 0]);
        expect(at(24)[0]).toBeGreaterThan(0.3);
        expect(distance[0]).toBeCloseTo(32 * 0.3, 4);
    });

    it("reads what the hands and feet played then, not what they play now", async () => {
        const sk = await skeleton();
        const set = new SilkSet(
            sk,
            [look(1, "Color Guard")],
            "low",
            new THREE.MeshStandardMaterial(),
        );
        const asked: [number, unknown, unknown][] = [];
        const bones: SilkBones = {
            boneInto: (slot, count, bone, out, horn, feet) => {
                asked.push([count, horn, feet]);
                STILL.boneInto(slot, count, bone, out);
            },
        };
        const before = { row: 7 } as ChannelPlay;
        const stood = { row: 3 } as unknown as FeetPlay;
        set.writeMotion(
            {
                seconds: 10,
                distance: [0],
                history: {
                    countAt: (seconds) => seconds * 2,
                    motionAt: (_slot, _count, out) => out.fill(0),
                    hornAt: (_slot, count) =>
                        count < 19.5 ? before : undefined,
                    feetAt: (_slot, count) => (count < 18 ? stood : undefined),
                },
            },
            bones,
            20,
            [0],
            [1],
        );
        expect(asked.some(([c]) => c === 20)).toBe(true);
        // back over two seconds of the show, and none of it ahead of now
        const counts = asked.map(([c]) => c);
        expect(Math.min(...counts)).toBeLessThanOrEqual(16);
        expect(Math.max(...counts)).toBe(20);
        for (const [c, horn, feet] of asked) {
            expect(horn, `${c}`).toBe(c < 19.5 ? before : undefined);
            expect(feet, `${c}`).toBe(c < 18 ? stood : undefined);
        }
        set.dispose();
    });

    it("works out only the silks it draws", async () => {
        const sk = await skeleton();
        const set = new SilkSet(
            sk,
            [0, 1, 2].map((i) => look(i, "Color Guard")),
            "low",
            new THREE.MeshStandardMaterial(),
        );
        const asked = new Set<number>();
        const bones: SilkBones = {
            boneInto: (slot, ...rest) => {
                asked.add(slot);
                STILL.boneInto(slot, ...rest);
            },
        };
        set.writeMotion(
            { seconds: 0, distance: [0, 0, 0] },
            bones,
            0,
            [0, 0, 0],
            [1, 1, 1],
            // the second holds another piece, the third isn't on the field
            [0, 1, 0],
            [1, 1, 0],
        );
        expect([...asked]).toEqual([0]);
        set.dispose();
    });

    describe("a live view's frame after a jump", () => {
        const past = (): SilkHistory => ({ ...history });
        const history: SilkHistory = {
            countAt: (seconds) => seconds * 2,
            motionAt: (slot, count, out) => {
                out[0] = 0.1 * slot;
                out[1] = Math.sin(count);
                out[2] = 0;
            },
        };
        async function band(n = 40, bones: SilkBones = swinging()) {
            const slots = Array.from({ length: n }, (_, i) => i);
            const set = new SilkSet(
                await skeleton(),
                slots.map((i) => look(i, "Color Guard")),
                "high",
                new THREE.MeshStandardMaterial(),
            );
            const ones = slots.map(() => 1);
            const heading = slots.map((i) => 0.1 * i);
            /** Draws the frame at `count`; the silks as the shader gets them. */
            const draw = (count: number, spread: boolean, from = history) => {
                const before = set.nets!.springs.replayed;
                set.writeMotion(
                    {
                        seconds: count / 2,
                        distance: ones,
                        history: from,
                        spread,
                    },
                    bones,
                    count,
                    heading,
                    ones,
                );
                return {
                    data: Array.from(set.nets!.data),
                    left: set.left,
                    steps: set.nets!.springs.replayed - before,
                };
            };
            return { set, draw };
        }

        it("puts off what it has no room for, and paused ends on the exact silks", async () => {
            const live = await band();
            const whole = await band();
            for (const count of [20, 47.3, 12.1]) {
                const exact = whole.draw(count, false);
                expect(exact.left).toBe(0);
                let frame = live.draw(count, true);
                expect(frame.left).toBeGreaterThan(0);
                expect(frame.data).not.toEqual(exact.data);
                expect(frame.data.every(Number.isFinite)).toBe(true);
                for (let k = 0; frame.left > 0; k++) {
                    expect(frame.steps).toBeLessThanOrEqual(SILK_SPREAD.steps);
                    const next = live.draw(count, true);
                    expect(next.left).toBeLessThan(frame.left);
                    expect(k).toBeLessThan(6);
                    frame = next;
                }
                expect(frame.data).toEqual(exact.data);
            }
            live.set.dispose();
            whole.set.dispose();
        });

        it("catches up while the show plays on, and then never puts one off", async () => {
            const live = await band();
            const whole = await band();
            const from = 30;
            let caughtUp = 0;
            for (let f = 0; f < 90; f++) {
                const count = from + f / 30;
                const { left, data } = live.draw(count, true);
                if (left > 0) {
                    expect(caughtUp).toBe(0);
                    continue;
                }
                caughtUp ||= f;
                if (f % 10 === 9)
                    expect(data).toEqual(whole.draw(count, false).data);
            }
            expect(caughtUp).toBeGreaterThan(0);
            expect(caughtUp).toBeLessThan(6);
            live.set.dispose();
            whole.set.dispose();
        });

        it("gets to every silk in turn where the show outruns it", async () => {
            // 5 frames a second: every silk has 16 steps and more in each
            const n = 100;
            const live = await band(n);
            const whole = await band(n);
            const { floats } = live.set.nets!;
            const since = new Array<number>(n).fill(0);
            let longest = 0;
            for (let f = 0; f < 90; f++) {
                const count = 30 + f * 0.4;
                const { data } = live.draw(count, true);
                const exact = whole.draw(count, false).data;
                for (let i = 0; i < n; i++) {
                    const at = i * floats;
                    const same = data
                        .slice(at, at + floats)
                        .every((x, k) => x === exact[at + k]);
                    since[i] = same ? 0 : since[i] + 1;
                    longest = Math.max(longest, since[i]);
                }
            }
            expect(longest).toBeGreaterThan(0);
            // (three a frame at the least, and some more than once)
            expect(longest).toBeLessThan(45);
            live.set.dispose();
            whole.set.dispose();
        });

        it("doesn't move a silk of a paused show that is worked out again", async () => {
            const live = await band();
            const exact = live.draw(20, false);
            const again = past();
            let frame = live.draw(20, true, again);
            expect(frame.left).toBeGreaterThan(0);
            expect(frame.data).toEqual(exact.data);
            while (frame.left > 0) {
                frame = live.draw(20, true, again);
                expect(frame.data).toEqual(exact.data);
            }
            live.set.dispose();
        });

        it("hangs a waiting silk anew only once its pole leans another way, and only so many a frame", async () => {
            /** Poles that lean `lean` radians from upright. */
            let lean = 0;
            const leaning: SilkBones = {
                boneInto: (_slot, _count, _bone, out) => {
                    new THREE.Matrix4().makeRotationZ(lean).toArray(out);
                },
            };
            const n = 120;
            const live = await band(n, leaning);
            live.draw(20, false);
            const hung = vi.spyOn(live.set.nets!.springs, "hung");
            lean = 0.5;
            expect(live.draw(40, true).left).toBeGreaterThan(100);
            expect(hung).not.toHaveBeenCalled();
            lean = 1.5;
            const { left, data } = live.draw(60, true);
            const most = SILK_SPREAD.hanging / SILK_SETTLE;
            expect(left).toBeGreaterThan(most);
            expect(hung).toHaveBeenCalledTimes(most);
            expect(data.every(Number.isFinite)).toBe(true);
            live.set.dispose();
        });

        it("is asked for by a live window alone, which draws again until none waits", () => {
            const asked: boolean[] = [];
            const motion = {
                update: (_count: number, spread?: boolean) => {
                    asked.push(spread ?? false);
                    return { seconds: 0, distance: [], spread };
                },
            };
            const live = silkFrameFor(motion, 4, false);
            silkFrameFor(motion, 4, true);
            expect(asked).toEqual([true, false]);
            expect(silksWait(live, { left: 2 })).toBe(true);
            expect(silksWait(live, { left: 0 })).toBe(false);
            // nothing moves the silks any more: what was left is nobody's
            expect(silkFrameFor(null, 4, false)).toBeNull();
            expect(silksWait(null, { left: 2 })).toBe(false);
            expect(silksWait(live, null)).toBe(false);
        });

        it("is exact at once where nothing asks to spread it, as in a video", async () => {
            const jumped = await band();
            const played = await band();
            for (let c = 20; c < 24; c += 0.25) played.draw(c, true);
            jumped.draw(3, true);
            const frame = jumped.draw(24, false);
            expect(frame.left).toBe(0);
            let last = played.draw(24, true);
            while (last.left > 0) last = played.draw(24, true);
            expect(frame.data).toEqual(last.data);
            jumped.set.dispose();
            played.set.dispose();
        });
    });

    it("draws finite silks on a bone it can't read", async () => {
        const sk = await skeleton();
        const set = new SilkSet(
            sk,
            [look(1, "Color Guard")],
            "low",
            new THREE.MeshStandardMaterial(),
        );
        // squashed flat: a frame with no inverse
        const flat: SilkBones = {
            boneInto: (_slot, _count, _bone, out) => {
                out.fill(0);
                out[15] = 1;
            },
        };
        set.writeMotion({ seconds: 3, distance: [0] }, flat, 6, [0], [1]);
        expect(set.nets!.data.every(Number.isFinite)).toBe(true);
        set.dispose();
    });

    it("draws the silks of 2D figures as symbols, with nothing of the show in them", async () => {
        const sk = await skeleton();
        const set = new SilkSet(
            sk,
            [look(1, "Color Guard")],
            "high",
            new THREE.MeshStandardMaterial(),
            undefined,
            true,
        );
        expect(set.nets).toBeNull();
        const write = (seconds: number, distance: number) => {
            set.writeMotion(
                { seconds, distance: [distance] },
                STILL,
                4,
                [0],
                [1],
            );
            return Array.from(set.figures!.data);
        };
        const first = write(0, 0);
        expect(first.some((x) => x !== 0)).toBe(true);
        expect(write(9, 30)).toEqual(first);
        set.dispose();
    });
});

/** Every bone where the body's bind pose has it, at every count. */
const STILL: SilkBones = {
    boneInto: (_slot, _count, _bone, out) => {
        out.fill(0);
        out[0] = out[5] = out[10] = out[15] = 1;
    },
};

/** Bones that swing with the count, each slot at its own pace: something for the silks to trail. */
function swinging(): SilkBones {
    return {
        boneInto: (slot, count, bone, out) => {
            const a = Math.sin(count * (0.9 + 0.07 * slot) + bone);
            const c = Math.cos(a),
                s = Math.sin(a);
            out.fill(0);
            out[0] = c;
            out[1] = s;
            out[4] = -s;
            out[5] = c;
            out[10] = out[15] = 1;
            out[13] = 0.1 * Math.sin(count * 2);
        },
    };
}
