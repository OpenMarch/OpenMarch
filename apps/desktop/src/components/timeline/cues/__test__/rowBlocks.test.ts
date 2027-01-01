import { describe, expect, it } from "vitest";
import { clearOf, roomsBeside } from "../rows/RowBlocks";

describe("the room a name has beside the + (UI-43)", () => {
    it("is all of it where the + stands elsewhere, or nowhere", () => {
        expect(clearOf(100, 300, undefined)).toEqual([[100, 300]]);
        expect(clearOf(100, 300, { from: 20, to: 44 })).toEqual([[100, 300]]);
        expect(clearOf(100, 300, { from: 300, to: 324 })).toEqual([[100, 300]]);
    });

    it("starts after a + that stands at its start", () => {
        // The + after a picked run stands just past the run's end, where the next name began
        expect(clearOf(100, 300, { from: 100, to: 124 })).toEqual([[124, 300]]);
        expect(clearOf(100, 300, { from: 90, to: 160 })).toEqual([[160, 300]]);
    });

    it("is each side of a + that stands inside it, left to right", () => {
        expect(clearOf(100, 300, { from: 250, to: 274 })).toEqual([
            [100, 250],
            [274, 300],
        ]);
    });

    it("is nothing under a + that covers it", () => {
        expect(clearOf(100, 120, { from: 90, to: 130 })).toEqual([]);
    });
});

describe("a block's label rooms beside the + (UI-43)", () => {
    it("are not given where the + stands elsewhere: the label has the whole block", () => {
        expect(roomsBeside(100, 200, undefined)).toBeUndefined();
        expect(roomsBeside(100, 200, { from: 40, to: 64 })).toBeUndefined();
        expect(roomsBeside(100, 200, { from: 300, to: 324 })).toBeUndefined();
    });

    it("start after a + at the block's start, from the block's own start", () => {
        expect(roomsBeside(100, 200, { from: 100, to: 124 })).toEqual([
            { offset: 24, width: 176 },
        ]);
    });

    it("leave out a side too short for any name, and are empty under a + over all of it", () => {
        // 10 px before the +: no name fits there
        expect(roomsBeside(100, 200, { from: 110, to: 134 })).toEqual([
            { offset: 34, width: 166 },
        ]);
        expect(roomsBeside(100, 30, { from: 104, to: 128 })).toEqual([]);
    });
});
