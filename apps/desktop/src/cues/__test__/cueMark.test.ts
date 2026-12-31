// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    clickAdds,
    draggedCopies,
    markedCounts,
    plusRows,
    pressMarks,
} from "../cueMark";

describe("the counts a drag marks (UI-40)", () => {
    it("is one count for a click", () => {
        expect(markedCounts(8, 8, 64)).toEqual({ from: 8, to: 9 });
    });

    it("runs from the first count to the one under the pointer, both included", () => {
        // Counts 9–18 as they are named: ten counts
        expect(markedCounts(8, 17, 64)).toEqual({ from: 8, to: 18 });
    });

    it("is the same dragged leftward", () => {
        expect(markedCounts(17, 8, 64)).toEqual({ from: 8, to: 18 });
    });

    it("stays inside the show", () => {
        expect(markedCounts(60, 90, 64)).toEqual({ from: 60, to: 64 });
        expect(markedCounts(3, -5, 64)).toEqual({ from: 0, to: 4 });
        expect(markedCounts(0, 0, 0)).toEqual({ from: 0, to: 1 });
    });
});

describe("which press on a block marks counts (UI-40)", () => {
    const press = (over: Partial<Parameters<typeof pressMarks>[0]>) =>
        pressMarks({
            layer: "held",
            picked: false,
            mode: "move",
            pointerType: "mouse",
            locked: false,
            ...over,
        });

    it("marks over what a row holds while it isn't picked", () => {
        expect(press({})).toBe(true);
        expect(press({ pointerType: "pen" })).toBe(true);
    });

    it("drags a picked block, and a toss or spin always", () => {
        expect(press({ picked: true })).toBe(false);
        expect(press({ layer: "moves" })).toBe(false);
        expect(press({ layer: "moves", picked: true })).toBe(false);
    });

    it("leaves edges and lead-in handles to their own drags", () => {
        expect(press({ mode: "start" })).toBe(false);
        expect(press({ mode: "end" })).toBe(false);
        expect(press({ mode: "lead" })).toBe(false);
    });

    it("never marks under a finger, or while the show plays", () => {
        expect(press({ pointerType: "touch" })).toBe(false);
        expect(press({ locked: true })).toBe(false);
    });
});

describe("which click on a block opens the add menu (UI-40)", () => {
    const click = (over: Partial<Parameters<typeof clickAdds>[0]>) =>
        clickAdds({
            layer: "held",
            picked: true,
            mode: "move",
            pointerType: "mouse",
            locked: false,
            ...over,
        });

    it("is a click on what a row holds, once it is picked", () => {
        expect(click({})).toBe(true);
        // Not picked yet: the click picks it
        expect(click({ picked: false })).toBe(false);
    });

    it("is never a click on a toss or a spin, an edge or a lead-in handle", () => {
        expect(click({ layer: "moves" })).toBe(false);
        expect(click({ mode: "start" })).toBe(false);
        expect(click({ mode: "end" })).toBe(false);
        expect(click({ mode: "lead" })).toBe(false);
    });

    it("is never a finger's tap, nor anything while the show plays", () => {
        expect(click({ pointerType: "touch" })).toBe(false);
        expect(click({ locked: true })).toBe(false);
    });
});

describe("the rows the + is drawn on (UI-40)", () => {
    const ROWS = [
        { key: "selected", people: [5, 6] },
        { key: "guard", people: [3, 4, 5, 6, 7] },
        { key: "flags", people: [3, 4] },
        { key: "rifles", people: [5, 6] },
        { key: "sabres", people: [7] },
    ];

    it("is every row of exactly the cue's people", () => {
        expect(plusRows(ROWS, [6, 5])).toEqual(["selected", "rifles"]);
        expect(plusRows(ROWS, [3, 4, 5, 6, 7])).toEqual(["guard"]);
    });

    it("is the smallest row holding them all where none is exactly them", () => {
        expect(plusRows(ROWS, [5])).toEqual(["selected"]);
        expect(plusRows(ROWS, [3, 5])).toEqual(["guard"]);
    });

    it("is the first row holding any of them, else none", () => {
        expect(plusRows(ROWS, [7, 99])).toEqual(["guard"]);
        expect(plusRows(ROWS, [99])).toEqual([]);
        expect(plusRows(ROWS, [])).toEqual([]);
    });
});

describe("how many a dragged + writes (UI-40)", () => {
    const copies = (count: number, room = 8) =>
        draggedCopies({ end: 18, length: 10, count, room });

    it("is none while the pointer is still before the end", () => {
        expect(copies(17)).toBe(0);
    });

    it("is one for each length the pointer has reached into", () => {
        expect(copies(18)).toBe(1);
        expect(copies(27)).toBe(1);
        expect(copies(28)).toBe(2);
        expect(copies(47)).toBe(3);
    });

    it("is never more than fit", () => {
        expect(copies(400, 3)).toBe(3);
        expect(copies(30, 0)).toBe(0);
    });

    it("counts a toss of no length as one count", () => {
        expect(draggedCopies({ end: 4, length: 0, count: 6, room: 9 })).toBe(3);
    });
});
