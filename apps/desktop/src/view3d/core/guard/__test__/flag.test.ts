// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    ELBOW_HEIGHT,
    FOREARM,
    SHOULDER_L,
    SHOULDER_R,
    UPPER_ARM,
    add,
    dot,
    mul,
    sub,
} from "../../instruments/arm";
import { hold, type Hold } from "../../instruments/holds";
import type { Vec3 } from "../../instruments/mesh";
import {
    GUARD_FAMILIES,
    guardMoveOf,
    guardPositionOf,
    holdOf,
    type HoldRef,
} from "../index";
import { palmOf, poseOfHold } from "../pose";
import {
    naturalCounts,
    sampleMove,
    wholeLoopCounts,
    type MoveContext,
} from "../sample";
import { checkMove, shortPreps } from "./checkMove";

const POSITIONS = GUARD_FAMILIES.flag.positions;
/** Every hold a flag performer can be in: the default and each position. */
const REFS: HoldRef[] = ["up", ...(Object.keys(POSITIONS) as HoldRef[])];
const position = (id: string): Hold => holdOf("flag", `flag.${id}`);
const UP = holdOf("flag", "up");
const RIGHT_SHOULDER = position("rightShoulder");
const SPIN = guardMoveOf("builtin:flag.dropSpin")!;
/** How high the tab is while the pole spins about it. */
const SPIN_HEIGHT = 1.1;
/** Along the pole from the model's origin (guard.ts): the bottom cap and the tip. */
const BOTTOM_CAP = -0.6;
const TIP = 1.23;
/** The tape where the silk starts. */
const TAB = 0.345;
const DEG = 180 / Math.PI;

const dist = (a: Vec3, b: Vec3) => Math.hypot(...sub(a, b));
/** The point `on` meters up `h`'s pole from its origin. */
const along = (h: Hold, on: number): Vec3 =>
    add(h.instrument.origin, mul(h.instrument.bellAxis, on));
/** How far from upright `h`'s pole leans, degrees. */
const lean = (h: Hold) => Math.acos(h.instrument.bellAxis[1]) * DEG;
/** How far up the pole from its origin a hand's wrist is. */
const station = (h: Hold, arm: Hold["right"]) =>
    dot(sub(arm.wrist, h.instrument.origin), h.instrument.bellAxis);
/** How far a wrist is from the pole, end to end. */
function offPole(h: Hold, wrist: Vec3): number {
    const d = sub(wrist, h.instrument.origin);
    const z = h.instrument.bellAxis;
    const on = dot(d, z);
    const past = Math.max(BOTTOM_CAP - on, 0, on - TIP);
    return Math.hypot(...sub(d, mul(z, on)), past);
}

describe("the flag's positions", () => {
    it("are the ten of the first move set and the overhead flat", () => {
        expect(Object.keys(POSITIONS)).toEqual([
            "flag.carry",
            "flag.rightShoulder",
            "flag.leftShoulder",
            "flag.frontAngle",
            "flag.backAngle",
            "flag.rightAngle",
            "flag.leftAngle",
            "flag.flatRight",
            "flag.flatLeft",
            "flag.slam",
            "flag.overheadFlat",
        ]);
    });

    it("carry is the default: a flag performer with no Position cue stands in it, in every horn state", () => {
        expect(GUARD_FAMILIES.flag.defaultPosition).toBe("flag.carry");
        expect(UP).toBe(POSITIONS["flag.carry"]);
        for (const state of ["carry", "trail"] as const) {
            const { state: own, ...rest } = hold("flag", state);
            const { state: _up, ...same } = UP;
            expect(own).toBe(state);
            expect(rest).toEqual(same);
        }
    });

    it("carry: the pole upright at the right side, its cap just off the ground, the right hand at the tab by the hip, the left arm down", () => {
        expect(lean(UP)).toBeLessThan(1);
        expect(UP.instrument.origin[0]).toBeLessThan(-0.25); // -X is the performer's right
        const cap = along(UP, BOTTOM_CAP);
        expect(cap[1]).toBeGreaterThan(0.03);
        expect(cap[1]).toBeLessThan(0.2);
        expect(UP.right.wrist[1]).toBeGreaterThan(0.9);
        expect(UP.right.wrist[1]).toBeLessThan(1.1);
        expect(Math.abs(station(UP, UP.right) - TAB)).toBeLessThan(0.1);
        expect(poseOfHold(UP).on).toEqual({ right: true, left: false });
        expect(UP.left.wrist[0]).toBeGreaterThan(0.15);
        expect(UP.left.wrist[1]).toBeLessThan(1.1);
    });

    it("the ids a show stored still name them: set is carry, port is right shoulder", () => {
        expect(guardPositionOf("builtin:flag.set")).toBe("flag.carry");
        expect(guardPositionOf("builtin:flag.port")).toBe("flag.rightShoulder");
        expect(guardPositionOf("builtin:flag.carry")).toBe("flag.carry");
    });

    it("right shoulder: upright on the center line, the left hand on the cap at the belly button, the right at mouth height; left shoulder trades the hands", () => {
        const [r, l] = [RIGHT_SHOULDER, position("leftShoulder")];
        for (const h of [r, l]) {
            expect(lean(h)).toBeLessThan(1);
            expect(Math.abs(h.instrument.origin[0])).toBeLessThan(0.02);
            expect(poseOfHold(h).on).toEqual({ right: true, left: true });
            const cap = along(h, BOTTOM_CAP);
            expect(cap[1]).toBeGreaterThan(1.0);
            expect(cap[1]).toBeLessThan(1.2);
        }
        expect(station(r, r.left)).toBeLessThan(BOTTOM_CAP + 0.1);
        expect(r.right.wrist[1]).toBeGreaterThan(1.5);
        expect(r.right.wrist[1]).toBeLessThan(1.62);
        // both hands come to the pole from straight behind it, on the center line
        expect(l.left.wrist).toEqual(r.right.wrist);
        expect(l.right.wrist).toEqual(r.left.wrist);
        expect(station(l, l.right)).toBeLessThan(BOTTOM_CAP + 0.1);
    });

    it("the four angles tip the pole 45 degrees: forward, back over the right shoulder, and to the performer's right and left", () => {
        const tip = (id: string) => position(id).instrument.bellAxis;
        for (const id of [
            "frontAngle",
            "backAngle",
            "rightAngle",
            "leftAngle",
        ]) {
            expect(lean(position(id))).toBeGreaterThan(44);
            expect(lean(position(id))).toBeLessThan(46);
            expect(poseOfHold(position(id)).on).toEqual({
                right: true,
                left: true,
            });
        }
        expect(tip("frontAngle")[2]).toBeGreaterThan(0.7);
        expect(Math.abs(tip("frontAngle")[0])).toBeLessThan(0.01);
        expect(tip("backAngle")[2]).toBeLessThan(-0.35);
        expect(tip("backAngle")[0]).toBeLessThan(-0.45);
        expect(tip("rightAngle")[0]).toBeLessThan(-0.7);
        expect(tip("leftAngle")[0]).toBeGreaterThan(0.7);
        // right and left angle lie in the plane across the body, mirror images
        expect(tip("rightAngle")[2]).toBeCloseTo(0, 6);
        expect(tip("leftAngle")).toEqual([
            -tip("rightAngle")[0],
            tip("rightAngle")[1],
            tip("rightAngle")[2],
        ]);
    });

    it("the flats hold the pole across the body at elbow height (owner, 2026-12-15), the tip to the performer's right and left, a few degrees above level so they are not half a turn apart", () => {
        const [r, l] = [position("flatRight"), position("flatLeft")];
        expect(r.instrument.bellAxis[0]).toBeLessThan(-0.99);
        expect(l.instrument.bellAxis[0]).toBeGreaterThan(0.99);
        for (const h of [r, l]) {
            expect(90 - lean(h)).toBeGreaterThan(2);
            expect(90 - lean(h)).toBeLessThan(6);
            expect(h.instrument.bellAxis[2]).toBeCloseTo(0, 6);
            // where the pole crosses the body's center; against the real bodies in `elbowHeight.test.ts`
            const { origin, bellAxis } = h.instrument;
            expect(
                origin[1] - (bellAxis[1] * origin[0]) / bellAxis[0],
            ).toBeCloseTo(ELBOW_HEIGHT, 2);
            expect(poseOfHold(h).on).toEqual({ right: true, left: true });
        }
        // the hand at the tab is the one on the tip's side
        expect(station(r, r.right)).toBeGreaterThan(station(r, r.left));
        expect(station(l, l.left)).toBeGreaterThan(station(l, l.right));
        const apart =
            Math.acos(dot(r.instrument.bellAxis, l.instrument.bellAxis)) * DEG;
        expect(apart).toBeLessThan(175);
    });

    it("slam: the tip driven down to the performer's right, the right hand at the tab by the hip and the left higher, in front of the chest", () => {
        const h = position("slam");
        expect(h.instrument.bellAxis[0]).toBeLessThan(-0.7);
        expect(h.instrument.bellAxis[1]).toBeLessThan(-0.5);
        expect(h.instrument.bellAxis[2]).toBeCloseTo(0, 6);
        expect(poseOfHold(h).on).toEqual({ right: true, left: true });
        expect(h.left.wrist[1]).toBeGreaterThan(h.right.wrist[1] + 0.1);
        expect(Math.abs(station(h, h.right) - TAB)).toBeLessThan(0.1);
    });

    it("every position keeps both ends of the pole off the ground and each hand it uses on the pole", () => {
        for (const ref of REFS) {
            const h = holdOf("flag", ref);
            expect(along(h, TIP)[1], `${ref} tip`).toBeGreaterThan(0.03);
            expect(along(h, BOTTOM_CAP)[1], `${ref} cap`).toBeGreaterThan(0.03);
            const { on } = poseOfHold(h);
            for (const side of ["right", "left"] as const)
                if (on[side])
                    expect(
                        offPole(h, h[side].wrist),
                        `${ref} ${side}`,
                    ).toBeLessThan(0.08);
        }
    });

    it("every position wraps its hands round the pole from the same side, so none turns over in a change", () => {
        for (const ref of REFS) {
            const h = holdOf("flag", ref);
            const { on } = poseOfHold(h);
            for (const side of ["right", "left"] as const)
                if (on[side])
                    expect(
                        dot(h[side].fingers, h.instrument.capsAxis),
                        `${ref} ${side}`,
                    ).toBeGreaterThan(0.999);
        }
    });

    it("swing flags keep down 45 whatever flag position is asked for", () => {
        for (const family of ["swingFlag", "doubleSwingFlag"] as const) {
            const down45 = hold(family, "up");
            expect(down45.right.wrist).toEqual([-0.49, 1.1, 0.1]);
            for (const id of Object.keys(POSITIONS))
                expect(holdOf(family, id as HoldRef)).toBe(down45);
        }
    });
});

