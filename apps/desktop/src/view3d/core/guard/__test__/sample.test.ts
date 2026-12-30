// @vitest-environment node
import { describe, expect, it } from "vitest";
import { FOREARM, UPPER_ARM, add, dot, mul, sub } from "../../instruments/arm";
import {
    SHOULDER_L,
    SHOULDER_R,
    elbowFor,
    type Hold,
} from "../../instruments/holds";
import type { Vec3 } from "../../instruments/mesh";
import { riseFor } from "../arc";
import { angleBetween, frameOf, toFrame } from "../frame";
import { holdOf } from "../index";
import { sectionOf } from "../section";
import type { GuardMove } from "../move";
import { checkMove } from "./checkMove";
import { READY_ARMS } from "../pose";
import {
    HANDS_EARLY,
    changeSample,
    moveSpan,
    nudgeOf,
    sampleChange,
    sampleMove,
    tossTurns,
    wholeLoopCounts,
    type MoveContext,
} from "../sample";
import {
    ALONE_SPIN,
    BALANCE,
    CATCH,
    CAUGHT,
    DIP,
    HIGH,
    RELEASE,
    SPIN,
    SPIN_CENTER,
    TOSS,
    WAY_SPIN,
    tossWith,
} from "./fixtures";

const RIGHT_FLAT = holdOf("rifle", "rifle.rightFlat");
const VERTICAL = holdOf("rifle", "rifle.vertical");

const LEFT_FLAT = holdOf("rifle", "rifle.leftFlat");
/** The fixture toss's nudge step for `seconds` in the air, out of right flat and back into it. */
const nudgeStep = (seconds: number) =>
    nudgeOf(TOSS, { from: RIGHT_FLAT, to: RIGHT_FLAT }, seconds);

const ctx = (length: number, secondsPerCount = 0.5): MoveContext => ({
    length,
    nudge: nudgeStep(length * secondsPerCount),
    from: RIGHT_FLAT,
    to: RIGHT_FLAT,
});
/** The same, caught level at `CATCH`. */
const caughtCtx = (length: number, secondsPerCount = 0.5): MoveContext => ({
    ...ctx(length, secondsPerCount),
    to: CAUGHT,
});
const spinCtx = (length: number): MoveContext => ({
    length,
    from: RIGHT_FLAT,
    to: VERTICAL,
});
const balanceOf = (h: Hold): Vec3 =>
    add(h.instrument.origin, mul(h.instrument.bellAxis, BALANCE));
const close = (a: Vec3, b: Vec3, digits = 6) =>
    a.forEach((v, i) => expect(v).toBeCloseTo(b[i], digits));
const numbersOf = (v: unknown): number[] =>
    typeof v === "number"
        ? [v]
        : v && typeof v === "object"
          ? Object.values(v).flatMap(numbersOf)
          : [];
/** Whole turns of the piece's +Z about the forward axis over the air, counterclockwise as the performer sees it. */
function turnsSeen(move: GuardMove, c: MoveContext, until: number): number {
    let total = 0;
    let last: Vec3 | null = null;
    for (let i = 0; i <= 600; i++) {
        const z = sampleMove(move, c, (until * i) / 600).hold.instrument
            .bellAxis;
        // seen from behind, +X is on the left: the angle grows from left to down
        if (last)
            total += Math.atan2(
                -(last[0] * z[1] - last[1] * z[0]),
                last[0] * z[0] + last[1] * z[1],
            );
        last = z;
    }
    return total / (2 * Math.PI);
}

