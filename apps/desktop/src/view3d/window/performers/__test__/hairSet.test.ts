// @vitest-environment node
// cspell:ignore Raycaster
/**
 * How hair swings (`hair/strands.ts`, `hairSet.ts`), played by the window's
 * own parts over the real clips and guard moves: `hairStage.ts`. That it
 * stays out of the performer is asked of the real body's skin.
 */
import * as THREE from "three";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
    HAIR_STYLES,
    hairShape,
    type HairStyle,
} from "@/view3d/core/marchers/hair";
import { STRAND_NODES, strandPoint } from "@/view3d/core/marchers/hair/strands";
import {
    SKIN_TONES,
    partVisible,
    sectionUniform,
    type BodyType,
} from "@/view3d/core/marchers/looks";
import { HairStage, type HairPerformer } from "./hairStage";
import { backOf } from "../marchers/hairSet";
import { bodyAsset, stageAssets } from "./silkStageAssets";
import type { HairStageAssets } from "./hairStage";

const BODIES: BodyType[] = [
    "feminine-slim",
    "feminine-average",
    "masculine-full",
];
const HANGING = HAIR_STYLES.slice(HAIR_STYLES.indexOf("lowPony"));
/** An 8-to-5 step, m. */
const STEP = 0.5715;

let assets: HairStageAssets;
const stages: HairStage[] = [];
beforeAll(async () => {
    const { clips, manifest } = await stageAssets();
    const bodies = await Promise.all(
        BODIES.map(async (t) => [t, await bodyAsset(t)] as const),
    );
    assets = { bodies: new Map(bodies), clips, manifest };
});
afterEach(() => {
    for (const s of stages.splice(0)) s.dispose();
});

const guard = (
    style: HairStyle,
    o: Omit<HairPerformer, "look"> & {
        body?: BodyType;
        length?: number;
    } = {},
): HairPerformer => ({
    piece: "rifle",
    ...o,
    look: {
        body: {
            bodyType: o.body ?? "feminine-average",
            heightClass: 1,
            skinTone: SKIN_TONES[1],
            hair: { style, color: 0x2e211b, length: o.length ?? 1, volume: 1 },
        },
        uniform: sectionUniform("Color Guard", "up", undefined, "rifle"),
    } as HairPerformer["look"],
});
function stageOf(
    performers: HairPerformer[],
    o: ConstructorParameters<typeof HairStage>[2] = {},
): HairStage {
    const s = new HairStage(assets, performers, o);
    stages.push(s);
    return s;
}
/** Slot `slot`'s strand nodes as last written, on the head at bind: x, y, z a node. */
function nodesOf(s: HairStage, slot: number): number[] {
    const { hair } = s.bodies;
    const { at, strands } = hair.worn(slot)!;
    const out: number[] = [];
    for (let i = 0; i < strands * STRAND_NODES; i++)
        out.push(...hair.nodes.subarray(at + i * 4, at + i * 4 + 3));
    return out;
}
const apart = (a: number[], b: number[]) =>
    Math.max(
        ...Array.from({ length: a.length / 3 }, (_, i) =>
            Math.hypot(
                a[i * 3] - b[i * 3],
                a[i * 3 + 1] - b[i * 3 + 1],
                a[i * 3 + 2] - b[i * 3 + 2],
            ),
        ),
    );

/** Marches off at count 1, turns right at 5, stops at 9. */
const path = (k: number): [number, number] => {
    const on = Math.min(Math.max(k - 1, 0), 4);
    return [Math.min(Math.max(k - 5, 0), 4) * STEP, on * STEP];
};
const heading = (k: number) => (k >= 5 ? Math.PI / 2 : 0);
const toss = [{ from: 3, to: 9, value: "rifle.toss", settings: { turns: 6 } }];

