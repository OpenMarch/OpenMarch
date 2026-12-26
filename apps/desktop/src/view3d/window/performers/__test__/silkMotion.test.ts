// @vitest-environment node
/**
 * How the silks move (`silkSprings.ts`, `silkNets.ts`), played by the window's
 * own parts over the real clips: `silkStage.ts`. What is asked of them is
 * asked of the drawn surface, frame by frame at 60 a second.
 */
import * as THREE from "three";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { buildCountClock } from "@/view3d/core/marchers/countClock";
import { SILK_BODY, SILK_GRID } from "@/view3d/core/instruments/silkSheet";
import {
    SilkStage,
    flagLook,
    poleAt,
    turningPole,
    type StageAssets,
    type StageCue,
    type StageOptions,
} from "./silkStage";
import { stageAssets } from "./silkStageAssets";
import { FRAME, flyWay, gridOf, measure, settle } from "./silkMeasures";

const DEG = 180 / Math.PI;
/** Meters a count at 120 bpm: an 8 to 5 step. */
const STEP = 0.57;
const forward = (k: number) => [0, STEP * k] as const;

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

/**
 * From the carry up in front and back down, over two counts each. (Over one, the blend between
 * two holds turns the pole about its own length by up to 17 degrees a frame, and its silk with it.)
 */
const UP_AND_DOWN: StageCue[] = [
    { from: 6, to: 8, hold: "up" },
    { from: 11, to: 13, hold: "carry" },
];
/** Off the performer's right shoulder, in front of them: a pole turned there touches nothing. */
const HAND = [-0.45, 1.75, 0.55] as const;
/** Two turns over counts 8 to 12, a count to get going and a dead stop, as a spin has. */
const SPIN = turningPole([...HAND], (c) => {
    const t = Math.min(Math.max(c - 8, 0), 4);
    return ((4 * Math.PI) / 3.5) * (t < 1 ? (t * t) / 2 : t - 0.5);
});

const points = (stage: SilkStage, i = 0) =>
    gridOf(stage.silk(i), 4).flatMap((strip) =>
        strip.flatMap((p) => p.toArray()),
    );

