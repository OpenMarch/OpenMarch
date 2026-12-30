// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    BUSY_MIN_PX,
    BUSY_OPEN_PX,
    BUSY_STACK_PX,
    BUSY_TURN_OPEN_PX,
    BUSY_TURN_PX,
    busyBands,
    busyRow,
    busySpacing,
    busyStretches,
    busyZoom,
    firstAtOrAfter,
    itemsInView,
    reachesInto,
    type BusyItem,
} from "../busyBands";

const MOUSE = busySpacing("mouse");

/** Marks or diamonds on `counts`, `ppc` px a count, each standing for `cues` cues */
const points = (counts: readonly number[], ppc: number, cues = 1): BusyItem[] =>
    counts.map((count) => ({
        left: count * ppc,
        right: count * ppc,
        count,
        cues,
    }));
/** Bars as [from, to] counts, `ppc` px a count */
const bars = (spans: readonly [number, number][], ppc: number): BusyItem[] =>
    spans.map(([from, to]) => ({
        left: from * ppc,
        right: to * ppc,
        count: from,
        cues: 1,
    }));
const run = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe("busySpacing: the room things need", () => {
    it("asks more of a finger than of a mouse", () => {
        expect(BUSY_MIN_PX).toEqual({ mouse: 14, touch: 28 });
        expect(busySpacing("mouse")).toEqual({ min: 14, stack: 42 });
        expect(busySpacing("touch")).toEqual({ min: 28, stack: 56 });
    });

    it("asks more in a Facing row, whose turns carry a diamond and a tab", () => {
        expect(busySpacing("mouse", true).min).toBe(BUSY_TURN_PX.mouse);
        expect(busySpacing("touch", true).min).toBe(BUSY_TURN_PX.touch);
        // A stack never needs less than one turn does
        expect(busySpacing("touch", true).stack).toBe(
            Math.max(BUSY_STACK_PX.touch, BUSY_TURN_PX.touch),
        );
    });
});

describe("busyBands: where a row's things run together", () => {
    it("leaves things with room as they are", () => {
        // Every 4 counts at 16 px a count: 64 px apart
        expect(busyBands(points([1, 5, 9, 13, 17], 16), MOUSE)).toEqual([]);
        // Just enough room: exactly the minimum apart
        expect(busyBands(points(run(1, 10), 14), MOUSE)).toEqual([]);
    });

    it("makes one band of neighbors closer than the minimum", () => {
        const items = points(run(1, 64), 8);
        expect(busyBands(items, MOUSE)).toEqual([
            {
                first: 0,
                last: 63,
                left: 8,
                right: 512,
                changes: 64,
                cues: 64,
                fromCount: 1,
                toCount: 64,
            },
        ]);
    });

    it("needs three changes: two close neighbors stay as they are", () => {
        expect(busyBands(points([1, 2, 20, 21], 8), MOUSE)).toEqual([]);
        expect(busyBands(points([1, 2, 3, 20], 8), MOUSE)).toMatchObject([
            { first: 0, last: 2, changes: 3 },
        ]);
    });

    it("counts a count once however many things start on it", () => {
        // Three bars on one count are one change: no band
        const stacked = [
            ...points([4], 8),
            ...points([4], 8),
            ...points([4], 8),
        ];
        expect(busyBands(stacked, MOUSE)).toEqual([]);
        const more = [...stacked, ...points([5, 6], 8)];
        expect(busyBands(more, MOUSE)).toMatchObject([
            { first: 0, last: 4, changes: 3, cues: 5 },
        ]);
    });

    it("keeps the things beside a band", () => {
        const items = points([1, 20, 21, 22, 23, 40, 60], 8);
        const bands = busyBands(items, MOUSE);
        expect(bands).toMatchObject([
            { first: 1, last: 4, fromCount: 20, toCount: 23 },
        ]);
        expect([...busyRow(items, MOUSE).bandOf]).toEqual([
            -1, 0, 0, 0, 0, -1, -1,
        ]);
    });

    it("gives a mark that stands for three cues or more the room of three", () => {
        // 21 px a count is room for single marks...
        expect(busyBands(points(run(1, 64), 21), MOUSE)).toEqual([]);
        // ...and for pairs, but not for marks that each stand for 48 cues
        expect(busyBands(points(run(1, 64), 21, 2), MOUSE)).toEqual([]);
        expect(busyBands(points(run(1, 64), 21, 48), MOUSE)).toMatchObject([
            { changes: 64, cues: 64 * 48 },
        ]);
        // With the room of three they are marks again
        expect(busyBands(points(run(1, 64), 42, 48), MOUSE)).toEqual([]);
    });

    it("leaves a lone stack as it is", () => {
        expect(busyBands(points([8], 21, 48), MOUSE)).toEqual([]);
        expect(busyBands(points([8, 9], 21, 48), MOUSE)).toEqual([]);
    });

    it("ends a band of bars where a bar with room of its own starts", () => {
        // Five one-count bars, then one that lasts 20 counts
        const items = bars(
            [
                [1, 2],
                [2, 3],
                [3, 4],
                [4, 5],
                [5, 6],
                [6, 26],
            ],
            8,
        );
        expect(busyBands(items, MOUSE, { bars: true })).toMatchObject([
            { first: 0, last: 4, left: 8, right: 48, changes: 5 },
        ]);
        // Marks have no width: the last of a run is in its band
        expect(busyBands(items, MOUSE)).toMatchObject([{ first: 0, last: 5 }]);
    });

    it("never draws a band over what follows it", () => {
        // Long bars that start close together: the band stops where the bar after it starts
        const items = bars(
            [
                [1, 30],
                [2, 30],
                [3, 30],
                [4, 30],
                [10, 30],
            ],
            8,
        );
        expect(busyBands(items, MOUSE, { bars: true })).toMatchObject([
            { first: 0, last: 2, left: 8, right: 32 },
        ]);
    });
});