describe("swinging hair", () => {
    it("hangs still on someone standing still", () => {
        const s = stageOf(HANGING.map((h) => guard(h)));
        s.set(4);
        const was = HANGING.map((_, i) => nodesOf(s, i));
        for (const c of [4.3, 7, 12.9]) {
            s.set(c);
            HANGING.forEach((h, i) =>
                // breathing and the stance's own small sway
                expect(apart(nodesOf(s, i), was[i]), h).toBeLessThan(0.006),
            );
        }
    });

    it("swings on the move and settles within three seconds of the stop", () => {
        const s = stageOf(HANGING.map((h) => guard(h, { path, heading })));
        s.set(18);
        const still = HANGING.map((_, i) => nodesOf(s, i));
        const most = HANGING.map(() => 0);
        for (let c = 1; c < 9; c += 0.1) {
            s.set(c);
            HANGING.forEach((_, i) => {
                most[i] = Math.max(most[i], apart(nodesOf(s, i), still[i]));
            });
        }
        HANGING.forEach((h, i) => expect(most[i], h).toBeGreaterThan(0.03));
        for (const c of [15, 16, 17]) {
            s.set(c);
            HANGING.forEach((h, i) =>
                expect(apart(nodesOf(s, i), still[i]), h).toBeLessThan(0.01),
            );
        }
    });

    it("moves smoothly: no jump from one frame to the next", () => {
        const s = stageOf(
            HANGING.map((h) => guard(h, { path, heading, cues: toss })),
        );
        let was: number[][] | null = null;
        for (let c = 1; c < 11; c += 1 / 30) {
            s.set(c);
            const now = HANGING.map((_, i) => nodesOf(s, i));
            if (was)
                HANGING.forEach((h, i) =>
                    // 60 frames a second: the hair's own fastest, 7 m/s
                    expect(apart(now[i], was![i]), `${h} ${c}`).toBeLessThan(
                        0.125,
                    ),
                );
            was = now;
        }
    });

    it("is the same played, scrubbed back or jumped to", () => {
        const cast = () =>
            HANGING.map((h) => guard(h, { path, heading, cues: toss }));
        const played = stageOf(cast());
        const at = new Map<number, number[][]>();
        for (let i = 0; i <= 11 * 30; i++) {
            const c = i / 30;
            played.set(c);
            if (i % 37 === 0)
                at.set(
                    c,
                    HANGING.map((_, k) => nodesOf(played, k)),
                );
        }
        const counts = [...at.keys()];
        const jumped = stageOf(cast());
        // backward, then here and there
        const order = [
            ...counts.slice().reverse(),
            ...counts.map((_, i) => counts[(i * 5) % counts.length]),
        ];
        for (const c of order) {
            jumped.set(c);
            HANGING.forEach((h, k) =>
                expect(
                    apart(nodesOf(jumped, k), at.get(c)![k]),
                    `${h} ${c}`,
                ).toBeLessThan(1e-6),
            );
        }
    });

    it("hangs still far away, in a paused closed stance and on the low tier", () => {
        const cast = () => HANGING.map((h) => guard(h, { path, heading }));
        const s = stageOf(cast());
        s.set(5.6, true);
        const closed = HANGING.map((_, i) => nodesOf(s, i));
        s.set(5.6, false, [0, 20, 80]);
        HANGING.forEach((h, i) =>
            expect(apart(nodesOf(s, i), closed[i]), h).toBe(0),
        );
        // near again, it swings
        s.set(5.6, false, [0, 2, 8]);
        expect(apart(nodesOf(s, 0), closed[0])).toBeGreaterThan(0.01);
        const low = stageOf(cast(), { quality: "low" });
        low.set(5.6);
        const was = nodesOf(low, 0);
        low.set(6.4);
        expect(nodesOf(low, 0)).toEqual(was);
        expect(low.bodies.hair.slots).toEqual([]);
    });

    it("draws every head's hair in one call near and one far", () => {
        const s = stageOf(
            HAIR_STYLES.map((h, i) => guard(h, { path: () => [i, 0] })),
        );
        s.set(1);
        expect(s.bodies.hair.drawCalls).toBe(1);
        expect(s.bodies.hair.meshes.length).toBe(2);
    });
});

/** `type`'s skin over the head, neck and trunk, as triangles posed for slot `slot`. */
class Skin {
    private readonly mesh: THREE.Mesh;
    private readonly ray = new THREE.Raycaster();
    private readonly bones: number[];
    private readonly matrices: Float32Array;
    constructor(
        private readonly stage: HairStage,
        private readonly slot: number,
        type: BodyType,
    ) {
        const body = assets.bodies.get(type)!.mesh;
        const { boneNames } = stage.bodies.composer.bake;
        const g = body.geometry;
        const look = sectionUniform("Color Guard");
        const trunk = (v: number) => {
            let share = 0;
            for (let k = 0; k < 4; k++)
                if (
                    /spine|breast|shoulder/.test(
                        body.skeleton.bones[
                            g.attributes.skinIndex.getComponent(v, k)
                        ].name,
                    )
                )
                    share += g.attributes.skinWeight.getComponent(v, k);
            return share > 0.5;
        };
        const index = g.index
            ? Array.from(g.index.array)
            : Array.from({ length: g.attributes.position.count }, (_, i) => i);
        const kept: number[] = [];
        for (let i = 0; i < index.length; i += 3) {
            const t = index.slice(i, i + 3);
            if (
                t.every(
                    (v) =>
                        partVisible(
                            look,
                            Math.round(g.attributes._part.getX(v)),
                        ) && trunk(v),
                )
            )
                kept.push(...t);
        }
        this.bind = kept.map((v) =>
            new THREE.Vector3().fromBufferAttribute(g.attributes.position, v),
        );
        this.weights = kept.map((v) =>
            [0, 1, 2, 3].map(
                (k) =>
                    [
                        boneNames.indexOf(
                            body.skeleton.bones[
                                g.attributes.skinIndex.getComponent(v, k)
                            ].name,
                        ),
                        g.attributes.skinWeight.getComponent(v, k),
                    ] as [number, number],
            ),
        );
        this.bones = boneNames.map((_, i) => i);
        this.matrices = new Float32Array(boneNames.length * 16);
        const posed = new THREE.BufferGeometry();
        posed.setAttribute(
            "position",
            new THREE.BufferAttribute(new Float32Array(kept.length * 3), 3),
        );
        this.mesh = new THREE.Mesh(
            posed,
            new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
        );
    }
    private readonly bind: THREE.Vector3[];
    private readonly weights: [number, number][][];