describe("a toss", () => {
    it("releases on the first click and is caught the cue's length later", () => {
        const L = 3;
        expect(sampleMove(TOSS, ctx(L), 0).inAir).toBe(false);
        expect(sampleMove(TOSS, ctx(L), 0.01).inAir).toBe(true);
        expect(sampleMove(TOSS, ctx(L), L - 0.01).inAir).toBe(true);
        expect(sampleMove(TOSS, ctx(L), L).inAir).toBe(false);
    });

    it("says which hands hold the piece: both in the hand, neither in the air", () => {
        const c = ctx(3);
        const both = { right: true, left: true };
        for (const t of [-0.5, -0.4, -0.25, 0, 3, 3.5, 4])
            expect(sampleMove(TOSS, c, t).on).toEqual(both);
        for (const t of [0.01, 1, 2.99])
            expect(sampleMove(TOSS, c, t).on).toEqual({
                right: false,
                left: false,
            });
    });

    it("a free hand at a key is not on the piece, nor on its way to or from one", () => {
        const free = {
            wrist: [0.2, 1.2, 0.2] as Vec3,
            fingers: [0, 0, 1] as Vec3,
        };
        const move: GuardMove = {
            ...TOSS,
            keys: [{ ...TOSS.keys[0], left: free }, TOSS.keys[1]],
        };
        const c = ctx(2);
        expect(sampleMove(move, c, -0.5).on.left).toBe(true); // right flat
        expect(sampleMove(move, c, -0.4).on.left).toBe(false);
        expect(sampleMove(move, c, -0.25).on.left).toBe(false);
        expect(sampleMove(move, c, -0.1).on).toEqual({
            right: true,
            left: false,
        });
        expect(sampleMove(move, c, 0).on.left).toBe(true); // the release key
    });

    it("starts in the position before and is caught in the position after, with no settle", () => {
        const c = { ...ctx(2), to: VERTICAL };
        expect(sampleMove(TOSS, c, -0.5).hold).toEqual(RIGHT_FLAT);
        expect(sampleMove(TOSS, c, 2).hold).toEqual(VERTICAL);
        expect(sampleMove(TOSS, c, 3).hold).toEqual(VERTICAL);
        expect(sampleMove(TOSS, c, 1.5).hold.state).toBe("rifle.vertical");
        // an instant before the catch the piece is where the position has it
        const before = sampleMove(TOSS, c, 2 - 1e-7).hold;
        close(before.instrument.origin, VERTICAL.instrument.origin, 4);
        close(before.instrument.bellAxis, VERTICAL.instrument.bellAxis, 4);
        close(before.instrument.capsAxis, VERTICAL.instrument.capsAxis, 4);
        expect(moveSpan(TOSS, 2)).toEqual({ lead: 0.5, total: 2.5 });
        expect(moveSpan(TOSS, 4)).toEqual({ lead: 0.5, total: 4.5 });
    });

    it("goes through its prep keys and leaves from the release key", () => {
        const dip = sampleMove(TOSS, ctx(2), -0.25).hold;
        close(dip.instrument.origin, DIP);
        const release = sampleMove(TOSS, ctx(2), 0).hold;
        close(release.instrument.origin, RELEASE);
        close(release.instrument.bellAxis, [1, 0, 0]);
        // just after the release the piece has barely left it
        const after = sampleMove(TOSS, ctx(2), 0.001).hold;
        expect(
            Math.hypot(...sub(after.instrument.origin, RELEASE)),
        ).toBeLessThan(0.01);
    });

    it("rises by riseFor for its number, between the heights it leaves from and lands at", () => {
        const c = caughtCtx(2); // two counts in the air at 0.5 s a count
        // a second in the air is over twice a single's time: the most nudge
        expect(c.nudge).toBe(2);
        const ends: [number, number] = [RELEASE[1], CATCH[1]];
        const mid = balanceOf(sampleMove(TOSS, c, 1).hold);
        const line = (RELEASE[1] + CATCH[1]) / 2;
        expect(mid[1] - line).toBeCloseTo(riseFor(1, 2, ends), 6);
        expect(mid[0]).toBeCloseTo(RELEASE[0] + BALANCE, 6);
        // a single: about 5 ft off the floor, a little higher for a second in the air
        expect(mid[1] / 0.3048).toBeGreaterThan(5);
        expect(mid[1] / 0.3048).toBeLessThan(5.2);
    });

    it("turns exactly once in the air", () => {
        const c = caughtCtx(2);
        expect(turnsSeen(TOSS, c, 2)).toBeCloseTo(1, 6);
        expect(sampleMove(TOSS, c, 1).turnRate).toBeCloseTo(0.5, 9); // one turn in two counts
        expect(sampleMove(TOSS, c, 1).plane).toBe("toaster");
        close(sampleMove(TOSS, c, 2).hold.instrument.bellAxis, [1, 0, 0]);
        expect(sampleMove(TOSS, c, 0).turnRate).toBe(0);
        expect(sampleMove(TOSS, c, 2.5).turnRate).toBe(0);
    });

    it("turns its number of times when the move takes its turns from the cue, the way its sign says", () => {
        const numbered = tossWith({ turns: "setting" });
        expect(tossTurns(numbered, 4)).toBe(4);
        expect(tossTurns(numbered, undefined)).toBe(1);
        expect(tossTurns(numbered, 40)).toBe(10);
        expect(tossTurns(tossWith({ turns: "setting", turnSign: -1 }), 3)).toBe(
            -3,
        );
        expect(tossTurns(TOSS, 7)).toBe(1); // its own turns, whatever the cue says
        const c = { ...caughtCtx(3), turns: 4 };
        expect(turnsSeen(numbered, c, 3)).toBeCloseTo(4, 6);
        expect(sampleMove(numbered, c, 1).turnRate).toBeCloseTo(4 / 3, 9);
        // the same air, however many turns: only the spin is faster
        expect(turnsSeen(numbered, { ...c, turns: 6 }, 3)).toBeCloseTo(6, 6);
    });

    it("a positive turn in the toaster plane is counterclockwise as the performer sees it: the tip, starting on the performer's left, goes down first", () => {
        // an eighth of the air is an eighth of a turn
        const tip = sampleMove(TOSS, caughtCtx(1), 0.125).hold.instrument
            .bellAxis;
        expect(tip[0]).toBeGreaterThan(0.5); // still to the left
        expect(tip[1]).toBeLessThan(-0.5); // and now pointing down
        expect(tip[2]).toBeCloseTo(0, 9); // in the plane across the body
        const back = tossWith({ turns: -1 });
        const other = sampleMove(back, caughtCtx(1), 0.125).hold.instrument
            .bellAxis;
        expect(other[1]).toBeGreaterThan(0.5); // a negative turn takes it up first
    });

    it("a positive turn in the parallel plane is counterclockwise seen from above: a tip that points forward goes to the performer's left first", () => {
        const flat = (origin: Vec3) => ({
            origin,
            bellAxis: [0, 0, 1] as Vec3,
            capsAxis: [0, 1, 0] as Vec3,
        });
        const move: GuardMove = {
            ...TOSS,
            keys: [{ ...TOSS.keys[1], piece: flat(RELEASE) }],
            air: { ...TOSS.air!, plane: "parallel" },
        };
        const c = {
            ...caughtCtx(1),
            to: { ...CAUGHT, instrument: flat(CATCH) },
        };
        const tip = sampleMove(move, c, 0.125).hold.instrument.bellAxis;
        expect(tip[0]).toBeGreaterThan(0.5); // +X is the performer's left
        expect(tip[1]).toBeCloseTo(0, 9); // level all the way round
        expect(sampleMove(move, c, 0.5).plane).toBe("parallel");
    });

    it("a positive turn in the 45 plane is counterclockwise seen from above too", () => {
        const move = tossWith({ plane: "45" });
        // the tip starts on the performer's left: an eighth of a turn takes it back, behind the plane across the body
        const tip = sampleMove(move, caughtCtx(1), 0.125).hold.instrument
            .bellAxis;
        expect(tip[2]).toBeLessThan(-0.3);
        expect(tip[0]).toBeGreaterThan(0.5);
    });

    it("stays in its plane when the catch position is rolled from the release: the swing joins the turns", () => {
        // released level, caught upright with its top turned to the performer
        const c = { ...ctx(2), to: VERTICAL };
        for (let t = 0; t <= 2; t += 1 / 30)
            expect(
                sampleMove(TOSS, c, t).hold.instrument.bellAxis[2],
            ).toBeCloseTo(0, 9);
    });

    it("plays a cue shorter than a count at a count", () => {
        const short = { ...ctx(1), length: 0.5 };
        for (const t of [-0.5, -0.1, 0.3, 0.9, 1, 2])
            expect(sampleMove(TOSS, short, t)).toEqual(
                sampleMove(TOSS, ctx(1), t),
            );
        expect(sampleMove(TOSS, short, 0.75).inAir).toBe(true);
        expect(moveSpan(TOSS, 0.5)).toEqual({ lead: 0.5, total: 1.5 });
    });

    it("survives 40 bpm at length 6 and 220 bpm at length 1", () => {
        const ends: [number, number] = [RELEASE[1], CATCH[1]];
        for (const [bpm, L] of [
            [40, 6],
            [220, 1],
        ] as const) {
            const c = caughtCtx(L, 60 / bpm);
            const rise = riseFor(1, c.nudge ?? 0, ends);
            for (let t = -0.5; t <= L + 1; t += 1 / 60) {
                const s = sampleMove(TOSS, c, t);
                expect(numbersOf(s).every(Number.isFinite)).toBe(true);
            }
            const top = balanceOf(sampleMove(TOSS, c, L / 2).hold);
            expect(top[1] - (RELEASE[1] + CATCH[1]) / 2).toBeCloseTo(rise, 6);
            expect(turnsSeen(TOSS, c, L)).toBeCloseTo(1, 6);
        }
    });

    it("moves the hands to the ready pose while the piece is up, and looks up", () => {
        const s = sampleMove(TOSS, ctx(4), 2).hold; // mid-air of four counts
        close(s.right.wrist, [-0.2, 1.3, 0.28]);
        close(s.left.wrist, [0.2, 1.3, 0.28]);
        // the eyes follow the piece (`eyes.ts`); a move that keeps its own head keeps it
        expect(s.head!.pitch).toBeGreaterThan(15);
        const own = { ...TOSS, air: { ...TOSS.air!, eyes: false } };
        expect(sampleMove(own, ctx(4), 2).hold.head).toEqual({
            pitch: 25,
            roll: 0,
            yaw: 0,
        });
        expect(sampleMove(TOSS, ctx(4), 0).hold.head).toBeUndefined();
    });

    it("has the hands on the catch position's grips a quarter count before the piece lands, and still", () => {
        expect(HANDS_EARLY).toBe(0.25);
        for (const L of [1, 2, 4]) {
            const c = { ...ctx(L), to: VERTICAL };
            for (const t of [L - 0.25, L - 0.2, L - 0.1, L - 1e-9]) {
                const s = sampleMove(TOSS, c, t);
                expect(s.inAir).toBe(true);
                expect(s.on).toEqual({ right: false, left: false });
                for (const side of ["right", "left"] as const) {
                    close(s.hold[side].wrist, VERTICAL[side].wrist);
                    // a hold's own elbow is rounded to the millimeter
                    close(s.hold[side].elbow, VERTICAL[side].elbow, 2);
                    close(s.hold[side].fingers, VERTICAL[side].fingers);
                }
            }
            // and not long before: just ahead of that they are still on their way
            const early = sampleMove(TOSS, c, L - 0.4).hold;
            expect(
                Math.hypot(...sub(early.left.wrist, VERTICAL.left.wrist)),
            ).toBeGreaterThan(0.01);
        }
    });

    it("with a short prep keeps the prep's end and drops its start; with none, leaves from the position", () => {
        // a quarter count: the time it takes to leave the position (to the first key), so it gets to the release
        const quarter = { ...ctx(2), prep: 0.25 };
        expect(moveSpan(TOSS, 2, 0.25)).toEqual({ lead: 0.25, total: 2.25 });
        expect(sampleMove(TOSS, quarter, -0.25).hold).toEqual(RIGHT_FLAT);
        expect(sampleMove(TOSS, quarter, -0.3).hold).toEqual(RIGHT_FLAT);
        close(sampleMove(TOSS, quarter, 0).hold.instrument.origin, RELEASE);
        // on the way it is between the position and where the keys are at that moment, not at the key
        const mid = sampleMove(TOSS, quarter, -0.125).hold.instrument.origin;
        const keys = sampleMove(TOSS, ctx(2), -0.125).hold.instrument.origin;
        close(mid, mul(add(RIGHT_FLAT.instrument.origin, keys), 0.5));
        // an eighth: half the time it takes to leave the position, so it is released half out of it
        const eighth = { ...ctx(2), prep: 0.125 };
        const release = sampleMove(TOSS, eighth, 0).hold.instrument.origin;
        close(release, mul(add(RIGHT_FLAT.instrument.origin, RELEASE), 0.5));
        // the air starts where the hands left it
        const after = sampleMove(TOSS, eighth, 1e-6).hold.instrument.origin;
        close(after, release, 4);
        const none = { ...ctx(2), prep: 0 };
        expect(moveSpan(TOSS, 2, 0)).toEqual({ lead: 0, total: 2 });
        expect(sampleMove(TOSS, none, 0).hold).toEqual(RIGHT_FLAT);
        close(
            sampleMove(TOSS, none, 1e-6).hold.instrument.origin,
            RIGHT_FLAT.instrument.origin,
            4,
        );
        expect(sampleMove(TOSS, none, 0.5).inAir).toBe(true);
        // more time than the lead changes nothing
        expect(sampleMove(TOSS, { ...ctx(2), prep: 3 }, -0.3)).toEqual(
            sampleMove(TOSS, ctx(2), -0.3),
        );
    });

    it("waits with the shared arms when a toss gives none, and a toss may give one arm of its own", () => {
        const reach = UPPER_ARM + FOREARM;
        const up: Vec3 = [SHOULDER_L[0], SHOULDER_L[1] + reach, SHOULDER_L[2]];
        const down: Vec3 = [
            SHOULDER_R[0],
            SHOULDER_R[1] - reach,
            SHOULDER_R[2],
        ];
        // no `ready` at all: both arms wait as every toss's do
        const { ready: _, ...air } = TOSS.air!;
        const plain = sampleMove({ ...TOSS, air }, ctx(4), 2).hold;
        close(plain.left.wrist, up, 3);
        close(plain.right.wrist, down, 3);
        // its eyes still follow the piece; with them kept still the head is as it was
        expect(plain.head!.pitch).toBeGreaterThan(15);
        expect(
            sampleMove({ ...TOSS, air: { ...air, eyes: false } }, ctx(4), 2)
                .hold.head,
        ).toBeUndefined();
        // the left arm its own, the right left out
        const own = sampleMove(
            tossWith({ ready: { left: TOSS.air!.ready!.left } }),
            ctx(4),
            2,
        ).hold;
        close(own.left.wrist, [0.2, 1.3, 0.28]);
        close(own.right.wrist, down, 3);
        expect(READY_ARMS.left).toMatchObject({ fingers: [0, 1, 0] });
    });
});