const ctx = (
    length: number,
    from = RIGHT_SHOULDER,
    to = from,
): MoveContext => ({
    length,
    from,
    to,
});
const sample = (t: number, length = 4) => sampleMove(SPIN, ctx(length), t);
const at = (t: number, length = 4): Hold => sample(t, length).hold;
const pole = (t: number, length = 4): Vec3 => at(t, length).instrument.bellAxis;

describe("the flag drop spin", () => {
    it("is a two-count loop in the toaster plane with no prep", () => {
        expect(SPIN).toMatchObject({
            id: "flag.dropSpin",
            family: "flag",
            kind: "spin",
            lead: 0,
            loop: 2,
        });
        expect(SPIN.plane ?? "toaster").toBe("toaster");
    });

    it("passes the move checks over carry and right shoulder at every length a cue is likely to have", () => {
        for (const h of [UP, RIGHT_SHOULDER])
            checkMove(SPIN, { from: h, to: h, lengths: [1, 2, 3, 4, 6] });
    });

    it("passes the move checks from every position into every other", () => {
        for (const from of REFS)
            for (const to of REFS)
                checkMove(SPIN, {
                    from: holdOf("flag", from),
                    to: holdOf("flag", to),
                });
    });

    it("is silk-down on count 1 and upright on count 2", () => {
        expect(pole(1)[1]).toBeLessThan(-0.95);
        expect(pole(2)[1]).toBeGreaterThan(0.95);
        expect(pole(3)[1]).toBeLessThan(-0.95);
    });

    it("turns half a turn a count, counterclockwise as the performer sees it: the tip goes to the performer's left first", () => {
        expect(pole(0.5)[0]).toBeGreaterThan(0.95); // +X is the performer's left
        expect(pole(1.5)[0]).toBeLessThan(-0.95);
        // after the slide in, the first two counts
        for (const t of [2.1, 2.5, 3.2]) {
            expect(sample(t).turnRate).toBeCloseTo(0.5, 6);
            expect(pole(t)[2]).toBeCloseTo(0, 9); // in the plane across the body
        }
    });

    it("spins two counts of a length-3 cue and stands on the third", () => {
        expect(pole(1, 3)[1]).toBeLessThan(-0.95);
        expect(pole(2, 3)[1]).toBeGreaterThan(0.95);
        const standing = at(2, 3);
        for (const t of [2.25, 2.5, 2.75]) {
            expect(sample(t, 3).turnRate).toBe(0);
            expect(at(t, 3).instrument).toEqual(standing.instrument);
        }
        expect(at(3, 3)).toEqual(RIGHT_SHOULDER);
    });

    it("turns about the tab at the belly button once it has slid in", () => {
        for (let t = 2; t <= 3.75; t += 1 / 60) {
            const { origin } = at(t).instrument;
            const tab = add(origin, mul(pole(t), TAB));
            expect(Math.hypot(tab[0], tab[1] - SPIN_HEIGHT)).toBeLessThan(0.03);
        }
        // upright the bottom cap is near the ground, silk-down it is overhead
        const cap = (t: number) =>
            add(at(t).instrument.origin, mul(pole(t), BOTTOM_CAP))[1];
        expect(cap(2)).toBeLessThan(0.3);
        expect(cap(1)).toBeGreaterThan(1.9);
    });

    it("keeps a hand that holds the pole within 0.17 m of the tab's place in front of the belly all the way round", () => {
        const BELLY: Vec3 = [0, SPIN_HEIGHT, 0.2];
        for (let t = 2; t <= 3.75; t += 1 / 60) {
            const s = sample(t);
            for (const side of ["right", "left"] as const)
                if (s.on[side])
                    expect(dist(s.hold[side].wrist, BELLY)).toBeLessThan(0.17);
        }
    });

    it("has the free arm by the performer's side while its hand is off the pole (owner, 2026-12-12)", () => {
        const REACH = UPPER_ARM + FOREARM;
        // the left lets go on the way down, the right on the way up: each is down three eighths
        // of a count after it lets go, until it starts back for the pole on the half count
        // after the slide in, the first two counts of a six-count cue
        for (const [side, shoulder, from] of [
            ["left", SHOULDER_L, 2.375],
            ["right", SHOULDER_R, 3.375],
            ["left", SHOULDER_L, 4.375],
            ["right", SHOULDER_R, 5.375],
        ] as const) {
            const below: Vec3 = [shoulder[0], shoulder[1] - REACH, shoulder[2]];
            for (let i = 0; i <= 15; i++) {
                const t = from + i / 120;
                const s = sample(t, 6);
                const arm = s.hold[side];
                const where = `${side} t=${t.toFixed(3)}`;
                expect(s.on[side], where).toBe(false);
                expect(dist(arm.wrist, below), where).toBeLessThan(0.01);
                // outside the leg, the hand in line with the forearm, its palm to the thigh
                expect(Math.abs(arm.wrist[0]), where).toBeGreaterThanOrEqual(
                    Math.abs(shoulder[0]) - 1e-9,
                );
                expect(arm.fingers[1], where).toBeLessThan(-0.99);
                expect(
                    palmOf(side, arm)[0] * Math.sign(shoulder[0]),
                    where,
                ).toBeLessThan(-0.9);
            }
            // it leaves as it lets go and is back only to take the pole again
            expect(sample(from - 0.25, 6).on[side]).toBe(false);
            expect(sample(from + 0.25, 6).on[side]).toBe(false);
            expect(sample(from + 0.375, 6).on[side]).toBe(true);
        }
    });

    it("chokes the pole when both hands hold it: the left on the tab, the right touching it on the bare pole below (written technique)", () => {
        /** How far up the pole a hand's middle is. */
        const middle = (h: Hold, arm: Hold["right"]) =>
            dot(
                sub(
                    add(arm.wrist, mul(arm.fingers, 0.075)),
                    h.instrument.origin,
                ),
                h.instrument.bellAxis,
            );
        for (const t of [1, 2, 3]) {
            const h = at(t);
            expect(sample(t).on).toEqual({ right: true, left: true });
            expect(middle(h, h.left)).toBeCloseTo(TAB, 2);
            expect(TAB - middle(h, h.right)).toBeGreaterThan(0.07);
            expect(TAB - middle(h, h.right)).toBeLessThan(0.11);
        }
    });

    it("slides less than 0.05 m through a holding hand, at the keys and half way between them", () => {
        /** How far up the pole a hand's middle is. */
        const onPole = (h: Hold, arm: Hold["right"]) => {
            const middle = add(arm.wrist, mul(arm.fingers, 0.075));
            return dot(sub(middle, h.instrument.origin), h.instrument.bellAxis);
        };
        let held = 0;
        for (let t = 0.25; t < 5.75; t += 0.125)
            for (const side of ["right", "left"] as const) {
                const [a, b] = [sample(t, 6), sample(t + 0.125, 6)];
                // the hand slides along the pole to the choke in the slide in
                if (t < 2) continue;
                if (!a.on[side] || !b.on[side]) continue;
                held++;
                const slid =
                    onPole(b.hold, b.hold[side]) - onPole(a.hold, a.hold[side]);
                expect(Math.abs(slid)).toBeLessThan(0.05);
            }
        expect(held).toBeGreaterThan(28); // a hand holds it across every eighth of a count after the slide
    });

    it("out of a position the right hand brings the pole down to the spin and the left lets go, in the first quarter count", () => {
        for (const from of REFS) {
            // the overhead flat is too far for that: half a count, both
            // hands on, in its own test
            if (from === "flag.overheadFlat") continue;
            const h = holdOf("flag", from);
            const s = (t: number) => sampleMove(SPIN, ctx(2, h), t);
            for (const t of [0.05, 0.125, 0.2]) {
                expect(s(t).on, `${from} at ${t}`).toEqual({
                    right: true,
                    left: false,
                });
                expect(offPole(s(t).hold, s(t).hold.right.wrist)).toBeLessThan(
                    0.08,
                );
            }
            // level on the way down, the right hand alone has it at the tab
            expect(s(0.5).on).toEqual({ right: true, left: false });
        }
    });

    it("says which hands hold the pole through the hand pass", () => {
        expect(sample(0.5).on).toEqual({ right: true, left: false });
        expect(sample(1).on).toEqual({ right: true, left: true });
        expect(sample(1.5).on).toEqual({ right: false, left: true });
        expect(sample(2).on).toEqual({ right: true, left: true });
    });

    it("passes the pole from hand to hand: the right turns it down, the left brings it up", () => {
        // on the way down the left hand has let go
        const down = at(0.5);
        expect(offPole(down, down.right.wrist)).toBeLessThan(0.08);
        expect(offPole(down, down.left.wrist)).toBeGreaterThan(0.1);
        // silk-down, both hands hold it
        const low = at(1);
        expect(offPole(low, low.right.wrist)).toBeLessThan(0.08);
        expect(offPole(low, low.left.wrist)).toBeLessThan(0.08);
        // on the way up the right hand has let go
        const up = at(1.5);
        expect(offPole(up, up.left.wrist)).toBeLessThan(0.08);
        expect(offPole(up, up.right.wrist)).toBeGreaterThan(0.1);
    });

    it("keeps both ends of the pole above the ground, blends included", () => {
        for (const length of [1, 2, 3, 4])
            for (let t = 0; t <= length; t += 1 / 120) {
                const { origin, bellAxis } = at(t, length).instrument;
                expect(origin[1] + bellAxis[1] * TIP).toBeGreaterThan(0.03);
                expect(origin[1] + bellAxis[1] * BOTTOM_CAP).toBeGreaterThan(
                    0.03,
                );
            }
    });
});

