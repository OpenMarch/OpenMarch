/**
 * Swing flags in the window: a swing flag and a pair of them playing the
 * swing circles through the real bake, both silks read back as they are
 * drawn. Both poles stay out of the performer, no silk goes into the
 * ground, and a count jumped to draws as it does played.
 */
import * as THREE from "three";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
    SilkStage,
    flagLook,
    type StageAssets,
    type StageCue,
    type StageFamily,
    type StageOptions,
} from "./silkStage";
import { stageAssets } from "./silkStageAssets";
import { FRAME, inBody, measure } from "./silkMeasures";

/** Meters a count at 120 bpm: an 8 to 5 step. */
const STEP = 0.57;
const forward = (k: number) => [0, STEP * Math.max(0, k - 6)] as const;

let assets: StageAssets;
const stages: SilkStage[] = [];
beforeAll(async () => {
    assets = await stageAssets();
});
afterEach(() => {
    for (const s of stages.splice(0)) s.dispose();
});
function stageOf(o: Omit<StageOptions, "assets">): SilkStage {
    const s = new SilkStage({ assets, ...o });
    stages.push(s);
    return s;
}

const FIGURES = ["circle", "reverseCircle", "lowSweep", "overTop"] as const;
const FAMILIES: StageFamily[] = ["swingFlag", "doubleSwingFlag"];
const swing = (family: StageFamily, cues: StageCue[], o = {}) =>
    stageOf({
        family,
        look: flagLook(family as "swingFlag" | "doubleSwingFlag"),
        cues,
        ...o,
    });
const figure = (value: string, length: number): StageCue[] => [
    { from: 8, to: 8 + length, value },
];
const silksOf = (family: StageFamily) =>
    family === "doubleSwingFlag" ? [0, 1] : [0];

/** The most a pole goes into the body over the counts, m (below 0: it stays out), its points from the butt to the tip along its sleeve's line. */
function poleIn(stage: SilkStage, i: number, from: number, to: number): number {
    let most = -Infinity;
    const p = new THREE.Vector3();
    for (let c = from; c <= to; c += FRAME) {
        stage.set(c);
        const s = stage.silk(i);
        const [top, bottom] = [s.point(0, 1), s.point(0, 0)];
        // Include both ends of the 52 in pole, with 8 in below the sleeve.
        const reach = 8 / 44;
        for (let j = 0; j <= 14; j++) {
            const v = -reach + (j / 14) * (1 + reach);
            p.copy(bottom).lerp(top, v);
            most = Math.max(most, inBody(p, 1.75));
        }
    }
    return most;
}

/**
 * How silk `i` flies over the counts, at its worst: how far across its pole
 * the middle of its fly edge is, as a share of the fly; how far any corner of
 * that edge is out of its pole's own depth, m; and how squarely it is behind
 * the way its pole goes (1 straight behind, -1 ahead).
 */
function flight(stage: SilkStage, i: number, from: number, to: number) {
    const worst = { open: Infinity, off: 0, trails: Infinity };
    let last: THREE.Vector3 | null = null;
    for (let c = from; c <= to; c += FRAME) {
        stage.set(c);
        const s = stage.silk(i);
        const [top, bottom] = [s.point(0, 1), s.point(0, 0)];
        const up = top.clone().sub(bottom).normalize();
        const middle = top.clone().add(bottom).multiplyScalar(0.5);
        const out = s.point(1, 0.5).sub(middle);
        out.addScaledVector(up, -out.dot(up));
        worst.open = Math.min(worst.open, out.length() / s.fly);
        for (const v of [0, 1])
            worst.off = Math.max(
                worst.off,
                Math.abs(s.point(1, v).z - s.point(0, v).z),
            );
        const goes = last && up.clone().sub(last);
        if (goes) {
            goes.addScaledVector(up, -goes.dot(up)).normalize();
            worst.trails = Math.min(worst.trails, -out.normalize().dot(goes));
        }
        last = up;
    }
    return worst;
}