describe("a hand on the piece", () => {
    it("has its wrist the palm's length back from the grip point, along the fingers", () => {
        const h = sampleMove(TOSS, ctx(2), 0).hold;
        const z = h.instrument.bellAxis;
        for (const [arm, on] of [
            [h.right, 0],
            [h.left, 0.36],
        ] as const) {
            const grip = add(h.instrument.origin, mul(z, on));
            close(add(arm.wrist, mul(arm.fingers, 0.075)), grip);
            expect(Math.hypot(...arm.fingers)).toBeCloseTo(1, 9);
            // by default the hand reaches across the piece
            expect(dot(arm.fingers, z)).toBeCloseTo(0, 9);
        }
    });

    it("takes the fingers the key gives it", () => {
        const under = { on: 0, fingers: [0, 1, 0] as Vec3 };
        const move: GuardMove = {
            ...TOSS,
            keys: [{ ...TOSS.keys[1], right: under }],
        };
        const h = sampleMove(move, ctx(2), 0).hold;
        close(h.right.fingers, [0, 1, 0]);
        close(h.right.wrist, sub(RELEASE, [0, 0.075, 0])); // under the piece
    });

    it("bends the elbow out to its side and down unless the key says where", () => {
        const h = sampleMove(TOSS, ctx(2), 0).hold;
        expect(h.right.elbow).toEqual(
            elbowFor(SHOULDER_R, h.right.wrist, [-1, -0.5, 0]),
        );
        expect(h.left.elbow).toEqual(
            elbowFor(SHOULDER_L, h.left.wrist, [1, -0.5, 0]),
        );
        const up: Vec3 = [-1, 1, 0];
        const move: GuardMove = {
            ...TOSS,
            keys: [{ ...TOSS.keys[1], right: { on: 0, out: up } }],
        };
        const lifted = sampleMove(move, ctx(2), 0).hold.right;
        expect(lifted.elbow).toEqual(elbowFor(SHOULDER_R, lifted.wrist, up));
        expect(lifted.elbow[1]).toBeGreaterThan(h.right.elbow[1]);
    });
});

