import { describe, expect, it } from "vitest";
import {
    drillNumberClashes,
    lowestUnusedDrillNumber,
    nextDrillNumbers,
} from "../drillNumbers";

describe("drill numbers", () => {
    it("starts at the lowest number no one has", () => {
        expect(lowestUnusedDrillNumber(new Set())).toBe(1);
        expect(lowestUnusedDrillNumber(new Set([1, 2, 4]))).toBe(3);
    });

    it("counts up from the start, skipping taken numbers, and marks them taken", () => {
        const taken = new Set([2, 3, 6]);
        expect(nextDrillNumbers(taken, 1, 4)).toEqual([1, 4, 5, 7]);
        expect(nextDrillNumbers(taken, 1, 2)).toEqual([8, 9]);
    });

    // Above 2^53, adding 1 changes nothing, so counting up would never end
    it("refuses to count where numbers can't go up by one", () => {
        expect(() => nextDrillNumbers(new Set(), 1e20, 2)).toThrow(RangeError);
        expect(() =>
            nextDrillNumbers(new Set(), Number.MAX_SAFE_INTEGER, 2),
        ).toThrow(RangeError);
    });

    it("names edits whose number someone else would have after every edit", () => {
        const rows = [
            { id: 1, drill_prefix: "T", drill_order: 1 },
            { id: 2, drill_prefix: "T", drill_order: 2 },
            { id: 3, drill_prefix: "M", drill_order: 1 },
        ];
        // Keeping your own number, or swapping two, is no clash
        expect(drillNumberClashes(rows, [rows[0]!])).toEqual([]);
        expect(
            drillNumberClashes(rows, [
                { id: 1, drill_prefix: "T", drill_order: 2 },
                { id: 2, drill_prefix: "T", drill_order: 1 },
            ]),
        ).toEqual([]);
        expect(
            drillNumberClashes(rows, [
                { id: 3, drill_prefix: "T", drill_order: 2 },
            ]),
        ).toEqual([3]);
        // A marcher not made yet is checked against everyone
        expect(
            drillNumberClashes(rows, [
                { id: -1, drill_prefix: "M", drill_order: 1 },
            ]),
        ).toEqual([-1]);
    });
});