describe("a silk", () => {
    it("is the same at a count however it got there", () => {
        // 120, a push to 150 in the middle of the move, then 90
        const bpm = (k: number) => (k < 10 ? 120 : k < 13 ? 150 : 90);
        let t = 0;
        const clock = buildCountClock(
            Array.from({ length: 24 }, (_, k) => {
                const beat = { timestamp: t, duration: 60 / bpm(k) };
                t += beat.duration;
                return beat;
            }),
        );
        for (const [quality, moved] of [
            ["high", { cues: UP_AND_DOWN }],
            ["low", { cues: UP_AND_DOWN }],
            ["high", { pole: SPIN }],
            // (a percussionist handed a flag)
            ["high", { cues: UP_AND_DOWN, steady: true }],
        ] as const) {
            const o = {
                quality,
                clock,
                ...moved,
                path: (k: number) => [0, k < 11 ? 0 : STEP * (k - 11)] as const,
            };
            const played = stageOf(o);
            const seen = new Map<number, number[]>();
            for (let f = 0; f < 480; f++) {
                const c = f * FRAME;
                played.set(c);
                if (f % 37 === 0) seen.set(c, points(played));
            }
            const jumped = stageOf(o);
            const counts = [...seen.keys()].sort(
                (a, b) => ((a * 7919) % 13) - ((b * 7919) % 13),
            );
            for (const c of counts) {
                jumped.set(c);
                expect(points(jumped), `count ${c}`).toEqual(seen.get(c));
            }
        }
    });

    it("goes back over what it has replayed, to the same silk for less", () => {
        const played = stageOf({ cues: UP_AND_DOWN, path: forward });
        const springs = played.bodies.silkSet!.nets!.springs;
        const counts = Array.from({ length: 90 }, (_, f) => 8 + f * FRAME);
        const on = counts.map((c) => {
            played.set(c);
            return points(played);
        });
        const before = springs.replayed;
        const back = [...counts].reverse().map((c) => {
            played.set(c);
            return points(played);
        });
        expect(back.reverse()).toEqual(on);
        // from its start each frame would take 120 steps at the least
        expect((springs.replayed - before) / counts.length).toBeLessThan(20);
        // and a change of its past forgets it all
        const stage = stageOf({ cues: UP_AND_DOWN, path: forward });
        stage.set(9);
        const nets = stage.bodies.silkSet!.nets!;
        const was = nets.springs.replayed;
        nets.begin(null);
        stage.set(9);
        expect(nets.springs.replayed - was).toBeGreaterThan(100);
    });

    it("swings past a stop, comes back and settles", () => {
        const stage = stageOf({ pole: SPIN });
        const { settled } = settle(stage, 12);
        expect(settled).toBeGreaterThan(0.3);
        expect(settled).toBeLessThan(1.2);
        // how far above where it comes to rest the stop throws it
        const rise: number[] = [];
        for (let c = 12; c <= 18; c += FRAME) {
            stage.set(c);
            rise.push(Math.asin(flyWay(stage.silk()).y) * DEG);
        }
        expect(Math.max(...rise) - rise.at(-1)!).toBeGreaterThan(20);
    });

    it("goes around a pole that turns over, and stays open", () => {
        const m = measure(stageOf({ pole: SPIN }), 7.5, 14);
        expect(m.flips).toBe(0);
        expect(m.area).toBeGreaterThan(0.45);
        expect(m.longest).toBeLessThan(1.12);
        expect(m.lowest).toBeGreaterThan(0.02);
    });

    it("moves without a jump between two holds, clear of its performer", () => {
        const paths = [
            undefined,
            forward,
            (k: number) => [STEP * k, 0] as const,
            (k: number) => [-STEP * k, 0] as const,
            (k: number) => [0, -STEP * k] as const,
        ];
        for (const quality of ["high", "low"] as const)
            for (const [n, path] of paths.entries()) {
                const stage = stageOf({ cues: UP_AND_DOWN, path, quality });
                const m = measure(stage, 5, 16);
                const where = `${quality}, path ${n}`;
                expect(m.turn, `${where} at ${m.turnAt}`).toBeLessThan(15);
                expect(m.inside, `${where}: in the body`).toBe(0);
                expect(m.arm, `${where}: an arm at ${m.armAt}`).toBe(0);
                expect(m.flips, where).toBe(0);
                expect(m.through, `${where}: its pole through it`).toBe(0);
                expect(m.twist, where).toBeLessThan(45);
                expect(m.longest, where).toBeLessThan(1.12);
                expect(m.lowest, where).toBeGreaterThan(0.02);
            }
    });

    it("trails a pole that travels, flatter the faster it goes, and floats off one that falls", () => {
        const pole = (at: (seconds: number) => [number, number, number]) => ({
            counts: 24,
            at: (c: number) => poleAt(at((c - 12) / 2), [0, 1, 0], [-1, 0, 0]),
        });
        /** The way the fly lies from its sleeve, `after` seconds from count 12. */
        const way = (
            at: (seconds: number) => [number, number, number],
            after = 0,
        ) => {
            const stage = stageOf({ pole: pole(at) });
            stage.set(12 + after * 2);
            return flyWay(stage.silk());
        };
        let before = way(() => [0, 2.6, 1.5]).y;
        for (const speed of [0.5, 1, 2, 4]) {
            const right = way((t) => [t * speed, 2.6, 1.5]);
            expect(right.y, `${speed} m/s`).toBeGreaterThan(before);
            before = right.y;
            // toward where the pole has been, whichever way it goes
            const left = way((t) => [-t * speed, 2.6, 1.5]);
            expect(right.x, `${speed} m/s`).toBeLessThan(left.x - 0.15);
        }
        const falls = (t: number): [number, number, number] => [
            0,
            9 - 4.905 * Math.max(t, 0) ** 2,
            1.5,
        ];
        expect(way(falls, 0.4).y).toBeGreaterThan(way(falls).y + 0.4);
    });

    it("falls down its pole in a still carry, its top corner pinned and its print still there to see", () => {
        for (const quality of ["high", "low"] as const) {
            const stage = stageOf({ quality });
            stage.set(16);
            const s = stage.silk();
            const below = (v: number) =>
                -Math.asin(s.point(1, v).sub(s.point(0, v)).normalize().y) *
                DEG;
            for (const v of [0.5, 1]) {
                expect(below(v), quality).toBeGreaterThan(45);
                expect(below(v), quality).toBeLessThan(70);
            }
            expect(measure(stage, 16, 16).front, quality).toBeGreaterThan(0.45);
            // at rest: it doesn't creep
            expect(measure(stage, 14, 18).turn, quality).toBeLessThan(0.5);
        }
    });

    it("doesn't move for a pause", () => {
        for (const path of [undefined, forward]) {
            const stage = stageOf({ cues: UP_AND_DOWN, path });
            for (const c of [6.8, 8.9, 11.6, 13.2]) {
                stage.set(c);
                const playing = flyWay(stage.silk());
                stage.set(c, true);
                const paused = flyWay(stage.silk());
                expect(playing.angleTo(paused) * DEG).toBeLessThan(3);
            }
        }
    });

    it("starts a show at rest, however it starts", () => {
        const stage = stageOf({ path: forward });
        for (let c = 0; c < 1; c += FRAME) {
            stage.set(c);
            for (const x of points(stage)) expect(x).toBeTypeOf("number");
            expect(points(stage).every(Number.isFinite)).toBe(true);
        }
        expect(measure(stage, 0, 3).turn).toBeLessThan(4);
    });

    it("takes a flag just picked up as held all along", () => {
        const carry = stageOf({});
        const up = stageOf({ start: "up" }).events[0];
        const held = { ...carry.events[0], family: "flag", held: 0 } as const;
        const picked = stageOf({
            events: [
                { ...up, family: "flag", held: 1, from: 0, to: 0 },
                { ...held, from: 8, to: 8 },
            ],
        });
        for (const c of [8.05, 8.5, 9]) {
            carry.set(c);
            picked.set(c);
            const was = points(carry);
            points(picked).forEach((x, i) => expect(x).toBeCloseTo(was[i], 5));
        }
    });
});