describe("a spin", () => {
    const tip = (length: number, t: number) =>
        sampleMove(SPIN, spinCtx(length), t).hold.instrument.bellAxis;

    it("loops its keys for the cue's length", () => {
        close(tip(4, 0.5), [0, -1, 0]); // from the left, down first
        close(tip(4, 1), [-1, 0, 0]); // to the performer's right on count 1
        close(tip(4, 1.5), [0, 1, 0]); // up
        close(tip(4, 2), [1, 0, 0]); // back where it started on count 2
        close(tip(4, 3), [-1, 0, 0]); // and round again
        const s = sampleMove(SPIN, spinCtx(4), 1.2);
        close(s.hold.instrument.origin, SPIN_CENTER);
        expect(s.inAir).toBe(false);
        expect(s.plane).toBe("toaster");
        expect(s.turnRate).toBeCloseTo(0.5, 6); // half a turn a count, counterclockwise
    });

    it("spins whole loops only: an odd length spins one count less and holds", () => {
        close(tip(3, 1), [-1, 0, 0]);
        close(tip(3, 2), [1, 0, 0]);
        close(tip(3, 2.5), [1, 0, 0]); // standing still on the third count
        expect(sampleMove(SPIN, spinCtx(3), 2.5).turnRate).toBe(0);
        expect(sampleMove(SPIN, spinCtx(3), 1.5).turnRate).toBeCloseTo(0.5, 6);
    });

    it("blends in from the position before over a quarter count and out to the one after", () => {
        const c = spinCtx(4);
        expect(sampleMove(SPIN, c, 0).hold).toEqual(RIGHT_FLAT);
        const start = sampleMove(SPIN, c, 0.125).hold.instrument.origin;
        close(start, mul(add(RIGHT_FLAT.instrument.origin, SPIN_CENTER), 0.5));
        close(sampleMove(SPIN, c, 0.25).hold.instrument.origin, SPIN_CENTER);
        close(sampleMove(SPIN, c, 3.75).hold.instrument.origin, SPIN_CENTER);
        const end = sampleMove(SPIN, c, 3.875).hold.instrument.origin;
        close(end, mul(add(VERTICAL.instrument.origin, SPIN_CENTER), 0.5));
        expect(sampleMove(SPIN, c, 4).hold).toEqual(VERTICAL);
        expect(sampleMove(SPIN, c, 5).hold).toEqual(VERTICAL);
        // both hands can stay on the rifle through the blends, and do
        for (const t of [0, 0.125, 0.25, 2, 3.875, 4])
            expect(sampleMove(SPIN, c, t).on).toEqual({
                right: true,
                left: true,
            });
        expect(moveSpan(SPIN, 4)).toEqual({ lead: 0, total: 5 });
    });

    it("keeps both hands on the turning pole", () => {
        for (let t = 0.25; t <= 3.75; t += 0.05) {
            const h = sampleMove(SPIN, spinCtx(4), t).hold;
            const z = h.instrument.bellAxis;
            close(
                add(h.right.wrist, mul(h.right.fingers, 0.075)),
                add(SPIN_CENTER, mul(z, -0.1)),
            );
            close(
                add(h.left.wrist, mul(h.left.fingers, 0.075)),
                add(SPIN_CENTER, mul(z, 0.1)),
            );
        }
    });
});

