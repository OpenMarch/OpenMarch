import { describe, expect, it } from "vitest";
import { lineOutside } from "../AudienceMark";

describe("lineOutside", () => {
    const start = { x: 0, y: 10 };
    const across = { x: 1, y: 0 };

    it("keeps the whole line with nothing over it", () => {
        expect(lineOutside(start, across, 100, [], 4)).toEqual([[0, 100]]);
    });

    it("breaks round what it passes under, with a gap each side", () => {
        const word = { left: 40, top: 5, width: 20, height: 10 };
        expect(lineOutside(start, across, 100, [word], 4)).toEqual([
            [0, 36],
            [64, 100],
        ]);
    });

    it("ignores what it passes beside", () => {
        const below = { left: 40, top: 30, width: 20, height: 10 };
        expect(lineOutside(start, across, 100, [below], 4)).toEqual([[0, 100]]);
    });

    it("loses an end under a bar, and works down a side too", () => {
        const bar = { left: -5, top: 0, width: 30, height: 20 };
        expect(lineOutside(start, across, 100, [bar], 4)).toEqual([[29, 100]]);
        const down = lineOutside(
            { x: 10, y: 0 },
            { x: 0, y: 1 },
            100,
            [{ left: 0, top: 50, width: 20, height: 10 }],
            0,
        );
        expect(down).toEqual([
            [0, 50],
            [60, 100],
        ]);
    });
});