/** A pole going from one place to another and back, `n` counts each way. */
function between(n: number, a: number[][], b: number[][]) {
    const way = (t: number) => THREE.MathUtils.smoothstep(t, 0, n);
    return {
        counts: 20,
        at: (c: number) => {
            const t = way(c - 8) - way(c - 9 - n);
            const [top, up, fly] = a.map((v, i) =>
                v.map((x, k) => x + t * (b[i][k] - x)),
            );
            return poleAt(top, up, fly);
        },
    };
}

describe("a silk against its performer", () => {
    const forced = (
        n: number,
    ): Record<string, Omit<StageOptions, "assets">> => ({
        "behind the back": {
            pole: between(
                n,
                [
                    [-0.75, 1.35, -0.95],
                    [-1, 0.1, 0],
                    [-0.3, -1, -0.2],
                ],
                [
                    [-0.75, 1.35, -0.26],
                    [-1, 0.1, 0],
                    [-0.3, -1, 0.1],
                ],
            ),
        },
        "tight across the chest": {
            pole: between(
                n,
                [
                    [-0.7, 1.75, 0.3],
                    [0, 1, 0],
                    [-1, 0, 0],
                ],
                [
                    [0.45, 1.75, 0.3],
                    [0.25, 1, 0],
                    [-1, 0, 0],
                ],
            ),
        },
        // overhead and level, let down behind their neck
        "down behind the shoulders": {
            pole: between(
                n,
                [
                    [-0.8, 2.3, -0.1],
                    [-1, 0, 0],
                    [0, -0.2, 1],
                ],
                [
                    [-0.8, 1.62, -0.2],
                    [-1, 0, 0],
                    [0, -0.2, 1],
                ],
            ),
        },
        // level and in front, let down over their left arm and shoulder
        "down over an arm": {
            pole: between(
                n,
                [
                    [0.2, 2.5, 0.45],
                    [-1, 0, 0],
                    [0, -1, -0.4],
                ],
                [
                    [0.2, 1.9, -0.15],
                    [-1, 0, 0],
                    [0, -1, 0.2],
                ],
            ),
        },
        "a turn toward the cloth": {
            heading: (k) => 2 * Math.PI * Math.min(Math.max((k - 8) / n, 0), 1),
        },
        "a turn away from it": {
            heading: (k) =>
                -2 * Math.PI * Math.min(Math.max((k - 8) / n, 0), 1),
        },
        "marching into it": {
            pole: {
                counts: 20,
                at: () => poleAt([0, 1.75, 0.42], [0, 1, 0], [-0.2, 0, -1]),
            },
            path: (k) => [0, (STEP / n) * Math.max(k - 8, 0)],
        },
    });

    it.each([4, 2, 1])(
        "goes around them, and comes away, over %i counts",
        (n) => {
            for (const [name, o] of Object.entries(forced(n))) {
                const m = measure(stageOf(o), 7.5, 17);
                expect(m.inside, `${name}: in the body`).toBe(0);
                expect(m.arm, `${name}: an arm through it`).toBe(0);
                // no jump from one side of them to the other
                expect(
                    m.step,
                    `${name}: a corner's way in a frame`,
                ).toBeLessThan(0.25);
                expect(m.turn, `${name}: turn`).toBeLessThan(15);
                // neither cut short nor drawn out
                expect(m.longest, `${name}: length`).toBeLessThan(1.12);
                // (a still silk falls down its pole, as narrow as it is steep)
                expect(m.area, `${name}: cloth open`).toBeGreaterThan(
                    name === "marching into it" ? 0.5 : 0.6,
                );
            }
        },
    );

    /** How far ahead of its pole the fly is, m, over the counts `from` to `to`: the most. */
    const ahead = (stage: SilkStage, from: number, to: number) => {
        let most = -Infinity;
        for (let c = from; c < to; c += 4 * FRAME) {
            stage.set(c);
            const s = stage.silk();
            most = Math.max(most, s.point(1, 0.5).z - s.point(0, 0.5).z);
        }
        return most;
    };
    /** Stepping off at count 8 and halting at 14, at `pace` m/s at 120. */
    const stepOff = (pace: number) => (k: number) =>
        [0, (pace / 2) * (Math.min(Math.max(k, 8), 14) - 8)] as const;

    it.each([0.3, 0.57, 1.143])(
        "is laid back against them by the air as they march into it at %d m/s, all on one side",
        (pace) => {
            const { pole } = forced(1)["marching into it"];
            const stage = stageOf({ pole, path: stepOff(pace) });
            const rest = ahead(stage, 5, 6);
            const marching = ahead(stage, 10, 13);
            expect(rest).toBeGreaterThan(0.5);
            expect(marching).toBeLessThan(pace > 0.5 ? -0.1 : 0.15);
            // and the swing back as they halt ends where it hung
            expect(ahead(stage, 17, 18)).toBeCloseTo(rest, 1);
            const m = measure(stage, 6, 18);
            expect(m.inside).toBe(0);
            expect(m.arm).toBe(0);
            expect(m.turn).toBeLessThan(8);
            for (let c = 6; c < 18; c += 4 * FRAME) {
                stage.set(c);
                const s = stage.silk();
                expect(s.point(1, 0.5).x - s.point(0, 0.5).x).toBeLessThan(
                    -0.1,
                );
            }
        },
    );
});

