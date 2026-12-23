import { describe, expect, it } from "vitest";
import { chipsThatFit } from "../chipsThatFit";

describe("chipsThatFit", () => {
    it("shows every chip when they fit, edges and gaps counted", () => {
        // 3 × 100, two 2 px gaps, 14 px of edges
        expect(chipsThatFit([100, 100, 100], 318)).toEqual([true, true, true]);
    });
    it("leaves room for More once one doesn't fit", () => {
        expect(chipsThatFit([100, 100, 100], 317)).toEqual([
            true,
            false,
            false,
        ]);
    });
    it("goes on to shorter ones after one that's too wide", () => {
        expect(chipsThatFit([100, 150, 50, 100], 300)).toEqual([
            true,
            false,
            true,
            false,
        ]);
    });
    it("folds all of them when there's only room for More", () => {
        expect(chipsThatFit([100, 100], 130)).toEqual([false, false]);
    });
    it("shows them all where nothing is laid out, and none of none", () => {
        expect(chipsThatFit([0, 0], 0)).toEqual([true, true]);
        expect(chipsThatFit([], 0)).toEqual([]);
    });
});