describe("the flag drop spin's slide in", () => {
    // every position but the overhead flat, which has its own way in
    const FROM = REFS.filter((r) => r !== "flag.overheadFlat");
    const run = (ref: HoldRef, length: number) => (t: number) =>
        sampleMove(SPIN, ctx(length, holdOf("flag", ref), UP), t);

    it("brings the tape to the spin's place over the first two counts at 4 and 8 counts, and over the first count at 2, where it rushed there in a quarter count", () => {
        for (const ref of FROM)
            for (const [length, slide] of [
                [2, 1],
                [4, 2],
                [8, 2],
            ]) {
                const s = run(ref, length);
                const place = along(s(slide).hold, TAB);
                const off = (t: number) => dist(along(s(t).hold, TAB), place);
                const start = off(0);
                if (start < 0.1) continue;
                const where = `${ref} over ${length}`;
                // most of the way still to go a quarter count in, a little at the slide's middle
                expect(off(slide / 8) / start, where).toBeGreaterThan(0.6);
                expect(off(slide / 4) / start, where).toBeGreaterThan(0.3);
                expect(off(slide / 2) / start, where).toBeGreaterThan(0.004);
                // in the loop's place from the slide's end on: the loop as it was
                for (const t of [slide, slide + 0.25, slide + 0.5])
                    expect(off(t), where).toBeLessThan(0.03);
            }
    });

    it("never turns backward as it slides, even from flat left on a short cue, and reports the rate the pole turns at", () => {
        const OVERHEAD = position("overheadFlat");
        for (const ref of FROM)
            for (const [length, to, slide] of [
                [2, UP, 1],
                [4, OVERHEAD, 1.5],
                [4, UP, 2],
            ] as const) {
                const at = (t: number) =>
                    sampleMove(SPIN, ctx(length, holdOf("flag", ref), to), t);
                const STEP = 1 / 128;
                for (let t = STEP; t < slide - STEP; t += STEP) {
                    const [x, y] = at(t - STEP).hold.instrument.bellAxis;
                    const [nextX, nextY] = at(t + STEP).hold.instrument
                        .bellAxis;
                    // the tip's way round as the performer sees it: +X is their left
                    const turns =
                        Math.atan2(
                            y * nextX - x * nextY,
                            x * nextX + y * nextY,
                        ) /
                        (2 * Math.PI);
                    const rate = turns / (2 * STEP);
                    const where = `${ref} over ${length} at ${t}`;
                    expect(rate, where).toBeGreaterThan(0.05);
                    expect(at(t).turnRate, where).toBeCloseTo(rate, 1);
                }
            }
    });

    it("starts from positions whose right hand, the slide's pivot, holds the pole", () => {
        for (const ref of FROM) expect(run(ref, 4)(0).on.right, ref).toBe(true);
    });

    it("leaves the position with no jump", () => {
        for (const ref of FROM)
            for (const length of [2, 4]) {
                const s = run(ref, length);
                const [from, next] = [s(0).hold, s(0.001).hold];
                const where = `${ref} over ${length}`;
                expect(
                    dist(from.instrument.origin, next.instrument.origin),
                    where,
                ).toBeLessThan(0.01);
                for (const side of ["right", "left"] as const)
                    expect(
                        dist(from[side].wrist, next[side].wrist),
                        `${where} ${side}`,
                    ).toBeLessThan(0.01);
            }
    });

    it("blends over a quarter count as before when a cue has no loop to slide in on", () => {
        // a 1-count cue does not turn; it stands in the choke, blended at both ends
        const s = run("flag.flatRight", 1);
        for (const t of [0.25, 0.5, 0.75]) {
            expect(s(t).turnRate).toBe(0);
            expect(s(t).hold.instrument.bellAxis[1]).toBeGreaterThan(0.999);
        }
    });

    it("turns the spin's way from the first click, from three quarters of its rate, and meets its rate with no jump", () => {
        for (const ref of FROM)
            for (const length of [4, 8]) {
                const s = run(ref, length);
                const where = `${ref} over ${length}`;
                expect(s(0.01).turnRate, where).toBeGreaterThan(0.35);
                expect(s(0.01).turnRate, where).toBeLessThan(0.45);
                // the pole's turn sample by sample across the slide's end, at 60 a count: the spin's 3 degrees
                const axis = (t: number) => s(t).hold.instrument.bellAxis;
                for (let t = 1.75; t < 2.25; t += 1 / 60) {
                    const step =
                        Math.acos(Math.min(1, dot(axis(t), axis(t + 1 / 60)))) *
                        DEG;
                    expect(step, `${where} at ${t.toFixed(3)}`).toBeCloseTo(
                        3,
                        0,
                    );
                }
            }
    });

    it("turns the same whole turns as before and ends exactly in the next position", () => {
        expect(wholeLoopCounts(SPIN, { from: UP, to: UP })).toBe(2);
        for (const ref of FROM) {
            const s = run(ref, 4);
            // silk down on the slide's last "and", upright as it ends, upright again at the cue's end
            expect(s(2).hold.instrument.bellAxis[1]).toBeGreaterThan(0.999);
            expect(s(3).hold.instrument.bellAxis[1]).toBeLessThan(-0.999);
            expect(s(4).hold).toEqual(UP);
            expect(s(1.5)).toEqual(s(1.5));
        }
    });
});