describe("a spin without `enters` that has a way for one position", () => {
    const way = WAY_SPIN.ways!.positions[0];
    const at = (
        move: GuardMove,
        from: Hold,
        to: Hold,
        length: number,
        t: number,
    ) => sampleMove(move, { length, from, to }, t);
    /** The pose a list of keys has at one of its own keys' times, as a hold. */
    const keyed = (key: (typeof way.in)[number]) =>
        sampleMove(
            { ...SPIN, keys: [key, { ...key, at: key.at + 1 }], loop: 1 },
            { length: 4, from: HIGH, to: HIGH },
            2,
        ).hold.instrument;

    /** Whether two pieces are on the same line, origin and direction. */
    const sameLine = (a: Hold["instrument"], b: Hold["instrument"]) =>
        [...a.origin, ...a.bellAxis].every(
            (v, i) => Math.abs(v - [...b.origin, ...b.bellAxis][i]) < 1e-6,
        );

    it("passes the keys' checks: a spin needs no `enters` to have ways", () => {
        expect(WAY_SPIN.enters).toBeUndefined();
        checkMove(WAY_SPIN, { from: HIGH, to: HIGH, lengths: [2, 4] });
    });

    it("out of and into that position it turns from the first click to the last, with no loop between when the cue is as long as its ways", () => {
        expect(wholeLoopCounts(WAY_SPIN, { from: HIGH, to: HIGH })).toBe(2);
        expect(at(WAY_SPIN, HIGH, HIGH, 2, 0).hold).toEqual(HIGH);
        expect(at(WAY_SPIN, HIGH, HIGH, 2, 2).hold).toEqual(HIGH);
        for (const t of [0.05, 0.5, 0.95, 1.05, 1.5, 1.95])
            expect(at(WAY_SPIN, HIGH, HIGH, 2, t).turnRate).toBeCloseTo(1, 6);
        // the way's own keys, at their own times: in, then out
        for (const key of way.in.slice(1, -1))
            expect(at(WAY_SPIN, HIGH, HIGH, 2, key.at).hold.instrument).toEqual(
                keyed(key),
            );
        for (const key of way.out.slice(1, -1))
            expect(
                at(WAY_SPIN, HIGH, HIGH, 2, 1 + key.at).hold.instrument,
            ).toEqual(keyed(key));
    });

    it("with room it loops between its ways, whole loops, and is in the position early for what is left", () => {
        // in 1, one loop of 2, out 1, and half a count already in the position
        const rate = (t: number) => at(WAY_SPIN, HIGH, HIGH, 4.5, t).turnRate;
        expect(rate(0.5)).toBeCloseTo(1, 6);
        expect(rate(2)).toBeCloseTo(0.5, 6);
        expect(rate(3.5)).toBeCloseTo(1, 6);
        expect(rate(4.25)).toBe(0);
        expect(
            sameLine(
                at(WAY_SPIN, HIGH, HIGH, 4.5, 4.25).hold.instrument,
                HIGH.instrument,
            ),
        ).toBe(true);
    });

    it("a way at one end leaves the other its quarter-count blend", () => {
        expect(wholeLoopCounts(WAY_SPIN, { from: HIGH, to: VERTICAL })).toBe(1);
        expect(wholeLoopCounts(WAY_SPIN, { from: VERTICAL, to: HIGH })).toBe(1);
        // in over a count, one loop, and into vertical over the cue's last quarter count
        const inThenBlend = (t: number) => at(WAY_SPIN, HIGH, VERTICAL, 3, t);
        expect(inThenBlend(0.5).hold.instrument).toEqual(keyed(way.in[2]));
        expect(inThenBlend(0.5).turnRate).toBeCloseTo(1, 6);
        expect(inThenBlend(2).turnRate).toBeCloseTo(0.5, 6);
        expect(inThenBlend(3).hold).toEqual(VERTICAL);
        // the blend only reaches into the last quarter count
        expect(
            sameLine(
                inThenBlend(2.7).hold.instrument,
                at(SPIN, VERTICAL, VERTICAL, 4, 1.7).hold.instrument,
            ),
        ).toBe(true);
        expect(
            sameLine(
                inThenBlend(2.9).hold.instrument,
                at(SPIN, VERTICAL, VERTICAL, 4, 1.9).hold.instrument,
            ),
        ).toBe(false);
        // out of vertical by the blend, and out to the position by its way
        const blendThenOut = (t: number) => at(WAY_SPIN, VERTICAL, HIGH, 3, t);
        expect(blendThenOut(0).hold).toEqual(VERTICAL);
        expect(blendThenOut(2.5).hold.instrument).toEqual(keyed(way.out[2]));
        expect(blendThenOut(2.5).turnRate).toBeCloseTo(1, 6);
        expect(blendThenOut(3).hold).toEqual(HIGH);
    });

    it("and a position in `entersFor` its plain change, beside the way", () => {
        const both: GuardMove = {
            ...WAY_SPIN,
            entersFor: { "rifle.vertical": 0.5 },
        };
        expect(wholeLoopCounts(both, { from: VERTICAL, to: HIGH })).toBe(1.5);
        expect(wholeLoopCounts(both, { from: HIGH, to: VERTICAL })).toBe(1.5);
        expect(wholeLoopCounts(both, { from: VERTICAL, to: VERTICAL })).toBe(3);
        // half a count changing with nothing turning, then the way out
        const s = (t: number) => at(both, VERTICAL, HIGH, 1.5, t);
        expect(s(0.25).turnRate).toBe(0);
        expect(s(0.5).hold.instrument.origin[1]).toBeCloseTo(SPIN_CENTER[1], 6);
        expect(s(1).turnRate).toBeCloseTo(1, 6);
        expect(s(1).hold.instrument).toEqual(keyed(way.out[2]));
        expect(s(1.5).hold).toEqual(HIGH);
    });

    it("between two positions it has no way for, and in a cue with no room for its ways, it samples as the spin without them", () => {
        const same = (from: Hold, to: Hold, length: number) => {
            for (let t = 0; t <= length + 1; t += 1 / 16)
                expect(at(WAY_SPIN, from, to, length, t)).toEqual(
                    at(SPIN, from, to, length, t),
                );
        };
        same(RIGHT_FLAT, VERTICAL, 4);
        same(VERTICAL, VERTICAL, 3);
        // two ways of a count each do not fit a count and a half
        same(HIGH, HIGH, 1.5);
        // and one way does not fit half a count
        same(HIGH, VERTICAL, 0.5);
    });
});

