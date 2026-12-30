// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    G,
    MAX_TOSS,
    NUDGE_STEPS,
    RISE_NUDGE,
    TOSS_PEAK,
    arcPoint,
    nudgeStep,
    peakOf,
    riseFor,
    tossCounts,
    tossNumber,
    tossSeconds,
} from "../arc";

const FT = 0.3048;
/** A rifle's release and catch heights (its bolt at shoulder height, and on the flats' line). */
const RIFLE: [number, number] = [1.4, 1.08];
/** The highest an arc of `rise` gets between two heights. */
const apex = ([from, to]: [number, number], rise: number) => {
    let top = -Infinity;
    for (let i = 0; i <= 2000; i++)
        top = Math.max(
            top,
            arcPoint([0, from, 0], [0, to, 0], rise, i / 2000)[1],
        );
    return top;
};

describe("a toss's number", () => {
    it("is a whole number from 1 to 10, 1 when a cue gives none: the cue library's range", () => {
        expect(MAX_TOSS).toBe(10);
        expect(tossNumber(undefined)).toBe(1);
        expect(tossNumber("six")).toBe(1);
        expect(tossNumber(NaN)).toBe(1);
        expect(tossNumber(0)).toBe(1);
        expect(tossNumber(-3)).toBe(1);
        expect(tossNumber(3.6)).toBe(4);
        expect(tossNumber(6)).toBe(6);
        expect(tossNumber("6")).toBe(6);
        expect(tossNumber(14)).toBe(10);
    });

    it("sets how high the balance point peaks above the floor: one table, 5 ft for a 1 to 27 ft for a 10 (owner, 2026-12-12)", () => {
        expect(TOSS_PEAK.map((m) => Math.round((m / FT) * 10) / 10)).toEqual([
            5, 6, 7.5, 9.5, 12, 15, 18, 21, 24, 27,
        ]);
        expect(peakOf(6)).toBeCloseTo(15 * FT, 9);
        expect(peakOf(-6)).toBe(peakOf(6));
        expect(peakOf(99)).toBe(peakOf(10));
        // a person can't throw it 40 ft: the most is under 30
        expect(Math.max(...TOSS_PEAK) / FT).toBeLessThan(30);
    });
});

describe("the toss arc", () => {
    it("rises to the number's peak, whatever the heights it leaves from and lands at", () => {
        for (let n = 1; n <= MAX_TOSS; n++)
            for (const ends of [RIFLE, [1.08, 1.08], [1.1, 1.45]] as [
                number,
                number,
            ][])
                expect(apex(ends, riseFor(n, 0, ends))).toBeCloseTo(
                    peakOf(n),
                    4,
                );
    });

    it("has a natural time in the air: free fall for that rise", () => {
        for (let n = 1; n <= MAX_TOSS; n++) {
            const t = tossSeconds(n, RIFLE);
            expect(riseFor(n, 0, RIFLE)).toBeCloseTo((G * t * t) / 8, 9);
        }
        expect(tossSeconds(1, RIFLE)).toBeCloseTo(0.46, 2);
        expect(tossSeconds(6, RIFLE)).toBeCloseTo(1.648, 3);
        expect(tossSeconds(10, RIFLE)).toBeCloseTo(2.387, 3);
    });

    it("lets the time in the air nudge the rise in five steps: a tenth less, a twentieth less, none, and as much more", () => {
        expect(RISE_NUDGE).toBe(0.1);
        expect(NUDGE_STEPS).toBe(2);
        const step = (share: number) => nudgeStep(share * 2, 2);
        // within a quarter of the natural time: no nudge
        expect([0.76, 0.9, 1, 1.1, 1.24].map(step)).toEqual([0, 0, 0, 0, 0]);
        // a little long goes a little higher, a little short a little lower
        expect([1.26, 1.5, 1.74].map(step)).toEqual([1, 1, 1]);
        expect([0.74, 0.5, 0.26].map(step)).toEqual([-1, -1, -1]);
        // and no further than a tenth, however long or short
        expect([1.76, 2, 3, 30].map(step)).toEqual([2, 2, 2, 2]);
        expect([0.24, 0.1, 0].map(step)).toEqual([-2, -2, -2]);
        // never a negative zero, which would name a row of its own
        expect(Object.is(step(0.9), 0)).toBe(true);
        for (const n of [1, 6, 10]) {
            const usual = riseFor(n, 0, RIFLE);
            expect(riseFor(n, 1, RIFLE)).toBeCloseTo(usual * 1.05, 9);
            expect(riseFor(n, 2, RIFLE)).toBeCloseTo(usual * 1.1, 9);
            expect(riseFor(n, -1, RIFLE)).toBeCloseTo(usual * 0.95, 9);
            expect(riseFor(n, -2, RIFLE)).toBeCloseTo(usual * 0.9, 9);
            // a step past the last is the last
            expect(riseFor(n, 5, RIFLE)).toBe(riseFor(n, 2, RIFLE));
            expect(riseFor(n, -5, RIFLE)).toBe(riseFor(n, -2, RIFLE));
        }
    });

    it("never takes a 10 above 30 ft, at any step", () => {
        for (const step of [-2, -1, 0, 1, 2])
            expect(apex(RIFLE, riseFor(10, step, RIFLE)) / FT).toBeLessThan(30);
    });

    it("still rises a little when the number's peak is under where it leaves from", () => {
        // a 1 thrown from overhead: it can't peak at 5 ft
        expect(riseFor(1, 0, [2, 1.08])).toBeGreaterThan(0);
        expect(Number.isFinite(tossSeconds(1, [2, 1.08]))).toBe(true);
    });

    it("tossCounts is the natural time in whole counts, never under one, a tie going down", () => {
        const counts = (n: number, bpm: number) =>
            tossCounts(n, 60 / bpm, RIFLE);
        expect([100, 120, 180].map((bpm) => counts(1, bpm))).toEqual([1, 1, 1]);
        expect([100, 120, 180].map((bpm) => counts(4, bpm))).toEqual([2, 2, 3]);
        expect([100, 120, 180].map((bpm) => counts(6, bpm))).toEqual([3, 3, 5]);
        expect([100, 120, 180].map((bpm) => counts(10, bpm))).toEqual([
            4, 5, 7,
        ]);
        expect(counts(1, 40)).toBe(1);
        expect(counts(99, 120)).toBe(counts(10, 120));
        // exactly two and a half counts: two (likelier caught early than left to hang)
        const six = tossSeconds(6, RIFLE);
        expect(tossCounts(6, six / 2.5, RIFLE)).toBe(2);
        expect(tossCounts(6, six / 2.51, RIFLE)).toBe(3);
        expect(tossCounts(6, six / 2.49, RIFLE)).toBe(2);
    });

    it("carries the balance point from release to catch over the rise", () => {
        const release: [number, number, number] = [0, 1.3, 0.3];
        const caught: [number, number, number] = [0.2, 1.1, 0.4];
        expect(arcPoint(release, caught, 1, 0)).toEqual(release);
        expect(arcPoint(release, caught, 1, 1)).toEqual(caught);
        const mid = arcPoint(release, caught, 1, 0.5);
        expect(mid[0]).toBeCloseTo(0.1, 9);
        expect(mid[1]).toBeCloseTo(1.2 + 1, 9); // the line's middle plus the whole rise
        expect(mid[2]).toBeCloseTo(0.35, 9);
        // a quarter of the way it has three quarters of the rise
        expect(arcPoint(release, caught, 1, 0.25)[1]).toBeCloseTo(
            1.25 + 0.75,
            9,
        );
    });
});