const FOOT = 0.3048;
const FLAT_RIGHT = position("flatRight");
/** The highest the tab gets through `move`'s air. */
function peakOf(
    move: NonNullable<ReturnType<typeof guardMoveOf>>,
    c: MoveContext,
): number {
    let peak = -Infinity;
    for (let i = 0; i <= 400; i++)
        peak = Math.max(
            peak,
            along(sampleMove(move, c, (c.length * i) / 400).hold, TAB)[1],
        );
    return peak;
}

describe("the flag toss, thrown by its number", () => {
    const TOSS = guardMoveOf("builtin:flag.toss")!;
    const toss = (turns: number, length: number, from = UP): MoveContext => ({
        length,
        turns,
        from,
        to: FLAT_RIGHT,
    });

    it("is the toss a show stored as the single", () => {
        expect(guardMoveOf("builtin:flag.toss1")).toBe(TOSS);
        expect(TOSS).toMatchObject({
            id: "flag.toss",
            kind: "toss",
            ends: "flag.flatRight",
        });
        expect(TOSS.air).toMatchObject({ turns: "setting", plane: "toaster" });
    });

    it("passes the move checks out of every position, for every number at its natural length at 90, 120 and 180 bpm and a count either side", () => {
        for (const ref of REFS) {
            const from = holdOf("flag", ref);
            for (const turns of [1, 2, 3, 4])
                for (const bpm of [90, 120, 180]) {
                    const natural = naturalCounts(
                        TOSS,
                        { from, to: FLAT_RIGHT, turns },
                        60 / bpm,
                    );
                    checkMove(TOSS, {
                        from,
                        to: FLAT_RIGHT,
                        turns: [turns],
                        lengths: [
                            Math.max(1, natural - 1),
                            natural,
                            natural + 1,
                        ],
                        preps: [undefined, 0.75, 0],
                    });
                }
        }
    });

    it("peaks with its tab 8, 12, 16 and 20 ft above the floor for a 1 to a 4 (first takes), whatever the tempo", () => {
        [8, 12, 16, 20].forEach((feet, i) => {
            for (const bpm of [90, 120, 180]) {
                const c = toss(i + 1, 1);
                c.length = naturalCounts(TOSS, c, 60 / bpm);
                expect(peakOf(TOSS, c) / FOOT).toBeCloseTo(feet, 1);
            }
        });
    });

    it("throws a number above 4 as a 4", () => {
        const [four, nine] = [toss(4, 3), toss(9, 3)];
        for (const t of [0.4, 1.5, 2.6])
            expect(sampleMove(TOSS, nine, t)).toEqual(
                sampleMove(TOSS, four, t),
            );
        expect(sampleMove(TOSS, nine, 1).turnRate).toBeCloseTo(4 / 3, 9);
    });

    it("is in flat right on the count before the release, and throws from its grips with the tip rising on the performer's right", () => {
        const lock = sampleMove(TOSS, toss(1, 2), -1).hold.instrument;
        expect(lock.origin).toEqual(FLAT_RIGHT.instrument.origin);
        expect(dot(lock.bellAxis, FLAT_RIGHT.instrument.bellAxis)).toBeCloseTo(
            1,
            6,
        );
        const release = sampleMove(TOSS, toss(1, 2), 0);
        expect(release.on).toEqual({ right: true, left: true });
        expect(release.hold.instrument.bellAxis[0]).toBeLessThan(-0.7);
        expect(release.hold.instrument.bellAxis[1]).toBeGreaterThan(0.5);
        // counterclockwise as the performer sees it, as the drop spin turns
        expect(sampleMove(TOSS, toss(1, 2), 1).turnRate).toBeCloseTo(0.5, 9);
    });

    it("is caught on the cue's last click, exactly in flat right, the arms having waited up and down", () => {
        const c = toss(3, 4);
        expect(sampleMove(TOSS, c, 4).hold).toEqual(FLAT_RIGHT);
        expect(sampleMove(TOSS, c, 4).inAir).toBe(false);
        const mid = sampleMove(TOSS, c, 2);
        expect(mid.inAir).toBe(true);
        expect(mid.hold.left.wrist[1]).toBeGreaterThan(1.8); // straight up
        expect(mid.hold.right.wrist[1]).toBeLessThan(1.0); // straight down
        // on the catch grips a quarter count before it lands
        const early = sampleMove(TOSS, c, 3.75).hold;
        expect(dist(early.right.wrist, FLAT_RIGHT.right.wrist)).toBeLessThan(
            1e-6,
        );
        expect(dist(early.left.wrist, FLAT_RIGHT.left.wrist)).toBeLessThan(
            1e-6,
        );
    });
});

