// @vitest-environment node
import { describe, expect, it } from "vitest";
import { drawsOverName, NAME_MAX, NAME_MIN, nameRoom } from "../laneNameRoom";

const INSET = 40;
const WIDE = { shift: 0, maxWidth: NAME_MAX, over: NAME_MAX };

describe("nameRoom: a row's pinned name hides no bar", () => {
    it("stays put with nothing in its way", () => {
        expect(nameRoom([], INSET)).toEqual(WIDE);
    });

    it("starts after a short bar at the very start of the show", () => {
        expect(nameRoom([{ left: 44, right: 60 }], INSET)).toEqual({
            ...WIDE,
            shift: 24,
        });
    });

    it("starts after a short bar at the left edge of a row whose name starts there", () => {
        expect(nameRoom([{ left: 0, right: 40 }], 0)).toEqual({
            ...WIDE,
            shift: 44,
        });
    });

    it("moves past a short bar that begins before it and ends under it", () => {
        expect(nameRoom([{ left: 30, right: 52 }], INSET).shift).toBe(16);
    });

    it("leaves a bar that ends before it alone", () => {
        expect(nameRoom([{ left: 4, right: 36 }], INSET).shift).toBe(0);
    });

    it("is cut short to end before a short bar further along", () => {
        expect(nameRoom([{ left: 180, right: 200 }], INSET)).toEqual({
            ...WIDE,
            maxWidth: 136,
        });
    });

    it("moves past a bar that leaves too little room to read it", () => {
        const left = INSET + NAME_MIN;
        expect(nameRoom([{ left, right: left + 20 }], INSET).shift).toBe(
            NAME_MIN + 20 + 4,
        );
    });

    it("moves past each short bar in turn, then fits before the next", () => {
        expect(
            nameRoom(
                [
                    { left: 44, right: 60 },
                    { left: 70, right: 90 },
                    { left: 300, right: 320 },
                ],
                INSET,
            ),
        ).toEqual({ ...WIDE, shift: 54, maxWidth: 202 });
    });

    it("keeps its place over a bar wide enough to show past it", () => {
        expect(nameRoom([{ left: 44, right: 44 + NAME_MAX }], INSET)).toEqual(
            WIDE,
        );
    });

    it("is cut to its shortest where the start is full, and sits over a bar that shows past it", () => {
        // A tablet's fitted timeline: a short bar at the start, then one just under the widest
        // name. The full name fits nowhere near the start; the shortest one sits after the first
        // bar, over the start of the second, which shows past it
        const room = nameRoom(
            [
                { left: 0, right: 40 },
                { left: 80, right: 319 },
            ],
            0,
        );
        expect(room).toEqual({
            shift: 44,
            maxWidth: NAME_MIN,
            over: NAME_MIN + 24,
        });
        expect(drawsOverName(40, room)).toBe(true);
        expect(drawsOverName(239, room)).toBe(false);
    });

    it("stays put where short bars fill the start: they draw over it instead", () => {
        const bars = Array.from({ length: 20 }, (_, i) => ({
            left: 44 + i * 30,
            right: 64 + i * 30,
        }));
        const room = nameRoom(bars, INSET);
        expect(room).toEqual({
            shift: 0,
            maxWidth: NAME_MIN,
            over: NAME_MIN + 24,
        });
        expect(drawsOverName(20, room)).toBe(true);
    });
});

describe("drawsOverName", () => {
    it("is true for a bar the row's name could cover whole", () => {
        expect(drawsOverName(20, WIDE)).toBe(true);
        expect(drawsOverName(NAME_MAX - 1, WIDE)).toBe(true);
        expect(drawsOverName(NAME_MAX, WIDE)).toBe(false);
    });
});
