// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { mapLevels } from "../../consolidate";
import {
    flags,
    person,
    resetCues,
    show,
} from "../../consolidate/__test__/fixtures";
import { MAP_ALPHA, pageSpans, spanAt } from "../map";

beforeEach(resetCues);

describe("the map's pages", () => {
    // Count c is written on beat c + 1 and covers the ruler's count after it; a page box holds
    // the counts written from its start up to its end (UI-43)
    const beatOf = (count: number) => count + 1;

    it("are the counts written in each page's box, covering the whole show in order", () => {
        const spans = pageSpans(
            [
                { start: 17, end: 33, name: "2" },
                { start: 1, end: 17, name: "1" },
                { start: 33, end: 41, name: "2A" },
            ],
            beatOf,
            40,
        );
        expect(spans).toEqual([
            { from: 0, to: 16, name: "1" },
            { from: 16, to: 32, name: "2" },
            { from: 32, to: 40, name: "2A" },
        ]);
    });

    it("fills counts no page holds with unnamed stretches of sixteen", () => {
        const spans = pageSpans(
            [{ start: 41, end: 49, name: "1" }],
            beatOf,
            60,
        );
        expect(spans).toEqual([
            { from: 0, to: 16 },
            { from: 16, to: 32 },
            { from: 32, to: 40 },
            { from: 40, to: 48, name: "1" },
            { from: 48, to: 60 },
        ]);
        expect(pageSpans([], beatOf, 20)).toEqual([
            { from: 0, to: 16 },
            { from: 16, to: 20 },
        ]);
    });

    it("finds the page a count is on", () => {
        const spans = pageSpans(
            [
                { start: 1, end: 17, name: "1" },
                { start: 17, end: 33, name: "2" },
            ],
            beatOf,
            32,
        );
        expect(spanAt(spans, 0)).toBe(0);
        expect(spanAt(spans, 15)).toBe(0);
        expect(spanAt(spans, 16)).toBe(1);
        expect(spanAt(spans, 99)).toBe(1);
        expect(spanAt([], 4)).toBe(-1);
    });
});

describe("the map's cells", () => {
    const pages = [0, 16, 32, 48].map((from) => ({ from, to: from + 16 }));

    it("draw nothing, together, in groups and a ripple in four quiet steps, never full strength", () => {
        expect(MAP_ALPHA).toEqual({ 0: 0, 1: 0.14, 2: 0.28, 3: 0.45 });
    });

    it("are empty where nothing happens, 1 where the row is together, 2 in groups, 3 for a ripple", () => {
        const row = flags(
            show(12, (id) =>
                person(
                    64,
                    [],
                    [
                        // Page 2: everyone tosses at once
                        [16, 2, "toss"],
                        // Page 3: half spin
                        ...(id <= 6 ? ([[32, 2, "spin"]] as const) : []),
                        // Page 4: a drop passed down the line
                        [48 + id - 1, 2, "drop"],
                    ],
                ),
            ),
        );
        expect(mapLevels(row, pages)).toEqual([0, 1, 2, 3]);
    });

    it("count a held change on the page it lands on, and not the pages it goes on through", () => {
        const row = flags(show(8, () => person(64, [[20, "rifle"]])));
        expect(mapLevels(row, pages)).toEqual([0, 1, 0, 0]);
    });
});