describe("the flag pop", () => {
    const POP = guardMoveOf("builtin:flag.pop")!;
    const pop = (length = 1, from = position("flatLeft")): MoveContext => ({
        length,
        from,
        to: FLAT_RIGHT,
    });

    it("passes the move checks out of every position", () => {
        for (const ref of REFS)
            checkMove(POP, { from: holdOf("flag", ref), to: FLAT_RIGHT });
    });

    it("leaves from flat left and lands in flat right: under half a turn, the tip going over the top", () => {
        expect(POP.air?.turns).toBe(0);
        expect(POP.ends).toBe("flag.flatRight");
        const lock = sampleMove(POP, pop(), -1).hold.instrument;
        expect(lock.origin).toEqual(position("flatLeft").instrument.origin);
        const tip = (t: number) =>
            sampleMove(POP, pop(), t).hold.instrument.bellAxis;
        expect(tip(0)[0]).toBeGreaterThan(0.9); // to the performer's left
        expect(tip(0.5)[1]).toBeGreaterThan(0.95); // up, half way
        expect(tip(1)[0]).toBeLessThan(-0.99); // to their right
        expect(sampleMove(POP, pop(), 1).hold).toEqual(FLAT_RIGHT);
    });

    it("barely leaves the hands: the tab peaks 18 in over the hands, and both hands stay within 0.2 m of where they catch it", () => {
        expect(peakOf(POP, pop()) - along(FLAT_RIGHT, TAB)[1]).toBeCloseTo(
            0.45,
            1,
        );
        for (let t = 0; t <= 1; t += 1 / 30) {
            const { hold: h, inAir } = sampleMove(POP, pop(), t);
            if (t > 0.01 && t < 0.99) expect(inAir).toBe(true);
            expect(dist(h.right.wrist, FLAT_RIGHT.right.wrist)).toBeLessThan(
                0.2,
            );
            expect(dist(h.left.wrist, FLAT_RIGHT.left.wrist)).toBeLessThan(0.2);
        }
    });
});

/** The tip's direction through spin `id` over `from`, at count `t` of a cue of `length`. */
const spinOf = (id: string, from: Hold, length: number) => {
    const move = guardMoveOf(`builtin:flag.${id}`)!;
    return {
        move,
        at: (t: number) => sampleMove(move, { length, from, to: from }, t),
    };
};

describe("flag double time", () => {
    const { move, at } = spinOf("doubleTime", RIGHT_SHOULDER, 4);
    const tip = (t: number) => at(t).hold.instrument.bellAxis;
    /** A count in, clear of the quarter count it takes to leave the position: every count is the same pose. */
    const ON_ONE = 1;

    it("passes the move checks from every position into every other", () => {
        for (const from of REFS)
            for (const to of REFS)
                checkMove(move, {
                    from: holdOf("flag", from),
                    to: holdOf("flag", to),
                });
    });

    it("turns from its first click, a whole turn a count the way the drop spin goes, coming out of the position underneath as it turns", () => {
        expect(move).toMatchObject({ kind: "spin", loop: 1 });
        expect(move.enters).toBeUndefined();
        expect(tip(ON_ONE)[1]).toBeGreaterThan(0.999); // upright at the choke
        for (const t of [0.05, 0.6, 1, 1.4, 2.2, 3.9]) {
            expect(at(t).turnRate).toBeCloseTo(1, 6);
            expect(tip(t)[2]).toBeCloseTo(0, 9);
        }
        // a quarter count on the tip is to the performer's left, half a count on it is down
        expect(tip(ON_ONE + 0.25)[0]).toBeGreaterThan(0.99);
        expect(tip(ON_ONE + 0.5)[1]).toBeLessThan(-0.99);
        expect(tip(ON_ONE + 1)[1]).toBeGreaterThan(0.99);
    });

    it("stays in the right hand, the left on it only on each count", () => {
        for (let t = ON_ONE; t <= 3; t += 1 / 60)
            expect(at(t).on.right).toBe(true);
        for (const turn of [0, 1]) {
            for (const t of [0.2, 0.5, 0.8])
                expect(at(ON_ONE + turn + t).on.left).toBe(false);
            expect(at(ON_ONE + turn + 1).on.left).toBe(true);
        }
    });

    it("has the left arm by the performer's side between counts: down three eighths of a count after it lets go, for a quarter", () => {
        for (const t of [0.375, 0.5, 0.625, 1.5]) {
            const { wrist } = at(ON_ONE + t).hold.left;
            expect(Math.abs(wrist[0] - SHOULDER_L[0])).toBeLessThan(0.01);
            expect(Math.abs(wrist[2] - SHOULDER_L[2])).toBeLessThan(0.01);
            expect(wrist[1]).toBeLessThan(SHOULDER_L[1] - 0.4);
        }
    });

    it("keeps both ends of the pole off the ground", () => {
        for (let t = 0; t <= 4; t += 1 / 60) {
            expect(along(at(t).hold, TIP)[1]).toBeGreaterThan(0.03);
            expect(along(at(t).hold, BOTTOM_CAP)[1]).toBeGreaterThan(0.03);
        }
    });
});

describe("the flag cone", () => {
    const FRONT = position("frontAngle");
    const { move, at } = spinOf("cone", FRONT, 4);
    const tip = (t: number) => at(t).hold.instrument.bellAxis;

    it("passes the move checks from every position into every other, a whole cone included", () => {
        for (const from of REFS)
            for (const to of REFS)
                checkMove(move, {
                    from: holdOf("flag", from),
                    to: holdOf("flag", to),
                    lengths: [2, 4, 5, 9],
                });
    });

    it("out of front angle goes once round in four counts: front, the performer's left, back, right", () => {
        expect(at(0).hold).toEqual(FRONT);
        expect(tip(1)[0]).toBeGreaterThan(0.4); // left
        expect(tip(2)[2]).toBeLessThan(-0.1); // back
        expect(tip(3)[0]).toBeLessThan(-0.4); // right
        expect(at(4).hold).toEqual(FRONT);
        expect(at(2).turnRate).toBeGreaterThan(0);
    });

    it("keeps the lower hand still, the point of the cone, and both hands on the pole", () => {
        const apex = at(0.01).hold.left.wrist;
        for (let t = 0.05; t < 4; t += 1 / 30) {
            const s = at(t);
            expect(s.on).toEqual({ right: true, left: true });
            expect(dist(s.hold.left.wrist, apex)).toBeLessThan(0.12);
        }
    });

    it("leans forward: 45 degrees at the front, 10 at the back, over the head", () => {
        expect(lean(at(0.001).hold)).toBeCloseTo(45, 0);
        expect(lean(at(2).hold)).toBeCloseTo(10, 0);
    });
});

describe("the flag carve", () => {
    const { move, at } = spinOf("carve", RIGHT_SHOULDER, 5);
    const tip = (t: number) => at(t).hold.instrument.bellAxis;

    it("passes the move checks from every position into every other, a whole carve included", () => {
        for (const from of REFS)
            for (const to of REFS)
                checkMove(move, {
                    from: holdOf("flag", from),
                    to: holdOf("flag", to),
                    lengths: [2, 5, 9],
                });
    });

    it("swoops down to the performer's left on its first count and to their right on its third, upright between", () => {
        expect(move).toMatchObject({ kind: "spin", loop: 4 });
        expect(move.enters).toBeUndefined();
        expect(tip(0)[1]).toBeGreaterThan(0.999);
        expect(tip(1)[0]).toBeGreaterThan(0.6);
        expect(tip(1)[1]).toBeLessThan(-0.5); // below level
        expect(tip(1)[2]).toBeGreaterThan(0.3); // and out in front
        expect(tip(2)[1]).toBeGreaterThan(0.999);
        expect(tip(3)[0]).toBeLessThan(-0.6);
        expect(tip(3)[1]).toBeLessThan(-0.5);
        expect(tip(4)[1]).toBeGreaterThan(0.999);
    });

    it("keeps both hands on the pole at the tab and the silk off the ground", () => {
        for (let t = 0.25; t <= 4; t += 1 / 30) {
            const s = at(t);
            expect(s.on).toEqual({ right: true, left: true });
            expect(along(s.hold, TIP)[1]).toBeGreaterThan(0.3);
        }
    });
});

