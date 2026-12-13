import { describe, expect, it } from "vitest";
import { lowestUnusedDrillNumber, nextDrillNumbers } from "../drillNumbers";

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
});
