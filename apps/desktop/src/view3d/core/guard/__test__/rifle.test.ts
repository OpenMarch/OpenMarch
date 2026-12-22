// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    FOREARM,
    SHOULDER_L,
    SHOULDER_R,
    UPPER_ARM,
    add,
    mul,
    sub,
    unit,
} from "../../instruments/arm";
import type { Hold } from "../../instruments/holds";
import type { Vec3 } from "../../instruments/mesh";
import { peakOf } from "../arc";
import { TRACK_MAX } from "../eyes";
import { angleBetween, frameOf, toFrame } from "../frame";
import { GUARD_FAMILIES, guardMoveOf, holdOf } from "../index";
import type { GuardMove } from "../move";
import { faceOf, palmOf } from "../pose";
import { sectionOf } from "../section";
import {
    HANDS_EARLY,
    moveSpan,
    naturalCounts,
    nudgeOf,
    sampleChange,
    sampleMove,
    wholeLoopCounts,
    type MoveContext,
} from "../sample";
import { checkChange, checkMove, shortPreps } from "./checkMove";

const RIGHT_FLAT = holdOf("rifle", "rifle.rightFlat");
const LEFT_FLAT = holdOf("rifle", "rifle.leftFlat");
const VERTICAL = holdOf("rifle", "rifle.vertical");
const RIGHT_SHOULDER = holdOf("rifle", "rifle.rightShoulder");
const OVERHEAD_FLAT = holdOf("rifle", "rifle.overheadFlat");
const POSITIONS = [
    RIGHT_FLAT,
    LEFT_FLAT,
    VERTICAL,
    RIGHT_SHOULDER,
    OVERHEAD_FLAT,
];
const TOSS = guardMoveOf("builtin:rifle.toss")!;
const AIR = TOSS.air!;

/** A toss of `turns` cued for `length` counts out of right flat, at 120 bpm unless told. */
const ctx = (
    length: number,
    turns = 1,
    secondsPerCount = 0.5,
): MoveContext => ({
    length,
    turns,
    nudge: nudgeOf(
        TOSS,
        { from: RIGHT_FLAT, to: RIGHT_FLAT, turns },
        length * secondsPerCount,
    ),
    from: RIGHT_FLAT,
    to: RIGHT_FLAT,
});
const at = (t: number, length = 1, turns = 1): Hold =>
    sampleMove(TOSS, ctx(length, turns), t).hold;
/** How far above level the rifle's muzzle is, degrees (below: negative). */
const tiltAt = (h: Hold): number =>
    (Math.asin(h.instrument.bellAxis[1]) * 180) / Math.PI;
/** A point `on` meters up the rifle from the wrist of the stock. */
const pointOn = (h: Hold, on: number): Vec3 =>
    add(h.instrument.origin, mul(h.instrument.bellAxis, on));
/** Whole turns of the rifle in the plane across the body from count 0 to `until`, clockwise as the performer sees it. */
function turnsSeen(c: MoveContext, until: number): number {
    let total = 0;
    let last: Vec3 | null = null;
    const n = 2400;
    for (let i = 0; i <= n; i++) {
        const z = sampleMove(TOSS, c, (until * i) / n).hold.instrument.bellAxis;
        if (last)
            total += Math.atan2(
                last[0] * z[1] - last[1] * z[0],
                last[0] * z[0] + last[1] * z[1],
            );
        last = z;
    }
    return total / (2 * Math.PI);
}
const FT = 0.3048;
/** How high the balance point gets in the air, meters above the floor. */
function peakHeight(c: MoveContext): number {
    let peak = -Infinity;
    for (let i = 0; i <= 600; i++)
        peak = Math.max(
            peak,
            pointOn(
                sampleMove(TOSS, c, (c.length * i) / 600).hold,
                AIR.balance,
            )[1],
        );
    return peak;
}
/** The counts a toss of `turns` out of right flat takes at `secondsPerCount`. */
const natural = (turns: number, secondsPerCount: number) =>
    naturalCounts(
        TOSS,
        { from: RIGHT_FLAT, to: RIGHT_FLAT, turns },
        secondsPerCount,
    );