describe("the flag flutter", () => {
    const { move, at } = spinOf("flutter", RIGHT_SHOULDER, 4);
    const tip = (t: number) => at(t).hold.instrument.bellAxis;
    /** A count in, clear of the quarter count it takes to leave the position: every count is the same pose. */
    const ON_ONE = 1;

    it("passes the move checks from every position into every other", () => {
        for (const from of REFS)
            for (const to of REFS)
                checkMove(move, {
                    from: holdOf("flag", from),
                    to: holdOf("flag", to),
                    lengths: [2, 3, 6],
                });
    });

    it("wags the tip to the performer's left and then their right once a count, both hands at the choke", () => {
        expect(move).toMatchObject({ kind: "spin", loop: 1 });
        expect(move.enters).toBeUndefined();
        expect(tip(ON_ONE + 0.25)[0]).toBeGreaterThan(0.45);
        expect(tip(ON_ONE + 0.75)[0]).toBeLessThan(-0.45);
        expect(tip(ON_ONE + 1.25)[0]).toBeGreaterThan(0.45);
        for (let t = ON_ONE; t <= ON_ONE + 2; t += 1 / 30)
            expect(at(t).on).toEqual({ right: true, left: true });
    });

    it("draws an eight: the tip goes forward and comes back twice for each wag", () => {
        const forward = (t: number) => tip(ON_ONE + t)[2];
        expect(forward(0.125)).toBeGreaterThan(forward(0) + 0.1);
        expect(forward(0.375)).toBeLessThan(forward(0) - 0.1);
        expect(forward(0.625)).toBeGreaterThan(forward(0.5) + 0.1);
        expect(forward(0.875)).toBeLessThan(forward(0.5) - 0.1);
    });

    it("snaps: the tip crosses the middle half again as fast as an even wag would, and slows at each side", () => {
        const side = (t: number) =>
            (Math.asin(tip(ON_ONE + t)[0]) * 180) / Math.PI;
        // an even wag of 32 degrees is 12 degrees on a sixteenth of a count from the middle
        expect(side(1 / 16)).toBeGreaterThan(17);
        expect(side(0.25) - side(3 / 16)).toBeLessThan(2);
    });

    it("is whole at one count between upright positions and at two out of or into any other, where one eight reads as a lift, a wag and a drop; a shorter cue plays as it did", () => {
        const near: HoldRef[] = [
            "up",
            "flag.carry",
            "flag.rightShoulder",
            "flag.leftShoulder",
        ];
        for (const a of REFS)
            for (const b of REFS)
                expect(
                    wholeLoopCounts(move, {
                        from: holdOf("flag", a),
                        to: holdOf("flag", b),
                    }),
                    `${a} into ${b}`,
                ).toBe(near.includes(a) && near.includes(b) ? 1 : 2);
        // a whole-loop count changes nothing a cue plays
        const { wholeLoops: _, ...without } = move;
        const FLAT = position("flatRight");
        for (const length of [1, 2, 3])
            for (const t of [0.1, 0.4, 0.8])
                expect(
                    sampleMove(move, { length, from: FLAT, to: FLAT }, t),
                ).toEqual(
                    sampleMove(without, { length, from: FLAT, to: FLAT }, t),
                );
    });

    it("over the overhead flat wags from the first click to the last: two eights in two counts, where it was one between two changes", () => {
        const OVER = position("overheadFlat");
        for (const [from, to] of [
            [OVER, OVER],
            [OVER, UP],
            [UP, OVER],
        ]) {
            const side = (t: number) =>
                (Math.asin(
                    sampleMove(move, { length: 2, from, to }, t).hold.instrument
                        .bellAxis[0],
                ) *
                    180) /
                Math.PI;
            for (const t of [0.375, 1.25]) expect(side(t)).toBeGreaterThan(25);
            for (const t of [0.75, 1.625]) expect(side(t)).toBeLessThan(-25);
        }
    });

    it("is big enough to see and still not the carve: 30 to 36 degrees to each side, never near level, the lower hand still", () => {
        const still = at(ON_ONE).hold.right.wrist;
        let most = 0;
        for (let t = ON_ONE; t <= ON_ONE + 2; t += 1 / 60) {
            most = Math.max(most, lean(at(t).hold));
            expect(dist(at(t).hold.right.wrist, still)).toBeLessThan(0.03);
        }
        expect(most).toBeGreaterThan(30);
        expect(most).toBeLessThan(36);
    });
});

describe("the flag's spins and work at their cue's default length", () => {
    /** Each move's default cue length and the least its pole turns through in it, whole turns of its direction added up, out of any position and back to it. */
    const ROWS: [string, number, number][] = [
        ["dropSpin", 2, 0.98],
        ["doubleTime", 2, 1.98],
        ["cone", 4, 0.45],
        ["carve", 4, 1.4],
        ["flutter", 2, 0.8],
    ];
    /** The share of a cue the pole's fastest end is moving in (over half a meter a count), and the turns its direction goes through. */
    const played = (
        id: string,
        ref: HoldRef,
        length: number,
        into: HoldRef = ref,
    ) => {
        const move = guardMoveOf(`builtin:flag.${id}`)!;
        const [from, to] = [holdOf("flag", ref), holdOf("flag", into)];
        const hold = (t: number) =>
            sampleMove(move, { length, from, to }, t).hold;
        const samples = length * 60;
        let [moving, turns, before] = [0, 0, hold(0)];
        for (let i = 1; i <= samples; i++) {
            const now = hold(i / 60);
            const went = Math.max(
                dist(along(now, TIP), along(before, TIP)),
                dist(along(now, BOTTOM_CAP), along(before, BOTTOM_CAP)),
            );
            if (went * 60 > 0.5) moving++;
            turns +=
                Math.acos(
                    Math.min(
                        1,
                        dot(
                            now.instrument.bellAxis,
                            before.instrument.bellAxis,
                        ),
                    ),
                ) /
                (2 * Math.PI);
            before = now;
        }
        return { moving: moving / samples, turns };
    };

    it("out of every position and back to it, the pole is moving through 95% of the cue at least and turns what the move is: a drop spin once, double time twice", () => {
        for (const [id, length, least] of ROWS)
            for (const ref of REFS) {
                const { moving, turns } = played(id, ref, length);
                expect(moving, `${id} over ${ref}`).toBeGreaterThanOrEqual(
                    0.95,
                );
                expect(turns, `${id} over ${ref}`).toBeGreaterThan(least);
            }
    });

    it("double time turns all through two counts out of any position into any other: about twice, and 1.4 turns at least where the short way round between the two is shorter (flat left into a slam)", () => {
        for (const from of REFS)
            for (const to of REFS) {
                const { moving, turns } = played("doubleTime", from, 2, to);
                expect(moving, `${from} into ${to}`).toBeGreaterThanOrEqual(
                    0.95,
                );
                expect(turns, `${from} into ${to}`).toBeGreaterThan(1.4);
            }
    });

    it("turns its way out of and into the positions too far for the blend, a way at each end standing for the loop", () => {
        const whole = (id: string, from: string, to: string) =>
            wholeLoopCounts(guardMoveOf(`builtin:flag.${id}`)!, {
                from: holdOf("flag", from as HoldRef),
                to: holdOf("flag", to as HoldRef),
            });
        for (const far of [
            "flag.frontAngle",
            "flag.leftAngle",
            "flag.flatRight",
            "flag.flatLeft",
            "flag.slam",
            "flag.overheadFlat",
        ]) {
            expect(whole("doubleTime", far, far)).toBe(2);
            expect(whole("doubleTime", far, "up")).toBe(1);
            expect(whole("doubleTime", "up", far)).toBe(1);
        }
        // a lone way meets the loop partway and the rest of the loop plays beside it: the loop's own counts
        for (const far of ["flag.slam", "flag.overheadFlat"]) {
            expect(whole("carve", far, far)).toBe(4);
            expect(whole("carve", far, "up")).toBe(4);
            expect(whole("carve", "up", far)).toBe(4);
        }
        expect(
            whole("dropSpin", "flag.overheadFlat", "flag.overheadFlat"),
        ).toBe(2);
        expect(whole("dropSpin", "flag.overheadFlat", "up")).toBe(2);
        expect(whole("dropSpin", "up", "flag.overheadFlat")).toBe(2);
    });

    it("with a way at one end only, a carve or a drop spin at its default length is whole and turns all through (it played its way and stood for the rest: 49% to 61% moving)", () => {
        const LONE: [string, number, HoldRef[]][] = [
            ["carve", 4, ["flag.slam", "flag.overheadFlat"]],
            ["dropSpin", 2, ["flag.overheadFlat"]],
        ];
        for (const [id, length, ways] of LONE)
            for (const far of ways)
                for (const near of REFS) {
                    if (ways.includes(near)) continue;
                    for (const [from, to] of [
                        [far, near],
                        [near, far],
                    ]) {
                        const { moving } = played(id, from, length, to);
                        expect(
                            moving,
                            `${id} ${from} into ${to}`,
                        ).toBeGreaterThanOrEqual(0.9);
                    }
                }
    });

    it("a carve into a slam lifts to level and drives the tip down into it: it never goes past the slam and comes back up to it (looked at 2026-12-15)", () => {
        const move = guardMoveOf("builtin:flag.carve")!;
        const [from, to] = [holdOf("flag", "up"), holdOf("flag", "flag.slam")];
        const tip = (t: number) =>
            sampleMove(move, { length: 4, from, to }, t).hold.instrument
                .bellAxis;
        // the swoop's own bottom is 130 degrees round, the slam 125
        for (let t = 3; t <= 4; t += 1 / 60)
            expect(
                lean(sampleMove(move, { length: 4, from, to }, t).hold),
                `count ${t}`,
            ).toBeLessThan(131);
        expect(tip(3.5)[1]).toBeGreaterThan(-0.1);
        expect(tip(3.75)[1]).toBeLessThan(tip(3.5)[1] - 0.2);
    });

    it("a lone way out ends on the cue's last click: a carve into a slam is not in the slam before its fourth count", () => {
        const move = guardMoveOf("builtin:flag.carve")!;
        const [from, to] = [holdOf("flag", "up"), holdOf("flag", "flag.slam")];
        const tipAt = (t: number) =>
            along(sampleMove(move, { length: 4, from, to }, t).hold, TIP);
        const slam = along(to, TIP);
        for (const t of [2, 3, 3.5])
            expect(dist(tipAt(t), slam), `count ${t}`).toBeGreaterThan(0.3);
        expect(dist(tipAt(4), slam)).toBeLessThan(1e-6);
    });
});