describe("a way that is the only one and meets the loop partway (`inAlone`, `outAlone`)", () => {
    const at = (
        move: GuardMove,
        from: Hold,
        to: Hold,
        length: number,
        t: number,
    ) => sampleMove(move, { length, from, to }, t);
    const sameLine = (a: Hold["instrument"], b: Hold["instrument"]) =>
        [...a.origin, ...a.bellAxis].every(
            (v, i) => Math.abs(v - [...b.origin, ...b.bellAxis][i]) < 1e-6,
        );
    /** The loop's own pose at count `x` of the loop, well inside a long cue. */
    const loopAt = (x: number) =>
        at(SPIN, VERTICAL, VERTICAL, 8, 2 + x).hold.instrument;

    it("passes the keys' checks", () => {
        checkMove(ALONE_SPIN, { from: HIGH, to: HIGH, lengths: [2] });
    });

    it("a lone way in is followed by the rest of the loop it joined: no standing in a cue of the way and that rest", () => {
        // a count of way and the loop's second count
        expect(wholeLoopCounts(ALONE_SPIN, { from: HIGH, to: VERTICAL })).toBe(
            2,
        );
        const s = (t: number) => at(ALONE_SPIN, HIGH, VERTICAL, 2, t);
        expect(s(0).hold).toEqual(HIGH);
        // the way's own middle key: a quarter of the way round, half way down
        expect(s(0.5).hold.instrument.origin[1]).toBeCloseTo(
            SPIN_CENTER[1] + 0.125,
            6,
        );
        for (const t of [0.25, 0.75, 1.25, 1.5])
            expect(s(t).turnRate).toBeCloseTo(0.5, 6);
        // the loop's own keys from the count it joined at
        expect(sameLine(s(1.25).hold.instrument, loopAt(1.25))).toBe(true);
        expect(sameLine(s(1.5).hold.instrument, loopAt(1.5))).toBe(true);
        expect(s(2).hold).toEqual(VERTICAL);
        // the same spin without it plays its way to the handover and stands
        expect(at(WAY_SPIN, HIGH, VERTICAL, 2, 1.5).turnRate).toBe(0);
    });

    it("with more room it plays whole loops after that rest", () => {
        const s = (t: number) => at(ALONE_SPIN, HIGH, VERTICAL, 4, t);
        expect(sameLine(s(1.5).hold.instrument, loopAt(1.5))).toBe(true);
        expect(sameLine(s(2.5).hold.instrument, loopAt(0.5))).toBe(true);
        expect(s(3.5).turnRate).toBeCloseTo(0.5, 6);
    });

    it("a lone way out ends on the cue's last click, the loop's first part before it", () => {
        expect(wholeLoopCounts(ALONE_SPIN, { from: VERTICAL, to: HIGH })).toBe(
            2,
        );
        const s = (t: number) => at(ALONE_SPIN, VERTICAL, HIGH, 2, t);
        expect(s(0).hold).toEqual(VERTICAL);
        // past the blend, the loop's own first count
        expect(sameLine(s(0.5).hold.instrument, loopAt(0.5))).toBe(true);
        expect(sameLine(s(0.75).hold.instrument, loopAt(0.75))).toBe(true);
        // then the way, to the last click
        expect(s(1.5).hold.instrument.origin[1]).toBeCloseTo(
            SPIN_CENTER[1] + 0.125,
            6,
        );
        expect(s(1.9).turnRate).toBeCloseTo(0.5, 6);
        expect(s(2).hold).toEqual(HIGH);
        // without it the way out plays first and the performer is there early
        expect(at(WAY_SPIN, VERTICAL, HIGH, 2, 1.5).turnRate).toBe(0);
    });

    it("what a cue has over that it stands in the first key before it turns, never after the way out", () => {
        // a count to spare in three: standing, the loop's first count, the way
        const s = (t: number) => at(ALONE_SPIN, VERTICAL, HIGH, 3, t);
        expect(s(0.75).turnRate).toBe(0);
        expect(sameLine(s(0.75).hold.instrument, loopAt(0))).toBe(true);
        expect(sameLine(s(1.5).hold.instrument, loopAt(0.5))).toBe(true);
        expect(s(2.9).turnRate).toBeCloseTo(0.5, 6);
        // two more counts: a whole loop first, and no standing
        const long = (t: number) => at(ALONE_SPIN, VERTICAL, HIGH, 4, t);
        expect(sameLine(long(1.5).hold.instrument, loopAt(1.5))).toBe(true);
        expect(sameLine(long(2.5).hold.instrument, loopAt(0.5))).toBe(true);
        expect(long(3.9).turnRate).toBeCloseTo(0.5, 6);
    });

    it("leaves a spin with a way at both ends, and a cue too short for the lone way, as they were", () => {
        const same = (
            from: Hold,
            to: Hold,
            length: number,
            like: GuardMove,
        ) => {
            for (let t = 0; t <= length + 1; t += 1 / 16)
                expect(at(ALONE_SPIN, from, to, length, t)).toEqual(
                    at(like, from, to, length, t),
                );
        };
        same(HIGH, HIGH, 2, WAY_SPIN);
        same(HIGH, HIGH, 4, WAY_SPIN);
        same(RIGHT_FLAT, VERTICAL, 4, SPIN);
        // a count of way and a count of loop do not fit a count and a half
        same(HIGH, VERTICAL, 1.5, SPIN);
        same(VERTICAL, HIGH, 1.5, SPIN);
    });
});