describe("swing flags playing their circles", () => {
    for (const family of FAMILIES)
        for (const name of FIGURES)
            it(`${family} ${name}: both poles and silks clear of the body and the ground`, () => {
                for (const path of [undefined, forward]) {
                    const stage = swing(family, figure(name, 4), { path });
                    for (const i of silksOf(family)) {
                        const m = measure(stage, 7, 14, { i });
                        expect(m.lowest, `${i} lowest`).toBeGreaterThan(0);
                        expect(m.deepest, `${i} deepest`).toBeLessThan(0.02);
                        expect(
                            poleIn(stage, i, 7, 14),
                            `${i} pole`,
                        ).toBeLessThan(0);
                    }
                }
            });

    // The owner, 2026-12-21: a pair's silks folded up edge on and wound round
    // their poles. Each is open, flat to the audience and behind its pole.
    for (const family of FAMILIES)
        for (const name of ["circle", "reverseCircle"] as const)
            it(`${family} ${name}: every silk flies open, flat to the audience, trailing its pole`, () => {
                for (const path of [undefined, forward]) {
                    const stage = swing(family, figure(name, 4), { path });
                    for (const i of silksOf(family)) {
                        const f = flight(stage, i, 9, 11.5);
                        const where = `${i} ${path ? "marching" : "standing"}`;
                        expect(f.open, `${where} open`).toBeGreaterThan(0.65);
                        // (the pole itself leans to the front, 20 degrees at the bottom)
                        expect(f.off, `${where} off`).toBeLessThan(0.8);
                        expect(f.trails, `${where} trails`).toBeGreaterThan(
                            0.8,
                        );
                    }
                }
            });

    // The owner, 2026-12-22, of the low sweep and the reverse circle:
    // "Momentum looks all wrong". The silk jumped to its other side as the
    // pole turned back, folded in half (18% open).
    for (const family of FAMILIES)
        for (const name of FIGURES)
            it(`${family} ${name}: a silk goes round its pole as one sheet, and hangs soon after the stop`, () => {
                const stage = swing(family, figure(name, 4));
                for (const i of silksOf(family)) {
                    let open = Infinity;
                    let jump = 0;
                    let last: THREE.Vector3 | null = null;
                    const fly = () => {
                        const s = stage.silk(i);
                        return s
                            .point(1, 0.5)
                            .sub(
                                s
                                    .point(0, 0)
                                    .add(s.point(0, 1))
                                    .multiplyScalar(0.5),
                            )
                            .divideScalar(s.fly);
                    };
                    for (let c = 8; c <= 13; c += 1 / 16) {
                        stage.set(c);
                        const out = fly();
                        open = Math.min(open, out.length());
                        out.normalize();
                        if (last) jump = Math.max(jump, last.angleTo(out));
                        last = out;
                    }
                    expect(open, `${i} open`).toBeGreaterThan(0.45);
                    expect(jump * (180 / Math.PI), `${i} jump`).toBeLessThan(
                        50,
                    );
                    // a count and a half after, it is below its pole's middle
                    stage.set(13.5);
                    expect(fly().y, `${i} hangs`).toBeLessThan(-0.1);
                }
            });

    for (const family of FAMILIES)
        for (const turns of [1, 2])
            it(`${family} toss, a ${turns}: both poles and silks clear of the body and the ground`, () => {
                for (const path of [undefined, forward]) {
                    const stage = swing(
                        family,
                        [
                            {
                                from: 8,
                                to: 10,
                                value: "toss",
                                settings: { turns },
                            },
                        ],
                        { path },
                    );
                    for (const i of silksOf(family)) {
                        const m = measure(stage, 6, 13, { i });
                        expect(m.lowest, `${i} lowest`).toBeGreaterThan(0);
                        expect(m.deepest, `${i} deepest`).toBeLessThan(0.02);
                        expect(
                            poleIn(stage, i, 6, 13),
                            `${i} pole`,
                        ).toBeLessThan(0);
                    }
                }
            });

    // Spread in the air, a silk stays one sheet that moves smoothly, through
    // the catch too; and the flag a pair doesn't throw is not stirred by it.
    for (const quality of ["high", "low"] as const)
        for (const [turns, counts] of [
            [1, 2],
            [1, 3],
            [2, 3],
            [2, 4],
        ])
            it(`a tossed silk never jumps, and the held one hangs still: ${turns} over ${counts}, ${quality}`, () => {
                const stage = swing(
                    "doubleSwingFlag",
                    [
                        {
                            from: 8,
                            to: 8 + counts,
                            value: "toss",
                            settings: { turns },
                        },
                    ],
                    { quality },
                );
                const thrown = measure(stage, 7, 10 + counts, { i: 0 });
                expect(thrown.turn, "turn a frame").toBeLessThan(20);
                expect(thrown.step, "step a frame").toBeLessThan(0.5);
                // (as few as a 6 ft flag's tosses may have, `ON_ARM`)
                expect(
                    thrown.arm,
                    "frames an arm is in it",
                ).toBeLessThanOrEqual(5);
                const kept = measure(stage, 7, 8 + counts, { i: 1 });
                expect(kept.step, "held one's step").toBeLessThan(0.1);
            });

    it("a pair's second silk is drawn on the left hand, the first's mirror image at rest", () => {
        const stage = swing("doubleSwingFlag", []);
        stage.set(4);
        const [a, b] = [stage.silk(0), stage.silk(1)];
        const [ta, tb] = [a.point(0, 1), b.point(0, 1)];
        expect(ta.x).toBeLessThan(-0.3);
        expect(tb.x).toBeGreaterThan(0.3);
        expect(tb.x).toBeCloseTo(-ta.x, 1);
        expect(tb.y).toBeCloseTo(ta.y, 1);
    });

    it("draws a count jumped to as it draws it played, both silks", () => {
        const o = {
            family: "doubleSwingFlag" as const,
            look: flagLook("doubleSwingFlag"),
            cues: [
                ...figure("circle", 4),
                { from: 14, to: 18, value: "overTop" },
            ],
            path: forward,
        };
        const points = (s: SilkStage) =>
            [0, 1].flatMap((i) => {
                const silk = s.silk(i);
                return [0, 0.5, 1].flatMap((u) =>
                    [0, 1].flatMap((v) => silk.point(u, v).toArray()),
                );
            });
        const played = stageOf(o);
        const seen = new Map<number, number[]>();
        for (let f = 0; f < 600; f++) {
            const c = f * FRAME;
            played.set(c);
            if (f % 41 === 0) seen.set(c, points(played));
        }
        const jumped = stageOf(o);
        const counts = [...seen.keys()].sort(
            (a, b) => ((a * 7919) % 13) - ((b * 7919) % 13),
        );
        for (const c of counts) {
            jumped.set(c);
            expect(points(jumped), `count ${c}`).toEqual(seen.get(c));
        }
    });
});