describe("the flag's overhead flat", () => {
    const OVERHEAD = position("overheadFlat");

    it("holds the pole over the head, the flats' 4 degrees off level, 8 in forward of straight up, the tip to the performer's right", () => {
        const { bellAxis } = OVERHEAD.instrument;
        expect(bellAxis[0]).toBeLessThan(-0.99);
        expect(Math.abs(bellAxis[2])).toBeLessThan(1e-9);
        expect(along(OVERHEAD, 0.15)[1]).toBeCloseTo(1.8, 2);
        for (const on of [BOTTOM_CAP, 0, TIP]) {
            const [, y, z] = along(OVERHEAD, on);
            expect(y).toBeGreaterThan(1.74);
            expect(z).toBeCloseTo(0.2, 2);
        }
        // over the head itself it clears the top of it (1.76 m)
        expect(along(OVERHEAD, -0.07)[1]).toBeGreaterThan(1.78);
    });

    it("has both hands on the pole a shoulder's width apart, the arms up and bent", () => {
        expect(poseOfHold(OVERHEAD).on).toEqual({ right: true, left: true });
        expect(station(OVERHEAD, OVERHEAD.right)).toBeCloseTo(0.15, 2);
        expect(station(OVERHEAD, OVERHEAD.left)).toBeCloseTo(-0.29, 2);
        for (const [arm, shoulder] of [
            [OVERHEAD.right, SHOULDER_R],
            [OVERHEAD.left, SHOULDER_L],
        ] as const) {
            expect(arm.wrist[1]).toBeGreaterThan(shoulder[1] + 0.3);
            expect(dist(arm.wrist, shoulder)).toBeLessThan(
                UPPER_ARM + FOREARM - 0.03,
            );
        }
    });

    it("a drop spin over it turns evenly from the first click to the last, at the spin's own rate: a quarter turn down to the choke in half a count, and back up over the head in a count and a half", () => {
        const tip = (s: { hold: Hold }) => s.hold.instrument.bellAxis;
        const over = (t: number) =>
            sampleMove(SPIN, { length: 2, from: OVERHEAD, to: OVERHEAD }, t);
        // a quarter turn in one count and three in the next, until 2026-12-15: rates of 0.1 to 1.1
        for (let t = 1 / 60; t < 2 - 1e-9; t += 1 / 60) {
            expect(over(t).turnRate, `count ${t}`).toBeGreaterThan(0.45);
            expect(over(t).turnRate, `count ${t}`).toBeLessThan(0.55);
        }
        // the handover: upright at the choke, both hands on
        expect(tip(over(0.5))[1]).toBeGreaterThan(0.999);
        expect(over(0.5).on).toEqual({ right: true, left: true });
        expect(along(over(0.5).hold, 0.345)[1]).toBeCloseTo(1.1, 2);
        // then the spin's own way round: level to the performer's left, the left arm by the side (owner, 2026-12-12), then down
        expect(tip(over(1))[0]).toBeGreaterThan(0.99);
        expect(over(1).on).toEqual({ right: true, left: false });
        expect(dist(over(1).hold.left.wrist, SHOULDER_L)).toBeGreaterThan(0.45);
        expect(over(1).hold.left.wrist[1]).toBeLessThan(1);
        expect(tip(over(1.5))[1]).toBeLessThan(-0.99);
        expect(over(2).hold).toEqual(OVERHEAD);
        // a hand is on the pole all the way
        for (let t = 0; t <= 2; t += 1 / 60)
            expect(over(t).on.right || over(t).on.left).toBe(true);
    });

    it("a drop spin out of it into another position is one whole turn in two counts: the way in is the loop's first count, and the loop's second plays on; into it, the loop's first count and then the way out", () => {
        const tip = (s: { hold: Hold }) => s.hold.instrument.bellAxis;
        const out = (t: number) =>
            sampleMove(SPIN, { length: 2, from: OVERHEAD, to: UP }, t);
        expect(out(0.5).turnRate).not.toBe(0);
        // silk down where the way joins the loop, a count into it
        expect(tip(out(1))[1]).toBeLessThan(-0.999);
        expect(out(1.5).turnRate).toBeCloseTo(0.5, 6);
        expect(out(2).hold).toEqual(UP);
        const into = (t: number) =>
            sampleMove(SPIN, { length: 2, from: UP, to: OVERHEAD }, t);
        expect(into(0.1).turnRate).toBeCloseTo(0.5, 6);
        expect(tip(into(1))[1]).toBeLessThan(-0.999);
        expect(into(1.5).turnRate).not.toBe(0);
        expect(into(2).hold).toEqual(OVERHEAD);
        // two counts more is a whole loop more: after the way in's count and the loop's rest, and before the way out
        const longer = (t: number) =>
            sampleMove(SPIN, { length: 4, from: OVERHEAD, to: UP }, t);
        expect(tip(longer(2))[1]).toBeGreaterThan(0.999);
        expect(tip(longer(3))[1]).toBeLessThan(-0.999);
        const longInto = (t: number) =>
            sampleMove(SPIN, { length: 4, from: UP, to: OVERHEAD }, t);
        // still easing into the spin's rate in its slide in, a count and a half
        expect(tip(longInto(1))[1]).toBeLessThan(-0.99);
        expect(tip(longInto(2))[1]).toBeGreaterThan(0.999);
        expect(tip(longInto(3))[1]).toBeLessThan(-0.999);
        expect(longInto(4).hold).toEqual(OVERHEAD);
        expect(wholeLoopCounts(SPIN, { from: UP, to: UP })).toBe(2);
    });

    it("a drop spin into it brings the pole round to level at the spin's rate and presses it up level, where it stalled 25 to 40 degrees below level on the way (looked at 2026-12-15)", () => {
        const into = (t: number) =>
            sampleMove(SPIN, { length: 2, from: UP, to: OVERHEAD }, t);
        expect(into(1.25).turnRate).toBeCloseTo(0.5, 2);
        for (let t = 1.5; t <= 2; t += 1 / 60)
            expect(
                Math.abs(into(t).hold.instrument.bellAxis[1]),
                `count ${t}`,
            ).toBeLessThan(0.3);
        expect(along(into(1.5).hold, TAB)[1]).toBeLessThan(1.2);
    });

    it("a drop spin too short for its ways changes to the choke and back as before them", () => {
        expect(SPIN.entersFor).toEqual({ "flag.overheadFlat": 0.5 });
        const short = (t: number) =>
            sampleMove(SPIN, { length: 1.5, from: OVERHEAD, to: OVERHEAD }, t);
        expect(short(0.25).turnRate).toBe(0);
        expect(short(0.75).hold.instrument.bellAxis[1]).toBeGreaterThan(0.999);
    });

    it("every other flag move passes the move checks out of it and into it", () => {
        for (const move of Object.values(GUARD_FAMILIES.flag.moves)) {
            if (move.id === "flag.parallelToss") continue;
            if (move.ends !== undefined) {
                checkMove(move, {
                    from: OVERHEAD,
                    to: holdOf("flag", move.ends as HoldRef),
                });
                continue;
            }
            for (const ref of REFS) {
                checkMove(move, { from: OVERHEAD, to: holdOf("flag", ref) });
                checkMove(move, { from: holdOf("flag", ref), to: OVERHEAD });
            }
        }
    });
});

