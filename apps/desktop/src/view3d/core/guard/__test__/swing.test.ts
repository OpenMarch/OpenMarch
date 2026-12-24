import { describe, expect, it } from "vitest";
import { cueLibraryValue } from "@openmarch/core";
import { add, mul, sub, unit } from "../../instruments/arm";
import { guardModel } from "../../instruments/guard";
import type { Vec3 } from "../../instruments/mesh";
import {
    GUARD_FAMILIES,
    guardMoveById,
    guardMoveIn,
    holdOf,
    type HoldRef,
} from "../index";
import { naturalCounts, sampleMove, wholeLoopCounts } from "../sample";
import { SHOULDER } from "../pose";
import { SWING_POLE } from "../swing";
import { familyHornEvents } from "../../marchers/equipmentSpans";
import type { HornEvent } from "../../marchers/hornChannel";
import { checkMove } from "./checkMove";
import type { HandKey } from "../move";

/** A hand off the piece. */
type Free = Extract<HandKey, { wrist: Vec3 }>;

const FAMILIES = ["swingFlag", "doubleSwingFlag"] as const;
const FIGURES = [
    "swing.circle",
    "swing.reverseCircle",
    "swing.lowSweep",
    "swing.overTop",
];
const refsOf = (family: (typeof FAMILIES)[number]): HoldRef[] => [
    "up",
    ...(Object.keys(GUARD_FAMILIES[family].positions) as HoldRef[]),
];

/** The checks' body (`checkMove.ts`): a head and a torso box, m. */
const HEAD = { center: [0, 1.62, 0] as Vec3, radius: 0.14 };
const TORSO = { x: 0.17, yMin: 0.95, yMax: 1.5, z: 0.11 };
/** How far a point is outside that body, m: below 0 inside. */
function clearOfBody(p: Vec3): number {
    const head = Math.hypot(...sub(p, HEAD.center)) - HEAD.radius;
    const out = [
        Math.max(0, Math.abs(p[0]) - TORSO.x),
        Math.max(0, TORSO.yMin - p[1], p[1] - TORSO.yMax),
        Math.max(0, Math.abs(p[2]) - TORSO.z),
    ];
    const inside = Math.min(
        TORSO.x - Math.abs(p[0]),
        p[1] - TORSO.yMin,
        TORSO.yMax - p[1],
        TORSO.z - Math.abs(p[2]),
    );
    const torso = inside > 0 ? -inside : Math.hypot(...out);
    return Math.min(head, torso);
}
/** Points along a pole from its fist, butt to tip, every 0.1 m. */
const poleAt = (origin: Vec3, along: Vec3): Vec3[] =>
    Array.from({ length: 15 }, (_, i) =>
        add(
            origin,
            mul(
                unit(along),
                SWING_POLE.butt + ((SWING_POLE.tip - SWING_POLE.butt) * i) / 14,
            ),
        ),
    );

describe("the swing flags' registry", () => {
    it("has the swing pole the model has", () => {
        let [low, high] = [Infinity, -Infinity];
        for (const { positions } of guardModel("swingFlag", "low").pieces)
            for (let i = 2; i < positions.length; i += 3) {
                low = Math.min(low, positions[i]);
                high = Math.max(high, positions[i]);
            }
        // the end caps round the ends off a few millimeters past them
        expect(low).toBeCloseTo(SWING_POLE.butt, 1);
        expect(high).toBeCloseTo(SWING_POLE.tip, 1);
    });

    it("plays the swing values in both families, each its own way, and no flag value", () => {
        for (const id of [...FIGURES, "swing.toss"]) {
            const single = guardMoveIn(id, "swingFlag");
            const pair = guardMoveIn(id, "doubleSwingFlag");
            expect(single?.family).toBe("swingFlag");
            expect(pair?.family).toBe("doubleSwingFlag");
            // the planner, which doesn't know the piece, plans by the single's: the same counts
            expect(guardMoveById(id)).toBe(single);
            expect(pair!.lead).toBe(single!.lead);
            expect(pair!.loop).toBe(single!.loop);
            expect(guardMoveIn(id, "flag")).toBeNull();
        }
        for (const id of Object.keys(GUARD_FAMILIES.flag.moves)) {
            expect(guardMoveIn(id, "swingFlag")).toBeNull();
            expect(guardMoveIn(id, "doubleSwingFlag")).toBeNull();
        }
    });

    it("drops a flag move on a swing flag and plays its own (an old show's flag spin loads and plays down 45)", () => {
        const work = (move: string): HornEvent => ({
            from: 8,
            to: 10,
            state: "up",
            fromState: "up",
            work: { move, release: 8, length: 2, nudge: 0 },
        });
        for (const family of FAMILIES) {
            expect(familyHornEvents([work("flag.dropSpin")], family)).toEqual(
                [],
            );
            expect(
                familyHornEvents([work("swing.circle")], family),
            ).toHaveLength(1);
        }
        expect(familyHornEvents([work("swing.circle")], "flag")).toEqual([]);
    });
});

