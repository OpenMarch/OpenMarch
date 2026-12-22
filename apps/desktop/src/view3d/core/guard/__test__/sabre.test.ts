// @vitest-environment node
import { describe, expect, it } from "vitest";
import { cueLibraryValue } from "@openmarch/core";
import {
    FOREARM,
    SHOULDER_L,
    SHOULDER_R,
    UPPER_ARM,
    add,
    dot,
    mul,
    sub,
} from "../../instruments/arm";
import { HOLD_STATES, hold, type Hold } from "../../instruments/holds";
import type { Vec3 } from "../../instruments/mesh";
import { TOSS_PEAK, peakOf } from "../arc";
import { TRACK_MAX } from "../eyes";
import { GUARD_FAMILIES, guardMoveOf, guardPositionOf, holdOf } from "../index";
import { PALM, palmOf } from "../pose";
import {
    naturalCounts,
    nudgeOf,
    sampleMove,
    type MoveContext,
} from "../sample";
import { checkChange, checkMove } from "./checkMove";

const RIGHT_FLAT = holdOf("sabre", "sabre.rightFlat");
const LEFT_FLAT = holdOf("sabre", "sabre.leftFlat");
const VERTICAL = holdOf("sabre", "sabre.vertical");
const POSITIONS = [RIGHT_FLAT, LEFT_FLAT, VERTICAL];
const HILT = guardMoveOf("builtin:sabre.toss")!;
const BLADE = guardMoveOf("builtin:sabre.bladeToss")!;
const DROP = guardMoveOf("builtin:sabre.dropSpin")!;
const LEFT = guardMoveOf("builtin:sabre.leftSpin")!;
const FLOURISH = guardMoveOf("builtin:sabre.flourish")!;

/** Along the sabre from the guard (guard.ts): the grip's middle, the balance point, mid-arc of the blade, the point. */
const HILT_GRIP = -0.065;
const BALANCE = 0.18;
const MID_BLADE = 0.41;
const POINT = 0.82;
const FT = 0.3048;
const REACH = UPPER_ARM + FOREARM;

const dist = (a: Vec3, b: Vec3) => Math.hypot(...sub(a, b));
/** A point `on` meters up the sabre from its guard. */
const pointOn = (h: Hold, on: number): Vec3 =>
    add(h.instrument.origin, mul(h.instrument.bellAxis, on));
/** How far up the sabre from the guard a hand's middle is. */
const along = (h: Hold, arm: Hold["right"]) =>
    dot(
        sub(add(arm.wrist, mul(arm.fingers, PALM)), h.instrument.origin),
        h.instrument.bellAxis,
    );
/**
 * How far the tip is turned counterclockwise, as the performer sees it,
 * from pointing to their right, degrees: 0 level, 90 point up.
 */
const tipDeg = (h: Hold): number =>
    (Math.atan2(h.instrument.bellAxis[1], -h.instrument.bellAxis[0]) * 180) /
    Math.PI;
/** The way the blade's back edge faces: the side its curve carries the tip to. */
const backEdge = (h: Hold): Vec3 => {
    const [z, y] = [h.instrument.bellAxis, h.instrument.capsAxis];
    // the edge is +X = +Y × +Z; the back is the other way
    return [
        -(y[1] * z[2] - y[2] * z[1]),
        -(y[2] * z[0] - y[0] * z[2]),
        -(y[0] * z[1] - y[1] * z[0]),
    ];
};

/** A toss of `turns` cued for `length` counts out of `from`, at 120 bpm unless told. */
const ctx = (
    move: typeof HILT,
    length: number,
    turns = 1,
    from = RIGHT_FLAT,
    secondsPerCount = 0.5,
): MoveContext => ({
    length,
    turns,
    nudge: nudgeOf(
        move,
        { from, to: RIGHT_FLAT, turns },
        length * secondsPerCount,
    ),
    from,
    to: RIGHT_FLAT,
});
/** Whole turns of the sabre in the plane across the body from count 0 to `until`, counterclockwise as the performer sees it. */
function turnsSeen(move: typeof HILT, c: MoveContext, until: number): number {
    let total = 0;
    let last: number | null = null;
    const n = 2400;
    for (let i = 0; i <= n; i++) {
        const now = tipDeg(sampleMove(move, c, (until * i) / n).hold);
        if (last !== null) {
            let step = now - last;
            if (step > 180) step -= 360;
            if (step < -180) step += 360;
            total += step;
        }
        last = now;
    }
    return total / 360;
}
/** How high the balance point gets in the air, meters above the floor. */
function peakHeight(move: typeof HILT, c: MoveContext): number {
    let peak = -Infinity;
    for (let i = 0; i <= 600; i++)
        peak = Math.max(
            peak,
            pointOn(sampleMove(move, c, (c.length * i) / 600).hold, BALANCE)[1],
        );
    return peak;
}