describe("a silk over the ground", () => {
    /** Turned from upright to level at waist height, as a flat is. */
    const level = turningPole(
        [-0.5, 1.15, 0.45],
        (c) => (Math.PI / 2) * THREE.MathUtils.smoothstep(c, 7, 8),
    );

    it.each(["high", "low"] as const)(
        "draws no vertex below it at %s quality, so no triangle either",
        (quality) => {
            const { fly, header } = SILK_GRID[quality];
            const cases: Omit<StageOptions, "assets">[] = [
                { pole: level },
                { pole: level, look: flagLook("swingFlag") },
                { look: flagLook("swingFlag"), family: "swingFlag" },
                {
                    look: flagLook("doubleSwingFlag"),
                    family: "doubleSwingFlag",
                },
            ];
            for (const [n, o] of cases.entries())
                for (const path of [undefined, forward]) {
                    const stage = stageOf({ ...o, quality, path });
                    let lowest = Infinity;
                    for (let c = 7; c < 12; c += 4 * FRAME) {
                        stage.set(c);
                        const s = stage.silk();
                        for (let i = 0; i <= fly; i++)
                            for (let j = 0; j <= header; j++)
                                lowest = Math.min(
                                    lowest,
                                    s.point(i / fly, j / header).y,
                                );
                    }
                    // not stopped there by the shader: it lies above it
                    expect(lowest, `case ${n}`).toBeGreaterThan(0.02);
                }
        },
        60000,
    );

    it("lies out along it at its whole length where it is longer than the drop", () => {
        const stage = stageOf({ pole: level });
        stage.set(20);
        const s = stage.silk();
        expect(s.point(0, 0.5).y).toBeLessThan(s.fly);
        let long = 0;
        let lying = 0;
        for (let i = 1; i <= 24; i++) {
            const a = s.point((i - 1) / 24, 0.5);
            const b = s.point(i / 24, 0.5);
            long += a.distanceTo(b);
            if (b.y < 0.1) lying += a.distanceTo(b);
        }
        expect(long / s.fly).toBeGreaterThan(0.95);
        expect(long / s.fly).toBeLessThan(1.05);
        expect(lying).toBeGreaterThan(0.1);
    });
});