    /** Poses it as the stage has the slot. */
    pose(): void {
        const { matrices } = this;
        this.stage.bodies.composer.bonesInto(
            this.slot,
            this.stage.count,
            this.bones,
            matrices,
        );
        const p = this.mesh.geometry.getAttribute("position");
        this.bind.forEach((v, i) => {
            const sum = [0, 0, 0];
            let all = 0;
            for (const [b, w] of this.weights[i]) {
                if (b < 0 || w === 0) continue;
                all += w;
                const m = b * 16;
                for (let r = 0; r < 3; r++)
                    sum[r] +=
                        w *
                        (matrices[m + r] * v.x +
                            matrices[m + 4 + r] * v.y +
                            matrices[m + 8 + r] * v.z +
                            matrices[m + 12 + r]);
            }
            p.setXYZ(i, sum[0] / all, sum[1] / all, sum[2] / all);
        });
        p.needsUpdate = true;
        this.mesh.geometry.computeBoundingSphere();
        this.mesh.geometry.computeBoundingBox();
    }

    /** A point on the head at bind, where the head is now. */
    fromHead([x, y, z]: readonly number[]): THREE.Vector3 {
        const { boneNames } = this.stage.bodies.composer.bake;
        const m = new THREE.Matrix4().fromArray(
            this.matrices,
            boneNames.indexOf("DEF-spine006") * 16,
        );
        return new THREE.Vector3(x, y, z).applyMatrix4(m);
    }

    /** How deep under the skin `p` is, from behind: 0 outside. */
    depth(p: THREE.Vector3): number {
        const from = new THREE.Vector3(p.x, p.y, p.z - 1);
        this.ray.set(from, new THREE.Vector3(0, 0, 1));
        const hits = this.ray
            .intersectObject(this.mesh)
            .map((h) => h.distance)
            .filter((d, i, a) => i === 0 || d - a[i - 1] > 1e-5);
        const before = hits.filter((d) => d < 1);
        // in front of it all is outside too
        return before.length > 0 && hits.length > before.length
            ? 1 - before[before.length - 1]
            : 0;
    }
}

describe("hair and the performer's body", () => {
    it("reads each body's own back, and knows a point under the skin", () => {
        const reach = (b: BodyType) => backOf(assets.bodies.get(b)!).reach[2];
        expect(reach("masculine-full")).toBeGreaterThan(reach("feminine-slim"));
        const s = stageOf([guard("lowPony")]);
        s.set(2);
        const skin = new Skin(s, 0, "feminine-average");
        skin.pose();
        const neck = skin.fromHead([0, 1.5, -0.01]);
        expect(skin.depth(neck)).toBeGreaterThan(0.02);
        const behind = skin.fromHead([0, 1.5, -0.25]);
        expect(skin.depth(behind)).toBe(0);
    });

    const MOVES: Record<string, HairPerformer["cues"]> = {
        "a rifle 6": toss,
        "a triple": [
            { from: 3, to: 6, value: "rifle.toss", settings: { turns: 3 } },
        ],
        "marching and turning": [],
    };
    it.each(
        BODIES.flatMap((b) => Object.keys(MOVES).map((m) => [m, b] as const)),
    )("stays out of the head, neck and back through %s on %s", (move, body) => {
        const walks = move === "marching and turning";
        const s = stageOf(
            HANGING.map((h) =>
                guard(h, {
                    body,
                    length: 1.14,
                    cues: MOVES[move],
                    ...(walks ? { path, heading } : {}),
                }),
            ),
        );
        const skin = HANGING.map((_, i) => new Skin(s, i, body));
        const worst = new Map<string, number>();
        for (let c = 2; c < 11.5; c += 0.35) {
            s.set(c);
            HANGING.forEach((h, i) => {
                skin[i].pose();
                const nodes = nodesOf(s, i);
                const { strands } = hairShape(h, "high");
                strands.forEach((_, k) => {
                    // its middle, from just past the tie
                    for (let t = 0.2; t <= 1; t += 0.1) {
                        const p = strandPoint(
                            nodes,
                            k * STRAND_NODES * 3,
                            0,
                            0,
                            t,
                        );
                        const d = skin[i].depth(skin[i].fromHead(p));
                        worst.set(h, Math.max(worst.get(h) ?? 0, d));
                    }
                });
            });
        }
        for (const [h, d] of worst) expect(d, h).toBeLessThan(0.004);
    });
});