describe("the sabre's positions (first takes, 2026-12-12)", () => {
    it("right flat is the sabre's up, carry and trail, and what set was", () => {
        expect(GUARD_FAMILIES.sabre.defaultPosition).toBe("sabre.rightFlat");
        expect(holdOf("sabre", "up")).toBe(RIGHT_FLAT);
        for (const state of ["carry", "trail"] as const) {
            const { state: own, ...rest } = hold("sabre", state);
            const { state: _up, ...same } = RIGHT_FLAT;
            expect(own).toBe(state);
            expect(rest).toEqual(same);
        }
        expect(guardPositionOf("builtin:sabre.set")).toBe("sabre.rightFlat");
        expect(guardPositionOf("builtin:sabre.leftFlat")).toBe(
            "sabre.leftFlat",
        );
        expect(guardPositionOf("builtin:sabre.vertical")).toBe(
            "sabre.vertical",
        );
    });

    const level = (h: Hold) => {
        // level at the waist, the hilt to the performer's left, the point to their right
        expect(h.instrument.bellAxis[0]).toBeLessThan(-0.99);
        expect(h.instrument.origin[1]).toBeCloseTo(1.08, 6);
        expect(pointOn(h, HILT_GRIP)[0]).toBeGreaterThan(0.15);
        expect(pointOn(h, POINT)[0]).toBeLessThan(-0.6);
        // flat to the front, the back edge up: the blade's curve carries the tip up
        expect(h.instrument.capsAxis[2]).toBeGreaterThan(0.99);
        expect(backEdge(h)[1]).toBeGreaterThan(0.99);
        // the hands either side of the center line, within reach, wrists below elbows
        expect(h.right.wrist[0]).toBeLessThan(-0.15);
        expect(h.left.wrist[0]).toBeGreaterThan(0.15);
        expect(dist(h.right.wrist, SHOULDER_R)).toBeLessThan(REACH);
        expect(dist(h.left.wrist, SHOULDER_L)).toBeLessThan(REACH);
        expect(h.right.wrist[1]).toBeLessThan(h.right.elbow[1]);
        expect(h.left.wrist[1]).toBeLessThan(h.left.elbow[1]);
        // the right hand at mid-arc of the blade, the left on the hilt
        expect(along(h, h.right)).toBeCloseTo(MID_BLADE, 6);
        expect(along(h, h.left)).toBeCloseTo(HILT_GRIP, 6);
    };

    it("right flat: the right hand under the blade at mid-arc, palm up; the left on the hilt, palm down", () => {
        level(RIGHT_FLAT);
        expect(RIGHT_FLAT.state).toBe("up");
        expect(palmOf("right", RIGHT_FLAT.right)[1]).toBeGreaterThan(0.9);
        expect(palmOf("left", RIGHT_FLAT.left)[1]).toBeLessThan(-0.9);
    });

    it("left flat: the same line, the hands turned over: the right over the blade, the left under the hilt", () => {
        level(LEFT_FLAT);
        expect(LEFT_FLAT.state).toBe("sabre.leftFlat");
        expect(LEFT_FLAT.instrument).toEqual(RIGHT_FLAT.instrument);
        expect(palmOf("right", LEFT_FLAT.right)[1]).toBeLessThan(-0.9);
        expect(palmOf("left", LEFT_FLAT.left)[1]).toBeGreaterThan(0.9);
    });

    it("vertical: the blade up on the center line, flat to the front, the left hand on the hilt and the right on the blade above it", () => {
        const h = VERTICAL;
        expect(h.state).toBe("sabre.vertical");
        expect(h.instrument.bellAxis[1]).toBeGreaterThan(0.99);
        expect(Math.abs(h.instrument.origin[0])).toBeLessThan(0.01);
        expect(h.instrument.capsAxis[2]).toBeGreaterThan(0.99);
        expect(along(h, h.left)).toBeCloseTo(HILT_GRIP, 6);
        expect(along(h, h.right)).toBeGreaterThan(0.15);
        expect(h.right.wrist[1]).toBeGreaterThan(h.left.wrist[1] + 0.25);
        // the point above the head, in front of it
        expect(pointOn(h, POINT)[1]).toBeGreaterThan(1.8);
        expect(pointOn(h, POINT)[2]).toBeGreaterThan(0.2);
    });

    it("every change between the sabre's holds and positions passes the change checks", () => {
        const all = [...HOLD_STATES.map((s) => hold("sabre", s)), ...POSITIONS];
        for (const from of all)
            for (const to of all) if (from !== to) checkChange(from, to);
    });
});

