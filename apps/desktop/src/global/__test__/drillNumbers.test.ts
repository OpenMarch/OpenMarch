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