describe("the swing flags' moves", () => {
    for (const family of FAMILIES)
        for (const id of FIGURES)
            it(`${family} ${id} passes the move checks at 3, 4 and 8 counts between any two positions`, () => {
                const move = guardMoveIn(id, family)!;
                for (const a of refsOf(family))
                    for (const b of refsOf(family))
                        checkMove(move, {
                            from: holdOf(family, a),
                            to: holdOf(family, b),
                            lengths: [3, 4, 8],
                        });
            });

    for (const family of FAMILIES)
        it(`${family} swing.toss passes the move checks out of every position, a 1 and a 2, with every prep`, () => {
            const move = guardMoveIn("swing.toss", family)!;
            const to = holdOf(family, move.ends as HoldRef);
            for (const a of refsOf(family)) {
                const from = holdOf(family, a);
                const natural = naturalCounts(
                    move,
                    { from, to, turns: 2 },
                    0.5,
                );
                checkMove(move, {
                    from,
                    to,
                    turns: [1, 2],
                    // with its whole prep and every shorter one (`shortPreps`)
                    lengths: [...new Set([1, 2, 3, 4, natural])],
                });
            }
        });

    it("keeps both poles of a pair out of the body and off the ground, and apart, through every move between any two positions", () => {
        let samples = 0;
        let nearest = Infinity;
        let lowest = Infinity;
        let apart = Infinity;
        const family = "doubleSwingFlag";
        for (const move of Object.values(GUARD_FAMILIES[family].moves))
            for (const a of refsOf(family))
                for (const b of refsOf(family)) {
                    const from = holdOf(family, a);
                    const to = holdOf(family, (move.ends ?? b) as HoldRef);
                    for (const length of [3, 4, 8]) {
                        const ctx = { from, to, length, turns: 2 };
                        for (let t = -move.lead; t <= length + 1; t += 1 / 60) {
                            const s = sampleMove(move, ctx, t);
                            const h = s.hold;
                            const right = poleAt(
                                h.instrument.origin,
                                h.instrument.bellAxis,
                            );
                            // the left pole rides the left fist: from the wrist along the fingers
                            const left = poleAt(h.left.wrist, h.left.fingers);
                            for (const p of [...right, ...left]) {
                                nearest = Math.min(nearest, clearOfBody(p));
                                lowest = Math.min(lowest, p[1]);
                            }
                            for (const p of right)
                                for (const q of left)
                                    apart = Math.min(
                                        apart,
                                        Math.hypot(...sub(p, q)),
                                    );
                            samples++;
                        }
                    }
                }
        expect(samples).toBeGreaterThan(10000);
        // measured 2026-12-21: the poles 0.065 m apart at the nearest, as
        // the following one passes behind the leading fist overhead
        expect(nearest).toBeGreaterThan(0.05);
        expect(lowest).toBeGreaterThan(0.03);
        expect(apart).toBeGreaterThan(0.055);
    });

    it("throws the toss into the air: neither its turn nor its rise drops as it leaves the hand", () => {
        for (const family of FAMILIES) {
            const move = guardMoveIn("swing.toss", family)!;
            const to = holdOf(family, move.ends as HoldRef);
            for (const a of refsOf(family))
                for (const turns of [1, 2])
                    for (const secondsPerCount of [0.67, 0.5, 0.375, 0.3]) {
                        const ends = { from: holdOf(family, a), to, turns };
                        const length = Math.max(
                            1,
                            Math.round(
                                naturalCounts(move, ends, secondsPerCount),
                            ),
                        );
                        /** The piece's turn, degrees a count, and its middle's rise, m a count, about `t`. */
                        const speedAt = (t: number) => {
                            const [p, q] = [t - 0.01, t + 0.01].map(
                                (x) =>
                                    sampleMove(move, { ...ends, length }, x)
                                        .hold.instrument,
                            );
                            const high = (h: typeof p) =>
                                h.origin[1] + move.air!.balance * h.bellAxis[1];
                            const chord = Math.hypot(
                                ...sub(q.bellAxis, p.bellAxis),
                            );
                            return {
                                turn:
                                    (2 * Math.asin(chord / 2) * 180) /
                                    Math.PI /
                                    0.02,
                                rise: (high(q) - high(p)) / 0.02,
                            };
                        };
                        const [hand, air] = [speedAt(-0.03), speedAt(0.03)];
                        const at = `${family} ${a} a ${turns} in ${length}`;
                        expect(air.turn, at).toBeGreaterThan(0.95 * hand.turn);
                        // the longest hang, a 1 over 3 counts, is a slow float
                        expect(hand.rise - air.rise, at).toBeLessThan(0.45);
                    }
        }
    });

    it("needs at most one count more than its usual length out of any position, and none out of down 45", () => {
        for (const family of FAMILIES)
            for (const id of FIGURES) {
                const move = guardMoveIn(id, family)!;
                const usual = cueLibraryValue(`builtin:${id}`)!.defaultLength!;
                const up = holdOf(family, "up");
                expect(
                    wholeLoopCounts(move, { from: up, to: up }),
                ).toBeLessThanOrEqual(usual);
                for (const a of refsOf(family))
                    for (const b of refsOf(family))
                        expect(
                            wholeLoopCounts(move, {
                                from: holdOf(family, a),
                                to: holdOf(family, b),
                            }),
                            `${id} ${a} ${b}`,
                        ).toBeLessThanOrEqual(usual + 1);
            }
    });

    it("keeps a pair's left flag at rest through the right flag's toss", () => {
        for (const family of ["doubleSwingFlag"] as const) {
            const move = guardMoveIn("swing.toss", family)!;
            const down = holdOf(family, "up");
            for (const turns of [1, 2]) {
                const ctx = { from: down, to: down, length: 1, turns };
                let most = 0;
                for (let frame = -60; frame <= 60; frame++) {
                    const { hold } = sampleMove(move, ctx, frame / 60);
                    most = Math.max(
                        most,
                        Math.hypot(...sub(hold.left.wrist, down.left.wrist)),
                    );
                }
                expect(most, family).toBeLessThan(0.001);
            }
        }
    });

    it("keeps the pole in the plane the audience sees, and folds and opens the arm once round a circle", () => {
        for (const family of FAMILIES)
            for (const id of FIGURES)
                for (const { piece, left } of guardMoveIn(id, family)!.keys) {
                    expect(Math.abs(piece.bellAxis[2])).toBeLessThan(0.35);
                    expect(Math.abs(left.fingers![2])).toBeLessThan(0.35);
                }
        for (const id of ["swing.circle", "swing.reverseCircle"]) {
            const reach = guardMoveIn(id, "swingFlag")!.keys.map((k) =>
                Math.hypot(...sub(k.piece.origin, SHOULDER.right)),
            );
            // an elbow at about 80 degrees, then at about 150
            expect(Math.min(...reach)).toBeLessThan(0.32);
            expect(Math.max(...reach)).toBeGreaterThan(0.44);
        }
    });

    it("keeps a pair's second flag a quarter turn from the first round every turn, out of the V they wait in", () => {
        for (const id of FIGURES.filter((f) => f !== "swing.lowSweep")) {
            const { keys } = guardMoveIn(id, "doubleSwingFlag")!;
            for (const k of keys) {
                const [r, l] = [k.piece.bellAxis, k.left.fingers!];
                // the left is the one behind as the right goes out and up
                expect(r[0] * l[1] - r[1] * l[0], id).toBeGreaterThan(0.85);
                expect(Math.abs(r[0] * l[0] + r[1] * l[1]), id).toBeLessThan(
                    0.05,
                );
            }
            // both start and end where a pair waits: nothing to change into
            const down = holdOf("doubleSwingFlag", "up");
            const start = keys[0];
            const gap = Math.hypot(
                ...sub(start.piece.origin, down.instrument.origin),
            );
            expect(gap, id).toBeLessThan(0.001);
        }
    });

    it("has the flag that leads the way round pass in front of the other", () => {
        const between = (id: string) =>
            guardMoveIn(id, "doubleSwingFlag")!
                .keys.filter(
                    ({ piece, left }) =>
                        piece.bellAxis[0] > 0.6 && left.fingers![0] < -0.6,
                )
                .map((k) => k.piece.origin[2] - (k.left as Free).wrist[2]);
        const circle = between("swing.circle");
        const reverse = between("swing.reverseCircle");
        expect(circle.length).toBeGreaterThan(0);
        for (const z of circle) expect(z).toBeGreaterThan(0.08);
        for (const z of reverse) expect(z).toBeLessThan(-0.08);
        // over the top the right leads over, and the left back
        const over = between("swing.overTop");
        expect(over[0]).toBeGreaterThan(0.08);
        expect(over.at(-1)).toBeLessThan(-0.08);
    });

    /** How fast the right pole turns to the audience, degrees a count, and its angle, every 1/16 count. */
    const speeds = (
        id: string,
        family: (typeof FAMILIES)[number],
        length = 4,
    ) => {
        const move = guardMoveIn(id, family)!;
        const up = holdOf(family, "up");
        const at = (t: number) => {
            const [x, y] = sampleMove(move, { from: up, to: up, length }, t)
                .hold.instrument.bellAxis;
            return (Math.atan2(y, -x) * 180) / Math.PI;
        };
        return Array.from({ length: length * 16 }, (_, i) => {
            const [a, b] = [at(i / 16), at((i + 1) / 16)];
            const turned = ((b - a + 540) % 360) - 180;
            return { t: i / 16, angle: a, speed: Math.abs(turned) * 16 };
        });
    };

    // The owner, 2026-12-22: "Momentum looks all wrong". Every figure turned
    // at one speed, from a dead start to a dead stop.
    it("gathers every figure from rest and slows it to its stop", () => {
        for (const family of FAMILIES)
            for (const id of FIGURES) {
                const s = speeds(id, family);
                const most = Math.max(...s.map((x) => x.speed));
                expect(s[0].speed, id).toBeLessThan(0.15 * most);
                expect(s.at(-1)!.speed, id).toBeLessThan(0.15 * most);
                // and never jumps: 60 degrees a count in a 16th at most
                for (let i = 1; i < s.length; i++)
                    expect(
                        Math.abs(s[i].speed - s[i - 1].speed),
                        `${family} ${id} ${s[i].t}`,
                    ).toBeLessThan(60);
            }
    });

    it("whips a circle through the bottom and floats it over the top, either way round", () => {
        for (const id of ["swing.circle", "swing.reverseCircle"]) {
            // the middle of a long run, clear of its start and stop
            const s = speeds(id, "swingFlag", 8).filter(
                (x) => x.t > 2 && x.t < 6,
            );
            const near = (angle: number) => {
                const v = s.filter((x) => Math.abs(x.angle - angle) < 12);
                return v.reduce((sum, x) => sum + x.speed, 0) / v.length;
            };
            expect(near(-90) / near(90), id).toBeGreaterThan(1.5);
        }
    });

    it("swings a pair's low sweep the same way at once, side by side, still at each end", () => {
        const move = guardMoveIn("swing.lowSweep", "doubleSwingFlag")!;
        const keys = move.run!(2);
        const at = (count: number) => {
            const k = keys.find((x) => x.at === count)!;
            return [k.piece.bellAxis, k.left.fingers!];
        };
        // through the bottom together, both poles near straight down
        for (const count of [1.5, 2.5])
            for (const pole of at(count)) expect(pole[1]).toBeLessThan(-0.9);
        // at the ends both point to the same side: the performer's right, then their left
        for (const pole of at(2)) expect(pole[0]).toBeLessThan(-0.7);
        for (const pole of at(3)) expect(pole[0]).toBeGreaterThan(0.7);
        // and it opens out of the V and closes into it
        const [first, last] = [keys[0], keys.at(-1)!];
        for (let i = 0; i < 3; i++)
            expect(last.piece.origin[i]).toBeCloseTo(first.piece.origin[i], 6);
    });

    it("turns whole figures in the counts the planner takes for them", () => {
        const loops: Record<string, number> = {
            "swing.circle": 2,
            "swing.reverseCircle": 2,
            "swing.lowSweep": 2,
            "swing.overTop": 4,
        };
        for (const id of FIGURES) {
            const move = guardMoveIn(id, "swingFlag")!;
            const up = holdOf("swingFlag", "up");
            expect(wholeLoopCounts(move, { from: up, to: up })).toBe(loops[id]);
        }
    });
});