describe("the hilt toss (first take, 2026-12-12)", () => {
    const at = (t: number, length = 1, turns = 1, from = RIGHT_FLAT) =>
        sampleMove(HILT, ctx(HILT, length, turns, from), t);

    it("is thrown by its number in the toaster plane about a balance point toward the hilt, and ends in right flat", () => {
        expect(HILT).toMatchObject({
            id: "sabre.toss",
            family: "sabre",
            kind: "toss",
            lead: 1.5,
            dip: 45,
            ends: "sabre.rightFlat",
        });
        expect(HILT.air).toMatchObject({
            plane: "toaster",
            turns: "setting",
            turnSign: -1,
        });
        expect(HILT.air!.balance).toBeGreaterThan(0);
        expect(HILT.air!.balance).toBeLessThan(MID_BLADE / 2 + 0.05);
        // the arms wait as every toss's do: no hands of its own
        expect(HILT.air!.ready?.left).toBeUndefined();
        expect(HILT.air!.ready?.right).toBeUndefined();
    });

    it("passes the move checks out of right flat, at every number's natural length and a count either side", () => {
        for (const turns of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
            for (const spc of [60 / 90, 0.5, 60 / 180]) {
                const counts = naturalCounts(
                    HILT,
                    { from: RIGHT_FLAT, to: RIGHT_FLAT, turns },
                    spc,
                );
                checkMove(HILT, {
                    from: RIGHT_FLAT,
                    to: RIGHT_FLAT,
                    turns: [turns],
                    lengths: [Math.max(1, counts - 1), counts, counts + 1],
                });
            }
    });

    it("passes the move checks out of every sabre position", () => {
        for (const from of POSITIONS) checkMove(HILT, { from, to: RIGHT_FLAT });
    });

    it("is on the shoulder-to-hip angle on the count before the release: the hilt and the left hand down at the left hip, the blade and the right hand up at the right shoulder", () => {
        for (const from of POSITIONS) {
            expect(at(-1.5, 1, 1, from).hold).toEqual(from);
            const s = at(-1, 1, 1, from);
            const h = s.hold;
            expect(Math.abs(tipDeg(h) - 45)).toBeLessThan(2);
            expect(h.instrument.bellAxis[2]).toBeCloseTo(0, 6);
            expect(s.on).toEqual({ right: true, left: true });
            // the left hand at hip height on its own side, the right at its shoulder's
            expect(h.left.wrist[1]).toBeLessThan(1.1);
            expect(h.left.wrist[0]).toBeGreaterThan(0.1);
            expect(Math.abs(h.right.wrist[1] - SHOULDER_R[1])).toBeLessThan(
                0.1,
            );
            expect(h.right.wrist[0]).toBeLessThan(-0.1);
            // in the release grips: the left on the hilt, the right on the blade at mid-arc
            expect(along(h, h.left)).toBeCloseTo(HILT_GRIP, 6);
            expect(along(h, h.right)).toBeCloseTo(MID_BLADE, 6);
        }
    });

    it("leaves with the right hand turned over on top of the blade, palm down, and the left still on the hilt", () => {
        for (const key of HILT.keys) {
            expect("on" in key.right && key.right.on).toBeCloseTo(MID_BLADE, 6);
            expect("on" in key.left && key.left.on).toBeCloseTo(HILT_GRIP, 6);
        }
        // the palms lie on the blade's back edge at the prep, facing down and out
        const prep = at(-1).hold;
        expect(palmOf("right", prep.right)[1]).toBeLessThan(-0.6);
        expect(palmOf("left", prep.left)[1]).toBeLessThan(-0.6);
        // the right elbow is lifted out to the performer's right
        expect(prep.right.elbow[0]).toBeLessThan(SHOULDER_R[0] - 0.1);
        // out of right flat the right hand has turned over; the left has not
        expect(palmOf("right", RIGHT_FLAT.right)[1]).toBeGreaterThan(0.9);
        expect(palmOf("left", RIGHT_FLAT.left)[1]).toBeLessThan(-0.9);
    });

    it("swings through level from the prep and is released on the click at shoulder height, the hilt up, gathering speed", () => {
        const tilts: number[] = [];
        for (let i = 0; i <= 60; i++) tilts.push(tipDeg(at(-1 + i / 60).hold));
        // only ever the one way: the hilt coming up on the performer's left
        for (let i = 1; i < tilts.length; i++)
            expect(tilts[i]).toBeLessThanOrEqual(tilts[i - 1] + 1e-9);
        expect(tilts[60]).toBeCloseTo(-30, 6);
        expect(tilts[15] - tilts[0]).toBeGreaterThan(
            3 * (tilts[60] - tilts[45]),
        );
        const release = at(0).hold;
        const balance = pointOn(release, BALANCE)[1];
        expect(balance).toBeGreaterThan(1.3);
        expect(balance).toBeLessThan(1.5);
        expect(pointOn(release, HILT_GRIP)[1]).toBeGreaterThan(
            pointOn(release, POINT)[1],
        );
        // the left arm has lifted the hilt, the right has pushed the blade down
        expect(release.left.wrist[1]).toBeGreaterThan(
            at(-1).hold.left.wrist[1],
        );
        expect(release.right.wrist[1]).toBeLessThan(at(-1).hold.right.wrist[1]);
    });

    it("turns clockwise as the performer sees it, its number of times, in the plane across the body", () => {
        // a quarter of the way through a single the hilt is over the top: the point down
        expect(at(0.25).hold.instrument.bellAxis[1]).toBeLessThan(-0.6);
        for (const t of [0, 0.25, 0.5, 0.75, 1])
            expect(at(t).hold.instrument.bellAxis[2]).toBeCloseTo(0, 9);
        // released 30 degrees past level, it lands level
        expect(turnsSeen(HILT, ctx(HILT, 3, 4), 3)).toBeCloseTo(
            -(4 - 30 / 360),
            2,
        );
        expect(at(1.5, 3, 4).turnRate).toBeCloseTo(-4 / 3, 9);
    });

    it("is caught exactly in right flat, the hands there a quarter count before, and the row ends there", () => {
        for (const [length, turns] of [
            [1, 1],
            [3, 6],
        ]) {
            const s = at(length, length, turns, VERTICAL);
            expect(s.hold).toEqual(RIGHT_FLAT);
            expect(s.on).toEqual({ right: true, left: true });
            const early = at(length - 0.25, length, turns, VERTICAL);
            expect(early.inAir).toBe(true);
            for (const side of ["right", "left"] as const)
                for (let k = 0; k < 3; k++)
                    expect(early.hold[side].wrist[k]).toBeCloseTo(
                        RIGHT_FLAT[side].wrist[k],
                        6,
                    );
        }
    });

    it("waits with the left arm straight up and the right straight down while the sabre is up (owner, 2026-12-11)", () => {
        const s = at(1.5, 3, 6);
        expect(s.inAir).toBe(true);
        expect(s.on).toEqual({ right: false, left: false });
        const { left, right } = s.hold;
        expect(dist(left.wrist, add(SHOULDER_L, [0, REACH, 0]))).toBeLessThan(
            0.03,
        );
        expect(dist(right.wrist, add(SHOULDER_R, [0, -REACH, 0]))).toBeLessThan(
            0.03,
        );
        // a 6 is high: the eyes follow it up near the top of the neck's range
        expect(s.hold.head!.pitch).toBeGreaterThan(40);
        expect(s.hold.head!.pitch).toBeLessThanOrEqual(15 + TRACK_MAX);
    });

    it("uses the rifle's heights: every number peaks within 5% of the table at its natural length", () => {
        for (let turns = 1; turns <= 10; turns++)
            for (const bpm of [90, 120, 180]) {
                const spc = 60 / bpm;
                const length = naturalCounts(
                    HILT,
                    { from: RIGHT_FLAT, to: RIGHT_FLAT, turns },
                    spc,
                );
                const peak = peakHeight(
                    HILT,
                    ctx(HILT, length, turns, RIGHT_FLAT, spc),
                );
                expect(
                    Math.abs(peak - peakOf(turns)) / peakOf(turns),
                    `a ${turns} at ${bpm} bpm peaks at ${(peak / FT).toFixed(1)} ft`,
                ).toBeLessThan(0.05);
            }
    });
});

describe("the blade toss (first take, 2026-12-12)", () => {
    const at = (t: number, length = 1, turns = 1, from = RIGHT_FLAT) =>
        sampleMove(BLADE, ctx(BLADE, length, turns, from), t);

    it("is thrown by its number, counterclockwise as the performer sees it, and ends in right flat", () => {
        expect(BLADE).toMatchObject({
            id: "sabre.bladeToss",
            family: "sabre",
            kind: "toss",
            lead: 1.5,
            ends: "sabre.rightFlat",
        });
        expect(BLADE.air).toMatchObject({
            plane: "toaster",
            turns: "setting",
            turnSign: 1,
        });
    });

    it("takes a 1 to a 3: a number stored past that plays as the 3, and passes the move checks", () => {
        expect(BLADE.air!.peaks).toEqual(TOSS_PEAK.slice(0, 3));
        const c = ctx(BLADE, 2, 3);
        // stored as a 7 (an old show, or a cue written by hand): the same samples as the 3
        for (const stored of [4, 7, 10])
            for (let t = -1.5; t <= 2; t += 1 / 8)
                expect(
                    sampleMove(BLADE, { ...c, turns: stored }, t),
                    `stored ${stored} t=${t}`,
                ).toEqual(sampleMove(BLADE, c, t));
        expect(turnsSeen(BLADE, { ...c, turns: 7 }, 2)).toBeCloseTo(
            turnsSeen(BLADE, c, 2),
            6,
        );
        expect(
            naturalCounts(
                BLADE,
                { from: RIGHT_FLAT, to: RIGHT_FLAT, turns: 7 },
                0.5,
            ),
        ).toBe(
            naturalCounts(
                BLADE,
                { from: RIGHT_FLAT, to: RIGHT_FLAT, turns: 3 },
                0.5,
            ),
        );
        checkMove(BLADE, { from: RIGHT_FLAT, to: RIGHT_FLAT, turns: [7] });
    });

    it("passes the move checks out of every sabre position, as a 1, a 2 and a 3, at their natural lengths and a count either side", () => {
        for (const from of POSITIONS) {
            checkMove(BLADE, { from, to: RIGHT_FLAT, turns: [1, 2, 3] });
            for (const turns of [1, 2, 3])
                for (const spc of [60 / 90, 0.5, 60 / 180]) {
                    const counts = naturalCounts(
                        BLADE,
                        { from, to: RIGHT_FLAT, turns },
                        spc,
                    );
                    checkMove(BLADE, {
                        from,
                        to: RIGHT_FLAT,
                        turns: [turns],
                        lengths: [Math.max(1, counts - 1), counts, counts + 1],
                    });
                }
        }
    });

    it("has the right hand alone on the blade from the dip, lifting straight up on the right side with the elbow under the hand", () => {
        let last = -Infinity;
        for (let i = 0; i <= 60; i++) {
            const s = at(-1 + i / 60);
            const { right } = s.hold;
            expect(s.on).toEqual({ right: true, left: false });
            expect(along(s.hold, right)).toBeCloseTo(MID_BLADE, 6);
            // a track: straight up, outside the right shoulder
            expect(right.wrist[0]).toBeCloseTo(-0.26, 2);
            expect(right.wrist[0]).toBeLessThan(SHOULDER_R[0]);
            expect(right.wrist[1]).toBeGreaterThanOrEqual(last - 1e-9);
            last = right.wrist[1];
            // palm up under the blade, near enough
            expect(palmOf("right", right)[1]).toBeGreaterThan(0.8);
        }
        const [dip, release] = [at(-1).hold.right, at(0).hold.right];
        expect(release.wrist[1] - dip.wrist[1]).toBeGreaterThan(0.4);
        // at the release the elbow is lower than the hand
        expect(release.elbow[1]).toBeLessThan(release.wrist[1] - 0.1);
    });

    it("keeps the blade flat to the front, on the right side of the body, through the lift", () => {
        for (let i = 0; i <= 60; i++) {
            const h = at(-1 + i / 60).hold;
            expect(h.instrument.capsAxis[2]).toBeGreaterThan(0.999);
            expect(h.instrument.bellAxis[2]).toBeCloseTo(0, 9);
            expect(pointOn(h, MID_BLADE)[0]).toBeLessThan(SHOULDER_R[0]);
        }
        // the tip dips on the count before and is above level at the release
        expect(tipDeg(at(-1).hold)).toBeCloseTo(-20, 6);
        expect(tipDeg(at(0).hold)).toBeCloseTo(30, 6);
    });

    it("has the free arm on its way up at the release and straight up while the sabre is up", () => {
        const above = add(SHOULDER_L, [0, REACH, 0]);
        // off the hilt from the dip, rising all the way, above the shoulder by the release
        let last = -Infinity;
        for (let i = 0; i <= 60; i++) {
            const { left } = at(-1 + i / 60).hold;
            expect(left.wrist[1]).toBeGreaterThanOrEqual(last - 1e-9);
            last = left.wrist[1];
        }
        expect(at(0).hold.left.wrist[1]).toBeGreaterThan(SHOULDER_L[1] + 0.1);
        for (const t of [0.5, 0.9, 1.2]) {
            const s = at(t, 2, 3);
            expect(s.inAir).toBe(true);
            expect(dist(s.hold.left.wrist, above)).toBeLessThan(0.03);
        }
    });

    it("turns its number of times and comes down into right flat", () => {
        expect(turnsSeen(BLADE, ctx(BLADE, 2, 3), 2)).toBeCloseTo(
            3 - 30 / 360,
            2,
        );
        expect(at(2, 2, 3).hold).toEqual(RIGHT_FLAT);
        expect(at(2, 2, 3).on).toEqual({ right: true, left: true });
    });
});

describe.each([
    ["drop spin", DROP, 1, "right", MID_BLADE],
    ["left spin", LEFT, -1, "left", HILT_GRIP],
] as const)(
    "the sabre %s (first take, 2026-12-12)",
    (_name, spin, way, spins, pivotOn) => {
        const home = RIGHT_FLAT;
        const free = spins === "right" ? "left" : "right";
        const sample = (t: number, length = 4, from: Hold = home) =>
            sampleMove(spin, { length, from, to: from }, t);

        it("is a one-count loop in the toaster plane with no prep, out of right flat's own grips, turning from its first click", () => {
            expect(spin).toMatchObject({
                family: "sabre",
                kind: "spin",
                lead: 0,
                loop: 1,
                plane: "toaster",
            });
            expect(spin.enters).toBeUndefined();
            const first = sample(1e-9).hold;
            expect(
                dist(first.instrument.origin, home.instrument.origin),
            ).toBeLessThan(1e-6);
            for (const side of ["right", "left"] as const) {
                expect(dist(first[side].wrist, home[side].wrist)).toBeLessThan(
                    1e-6,
                );
                expect(first[side].handTurn).toBeCloseTo(
                    home[side].handTurn!,
                    3,
                );
            }
        });

        it("passes the move checks over every sabre position, and from each into each other", () => {
            for (const from of POSITIONS)
                for (const to of POSITIONS)
                    checkMove(spin, { from, to, lengths: [1, 2, 3, 4, 6] });
        });

        it("turns once a count, the one way, in the plane across the body", () => {
            for (const t of [0.4, 1.1, 1.7, 2.5, 3.2]) {
                // a turn a count, a fifth slower past each count and a fifth faster between
                expect(sample(t).turnRate * way).toBeGreaterThan(0.79);
                expect(sample(t).turnRate * way).toBeLessThan(1.21);
                expect(sample(t).hold.instrument.bellAxis[2]).toBeCloseTo(0, 9);
            }
            // level again on every count, the other way up on the half count
            expect(Math.abs(tipDeg(sample(1).hold))).toBeLessThan(1e-6);
            expect(
                Math.abs(Math.abs(tipDeg(sample(1.5).hold)) - 180),
            ).toBeLessThan(1e-6);
            expect(tipDeg(sample(1.25).hold) * way).toBeGreaterThan(70);
        });

        it("turns about the spinning hand's grip, which stays where right flat has it", () => {
            const pivot = pointOn(home, pivotOn);
            for (let t = 0; t <= 4; t += 1 / 60) {
                const s = sample(t);
                // that hand never leaves it
                expect(s.on[spins], `t=${t}`).toBe(true);
                // The first and last quarter counts ease out of and back
                // into the position, which pulls the grip up to 0.035 m
                // off; between, it stays put.
                const eases = t < 0.25 || t > 3.75;
                const within = eases ? 0.04 : 0.02;
                expect(
                    dist(pointOn(s.hold, pivotOn), pivot),
                    `t=${t}`,
                ).toBeLessThan(within);
                expect(
                    dist(s.hold[spins].wrist, home[spins].wrist),
                    `t=${t}`,
                ).toBeLessThan(within);
            }
        });

        it("has the free arm by the performer's side through the middle of each turn (a reading of the owner's 2026-12-12 rule)", () => {
            const shoulder = free === "left" ? SHOULDER_L : SHOULDER_R;
            const hanging = add(shoulder, [0, -REACH, 0]);
            // on its end on the count
            expect(sample(1).on[free]).toBe(true);
            for (const t of [1.32, 1.4, 1.5, 1.56, 2.4, 3.5]) {
                const s = sample(t);
                expect(s.on[free], `t=${t}`).toBe(false);
                expect(
                    dist(s.hold[free].wrist, hanging),
                    `t=${t}`,
                ).toBeLessThan(0.03);
                expect(s.hold[free].fingers[1]).toBeLessThan(-0.99);
            }
        });

        it("keeps the hands as right flat has them where they hold: the right under the blade, the left on top of the hilt", () => {
            const s = sample(1).hold;
            expect(palmOf("right", s.right)[1]).toBeGreaterThan(0.9);
            expect(palmOf("left", s.left)[1]).toBeLessThan(-0.9);
            // the left hand of a left spin stays palm down all the way round
            if (spins === "left")
                for (const t of [1.2, 1.5, 1.8])
                    expect(palmOf("left", sample(t).hold.left)[1]).toBeLessThan(
                        -0.9,
                    );
        });

        it("spins whole turns and stands in the position after", () => {
            expect(sample(4).hold).toEqual(home);
            expect(sample(2, 2, VERTICAL).hold).toEqual(VERTICAL);
            expect(sample(2, 2, LEFT_FLAT).hold).toEqual(LEFT_FLAT);
        });
    },
);

describe("a sabre spin placed at its library length reads as a spin (app run, 2026-12-14)", () => {
    /** Whole turns the blade makes over the cue, and the share of the cue it is moving for. */
    function played(spin: typeof DROP, from: Hold, length: number) {
        const n = 60 * length;
        let [turned, moving] = [0, 0];
        let last = sampleMove(spin, { length, from, to: from }, 0).hold;
        for (let i = 1; i <= n; i++) {
            const h = sampleMove(spin, { length, from, to: from }, i / 60).hold;
            let step = tipDeg(h) - tipDeg(last);
            if (step > 180) step -= 360;
            if (step < -180) step += 360;
            turned += step;
            if (dist(pointOn(h, POINT), pointOn(last, POINT)) > 0.005) moving++;
            last = h;
        }
        return { turns: Math.abs(turned) / 360, moving: moving / n };
    }

    it.each([
        ["drop spin", "builtin:sabre.dropSpin"],
        ["left spin", "builtin:sabre.leftSpin"],
    ] as const)(
        "the %s turns a whole loop or more and is moving for most of the cue, out of right flat, left flat and vertical",
        (_name, id) => {
            const length = cueLibraryValue(id)!.defaultLength!;
            expect(length).toBe(2);
            for (const from of POSITIONS) {
                const { turns, moving } = played(
                    guardMoveOf(id)!,
                    from,
                    length,
                );
                expect(turns, `out of ${from.state}`).toBeGreaterThanOrEqual(
                    1 - 1e-6,
                );
                expect(moving, `out of ${from.state}`).toBeGreaterThan(0.8);
            }
            // out of the default position it turns for the whole cue: two loops in two counts
            expect(
                played(guardMoveOf(id)!, RIGHT_FLAT, length).turns,
            ).toBeCloseTo(2, 3);
        },
    );
});

type Segment = [Vec3, Vec3];
/** The least distance between two segments, meters. */
function apart([p1, q1]: Segment, [p2, q2]: Segment): number {
    const [d1, d2, r] = [sub(q1, p1), sub(q2, p2), sub(p1, p2)];
    const [a, e, f] = [dot(d1, d1), dot(d2, d2), dot(d2, r)];
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    let [s, t] = [0, 0];
    if (a <= 1e-12 && e <= 1e-12) return Math.hypot(...r);
    if (a <= 1e-12) t = clamp(f / e);
    else {
        const c = dot(d1, r);
        if (e <= 1e-12) s = clamp(-c / a);
        else {
            const b = dot(d1, d2);
            const den = a * e - b * b;
            s = den > 1e-12 ? clamp((b * f - c * e) / den) : 0;
            t = (b * s + f) / e;
            if (t < 0) [t, s] = [0, clamp(-c / a)];
            else if (t > 1) [t, s] = [1, clamp((b - c) / a)];
        }
    }
    return Math.hypot(...sub(add(p1, mul(d1, s)), add(p2, mul(d2, t))));
}

describe("the sabre flourish (first take, 2026-12-14)", () => {
    const sample = (t: number, length = 3, from: Hold = RIGHT_FLAT) =>
        sampleMove(FLOURISH, { length, from, to: from }, t);
    const tip = (t: number) => pointOn(sample(t).hold, POINT);
    const point = (t: number) => sample(t).hold.instrument.bellAxis;

    it("is a two-count loop that the performer changes into and out of over half a count", () => {
        expect(FLOURISH).toMatchObject({
            id: "sabre.flourish",
            family: "sabre",
            kind: "spin",
            lead: 0,
            loop: 2,
            enters: 0.5,
        });
    });

    it("passes the move checks over every sabre position, and from each into each other", () => {
        for (const from of POSITIONS)
            for (const to of POSITIONS)
                checkMove(FLOURISH, { from, to, lengths: [1, 2, 3, 4, 5, 6] });
    });

    it("has the hilt in the left hand in front of the body, on the loop's own side, and the right arm by the side", () => {
        const hanging = add(SHOULDER_R, [0, -REACH, 0]);
        for (let t = 0.5; t <= 2.5; t += 1 / 60) {
            const s = sample(t);
            expect(s.on, `t=${t}`).toEqual({ right: false, left: true });
            expect(along(s.hold, s.hold.left)).toBeCloseTo(HILT_GRIP, 6);
            const grip = pointOn(s.hold, HILT_GRIP);
            expect(grip[1]).toBeCloseTo(1.2, 2);
            expect(grip[2]).toBeCloseTo(0.3, 2);
            expect(dist(s.hold.right.wrist, hanging)).toBeLessThan(0.03);
        }
        // in front of the left hip for the left loop, across the center line for the right one
        expect(pointOn(sample(0.75).hold, HILT_GRIP)[0]).toBeGreaterThan(0.2);
        expect(pointOn(sample(1.75).hold, HILT_GRIP)[0]).toBeLessThan(-0.1);
        // and it crosses between them at the top of the loops
        expect(Math.abs(pointOn(sample(1.25).hold, HILT_GRIP)[0])).toBeLessThan(
            0.1,
        );
    });

    it("draws a figure eight: a loop outside the left hip, then a loop outside the right hip, crossing at the top", () => {
        // each loop, from half a count in: forward and across, down, back, up
        for (const [start, side] of [
            [0.5, 1],
            [1.5, -1],
        ] as const) {
            // forward, pointing across the body toward the other side
            expect(point(start)[2]).toBeGreaterThan(0.8);
            expect(point(start)[0] * side).toBeLessThan(-0.3);
            // the low point: down, beside the body, outside the hip
            const low = tip(start + 0.25);
            expect(point(start + 0.25)[1]).toBeLessThan(-0.75);
            expect(low[0] * side).toBeGreaterThan(0.45);
            expect(low[1]).toBeLessThan(0.7);
            expect(low[1]).toBeGreaterThan(0.3);
            // back, further out, behind the shoulders' line
            const back = tip(start + 0.5);
            expect(back[2]).toBeLessThan(-0.2);
            expect(back[0] * side).toBeGreaterThan(0.7);
            // the top: point up on the center line, the hand crossing over
            expect(point(start + 0.75)[1]).toBeGreaterThan(0.99);
            expect(Math.abs(tip(start + 0.75)[0])).toBeLessThan(0.1);
        }
        // the tip is never in front of the knees: below the hips it is outside them
        for (let t = 0.5; t <= 2.5; t += 1 / 120) {
            const p = tip(t);
            if (p[1] < 0.95 && p[2] < 0.5)
                expect(Math.abs(p[0]), `t=${t}`).toBeGreaterThan(0.3);
        }
        // and it stays off the ground
        for (let t = 0; t <= 3; t += 1 / 60)
            expect(tip(t)[1]).toBeGreaterThan(0.3);
    });

    it("keeps the sabre 0.15 m or more from the shoulders, the head, the hanging right arm and the legs, standing or with a knee lifted", () => {
        // The body as center lines; an arm or a leg is 0.05 to 0.08 m
        // thick about its line, so 0.15 m leaves 0.07 m of air at least.
        // The sabre as its straight line from pommel to point: the blade's
        // curve (0.085 m at the point) is inside the margin near the body,
        // where the blade is within 0.4 m of the guard.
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
            "right arm": [SHOULDER_R, add(SHOULDER_R, [0, -0.62, 0])],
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
        let least = Infinity;
        for (const from of POSITIONS)
            for (let t = 0; t <= 3; t += 1 / 120) {
                const h = sample(t, 3, from).hold;
                // the changes in and out are a change of position's: only the right arm has left for the side by then
                const turning = t >= 0.5 && t <= 2.5;
                const blade: Segment = [pointOn(h, -0.14), pointOn(h, POINT)];
                for (const [name, part] of Object.entries(body)) {
                    if (!turning && name === "right arm") continue;
                    const d = apart(blade, part);
                    least = Math.min(least, d);
                    expect(
                        d,
                        `${name} at t=${t.toFixed(3)} out of ${from.state}`,
                    ).toBeGreaterThan(MARGIN);
                }
            }
        // the tightest place today: the left thigh as the sabre leaves vertical, and 0.185 m from the right shoulder while turning
        expect(least).toBeGreaterThan(0.16);
    });

    it("a three-count cue is one figure eight, back in the position on its last click; a shorter one never turns", () => {
        expect(sample(3).hold).toEqual(RIGHT_FLAT);
        expect(sample(0).hold).toEqual(RIGHT_FLAT);
        // two counts: half a count in, half out, and a count holding its first key
        const held = sample(0.5, 2).hold.instrument;
        for (const t of [0.75, 1, 1.25, 1.5])
            expect(sample(t, 2).hold.instrument).toEqual(held);
    });
});