describe("a silk through a direction change", () => {
    /** Forward 12 counts, then off to the side and forward at 5 to 5: a change no clip ships for. */
    const bend = (k: number) =>
        [
            0.7 * Math.max(0, k - 12),
            STEP * Math.min(k, 12) + 0.58 * Math.max(0, k - 12),
        ] as const;
    const cues: StageCue[] = [
        { from: 4, to: 6, hold: "up" },
        { from: 14, to: 16, hold: "carry" },
    ];
    const live = { cues, path: bend, live: true };
    const site = (s: SilkStage) => s.index.refs[0];

    it("is the same from the bones a bake keeps as from all of them", () => {
        const kept = stageOf({ ...live, path: forward });
        const all = stageOf({ cues, path: forward });
        for (let c = 3; c < 20; c += 0.37) {
            kept.set(c);
            all.set(c);
            expect(points(kept), `count ${c}`).toEqual(points(all));
        }
    });

    it("is the same at a count played or jumped to, the change built", () => {
        const played = stageOf(live);
        const ref = site(played);
        expect(ref).toBeDefined();
        played.set(0);
        played.build(ref.row);
        const seen = new Map<number, number[]>();
        for (let f = 0; f < 720; f++) {
            played.set(f * FRAME);
            if (f % 31 === 0) seen.set(f * FRAME, points(played));
        }
        const jumped = stageOf(live);
        jumped.build(ref.row);
        for (const c of [...seen.keys()].reverse()) {
            jumped.set(c);
            expect(points(jumped), `count ${c}`).toEqual(seen.get(c));
        }
    });

    it("becomes the built change's once it is built or let go, paused either way", () => {
        for (const closed of [true, false]) {
            const s = stageOf(live);
            const swap = stageOf(live);
            const built = stageOf(live);
            const { row, to } = site(s);
            built.build(row);
            const at = [to + 0.4, to + 2, to - 1.5];
            const differ: boolean[] = [];
            for (const c of at) {
                for (const x of [s, swap, built]) x.set(c, closed, true);
                expect(points(s)).toEqual(points(swap));
                // (what it has replayed around here is kept)
                s.set(c + 1.5, closed, true);
                s.build(row);
                s.set(c, closed, true);
                expect(points(s), `built, count ${c}`).toEqual(points(built));
                differ.push(
                    points(built).some((v, i) => v !== points(swap)[i]),
                );
                // let go from far away, and back
                s.set(0, closed, true);
                expect(s.drop(row)).toBe(true);
                s.set(c, closed, true);
                expect(points(s), `let go, count ${c}`).toEqual(points(swap));
            }
            // (the change does show in the silk, after it)
            expect(differ[0] && differ[1]).toBe(true);
        }
    });

    it("keeps what was played until it has forgotten it, the change built late or let go", () => {
        const late = stageOf(live);
        const swap = stageOf(live);
        const { row, from, until, to } = site(late);
        expect(until).toBeGreaterThan(to + 5);
        // it comes in as they are in it: their silk goes on from the swap, and past it
        for (let f = 0; from - 3 + f * FRAME < until + 2; f++) {
            const c = from - 3 + f * FRAME;
            late.set(c);
            swap.set(c);
            expect(points(late), `count ${c}`).toEqual(points(swap));
            if (late.motion.switches(0).length === 0 && c + 1 > from)
                if (!late.bodies.bake.rows[row]) late.build(row);
        }
        expect(late.motion.switches(0)).toEqual([from]);
        // the scheduler can't take it for another while it shows
        const on = stageOf(live);
        on.build(row);
        for (let c = from - 2; c + 1 < until; c += 0.1) {
            on.set(c);
            if (c + 1 > from) expect(on.drop(row), `count ${c}`).toBe(false);
        }
    });
});
