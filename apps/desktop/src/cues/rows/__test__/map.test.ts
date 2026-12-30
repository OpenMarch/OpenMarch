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
    // Count c clicks on beat c + 1; a page box holds the beats in (start, end]
    const beatOf = (count: number) => count + 1;

    it("are the counts whose click is in each page's box, covering the whole show in order", () => {
        const spans = pageSpans(
            [
                { start: 16, end: 32, name: "2" },
                { start: 0, end: 16, name: "1" },
                { start: 32, end: 40, name: "2A" },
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
            [{ start: 40, end: 48, name: "1" }],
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
                { start: 0, end: 16, name: "1" },
                { start: 16, end: 32, name: "2" },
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

    it("draw nothing, together, in groups and a ripple at none, a quarter, about half and all of the accent", () => {
        expect(MAP_ALPHA).toEqual({ 0: 0, 1: 0.25, 2: 0.55, 3: 1 });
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