// The owner, 2026-12-22: "keep spinning low circle" until we change it.
describe("swing flags that keep on until the next cue", () => {
    for (const family of FAMILIES)
        for (const name of FIGURES)
            it(`${family} ${name}: each time round is the same, with no jump between`, () => {
                const stage = swing(family, [
                    { from: 8, to: 8, value: name, kind: "lasting" },
                    { from: 48, to: 48, value: "down45", kind: "lasting" },
                ]);
                const points = (c: number) => {
                    stage.set(c);
                    return silksOf(family).flatMap((i) =>
                        [0, 0.5, 1].flatMap((u) =>
                            [0, 1].map((v) => stage.silk(i).point(u, v)),
                        ),
                    );
                };
                const most = (a: THREE.Vector3[], b: THREE.Vector3[]) =>
                    Math.max(...a.map((p, k) => p.distanceTo(b[k])));
                // four counts are whole times round of every figure; the
                // breeze alone moves the cloth 4 cm from one to the next
                for (let c = 20; c < 24; c += 0.25)
                    expect(
                        most(points(c), points(c + 12)),
                        `${c}`,
                    ).toBeLessThan(0.06);
                /** The furthest any point moves in a 32nd of a count. */
                const quickest = (from: number, to: number) => {
                    let [far, last] = [0, points(from)];
                    for (let c = from + 1 / 32; c <= to; c += 1 / 32) {
                        const now = points(c);
                        far = Math.max(far, most(now, last));
                        last = now;
                    }
                    return far;
                };
                // its row starts to repeat 8 counts in, on count 16: no point
                // jumps there, against the time round before it
                expect(quickest(16, 24)).toBeLessThan(1.1 * quickest(12, 16));
                // and it hangs once they are back at down 45
                expect(most(points(52), points(53))).toBeLessThan(0.06);
            });
});