describe("a change between two positions", () => {
    it("a change keeps both hands on the piece", () => {
        const mid = sampleChange(RIGHT_FLAT, VERTICAL, 0.5);
        const [a, b, m] = [RIGHT_FLAT, VERTICAL, mid].map((h) =>
            frameOf(h.instrument),
        );
        for (const side of ["right", "left"] as const) {
            const from = toFrame(a, RIGHT_FLAT[side].wrist);
            const to = toFrame(b, VERTICAL[side].wrist);
            close(toFrame(m, mid[side].wrist), mul(add(from, to), 0.5));
        }
        close(
            mid.instrument.origin,
            mul(
                add(RIGHT_FLAT.instrument.origin, VERTICAL.instrument.origin),
                0.5,
            ),
        );
    });

    it("is the first position at 0 and the second at 1", () => {
        expect(sampleChange(RIGHT_FLAT, VERTICAL, 0)).toEqual(RIGHT_FLAT);
        expect(sampleChange(RIGHT_FLAT, VERTICAL, 1)).toEqual(VERTICAL);
        expect(sampleChange(RIGHT_FLAT, VERTICAL, 0.3).state).toBe(
            "rifle.vertical",
        );
    });

    it("turns the piece the short way, eased at both ends", () => {
        const turnAt = (u: number) =>
            angleBetween(
                frameOf(RIGHT_FLAT.instrument).q,
                frameOf(sampleChange(RIGHT_FLAT, VERTICAL, u).instrument).q,
            );
        const whole = turnAt(1);
        expect(whole).toBeGreaterThan(Math.PI / 2 - 1e-6); // level to upright, at least
        expect(whole).toBeLessThan(Math.PI);
        expect(turnAt(0.5)).toBeCloseTo(whole / 2, 6);
        // smoothstep: a tenth of the time is 2.8% of the turn
        expect(turnAt(0.1)).toBeCloseTo(whole * 0.028, 6);
        const tip = sampleChange(RIGHT_FLAT, VERTICAL, 0.37).instrument
            .bellAxis;
        expect(Math.hypot(...tip)).toBeCloseTo(1, 9);
    });

    it("a hand on top of the rifle in one flat and under it in the other goes round the wood, not through it (owner, 2026-12-12)", () => {
        const section = sectionOf("rifle")!;
        for (const [from, to] of [
            [RIGHT_FLAT, LEFT_FLAT],
            [LEFT_FLAT, RIGHT_FLAT],
        ])
            for (let i = 1; i < 120; i++) {
                const { hold, on } = changeSample(from, to, i / 120);
                const frame = frameOf(hold.instrument);
                // one hand always has the rifle
                expect(on.right || on.left).toBe(true);
                for (const side of ["right", "left"] as const) {
                    const arm = hold[side];
                    const c = toFrame(
                        frame,
                        add(arm.wrist, mul(arm.fingers, 0.075)),
                    );
                    const s = section(c[2]);
                    const inside =
                        Math.abs(c[0]) < s.half &&
                        c[1] < s.top &&
                        c[1] > s.bottom;
                    expect(inside, `${side} at ${i}/120`).toBe(false);
                    // off the rifle, it is clear of the wood by a hand's thickness
                    if (!on[side]) {
                        const clear = Math.max(
                            Math.abs(c[0]) - s.half,
                            c[1] - s.top,
                            s.bottom - c[1],
                        );
                        expect(clear, `${side} at ${i}/120`).toBeGreaterThan(0);
                    }
                }
            }
        // each hand is off the rifle for its own half of the change, the one on top first
        expect(changeSample(RIGHT_FLAT, LEFT_FLAT, 0.25).on).toEqual({
            right: true,
            left: false,
        });
        expect(changeSample(RIGHT_FLAT, LEFT_FLAT, 0.75).on).toEqual({
            right: false,
            left: true,
        });
        expect(changeSample(LEFT_FLAT, RIGHT_FLAT, 0.25).on).toEqual({
            right: false,
            left: true,
        });
        // halfway round, a hand's middle is beside the wood, a hand's thickness clear
        const mid = changeSample(RIGHT_FLAT, LEFT_FLAT, 0.25).hold;
        const c = toFrame(
            frameOf(mid.instrument),
            add(mid.left.wrist, mul(mid.left.fingers, 0.075)),
        );
        expect(Math.abs(c[0]) - section(c[2]).half).toBeGreaterThan(0.025);
    });

    it("a hand that keeps its face is carried as before, and says so", () => {
        expect(changeSample(RIGHT_FLAT, VERTICAL, 0.5).on).toEqual({
            right: true,
            left: true,
        });
        expect(changeSample(RIGHT_FLAT, VERTICAL, 0.5).hold).toEqual(
            sampleChange(RIGHT_FLAT, VERTICAL, 0.5),
        );
    });
});