describe("busyRow: what is in view", () => {
    const row = busyRow(
        bars(
            [
                [0, 100],
                [10, 12],
                [20, 22],
                [30, 32],
                [40, 42],
            ],
            10,
        ),
        MOUSE,
        { bars: true },
    );

    it("finds the first thing at or past a place", () => {
        expect(firstAtOrAfter(row.items, -5)).toBe(0);
        expect(firstAtOrAfter(row.items, 100)).toBe(1);
        expect(firstAtOrAfter(row.items, 101)).toBe(2);
        expect(firstAtOrAfter(row.items, 9999)).toBe(5);
    });

    it("keeps a long bar that started before the view and still reaches into it", () => {
        expect(itemsInView(row, 250, 350)).toEqual([0, 4]);
        // Past the long bar's end only what starts in view is left
        expect(itemsInView(row, 1001, 2000)).toEqual([5, 5]);
        expect(itemsInView(row, -100, 50)).toEqual([0, 1]);
    });

    it("says whether anything reaches into a stretch", () => {
        expect(reachesInto(row, 500, 600)).toBe(true);
        expect(reachesInto(row, 1000, 1100)).toBe(false);
        const marks = busyRow(points([10, 20], 10), MOUSE);
        expect(reachesInto(marks, 95, 105)).toBe(true);
        expect(reachesInto(marks, 105, 195)).toBe(false);
    });
});

describe("busyStretches: darker where more changes", () => {
    it("is one stretch where the band is even", () => {
        const items = points(run(1, 64), 8);
        const [band] = busyBands(items, MOUSE);
        expect(busyStretches(items, band!, MOUSE, -Infinity, Infinity)).toEqual(
            [{ from: 0, to: 504, level: 1 }],
        );
    });

    it("is darker where each change holds more cues", () => {
        // 16 counts of single marks, then 16 counts of marks for 48 cues each, 8 px a count
        const items = [...points(run(1, 16), 8), ...points(run(17, 32), 8, 48)];
        const [band] = busyBands(items, MOUSE);
        const stretches = busyStretches(
            items,
            band!,
            MOUSE,
            -Infinity,
            Infinity,
        );
        expect(stretches).toHaveLength(2);
        expect(stretches[0]).toMatchObject({ from: 0, level: 1 });
        expect(stretches[1]).toMatchObject({ level: 4 });
        expect(stretches[0]!.to).toBe(stretches[1]!.from);
        expect(stretches[1]!.to).toBe(band!.right - band!.left);
    });

    it("works out only the part in view", () => {
        const items = points(run(1, 2000), 4);
        const [band] = busyBands(items, MOUSE);
        const stretches = busyStretches(items, band!, MOUSE, 4000, 4400);
        expect(stretches).toEqual([{ from: 3996, to: 4396, level: 2 }]);
    });
});

describe("busyZoom: how far a click zooms in", () => {
    it("zooms until the changes pressed have room for a bar and its name", () => {
        // 8 px a count: 48 px needs six times the zoom
        const items = points(run(1, 64), 8);
        const [band] = busyBands(items, MOUSE);
        expect(busyZoom(items, band!, MOUSE, 200)).toBe(BUSY_OPEN_PX / 8);
    });

    it("zooms far enough to take stacks out of their band", () => {
        // 21 px a count, each mark for 48 cues: 48 px is room enough (more than the 42 they need)
        const items = points(run(1, 64), 21, 48);
        const [band] = busyBands(items, MOUSE);
        const factor = busyZoom(items, band!, MOUSE, 300);
        expect(factor).toBeCloseTo(48 / 21);
        const zoomed = points(run(1, 64), 21 * factor, 48);
        expect(busyBands(zoomed, MOUSE)).toEqual([]);
    });

    it("opens the closest of the changes around the click", () => {
        // Counts 1 to 10 a count apart, then half counts
        const items = points([...run(1, 10), 10.5, 11, 11.5, 12, 12.5, 13], 8);
        const [band] = busyBands(items, MOUSE);
        expect(busyZoom(items, band!, MOUSE, 2 * 8)).toBe(6);
        expect(busyZoom(items, band!, MOUSE, 12 * 8)).toBe(12);
    });

    it("zooms a Facing row further: a turn's diamond and tab take some of its bar", () => {
        const items = points(run(1, 64), 8);
        const turns = busySpacing("mouse", true);
        const [band] = busyBands(items, turns);
        expect(busyZoom(items, band!, turns, 200, BUSY_TURN_OPEN_PX)).toBe(
            BUSY_TURN_OPEN_PX / 8,
        );
    });

    it("never zooms out", () => {
        const items = points([1, 2, 3], 13);
        const [band] = busyBands(items, MOUSE);
        expect(busyZoom(items, band!, MOUSE, 20)).toBeGreaterThanOrEqual(1);
    });
});