describe("the rifle toss", () => {
    it("is thrown by its number in the toaster plane about the bolt, and ends in right flat", () => {
        expect(TOSS).toMatchObject({
            id: "rifle.toss",
            family: "rifle",
            kind: "toss",
            ends: "rifle.rightFlat",
        });
        // half a count into the dip and a count from the dip to the release
        expect(TOSS.lead).toBe(1.5);
        expect(TOSS.dip).toBe(45);
        expect(AIR).toMatchObject({ plane: "toaster", turns: "setting" });
        // the bolt plate runs from 0.045 to 0.205 m up the rifle (guard.ts)
        expect(AIR.balance).toBeGreaterThan(0.045);
        expect(AIR.balance).toBeLessThan(0.205);
    });

    it("passes the move checks out of right flat, at every number's natural length and a count either side", () => {
        for (const turns of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
            for (const spc of [60 / 90, 0.5, 60 / 180]) {
                const counts = natural(turns, spc);
                checkMove(TOSS, {
                    from: RIGHT_FLAT,
                    to: RIGHT_FLAT,
                    turns: [turns],
                    lengths: [Math.max(1, counts - 1), counts, counts + 1],
                });
            }
    });

    it("passes the move checks out of every rifle position", () => {
        for (const from of POSITIONS) checkMove(TOSS, { from, to: RIGHT_FLAT });
    });

    it("a 4 cued for 3 counts takes three counts and turns four times", () => {
        const c = ctx(3, 4);
        expect(sampleMove(TOSS, c, 0).inAir).toBe(false);
        expect(sampleMove(TOSS, c, 0.001).inAir).toBe(true);
        expect(sampleMove(TOSS, c, 2.999).inAir).toBe(true);
        expect(sampleMove(TOSS, c, 3).inAir).toBe(false);
        expect(turnsSeen(c, 3)).toBeCloseTo(4 - 30 / 360, 2);
        expect(sampleMove(TOSS, c, 1.5).turnRate).toBeCloseTo(-4 / 3, 9);
    });

    it("a 1 is caught one count after its release", () => {
        const c = ctx(1, 1);
        expect(sampleMove(TOSS, c, 0.999).inAir).toBe(true);
        expect(sampleMove(TOSS, c, 1).inAir).toBe(false);
        expect(sampleMove(TOSS, c, 1).hold).toEqual(RIGHT_FLAT);
    });

    it("is caught exactly in right flat, and the row ends there", () => {
        for (const [length, turns] of [
            [1, 1],
            [3, 4],
            [4, 6],
        ]) {
            const c = { ...ctx(length, turns), from: VERTICAL };
            const s = sampleMove(TOSS, c, length);
            expect(s.hold).toEqual(holdOf("rifle", "rifle.rightFlat"));
            expect(s.on).toEqual({ right: true, left: true });
            expect(sampleMove(TOSS, c, length + 0.5).hold).toEqual(RIGHT_FLAT);
            expect(moveSpan(TOSS, length)).toEqual({
                lead: TOSS.lead,
                total: TOSS.lead + length,
            });
            // the rifle comes down into the hands: no step at the catch beyond its fall
            const before = sampleMove(TOSS, c, length - 1e-6).hold;
            for (let i = 0; i < 3; i++) {
                expect(before.instrument.origin[i]).toBeCloseTo(
                    RIGHT_FLAT.instrument.origin[i],
                    4,
                );
                expect(before.instrument.bellAxis[i]).toBeCloseTo(
                    RIGHT_FLAT.instrument.bellAxis[i],
                    4,
                );
            }
        }
    });

    it("has the hands at the catch grips a quarter count before the catch, and still until it", () => {
        expect(HANDS_EARLY).toBe(0.25);
        // the shortest air the checks play, and longer ones
        for (const [length, turns] of [
            [1, 1],
            [1, 6],
            [2, 2],
            [4, 6],
        ])
            for (let i = 0; i <= 15; i++) {
                const t =
                    length - 0.25 + (0.25 * i) / 15 - (i === 15 ? 1e-9 : 0);
                const s = sampleMove(TOSS, ctx(length, turns), t);
                expect(s.inAir).toBe(true);
                for (const side of ["right", "left"] as const) {
                    for (let k = 0; k < 3; k++) {
                        expect(s.hold[side].wrist[k]).toBeCloseTo(
                            RIGHT_FLAT[side].wrist[k],
                            6,
                        );
                        expect(s.hold[side].elbow[k]).toBeCloseTo(
                            RIGHT_FLAT[side].elbow[k],
                            6,
                        );
                        expect(s.hold[side].fingers[k]).toBeCloseTo(
                            RIGHT_FLAT[side].fingers[k],
                            6,
                        );
                    }
                    expect(s.hold[side].handTurn).toBeCloseTo(
                        RIGHT_FLAT[side].handTurn!,
                        6,
                    );
                }
            }
    });

    it("every number peaks within 5% of its height in the table at its natural length, at 90, 120 and 180 bpm (owner, 2026-12-12)", () => {
        for (let turns = 1; turns <= 10; turns++)
            for (const bpm of [90, 120, 180]) {
                const spc = 60 / bpm;
                const peak = peakHeight(ctx(natural(turns, spc), turns, spc));
                expect(
                    Math.abs(peak - peakOf(turns)) / peakOf(turns),
                    `a ${turns} at ${bpm} bpm peaks at ${(peak / FT).toFixed(1)} ft`,
                ).toBeLessThan(0.05);
            }
    });

    it("takes its natural length from its height: a 1, a 4, a 6 and a 10 at 100, 120 and 180 bpm", () => {
        const at = (turns: number) =>
            [100, 120, 180].map((bpm) => natural(turns, 60 / bpm));
        expect(at(1)).toEqual([1, 1, 1]);
        expect(at(4)).toEqual([2, 2, 3]);
        expect(at(6)).toEqual([3, 3, 5]);
        expect(at(10)).toEqual([4, 5, 7]);
    });

    it("a 6 at 120 bpm peaks within 10% of 15 ft whether it is cued for 3 counts or 4", () => {
        const [three, four] = [3, 4].map(
            (length) => peakHeight(ctx(length, 6, 0.5)) / FT,
        );
        expect(Math.abs(three - 15) / 15).toBeLessThan(0.1);
        expect(Math.abs(four - 15) / 15).toBeLessThan(0.1);
        // both within a quarter of its natural time: the same height, in steps
        expect(four).toBeCloseTo(three, 3);
        // a good deal longer is a little higher, and no more than a tenth of the rise
        const six = peakHeight(ctx(6, 6, 0.5)) / FT;
        expect(six).toBeGreaterThan(four + 0.4);
        expect(six).toBeLessThan(15 * 1.1);
        expect(turnsSeen(ctx(4, 6, 0.5), 4)).toBeCloseTo(6 - 30 / 360, 2);
    });

    it("a 3 and a 4 cued for the same counts differ in height as well as spin", () => {
        const [three, four] = [3, 4].map((turns) => peakHeight(ctx(2, turns)));
        expect(four - three).toBeGreaterThan(0.4);
    });

    it("a 10 never peaks above 30 ft, cued for anything from 1 to 12 counts", () => {
        for (let length = 1; length <= 12; length++)
            for (const spc of [60 / 180, 0.5, 1])
                expect(
                    peakHeight(ctx(length, 10, spc)) / FT,
                    `${length} counts at ${spc} s`,
                ).toBeLessThan(30);
    });

    it("a 6 at 60 bpm cued for six counts is six seconds up: it still peaks near 15 ft, turns six times and nothing is NaN", () => {
        const c = ctx(6, 6, 1);
        expect(peakHeight(c) / FT).toBeLessThan(15 * 1.1);
        expect(peakHeight(c) / FT).toBeGreaterThan(15);
        expect(turnsSeen(c, 6)).toBeCloseTo(6 - 30 / 360, 2);
        const numbers = (v: unknown): number[] =>
            typeof v === "number"
                ? [v]
                : v && typeof v === "object"
                  ? Object.values(v).flatMap(numbers)
                  : [];
        for (let t = -2; t <= 7; t += 1 / 30)
            expect(
                numbers(sampleMove(TOSS, c, t).hold).every(Number.isFinite),
            ).toBe(true);
        expect(sampleMove(TOSS, c, 6).hold).toEqual(RIGHT_FLAT);
    });

    it("a toss with no time for its prep still reaches its number's height, from the position itself", () => {
        for (const turns of [2, 6]) {
            const length = natural(turns, 0.5);
            const peak = peakHeight({ ...ctx(length, turns), prep: 0 });
            expect(
                Math.abs(peak - peakOf(turns)) / peakOf(turns),
                `a ${turns} peaks at ${(peak / FT).toFixed(1)} ft`,
            ).toBeLessThan(0.05);
        }
    });

    it("releases at shoulder height", () => {
        const release = pointOn(at(0), AIR.balance)[1];
        expect(release).toBeGreaterThan(1.3);
        expect(release).toBeLessThan(1.5);
    });

    describe("the dip, on the count before the release (owner, 2026-12-12)", () => {
        const LEAD = 1.5;
        const sample = (t: number, from = RIGHT_FLAT) =>
            sampleMove(TOSS, { ...ctx(1), from }, t);

        it("is the position underneath a count and a half before the release", () => {
            for (const from of [RIGHT_FLAT, LEFT_FLAT, VERTICAL]) {
                expect(sample(-LEAD, from).hold).toEqual(from);
                expect(sample(-LEAD - 0.5, from).hold).toEqual(from);
            }
        });

        it("has the rifle 45 degrees to the ground on the count before: the tip and the left hand down, the butt and the right hand up, both hands on", () => {
            for (const from of [RIGHT_FLAT, LEFT_FLAT, VERTICAL]) {
                const s = sample(-1, from);
                const h = s.hold;
                // the muzzle, on the performer's left, 45 degrees below level, in the plane across the body
                expect(Math.abs(tiltAt(h) + 45)).toBeLessThan(3);
                expect(h.instrument.bellAxis[0]).toBeGreaterThan(0.6);
                expect(h.instrument.bellAxis[2]).toBeCloseTo(0, 6);
                // the tip below the butt
                expect(pointOn(h, 0.61)[1]).toBeLessThan(pointOn(h, -0.3)[1]);
                // the left hand below where right flat has it, the right above
                expect(h.left.wrist[1]).toBeLessThan(RIGHT_FLAT.left.wrist[1]);
                expect(h.right.wrist[1]).toBeGreaterThan(
                    RIGHT_FLAT.right.wrist[1],
                );
                // below and above the flats' line, too
                expect(h.left.wrist[1]).toBeLessThan(
                    RIGHT_FLAT.instrument.origin[1],
                );
                expect(h.right.wrist[1]).toBeGreaterThan(
                    RIGHT_FLAT.instrument.origin[1],
                );
                expect(s.on).toEqual({ right: true, left: true });
                expect(s.inAir).toBe(false);
            }
        });

        it("has the hands on the release grips at the dip: the left under a third back from the tip, the right on top of the butt", () => {
            const dip = sample(-1).hold;
            const release = sample(0).hold;
            const frame = (h: Hold) => frameOf(h.instrument);
            // each hand's middle is where it is at the release, on the rifle
            for (const side of ["right", "left"] as const) {
                const middle = (h: Hold) =>
                    toFrame(
                        frame(h),
                        add(h[side].wrist, mul(h[side].fingers, 0.075)),
                    );
                const [a, b] = [middle(dip), middle(release)];
                // along the rifle and off its line; the fingers' lean turns with the rifle
                expect(a[2]).toBeCloseTo(b[2], 6);
                expect(a[1]).toBeCloseTo(b[1], 6);
            }
        });

        it("swings up through level from the dip and reaches the release pose on the click, gathering speed", () => {
            const tilts: number[] = [];
            for (let i = 0; i <= 60; i++)
                tilts.push(tiltAt(sample(-1 + i / 60).hold));
            // only ever up
            for (let i = 1; i < tilts.length; i++)
                expect(tilts[i]).toBeGreaterThanOrEqual(tilts[i - 1] - 1e-9);
            // level somewhere between the dip and the release, and 30 degrees up at it
            expect(tilts[0]).toBeLessThan(-40);
            expect(tilts.some((v) => Math.abs(v) < 1.5)).toBe(true);
            expect(tilts[60]).toBeCloseTo(30, 6);
            // the throw: slow out of the dip, fastest into the release
            const first = tilts[15] - tilts[0];
            const last = tilts[60] - tilts[45];
            expect(last).toBeGreaterThan(3 * first);
            // and the air turns on the way the swing goes: the muzzle keeps coming up
            expect(tiltAt(sample(0.05).hold)).toBeGreaterThan(30);
        });

        it("barely tilts while the first hand is going round it: the rifle goes into the dip when that hand has it again", () => {
            // out of right flat the left hand goes first, for a little over the first quarter count
            let off = 0;
            for (let i = 1; i <= 60; i++) {
                const t = -LEAD + (0.5 * i) / 60;
                const s = sample(t);
                if (s.on.left) break;
                off = i;
                expect(s.on.right, `t=${t}`).toBe(true);
                expect(Math.abs(tiltAt(s.hold)), `t=${t}`).toBeLessThan(8);
            }
            // it is off for about half of the half count, and the rifle then tilts the rest of the way
            expect(off).toBeGreaterThan(24);
            expect(off).toBeLessThan(36);
            expect(tiltAt(sample(-1).hold)).toBeLessThan(-42);
        });

        it("has the right elbow out to the performer's right at the dip, the forearm near level, and out still at the release", () => {
            for (const from of [RIGHT_FLAT, LEFT_FLAT, VERTICAL]) {
                const dip = sample(-1, from).hold.right;
                // out beside the shoulder, at about its height
                expect(dip.elbow[0]).toBeLessThan(SHOULDER_R[0] - 0.15);
                expect(Math.abs(dip.elbow[1] - SHOULDER_R[1])).toBeLessThan(
                    0.06,
                );
                // the forearm within 20 degrees of level, from the elbow forward to the hand
                const forearm = unit(sub(dip.wrist, dip.elbow));
                expect(Math.abs(forearm[1])).toBeLessThan(
                    Math.sin(Math.PI / 9),
                );
                expect(forearm[2]).toBeGreaterThan(0.9);
            }
            const [dip, release] = [sample(-1).hold, sample(0).hold];
            // by the release it is out beside the shoulder, at about its height or below
            expect(release.right.elbow[0]).toBeLessThan(SHOULDER_R[0] - 0.12);
            expect(release.right.elbow[1]).toBeLessThan(SHOULDER_R[1] + 0.05);
            // the rifle is well in front of the body at the dip: clear of the chest by a forearm's width
            expect(dip.instrument.origin[2]).toBeGreaterThan(0.25);
        });

        it("keeps the rifle out of the head and the torso through the dip, and passes the checks from every position", () => {
            for (const from of [RIGHT_FLAT, LEFT_FLAT, VERTICAL])
                checkMove(TOSS, {
                    from,
                    to: RIGHT_FLAT,
                    lengths: [1],
                    turns: [1],
                });
        });
    });

    it("rises through the swing from the dip", () => {
        let last = pointOn(at(-1), AIR.balance)[1];
        for (let t = -1 + 1 / 60; t <= 0; t += 1 / 60) {
            const y = pointOn(at(t), AIR.balance)[1];
            expect(y).toBeGreaterThanOrEqual(last - 1e-9);
            last = y;
        }
    });

    it("turns the way the push sends it: the butt goes down and the muzzle comes up over the top", () => {
        // the prep: the right hand has pushed the butt below the muzzle by the release
        const release = at(0);
        expect(release.instrument.bellAxis[0]).toBeGreaterThan(0.5); // muzzle still to the performer's left
        expect(pointOn(release, -0.3)[1]).toBeLessThan(
            pointOn(release, 0.61)[1],
        );
        // a quarter of the way through the air the muzzle points up
        const quarter = at(0.25).instrument.bellAxis;
        expect(quarter[1]).toBeGreaterThan(0.8);
        // halfway, to the performer's right
        expect(at(0.5).instrument.bellAxis[0]).toBeLessThan(-0.8);
        // and it stays in the plane across the body
        for (const t of [0, 0.25, 0.5, 0.75, 1])
            expect(at(t).instrument.bellAxis[2]).toBeCloseTo(0, 9);
    });

    it("leaves the hands with the left under a third back from the tip and the right over the butt, and lands with them traded (owner, 2026-12-11)", () => {
        /** How far above the rifle's line a wrist is: along the rifle's top. */
        const above = (h: Hold, arm: Hold["right"]) =>
            arm.wrist.reduce(
                (sum, v, i) =>
                    sum +
                    (v - h.instrument.origin[i]) * h.instrument.capsAxis[i],
                0,
            );
        /** How far up the rifle from the wrist of the stock a hand's middle is. */
        const along = (h: Hold, arm: Hold["right"]) =>
            add(arm.wrist, mul(arm.fingers, 0.075)).reduce(
                (sum, v, i) =>
                    sum +
                    (v - h.instrument.origin[i]) * h.instrument.bellAxis[i],
                0,
            );
        /** The same for the fingertips, a hand's length (0.15 m) from the wrist. */
        const tipsAbove = (h: Hold, arm: Hold["right"]) =>
            above(h, {
                ...arm,
                wrist: add(arm.wrist, mul(arm.fingers, 0.15)),
            });
        const LENGTH = 0.91;
        const [BUTT, TIP] = [-0.3, 0.61];
        const release = at(0);
        // left under, palm up, a third of the rifle back from the tip
        expect(above(release, release.left)).toBeLessThan(-0.02);
        expect(tipsAbove(release, release.left)).toBeLessThan(0);
        expect(palmOf("left", release.left)[1]).toBeGreaterThan(0.9);
        expect(along(release, release.left)).toBeCloseTo(TIP - LENGTH / 3, 2);
        // right on top of the butt, palm down
        expect(above(release, release.right)).toBeGreaterThan(0.02);
        expect(tipsAbove(release, release.right)).toBeGreaterThan(0);
        expect(palmOf("right", release.right)[1]).toBeLessThan(-0.9);
        expect(along(release, release.right)).toBeLessThan(BUTT + 0.08);
        expect(along(release, release.right)).toBeGreaterThan(BUTT);
        const caught = at(1 - 1e-9);
        // left on top of the edge of the tip, palm down
        expect(above(caught, caught.left)).toBeGreaterThan(0.02);
        expect(tipsAbove(caught, caught.left)).toBeGreaterThan(0);
        expect(palmOf("left", caught.left)[1]).toBeLessThan(-0.9);
        expect(along(caught, caught.left)).toBeGreaterThan(TIP - 0.08);
        expect(along(caught, caught.left)).toBeLessThan(TIP);
        // right under the curve where the butt meets the middle, palm up
        expect(above(caught, caught.right)).toBeLessThan(-0.02);
        expect(tipsAbove(caught, caught.right)).toBeLessThan(0);
        expect(palmOf("right", caught.right)[1]).toBeGreaterThan(0.9);
        expect(along(caught, caught.right)).toBeCloseTo(0, 3);
    });

    it("waits with the left arm straight up and the right straight down by the leg while the rifle is up (owner, 2026-12-11)", () => {
        const REACH = UPPER_ARM + FOREARM;
        const above: Vec3 = [
            SHOULDER_L[0],
            SHOULDER_L[1] + REACH,
            SHOULDER_L[2],
        ];
        const below: Vec3 = [
            SHOULDER_R[0],
            SHOULDER_R[1] - REACH,
            SHOULDER_R[2],
        ];
        const gap = (a: Vec3, b: Vec3) =>
            Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
        /** How far from straight an arm's elbow is, degrees. */
        const bend = (shoulder: Vec3, arm: Hold["right"]) => {
            const upper = unit(sub(arm.elbow, shoulder));
            const fore = unit(sub(arm.wrist, arm.elbow));
            return (
                (Math.acos(
                    Math.min(
                        1,
                        upper[0] * fore[0] +
                            upper[1] * fore[1] +
                            upper[2] * fore[2],
                    ),
                ) *
                    180) /
                Math.PI
            );
        };
        for (const length of [2, 3]) {
            const air = length;
            // after the arms have left the release, until they start down for the catch
            for (let i = 0; i <= 20; i++) {
                const t = 0.35 + ((air - 1.1) * i) / 20;
                const s = sampleMove(TOSS, ctx(length), t);
                const where = `L${length} t=${t.toFixed(3)}`;
                expect(s.inAir, where).toBe(true);
                expect(s.on, where).toEqual({ right: false, left: false });
                const { left, right } = s.hold;
                expect(gap(left.wrist, above), `${where} left`).toBeLessThan(
                    0.03,
                );
                expect(bend(SHOULDER_L, left), `${where} left`).toBeLessThan(5);
                // fingers in line with the forearm: a flat hand, straight up
                expect(left.fingers[1], where).toBeGreaterThan(0.99);
                // straight down, outside the thigh: no further in than the shoulder
                expect(gap(right.wrist, below), `${where} right`).toBeLessThan(
                    0.03,
                );
                expect(right.wrist[0], where).toBeLessThanOrEqual(
                    SHOULDER_R[0],
                );
                expect(bend(SHOULDER_R, right), `${where} right`).toBeLessThan(
                    5,
                );
                expect(right.fingers[1], where).toBeLessThan(-0.99);
                // palms in toward the body
                expect(palmOf("left", left)[0], where).toBeLessThan(-0.9);
                expect(palmOf("right", right)[0], where).toBeGreaterThan(0.9);
            }
        }
    });

    it("a toss right behind another leaves from where the performer is: with no time for a prep, from the position itself", () => {
        const none = { ...ctx(2, 2), prep: 0 };
        expect(moveSpan(TOSS, 2, 0)).toEqual({ lead: 0, total: 2 });
        expect(sampleMove(TOSS, none, 0).hold).toEqual(RIGHT_FLAT);
        const first = sampleMove(TOSS, none, 1e-6).hold;
        for (let i = 0; i < 3; i++)
            expect(first.instrument.origin[i]).toBeCloseTo(
                RIGHT_FLAT.instrument.origin[i],
                4,
            );
        // a count: it starts on the dip's count in right flat and goes straight into a quick dip and throw
        const count = { ...ctx(2, 2), prep: 1 };
        expect(sampleMove(TOSS, count, -1).hold).toEqual(RIGHT_FLAT);
        expect(tiltAt(sampleMove(TOSS, count, -0.5).hold)).toBeLessThan(-15);
        expect(sampleMove(TOSS, count, 0).hold).toEqual(at(0, 2, 2));
        // a quarter count: less than it takes to leave the position, so it is released part of the way up
        const quarter = { ...ctx(2, 2), prep: 0.25 };
        expect(sampleMove(TOSS, quarter, -0.25).hold).toEqual(RIGHT_FLAT);
        const release = pointOn(
            sampleMove(TOSS, quarter, 0).hold,
            AIR.balance,
        )[1];
        expect(release).toBeGreaterThan(1.08);
        expect(release).toBeLessThan(pointOn(at(0), AIR.balance)[1]);
    });

    it("follows the rifle up with the eyes while it is up, and not before or after", () => {
        // a 1 barely lifts the chin; a 6 looks well up after it
        expect(at(1.5, 4).head!.pitch).toBeLessThan(22);
        const head = at(1.5, 4, 6).head!;
        expect(head.pitch).toBeGreaterThan(40);
        expect(head.pitch).toBeLessThanOrEqual(15 + TRACK_MAX);
        expect(head.neck).toBeGreaterThan(0);
        expect(at(0, 4).head).toBeUndefined();
        expect(at(4, 4).head).toBeUndefined();
    });
});

describe("right shoulder (first take, 2026-12-12)", () => {
    const h = RIGHT_SHOULDER;
    const { origin, bellAxis } = h.instrument;

    it("is one of the rifle's positions, under its own id", () => {
        expect(GUARD_FAMILIES.rifle.positions["rifle.rightShoulder"]).toBe(h);
        expect(h).toMatchObject({
            family: "rifle",
            state: "rifle.rightShoulder",
        });
    });

    it("stands the rifle upright on the right shoulder, muzzle up, leaning back against it", () => {
        // within 15 degrees of upright, leaning back and not to a side
        expect(bellAxis[1]).toBeGreaterThan(Math.cos(Math.PI / 12));
        expect(bellAxis[2]).toBeLessThan(0);
        expect(bellAxis[0]).toBeCloseTo(0, 6);
        // at the shoulder's height it is just in front of the shoulder, over it and not beside the neck
        const up = (SHOULDER_R[1] - origin[1]) / bellAxis[1];
        const there = pointOn(h, up);
        expect(Math.abs(there[0] - SHOULDER_R[0])).toBeLessThan(0.05);
        expect(there[2] - SHOULDER_R[2]).toBeGreaterThan(0.03);
        // (clear of the chest the checks keep the rifle out of, which is 0.11 m deep)
        expect(there[2] - SHOULDER_R[2]).toBeLessThan(0.14);
        // the muzzle is above the head
        expect(pointOn(h, 0.61)[1]).toBeGreaterThan(1.76);
    });

    it("has the butt in the right hand, the arm hanging, and the left arm at the side", () => {
        const middle = add(h.right.wrist, mul(h.right.fingers, 0.075));
        // under the butt plate, which is 0.3 m down the rifle from the neck
        const butt = pointOn(h, -0.3);
        expect(Math.hypot(...sub(middle, butt))).toBeLessThan(0.06);
        expect(middle[1]).toBeLessThan(butt[1]);
        expect(palmOf("right", h.right)[1]).toBeGreaterThan(0.9);
        // the arm nearly straight down: the wrist at nine tenths of its reach or more, under the shoulder
        const reach = Math.hypot(...sub(h.right.wrist, SHOULDER_R));
        expect(reach).toBeGreaterThan(0.9 * (UPPER_ARM + FOREARM));
        expect(reach).toBeLessThanOrEqual(UPPER_ARM + FOREARM);
        expect(h.right.wrist[1]).toBeLessThan(1.05);
        // the left hand is off the rifle, down by the left leg
        const frame = frameOf(h.instrument);
        const [x, y] = toFrame(frame, h.left.wrist);
        expect(Math.hypot(x, y)).toBeGreaterThan(0.3);
        expect(h.left.wrist[1]).toBeLessThan(1.0);
        expect(h.left.wrist[0]).toBeGreaterThan(SHOULDER_L[0]);
    });
});

describe("an arm hanging at the side (right shoulder's left)", () => {
    it("goes straight to the rifle for a toss and a change of position, in front of the body, not round with the rifle through the chest", () => {
        const wrists: Vec3[] = [];
        for (let i = 0; i <= 90; i++)
            wrists.push(
                sampleMove(
                    TOSS,
                    { ...ctx(1), from: RIGHT_SHOULDER },
                    -1.5 + i / 60,
                ).hold.left.wrist,
            );
        for (const to of [RIGHT_FLAT, LEFT_FLAT, VERTICAL])
            for (let i = 0; i <= 60; i++) {
                wrists.push(
                    sampleChange(RIGHT_SHOULDER, to, i / 60).left.wrist,
                );
                wrists.push(
                    sampleChange(to, RIGHT_SHOULDER, i / 60).left.wrist,
                );
            }
        for (const w of wrists) {
            // never behind the front of the chest (0.11 m deep) while it is across it
            if (Math.abs(w[0]) < 0.17 && w[1] > 0.95 && w[1] < 1.5)
                expect(w[2], `[${w}]`).toBeGreaterThan(0.11);
            expect(w[2], `[${w}]`).toBeGreaterThan(0);
        }
    });
});

/** A spin of `move` for `length` counts over `over`, at count `t`. */
const spinAt = (move: GuardMove, t: number, length = 2, over = RIGHT_FLAT) =>
    sampleMove(move, { length, from: over, to: over }, t);

describe.each([
    {
        id: "rifle.dropSpin",
        name: "the drop spin",
        sign: 1,
        flat: RIGHT_FLAT,
        spins: "right",
        pushes: "left",
    },
    {
        id: "rifle.leftSpin",
        name: "the left spin",
        sign: -1,
        flat: LEFT_FLAT,
        spins: "left",
        pushes: "right",
    },
] as const)("$name (first take, 2026-12-12)", (spin) => {
    const move = guardMoveOf(`builtin:${spin.id}`)!;
    const at = (t: number, length = 2) => spinAt(move, t, length, spin.flat);

    it("is a spin of one count a turn in the plane across the body", () => {
        expect(move).toMatchObject({
            id: spin.id,
            family: "rifle",
            kind: "spin",
            lead: 0,
            loop: 1,
            plane: "toaster",
        });
    });

    it("turns once a count, the way its pushing hand sends it", () => {
        // a quarter count in the muzzle points straight down (drop spin) or up (left spin)
        const quarter = at(0.25, 2).hold.instrument.bellAxis;
        expect(quarter[1]).toBeCloseTo(-spin.sign, 1);
        // half a count in it is level the other way round, top down
        const half = at(0.5).hold.instrument;
        expect(half.bellAxis[0]).toBeLessThan(-0.99);
        expect(half.capsAxis[1]).toBeLessThan(-0.99);
        // a count in it is level again as it began
        expect(at(1).hold.instrument.bellAxis[0]).toBeGreaterThan(0.99);
        expect(at(1).turnRate).toBeCloseTo(spin.sign, 2);
        expect(at(0.6).turnRate).toBeCloseTo(spin.sign, 2);
        // and it stays in the plane across the body
        for (let t = 0; t <= 2; t += 1 / 16)
            expect(at(t).hold.instrument.bellAxis[2]).toBeCloseTo(0, 6);
    });

    it("turns about the spinning hand's grip, which stays where its flat has it: at the waist, not the chest", () => {
        const middle = (h: Hold) =>
            add(h[spin.spins].wrist, mul(h[spin.spins].fingers, 0.075));
        const grip = middle(spin.flat);
        expect(grip[1]).toBeGreaterThan(1.0);
        expect(grip[1]).toBeLessThan(1.15);
        for (let i = 0; i <= 120; i++) {
            const s = at(i / 60);
            expect(s.on[spin.spins], `t=${i / 60}`).toBe(true);
            // within the hand's own width of where the flat holds it
            expect(
                Math.hypot(...sub(middle(s.hold), grip)),
                `t=${i / 60}`,
            ).toBeLessThan(0.07);
        }
    });

    it("keeps the spinning arm's elbow still, within 5 cm", () => {
        const start = spin.flat[spin.spins].elbow;
        for (let i = 0; i <= 120; i++) {
            const elbow = at(i / 60).hold[spin.spins].elbow;
            expect(
                Math.hypot(...sub(elbow, start)),
                `t=${i / 60}`,
            ).toBeLessThan(0.05);
        }
    });

    it("has the free arm by the performer's side while its hand is off the rifle (owner, 2026-12-12)", () => {
        const shoulder = spin.pushes === "left" ? SHOULDER_L : SHOULDER_R;
        const REACH = UPPER_ARM + FOREARM;
        const below: Vec3 = [shoulder[0], shoulder[1] - REACH, shoulder[2]];
        // down by a third of the way round, and there until it comes back up for the end
        for (const turn of [0, 1])
            for (let i = 0; i <= 15; i++) {
                const t = turn + 5 / 16 + (i / 15) * (4 / 16);
                const s = at(t);
                const arm = s.hold[spin.pushes];
                const where = `t=${t.toFixed(3)}`;
                expect(s.on[spin.pushes], where).toBe(false);
                expect(
                    Math.hypot(...sub(arm.wrist, below)),
                    where,
                ).toBeLessThan(0.01);
                // straight, outside the leg, the hand in line with the forearm and its palm to the thigh
                const upper = unit(sub(arm.elbow, shoulder));
                const fore = unit(sub(arm.wrist, arm.elbow));
                expect(
                    upper[0] * fore[0] +
                        upper[1] * fore[1] +
                        upper[2] * fore[2],
                    where,
                ).toBeGreaterThan(Math.cos((5 * Math.PI) / 180));
                expect(Math.abs(arm.wrist[0]), where).toBeGreaterThanOrEqual(
                    Math.abs(shoulder[0]) - 1e-9,
                );
                expect(arm.fingers[1], where).toBeLessThan(-0.99);
                expect(
                    palmOf(spin.pushes, arm)[0] * Math.sign(shoulder[0]),
                    where,
                ).toBeLessThan(-0.9);
            }
        // it leaves for the side as soon as it lets go: lower at every step until it is down
        let last = at(0).hold[spin.pushes].wrist[1];
        for (let i = 1; i <= 18; i++) {
            const y = at(i / 60).hold[spin.pushes].wrist[1];
            expect(y, `t=${i / 60}`).toBeLessThan(last + 1e-9);
            last = y;
        }
        // and it is back on the end only for the last sixteenth of the turn
        expect(at(0.9).on[spin.pushes]).toBe(false);
        expect(at(0.95).on[spin.pushes]).toBe(true);
    });

    it("has the other hand push its end down on the count and let go for the rest of the turn", () => {
        for (const t of [0, 1, 2])
            expect(at(t).on[spin.pushes], `t=${t}`).toBe(true);
        for (const t of [0.25, 0.5, 0.75, 1.5])
            expect(at(t).on[spin.pushes], `t=${t}`).toBe(false);
        // the palm of the spinning hand is flat on the count, and flat again for the next
        const palm = (t: number) => palmOf(spin.spins, at(t).hold[spin.spins]);
        expect(palm(1)[1]).toBeGreaterThan(0.9);
        expect(palm(1.95)[1]).toBeGreaterThan(0.9);
        // the drop spin's goes on its edge a quarter turn on (horizontal, vertical, horizontal);
        // the left spin's stays flat: the model's left arm has no turn left in left flat
        if (spin.id === "rifle.dropSpin") {
            expect(Math.abs(palm(1.25)[1])).toBeLessThan(0.35);
            expect(Math.abs(palm(1.5)[1])).toBeLessThan(0.35);
        } else expect(palm(1.5)[1]).toBeGreaterThan(0.9);
    });

    it("out of a position it has no way from it changes into its own flat's grips over half a count, then turns; into it after, the same", () => {
        const s = (t: number) =>
            sampleMove(move, { length: 3, from: VERTICAL, to: VERTICAL }, t);
        expect(move.enters).toBe(0.5);
        expect(s(0).hold).toEqual(VERTICAL);
        // not turning while the hands change
        for (const t of [0.1, 0.25, 0.4]) {
            expect(s(t).turnRate).toBe(0);
            expect(s(t).on.right || s(t).on.left).toBe(true);
        }
        // in its own flat's grips at the half count, and two whole turns from there
        for (const side of ["right", "left"] as const)
            for (let k = 0; k < 3; k++)
                expect(s(0.5).hold[side].wrist[k]).toBeCloseTo(
                    spin.flat[side].wrist[k],
                    6,
                );
        expect(s(1).turnRate).toBeCloseTo(spin.sign, 2);
        expect(s(1).hold.instrument.bellAxis[0]).toBeLessThan(-0.99);
        expect(s(2.4).turnRate).toBeCloseTo(spin.sign, 2);
        expect(s(2.5).turnRate).toBe(0);
        // and back to the position after over the last half count
        expect(s(2.75).turnRate).toBe(0);
        expect(s(3).hold).toEqual(VERTICAL);
        // over its own flat it turns from the first click to the last
        expect(at(0.05).turnRate).toBeCloseTo(spin.sign, 2);
        expect(at(1.95).turnRate).toBeCloseTo(spin.sign, 2);
        expect(wholeLoopCounts(move, { from: VERTICAL, to: VERTICAL })).toBe(2);
        expect(wholeLoopCounts(move, { from: spin.flat, to: spin.flat })).toBe(
            1,
        );
    });

    it("over the other flat it turns from the first click in the hand that has the rifle, and its own hand takes over as the rifle comes level (2026-12-14)", () => {
        const other = spin.flat === RIGHT_FLAT ? LEFT_FLAT : RIGHT_FLAT;
        const s = (t: number, length = 2, to = other) =>
            sampleMove(move, { length, from: other, to }, t);
        expect(move.ways).toBeDefined();
        expect(s(0).hold).toEqual(other);
        // the way in: a turn in the hand that brought it, the spin's own hand off its end
        for (const t of [0.05, 0.15, 0.25]) {
            expect(s(t).turnRate, `t=${t}`).toBeCloseTo(spin.sign, 2);
            expect(s(t).on[spin.pushes], `t=${t}`).toBe(true);
        }
        expect(s(0.15).on[spin.spins]).toBe(false);
        // the spin's own hand has it before the half turn, and the other lets go
        expect(s(0.4).on[spin.spins]).toBe(true);
        expect(s(0.4).on[spin.pushes]).toBe(false);
        // level on the count, both hands under it, and turning on
        const level = s(1);
        expect(level.hold.instrument.bellAxis[0]).toBeGreaterThan(0.99);
        expect(level.on).toMatchObject({ right: true, left: true });
        expect(Math.sign(level.turnRate)).toBe(spin.sign);
        // the way out: a turn in the other hand, into the other flat on the last click
        for (const t of [1.25, 1.5, 1.95])
            expect(s(t).turnRate, `t=${t}`).toBeCloseTo(spin.sign, 2);
        expect(s(1.5).on[spin.pushes]).toBe(true);
        expect(s(2).hold).toEqual(other);
        // a longer cue loops between the two, still turning
        for (const t of [0.5, 1.5, 2.5])
            expect(s(t, 3).turnRate, `t=${t}`).toBeCloseTo(spin.sign, 2);
        // out of the other flat into its own: the way in and a loop
        for (const t of [0.5, 1.5, 1.95])
            expect(s(t, 2, spin.flat).turnRate, `t=${t}`).toBeCloseTo(
                spin.sign,
                2,
            );
        // a cue with no room for the ways changes in and out, as before them
        expect(s(0.25, 1).turnRate).toBe(0);
        // and the counts one whole turn takes say so
        expect(wholeLoopCounts(move, { from: other, to: other })).toBe(2);
        expect(wholeLoopCounts(move, { from: other, to: spin.flat })).toBe(2);
        expect(wholeLoopCounts(move, { from: other, to: VERTICAL })).toBe(1.5);
    });

    it("keeps the spinning hand under the grip as the rifle rolls over it, and off the rifle's top face", () => {
        const section = sectionOf("rifle")!;
        for (let i = 0; i <= 60; i++) {
            const { hold } = at(i / 60);
            const arm = hold[spin.spins];
            const middle = add(arm.wrist, mul(arm.fingers, 0.075));
            const c = toFrame(frameOf(hold.instrument), middle);
            // on the under face or in the wood, never on top
            expect(faceOf(c, section), `t=${i / 60}`).not.toBe("over");
            expect(c[1]).toBeLessThan(section(c[2]).top);
        }
    });

    it("passes the move checks over every rifle position, and from each into each other", () => {
        for (const from of POSITIONS)
            for (const to of POSITIONS)
                checkMove(
                    move,
                    from === to ? { from, to } : { from, to, lengths: [2] },
                );
    });

    it("a cue shorter than a turn does not spin", () => {
        const s = spinAt(move, 0.25, 0.5, spin.flat);
        expect(s.turnRate).toBe(0);
    });
});

describe.each([
    {
        id: "rifle.doubleTime",
        name: "double time",
        sign: 1,
        flat: RIGHT_FLAT,
        spins: "right",
        pushes: "left",
        single: "rifle.dropSpin",
    },
    {
        id: "rifle.leftDoubleTime",
        name: "left double time",
        sign: -1,
        flat: LEFT_FLAT,
        spins: "left",
        pushes: "right",
        single: "rifle.leftSpin",
    },
] as const)("$name (first take, 2026-12-14)", (spin) => {
    const move = guardMoveOf(`builtin:${spin.id}`)!;
    const single = guardMoveOf(`builtin:${spin.single}`)!;
    const at = (t: number, length = 2) => spinAt(move, t, length, spin.flat);

    it("is a spin of two turns a count in the plane across the body, out of its flat's grips", () => {
        expect(move).toMatchObject({
            id: spin.id,
            family: "rifle",
            kind: "spin",
            lead: 0,
            loop: 1,
            plane: "toaster",
            enters: 0.5,
        });
    });

    it("turns twice a count, the way its single-time spin turns once", () => {
        for (const t of [0.1, 0.3, 0.6, 1.2, 1.9])
            expect(at(t).turnRate, `t=${t}`).toBeCloseTo(2 * spin.sign, 2);
        // the rifle is where the single-time spin has it at twice the count
        for (let i = 1; i < 60; i++) {
            const t = i / 60;
            const [fast, slow] = [
                at(t).hold.instrument,
                spinAt(single, 2 * t, 4, spin.flat).hold.instrument,
            ];
            for (let k = 0; k < 3; k++) {
                expect(fast.bellAxis[k], `t=${t}`).toBeCloseTo(
                    slow.bellAxis[k],
                    2,
                );
                expect(fast.origin[k], `t=${t}`).toBeCloseTo(slow.origin[k], 2);
            }
        }
        // level again, as it began, on the "and" and on the count
        expect(at(0.5).hold.instrument.bellAxis[0]).toBeGreaterThan(0.99);
        expect(at(1).hold.instrument.bellAxis[0]).toBeGreaterThan(0.99);
        expect(at(0.25).hold.instrument.bellAxis[0]).toBeLessThan(-0.99);
    });

    it("turns about the spinning hand's grip at the waist, that hand on the rifle all the way", () => {
        const middle = (h: Hold) =>
            add(h[spin.spins].wrist, mul(h[spin.spins].fingers, 0.075));
        const grip = middle(spin.flat);
        for (let i = 0; i <= 120; i++) {
            const s = at(i / 60);
            expect(s.on[spin.spins], `t=${i / 60}`).toBe(true);
            expect(
                Math.hypot(...sub(middle(s.hold), grip)),
                `t=${i / 60}`,
            ).toBeLessThan(0.07);
        }
    });

    it("has the other hand on its end on the count only, and its arm by the side between", () => {
        for (const t of [0, 1, 2])
            expect(at(t).on[spin.pushes], `t=${t}`).toBe(true);
        for (const t of [0.05, 0.5, 0.95, 1.5])
            expect(at(t).on[spin.pushes], `t=${t}`).toBe(false);
        const shoulder = spin.pushes === "left" ? SHOULDER_L : SHOULDER_R;
        const below: Vec3 = [
            shoulder[0],
            shoulder[1] - (UPPER_ARM + FOREARM),
            shoulder[2],
        ];
        for (let i = 0; i <= 15; i++) {
            const t = 1 + 5 / 16 + (i / 15) * (4 / 16);
            const arm = at(t).hold[spin.pushes];
            expect(Math.hypot(...sub(arm.wrist, below)), `t=${t}`).toBeLessThan(
                0.01,
            );
            expect(arm.fingers[1], `t=${t}`).toBeLessThan(-0.99);
        }
    });

    it("passes the move checks over every rifle position, and from each into each other", () => {
        for (const from of POSITIONS)
            for (const to of POSITIONS)
                checkMove(
                    move,
                    from === to ? { from, to } : { from, to, lengths: [2] },
                );
    });
});

/**
 * Every spin reads as a spin whatever it is cued over (2026-12-14): at the
 * library's two counts, over each rifle position and back into it, the
 * rifle turns a whole turn at least and is moving for four fifths of the
 * cue at least. Over the other flat, where the hands have to trade faces,
 * it turns from the first click in the hand that already has it.
 */
describe.each([
    "rifle.dropSpin",
    "rifle.leftSpin",
    "rifle.doubleTime",
    "rifle.leftDoubleTime",
] as const)("%s at its library length over every position", (id) => {
    const move = guardMoveOf(`builtin:${id}`)!;
    const LENGTH = 2;
    const N = 120;
    /** The share of the cue the rifle is moving for, and the turns it makes in the plane across the body. */
    function played(over: Hold) {
        let [moving, turned] = [0, 0];
        let last: Hold["instrument"] | null = null;
        for (let i = 0; i <= LENGTH * N; i++) {
            const { instrument } = spinAt(move, i / N, LENGTH, over).hold;
            if (last) {
                const [a, b] = [last.bellAxis, instrument.bellAxis];
                const turn = Math.atan2(
                    a[0] * b[1] - a[1] * b[0],
                    a[0] * b[0] + a[1] * b[1],
                );
                turned += turn / (2 * Math.PI);
                const went = Math.hypot(...sub(instrument.origin, last.origin));
                if (Math.abs(turn) > 1e-4 || went > 1e-5) moving++;
            }
            last = instrument;
        }
        return { moving: moving / (LENGTH * N), turned: Math.abs(turned) };
    }

    it.each(POSITIONS.map((p) => [p.state, p] as const))(
        "over %s it turns a whole turn at least and moves for four fifths of the cue",
        (_, over) => {
            const { moving, turned } = played(over);
            expect(turned).toBeGreaterThanOrEqual(1 - 1e-6);
            expect(moving).toBeGreaterThanOrEqual(0.8);
        },
    );

    it("over the other flat it turns from the first click to the last, the way it turns over its own and no slower than a turn a count", () => {
        const own = id.startsWith("rifle.left") ? LEFT_FLAT : RIGHT_FLAT;
        const other = own === RIGHT_FLAT ? LEFT_FLAT : RIGHT_FLAT;
        const way = Math.sign(spinAt(move, 0.5, LENGTH, own).turnRate);
        for (const t of [0.05, 0.5, 1, 1.5, 1.95]) {
            const rate = spinAt(move, t, LENGTH, other).turnRate;
            expect(Math.sign(rate), `t=${t}`).toBe(way);
            expect(Math.abs(rate), `t=${t}`).toBeGreaterThan(0.99);
        }
    });
});

describe("overhead flat (first take, 2026-12-14)", () => {
    const section = sectionOf("rifle")!;
    const face = (side: "right" | "left") => {
        const arm = OVERHEAD_FLAT[side];
        return faceOf(
            toFrame(
                frameOf(OVERHEAD_FLAT.instrument),
                add(arm.wrist, mul(arm.fingers, 0.075)),
            ),
            section,
        );
    };

    it("is a rifle position of its own", () => {
        expect(GUARD_FAMILIES.rifle.positions["rifle.overheadFlat"]).toBe(
            OVERHEAD_FLAT,
        );
        expect(OVERHEAD_FLAT.state).toBe("rifle.overheadFlat");
    });

    it("holds the rifle level over the head, top up, the tip to the performer's left", () => {
        const { origin, bellAxis, capsAxis } = OVERHEAD_FLAT.instrument;
        expect(bellAxis).toEqual([1, 0, 0]);
        expect(capsAxis).toEqual([0, 1, 0]);
        // over the top of the head (1.76 m), and in front of the body's center
        expect(origin[1]).toBeGreaterThan(1.76 + 0.03);
        expect(origin[2]).toBeGreaterThan(0.14);
        expect(origin[2]).toBeLessThan(0.25);
    });

    it("has both hands under it, palms up, as far to each side of the center line, the arms up and bent", () => {
        for (const side of ["right", "left"] as const) {
            const arm = OVERHEAD_FLAT[side];
            expect(face(side)).toBe("under");
            expect(palmOf(side, arm)[1]).toBeGreaterThan(0.9);
            const shoulder = side === "left" ? SHOULDER_L : SHOULDER_R;
            expect(arm.wrist[1]).toBeGreaterThan(shoulder[1] + 0.3);
            // bent: the wrist well inside the arm's length
            expect(Math.hypot(...sub(arm.wrist, shoulder))).toBeLessThan(
                0.9 * (UPPER_ARM + FOREARM),
            );
        }
        const middle = (side: "right" | "left") =>
            OVERHEAD_FLAT[side].wrist[0] +
            OVERHEAD_FLAT[side].fingers[0] * 0.075;
        expect(middle("right")).toBeCloseTo(-middle("left"), 3);
    });

    it("is changed into and out of every other rifle position inside the checks", () => {
        for (const other of POSITIONS) {
            if (other === OVERHEAD_FLAT) continue;
            checkChange(other, OVERHEAD_FLAT);
            checkChange(OVERHEAD_FLAT, other);
        }
    });
});

type Segment = [Vec3, Vec3];
const dot3 = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** The least distance between two segments, meters. */
function apart([p1, q1]: Segment, [p2, q2]: Segment): number {
    const [d1, d2, r] = [sub(q1, p1), sub(q2, p2), sub(p1, p2)];
    const [a, e, f] = [dot3(d1, d1), dot3(d2, d2), dot3(d2, r)];
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    let [s, t] = [0, 0];
    if (a <= 1e-12 && e <= 1e-12) return Math.hypot(...r);
    if (a <= 1e-12) t = clamp(f / e);
    else {
        const c = dot3(d1, r);
        if (e <= 1e-12) s = clamp(-c / a);
        else {
            const b = dot3(d1, d2);
            const den = a * e - b * b;
            s = den > 1e-12 ? clamp((b * f - c * e) / den) : 0;
            t = (b * s + f) / e;
            if (t < 0) [t, s] = [0, clamp(-c / a)];
            else if (t > 1) [t, s] = [1, clamp((b - c) / a)];
        }
    }
    return Math.hypot(...sub(add(p1, mul(d1, s)), add(p2, mul(d2, t))));
}

describe("the rifle flourish (first take, 2026-12-14; an invented form)", () => {
    const FLOURISH = guardMoveOf("builtin:rifle.flourish")!;
    const [BUTT, BOLT, MUZZLE] = [-0.3, 0.125, 0.61];
    const REACH = UPPER_ARM + FOREARM;
    const sample = (t: number, length = 3, from: Hold = RIGHT_FLAT) =>
        sampleMove(FLOURISH, { length, from, to: from }, t);
    const muzzle = (t: number) => pointOn(sample(t).hold, MUZZLE);
    const butt = (t: number) => pointOn(sample(t).hold, BUTT);
    const point = (t: number) => sample(t).hold.instrument.bellAxis;

    it("is a two-count loop that the performer changes into and out of over half a count", () => {
        expect(FLOURISH).toMatchObject({
            id: "rifle.flourish",
            family: "rifle",
            kind: "spin",
            lead: 0,
            loop: 2,
            enters: 0.5,
        });
        expect(FLOURISH.ways).toBeUndefined();
    });

    it("passes the move checks over every rifle position, and from each into each other", () => {
        for (const from of POSITIONS)
            for (const to of POSITIONS)
                checkMove(FLOURISH, { from, to, lengths: [1, 2, 3, 4, 5, 6] });
    });

    it("has the rifle in the right hand at its balance point, in front of the body on the loop's own side, and the left arm by the side between the figure's first and last click", () => {
        const hanging = add(SHOULDER_L, [0, -REACH, 0]);
        // both hands under the rifle on the figure's first and last click
        for (const t of [0.5, 2.5])
            expect(sample(t).on).toEqual({ right: true, left: true });
        for (let t = 0.5 + 1 / 60; t < 2.5 - 1 / 120; t += 1 / 60) {
            const s = sample(t);
            expect(s.on, `t=${t}`).toEqual({ right: true, left: false });
            const grip = pointOn(s.hold, BOLT);
            const middle = add(
                s.hold.right.wrist,
                mul(s.hold.right.fingers, 0.075),
            );
            expect(Math.hypot(...sub(middle, grip)), `t=${t}`).toBeLessThan(
                0.05,
            );
            expect(grip[1]).toBeCloseTo(1.48, 2);
            expect(grip[2]).toBeCloseTo(0.3, 2);
            // by the side from 5/16 of a count in until 5/16 from the end
            if (t >= 0.5 + 5 / 16 && t <= 2.5 - 5 / 16)
                expect(
                    Math.hypot(...sub(s.hold.left.wrist, hanging)),
                    `t=${t}`,
                ).toBeLessThan(0.03);
        }
        // in front of the right shoulder for the right loop, across the center line for the left one
        expect(pointOn(sample(0.75).hold, BOLT)[0]).toBeLessThan(-0.2);
        expect(pointOn(sample(1.75).hold, BOLT)[0]).toBeGreaterThan(0.1);
        // and it crosses between them with the rifle upright
        expect(
            Math.abs(pointOn(sample(1.25).hold, BOLT)[0] + 0.05),
        ).toBeLessThan(0.1);
    });

    it("draws a figure eight: a loop on the right, then a loop on the left, the planes crossing in front", () => {
        // each loop, from half a count in: forward and across, down, back and out, up
        for (const [start, side] of [
            [0.5, -1],
            [1.5, 1],
        ] as const) {
            // the muzzle forward, pointing across the body toward the other side
            expect(point(start)[2]).toBeGreaterThan(0.6);
            expect(point(start)[0] * side).toBeLessThan(-0.6);
            // and the butt back, out past this side's shoulder
            expect(butt(start)[0] * side).toBeGreaterThan(0.4);
            // the low point: the muzzle straight down, in front of the body
            expect(point(start + 0.25)[1]).toBeLessThan(-0.99);
            expect(muzzle(start + 0.25)[1]).toBeGreaterThan(0.9);
            // back: the muzzle out past the shoulder, level
            expect(muzzle(start + 0.5)[0] * side).toBeGreaterThan(0.4);
            expect(Math.abs(point(start + 0.5)[1])).toBeLessThan(0.05);
            // the top: muzzle up, the hand crossing over
            expect(point(start + 0.75)[1]).toBeGreaterThan(0.99);
        }
        // one turn about the hand each count, always the same way: the muzzle goes forward and down
        const round = (t: number) => {
            const p = point(t);
            // from muzzle up, through forward, down and back
            return Math.atan2(Math.sign(p[2]) * Math.hypot(p[0], p[2]), p[1]);
        };
        for (let t = 0.5; t < 2.5 - 1e-9; t += 1 / 32) {
            let step = round(t + 1 / 32) - round(t);
            if (step < -Math.PI) step += 2 * Math.PI;
            expect(step, `t=${t}`).toBeCloseTo((2 * Math.PI) / 32, 1);
        }
    });

    it("keeps the rifle 0.15 m or more from the shoulders, the head, the hanging left arm and the legs, standing or with a knee lifted", () => {
        // The body as center lines; an arm or a leg is 0.05 to 0.08 m
        // thick about its line, so 0.15 m leaves 0.07 m of air at least.
        // The rifle as its straight line from butt plate to muzzle: the
        // butt's drop below that line (0.1 m at the plate) is in the
        // loop's plane, along the rifle's top-to-bottom, not toward the body.
        const MARGIN = 0.15;
        const leg = (x: number): Record<string, Segment> => ({
            standing: [
                [x, 0.95, 0],
                [x, 0, 0],
            ],
            // a knee lifted in front, as in a high mark time
            thigh: [
                [x, 0.95, 0],
                [x, 0.8, 0.35],
            ],
            shin: [
                [x, 0.8, 0.35],
                [x, 0.4, 0.3],
            ],
        });
        const body: Record<string, Segment> = {
            "left shoulder": [SHOULDER_L, SHOULDER_L],
            "right shoulder": [SHOULDER_R, SHOULDER_R],
            // from the shoulder to the fingertips
            "left arm": [SHOULDER_L, add(SHOULDER_L, [0, -0.62, 0])],
            head: [
                [0, 1.62, 0],
                [0, 1.62, 0],
            ],
            ...Object.fromEntries(
                Object.entries(leg(0.1)).map(([k, v]) => [`left ${k}`, v]),
            ),
            ...Object.fromEntries(
                Object.entries(leg(-0.1)).map(([k, v]) => [`right ${k}`, v]),
            ),
        };
        // While it turns. The changes in and out are changes of position,
        // which the move checks keep out of the head and the torso; the
        // rifle's own positions are nearer a lifted knee than this
        // (vertical's butt is 0.1 m from one).
        let least = Infinity;
        for (const from of POSITIONS)
            for (let t = 0.5; t <= 2.5 + 1e-9; t += 1 / 120) {
                const h = sample(t, 3, from).hold;
                const rifle: Segment = [pointOn(h, BUTT), pointOn(h, MUZZLE)];
                for (const [name, part] of Object.entries(body)) {
                    const d = apart(rifle, part);
                    least = Math.min(least, d);
                    expect(
                        d,
                        `${name} at t=${t.toFixed(3)} out of ${from.state}`,
                    ).toBeGreaterThan(MARGIN);
                }
            }
        expect(least).toBeGreaterThan(MARGIN);
    });

    it("a three-count cue is one figure eight, back in the position on its last click; a shorter one never turns", () => {
        expect(sample(3).hold).toEqual(RIGHT_FLAT);
        expect(sample(0).hold).toEqual(RIGHT_FLAT);
        // two counts: half a count in, half out, and a count holding its first key
        const held = sample(0.5, 2).hold.instrument;
        for (const t of [0.75, 1, 1.25, 1.5])
            expect(sample(t, 2).hold.instrument).toEqual(held);
        expect(
            wholeLoopCounts(FLOURISH, { from: RIGHT_FLAT, to: RIGHT_FLAT }),
        ).toBe(3);
    });
});

describe("the parallel toss (first take, 2026-12-14)", () => {
    const PARALLEL = guardMoveOf("builtin:rifle.parallelToss")!;
    const P_AIR = PARALLEL.air!;
    /** A parallel toss of `turns` cued for `length` counts out of `from`, with `prep` counts of prep (absent: all of it), at 120 bpm. */
    const thrown = (
        length: number,
        turns = 1,
        from = RIGHT_FLAT,
        prep?: number,
    ): MoveContext => ({
        length,
        turns,
        nudge: nudgeOf(
            PARALLEL,
            { from, to: OVERHEAD_FLAT, turns, prep },
            length * 0.5,
        ),
        from,
        to: OVERHEAD_FLAT,
        ...(prep === undefined ? {} : { prep }),
    });
    const holdAt = (c: MoveContext, t: number) =>
        sampleMove(PARALLEL, c, t).hold;
    /** The lowest and highest any point of the rifle is, butt plate to muzzle. */
    const span = (h: Hold) => {
        const ys = [pointOn(h, -0.3)[1], pointOn(h, 0.61)[1]];
        return { low: Math.min(...ys), high: Math.max(...ys) };
    };

    it("is thrown by its number in the parallel plane about the bolt, and ends in overhead flat", () => {
        expect(PARALLEL).toMatchObject({
            id: "rifle.parallelToss",
            family: "rifle",
            kind: "toss",
            lead: 1.5,
            ends: "rifle.overheadFlat",
        });
        expect(P_AIR).toMatchObject({
            plane: "parallel",
            turns: "setting",
            turnSign: 1,
            balance: AIR.balance,
        });
        // a 1, a 2 and a 3, and no higher number
        expect(P_AIR.peaks).toHaveLength(3);
    });

    it("declares half a count as its least prep (coordinator, 2026-12-14)", () => {
        expect(PARALLEL.minPrep).toBe(0.5);
    });

    it("passes the move checks out of every rifle position, a 1, a 2 and a 3, with every prep down to half a count", () => {
        expect(shortPreps(PARALLEL)).toEqual([undefined, 1, 0.5]);
        for (const from of POSITIONS)
            checkMove(PARALLEL, {
                from,
                to: OVERHEAD_FLAT,
                turns: [1, 2, 3],
            });
    });

    it("with no prep it does not pass out of a flat, which is why it has a least one: the rifle turns through the body", () => {
        for (const from of [RIGHT_FLAT, LEFT_FLAT])
            expect(() =>
                checkMove(PARALLEL, {
                    from,
                    to: OVERHEAD_FLAT,
                    preps: [0],
                }),
            ).toThrow(/inside the torso/);
    });

    it("leaves the hands level on overhead flat's line, with all its prep or half a count of it, out of every position", () => {
        for (const from of POSITIONS)
            for (const prep of [undefined, 1, 0.5]) {
                const { instrument } = holdAt(thrown(1, 1, from, prep), 0);
                for (const k of [0, 1, 2]) {
                    expect(instrument.origin[k]).toBeCloseTo(
                        OVERHEAD_FLAT.instrument.origin[k],
                        6,
                    );
                    expect(instrument.bellAxis[k]).toBeCloseTo(
                        OVERHEAD_FLAT.instrument.bellAxis[k],
                        6,
                    );
                }
            }
    });

    it("is wound back level at the chest on the count before the release: the muzzle away from the performer", () => {
        const h = holdAt(thrown(1), -1);
        expect(h.instrument.bellAxis[1]).toBeCloseTo(0, 6);
        // 25 degrees round, the muzzle forward
        expect(
            (Math.atan2(h.instrument.bellAxis[2], h.instrument.bellAxis[0]) *
                180) /
                Math.PI,
        ).toBeCloseTo(25, 4);
        expect(pointOn(h, P_AIR.balance)[1]).toBeCloseTo(1.2, 6);
        // and it only goes up from there
        let last = -Infinity;
        for (let t = -1; t <= 0; t += 1 / 32) {
            const y = pointOn(holdAt(thrown(1), t), P_AIR.balance)[1];
            expect(y).toBeGreaterThanOrEqual(last - 1e-9);
            last = y;
        }
    });

    it("stays level in the air and over the head, a 1 cued for a count included", () => {
        for (const turns of [1, 2, 3])
            for (const length of [1, 2, 4])
                for (let i = 0; i <= 200; i++) {
                    const h = holdAt(thrown(length, turns), (length * i) / 200);
                    expect(Math.abs(h.instrument.bellAxis[1])).toBeLessThan(
                        1e-6,
                    );
                    // the top of the head is at 1.76 m
                    expect(span(h).low).toBeGreaterThanOrEqual(1.8 - 1e-6);
                }
    });

    it("turns its number of times, counterclockwise seen from above", () => {
        for (const turns of [1, 2, 3]) {
            const c = thrown(2, turns);
            let total = 0;
            let last: Vec3 | null = null;
            for (let i = 0; i <= 2400; i++) {
                const z = holdAt(c, (2 * i) / 2400).instrument.bellAxis;
                // seen from above, x to the right and -z up the page
                if (last)
                    total += Math.atan2(
                        last[2] * z[0] - last[0] * z[2],
                        last[0] * z[0] + last[2] * z[2],
                    );
                last = z;
            }
            expect(total / (2 * Math.PI)).toBeCloseTo(turns, 3);
            expect(sampleMove(PARALLEL, c, 1).turnRate).toBeCloseTo(
                turns / 2,
                9,
            );
        }
    });

    it("peaks within 5% of its own heights at its natural length: 7.25 ft, 8.75 ft and 10.5 ft", () => {
        const feet = [7.25, 8.75, 10.5];
        for (const [i, height] of feet.entries())
            for (const bpm of [90, 120, 180]) {
                const spc = 60 / bpm;
                const turns = i + 1;
                const length = naturalCounts(
                    PARALLEL,
                    { from: RIGHT_FLAT, to: OVERHEAD_FLAT, turns },
                    spc,
                );
                const c: MoveContext = {
                    length,
                    turns,
                    nudge: nudgeOf(
                        PARALLEL,
                        { from: RIGHT_FLAT, to: OVERHEAD_FLAT, turns },
                        length * spc,
                    ),
                    from: RIGHT_FLAT,
                    to: OVERHEAD_FLAT,
                };
                let peak = -Infinity;
                for (let k = 0; k <= 600; k++)
                    peak = Math.max(
                        peak,
                        pointOn(
                            holdAt(c, (length * k) / 600),
                            P_AIR.balance,
                        )[1],
                    );
                expect(
                    Math.abs(peak / FT - height) / height,
                    `a ${turns} at ${bpm} bpm peaks at ${(peak / FT).toFixed(2)} ft`,
                ).toBeLessThan(0.05);
            }
    });

    it("a number past its 3 plays as a 3's height", () => {
        expect(peakOf(6, P_AIR.peaks)).toBe(peakOf(3, P_AIR.peaks));
    });

    it("is caught exactly in overhead flat, the arms waiting up under it while it is in the air", () => {
        const c = thrown(2, 2);
        expect(sampleMove(PARALLEL, c, 2).inAir).toBe(false);
        expect(holdAt(c, 2)).toEqual(OVERHEAD_FLAT);
        for (let i = 0; i <= 100; i++) {
            const h = holdAt(c, (2 * i) / 100);
            // above the shoulders (1.4 m) all the way
            expect(h.right.wrist[1]).toBeGreaterThan(1.6);
            expect(h.left.wrist[1]).toBeGreaterThan(1.6);
        }
    });
});

describe("the throw's drive (the last half count of the prep)", () => {
    /** The rifle's turn, degrees, and its balance point's rise, meters, over the sixtieth of a count ending at `t`. */
    const stepAt = (ctx: MoveContext, t: number) => {
        const [a, b] = [t - 1 / 60, t].map((at) =>
            frameOf(sampleMove(TOSS, ctx, at).hold.instrument),
        );
        return {
            turn: (angleBetween(a.q, b.q) * 180) / Math.PI,
            rise: b.o[1] - a.o[1],
        };
    };
    const thrown = (turns: number): MoveContext => {
        const toss = { from: RIGHT_FLAT, to: RIGHT_FLAT, turns };
        return { ...toss, length: naturalCounts(TOSS, toss, 0.5) };
    };

    it("leaves the hands turning at least half as fast as it turns in the air, where the keys alone left it at a fifth", () => {
        const ctx = thrown(4);
        const before = stepAt(ctx, 0);
        const after = stepAt(ctx, 1 / 60);
        expect(before.turn / after.turn).toBeGreaterThan(0.5);
    });

    it("rises faster into the release the bigger the number, so the throw shows its size before it leaves the hands", () => {
        const rises = [1, 4, 6].map((n) => stepAt(thrown(n), 0).rise);
        expect(rises[1]).toBeGreaterThan(rises[0] * 3);
        expect(rises[2]).toBeGreaterThan(rises[1]);
    });

    it("still leaves from the release key's pose, exactly", () => {
        const last = TOSS.keys[TOSS.keys.length - 1].piece;
        const released = frameOf(
            sampleMove(TOSS, thrown(4), 0).hold.instrument,
        );
        const key = frameOf(last);
        released.o.forEach((v, i) => expect(v).toBeCloseTo(key.o[i], 9));
        expect(angleBetween(released.q, key.q)).toBeCloseTo(0, 6);
    });

    it("plays the same at every count however it is reached: a seek equals playback", () => {
        const ctx = thrown(6);
        const fresh = () => ({ ...ctx });
        for (const t of [-0.4, -0.2, -0.05, 0, 0.1])
            expect(sampleMove(TOSS, fresh(), t).hold).toEqual(
                sampleMove(TOSS, ctx, t).hold,
            );
    });
});
