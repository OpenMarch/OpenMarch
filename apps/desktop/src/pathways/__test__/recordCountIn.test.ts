import { describe, expect, it } from "vitest";
import { countInFor, countInStartBeat, parseCountIn } from "../recordCountIn";

/** Measures of `length` counts from beat 0 */
const metered = (length: number) => ({
    measured: true,
    isDownbeat: (beat: number) => beat >= 0 && beat % length === 0,
});
const unmeasured = { measured: false, isDownbeat: () => false };

describe("count-in start", () => {
    it("counts back counts", () => {
        expect(
            countInStartBeat(metered(4), 16, { amount: 4, unit: "counts" }),
        ).toBe(12);
    });

    it("counts back whole measures from a move on a measure line", () => {
        expect(
            countInStartBeat(metered(4), 16, { amount: 1, unit: "measures" }),
        ).toBe(12);
        expect(
            countInStartBeat(metered(3), 12, { amount: 2, unit: "measures" }),
        ).toBe(6);
    });

    it("starts on a measure line when the move starts mid-measure", () => {
        // Count 18 is the third of the measure at 16: one whole measure back is 12
        expect(
            countInStartBeat(metered(4), 18, { amount: 1, unit: "measures" }),
        ).toBe(12);
    });

    it("goes before the show's first count when the move starts near it", () => {
        expect(
            countInStartBeat(metered(4), 0, { amount: 1, unit: "measures" }),
        ).toBe(-4);
        expect(
            countInStartBeat(metered(4), 2, { amount: 4, unit: "counts" }),
        ).toBe(-2);
        expect(
            countInStartBeat(metered(4), 4, { amount: 2, unit: "measures" }),
        ).toBe(-4);
    });

    it("plays measures as counts in a show without measures", () => {
        expect(countInFor({ amount: 1, unit: "measures" }, false)).toEqual({
            amount: 4,
            unit: "counts",
        });
        expect(
            countInStartBeat(unmeasured, 10, { amount: 1, unit: "measures" }),
        ).toBe(6);
    });

    it("has none at 0", () => {
        expect(
            countInStartBeat(metered(4), 16, { amount: 0, unit: "measures" }),
        ).toBe(16);
    });
});

describe("stored count-in", () => {
    it("is 1 measure when unset or unreadable", () => {
        expect(parseCountIn(undefined)).toEqual({
            amount: 1,
            unit: "measures",
        });
        expect(parseCountIn({ amount: "x", unit: "counts" })).toEqual({
            amount: 1,
            unit: "measures",
        });
    });

    it("keeps whole numbers from 0 to 16", () => {
        expect(parseCountIn({ amount: 40, unit: "counts" }).amount).toBe(16);
        expect(parseCountIn({ amount: -3, unit: "counts" }).amount).toBe(0);
        expect(parseCountIn({ amount: 2.6, unit: "counts" }).amount).toBe(3);
    });
});