describe("the flag parallel toss", () => {
    const PARALLEL = guardMoveOf("builtin:flag.parallelToss")!;
    const OVERHEAD = position("overheadFlat");
    const toss = (turns: number, from = UP): MoveContext => {
        const c: MoveContext = { length: 1, turns, from, to: OVERHEAD };
        c.length = naturalCounts(PARALLEL, c, 0.5);
        return c;
    };

    it("passes the move checks out of every position, for every number at its natural length at 90, 120 and 180 bpm and a count either side, with every prep down to its least", () => {
        for (const ref of REFS) {
            const from = holdOf("flag", ref);
            for (const turns of [1, 2, 3])
                for (const bpm of [90, 120, 180]) {
                    const natural = naturalCounts(
                        PARALLEL,
                        { from, to: OVERHEAD, turns },
                        60 / bpm,
                    );
                    checkMove(PARALLEL, {
                        from,
                        to: OVERHEAD,
                        turns: [turns],
                        lengths: [
                            Math.max(1, natural - 1),
                            natural,
                            natural + 1,
                        ],
                    });
                }
        }
    });

    it("is never thrown with less than three quarters of a count of prep", () => {
        expect(PARALLEL.minPrep).toBe(0.75);
        expect(Math.min(...shortPreps(PARALLEL).map((p) => p ?? 9))).toBe(0.75);
    });

    it("leaves the hands level over the head and stays over it all the way round, by its number to 9, 13 and 17 ft", () => {
        expect(PARALLEL.air).toMatchObject({
            turns: "setting",
            turnSign: -1,
            plane: "parallel",
        });
        [9, 13, 17].forEach((feet, i) => {
            const c = toss(i + 1);
            expect(peakOf(PARALLEL, c) / FOOT).toBeCloseTo(feet, 1);
            expect(sampleMove(PARALLEL, c, 0).hold.instrument).toEqual(
                OVERHEAD.instrument,
            );
            for (let t = 0; t <= c.length; t += 1 / 30) {
                const { hold: h } = sampleMove(PARALLEL, c, t);
                expect(Math.abs(h.instrument.bellAxis[1])).toBeLessThan(0.08);
                for (const on of [BOTTOM_CAP, 0, TIP])
                    expect(along(h, on)[1]).toBeGreaterThan(1.74);
            }
        });
    });

    it("turns clockwise seen from above, the tip going back first, and is caught exactly in the overhead flat, where the performer stays", () => {
        expect(PARALLEL.ends).toBe("flag.overheadFlat");
        const c = toss(2, position("flatLeft"));
        const [release, after] = [0, 0.15].map(
            (t) => sampleMove(PARALLEL, c, t).hold.instrument.bellAxis,
        );
        expect(release[0]).toBeLessThan(-0.99);
        expect(after[2]).toBeLessThan(-0.2);
        expect(sampleMove(PARALLEL, c, c.length).hold).toEqual(OVERHEAD);
        expect(sampleMove(PARALLEL, c, c.length + 2).hold).toEqual(OVERHEAD);
    });

    it("is wound back at the lower chest on the count before, in the overhead flat's grips", () => {
        const lock = sampleMove(PARALLEL, toss(1), -1).hold;
        expect(Math.abs(station(lock, lock.right) - 0.15)).toBeLessThan(0.03);
        expect(along(lock, 0.15)[1]).toBeCloseTo(1.2, 2);
        expect(lock.instrument.bellAxis[2]).toBeGreaterThan(0.1); // the tip forward
    });
});

describe("the flag 45 toss", () => {
    const TOSS_45 = guardMoveOf("builtin:flag.toss45")!;

    it("passes the move checks out of every position, for every number at its natural length at 90, 120 and 180 bpm and a count either side", () => {
        for (const ref of REFS) {
            const from = holdOf("flag", ref);
            for (const turns of [1, 2, 3, 4])
                for (const bpm of [90, 120, 180]) {
                    const natural = naturalCounts(
                        TOSS_45,
                        { from, to: FLAT_RIGHT, turns },
                        60 / bpm,
                    );
                    checkMove(TOSS_45, {
                        from,
                        to: FLAT_RIGHT,
                        turns: [turns],
                        lengths: [
                            Math.max(1, natural - 1),
                            natural,
                            natural + 1,
                        ],
                        preps: [undefined, 0.75, 0],
                    });
                }
        }
    });

    it("turns in the 45 plane by its number, to the toss's heights, and is caught in flat right", () => {
        expect(TOSS_45.air).toMatchObject({ turns: "setting", plane: "45" });
        expect(TOSS_45.ends).toBe("flag.flatRight");
        [8, 12, 16, 20].forEach((feet, i) => {
            const c: MoveContext = {
                length: 1,
                turns: i + 1,
                from: UP,
                to: FLAT_RIGHT,
            };
            c.length = naturalCounts(TOSS_45, c, 0.5);
            expect(peakOf(TOSS_45, c) / FOOT).toBeCloseTo(feet, 1);
            expect(sampleMove(TOSS_45, c, c.length).hold).toEqual(FLAT_RIGHT);
        });
    });

    it("leaves the hands with the tip going up and back on the performer's right, the cap end away from the body", () => {
        const c: MoveContext = {
            length: 2,
            turns: 1,
            from: UP,
            to: FLAT_RIGHT,
        };
        const [release, after] = [0, 0.2].map(
            (t) => sampleMove(TOSS_45, c, t).hold.instrument.bellAxis,
        );
        expect(release[0]).toBeLessThan(-0.9);
        expect(after[1]).toBeGreaterThan(release[1]);
        expect(after[2]).toBeLessThan(release[2]);
    });
});
