import { describe, expect, it } from "vitest";
import { cueCountsWhere } from "../countsWhere";
import { listItems, type KindLine } from "../rows/list";
import { pageSpans } from "../rows/map";
import { isolatedTimelineName } from "@/components/timeline/TimelineIsolationBar";
import { rangeWhere } from "@/timeline/timelineRangeWords";
import { translateTimelineText } from "@/timeline/translateTimelineText";

// One way of naming counts (docs/timeline/ui.md, UI-43): the numbers the timeline's ruler has
// over a stretch are the numbers every line says for it.
//
// Three pages of 8 counts. Page 1 holds the timeline's beats 1 to 8, so its box is beats 1 to 9,
// and count c of the show is written on beat c + 1.
const page = (id: number, name: string, beats: number[]) => ({
    id,
    name,
    beats: beats.map((index) => ({ index })),
});
const PAGES = [
    page(0, "0", [0]),
    page(1, "1", [1, 2, 3, 4, 5, 6, 7, 8]),
    page(2, "2", [9, 10, 11, 12, 13, 14, 15, 16]),
    page(3, "3", [17, 18, 19, 20, 21, 22, 23, 24]),
];
const BOXES = [
    { start: 1, end: 9, name: "1" },
    { start: 9, end: 17, name: "2" },
    { start: 17, end: 25, name: "3" },
];
const beatOf = (count: number) => count + 1;
const said = (from: number, to: number) => {
    const where = cueCountsWhere(from, to, BOXES);
    return where && translateTimelineText(where);
};
/** A cue's line in the exact-moves list: its page, and its counts within the page */
const listed = (from: number, to: number | null) => {
    const line = { layer: "moves", from, to, cueIds: [1] };
    const items = listItems(
        [{ kind: "position", line } as unknown as KindLine<"position">],
        pageSpans(BOXES, beatOf, 24),
    );
    const heading = items.find((item) => item.type === "page");
    const row = items.find((item) => item.type === "line");
    return {
        page: heading?.type === "page" ? heading.name : undefined,
        from: row?.type === "line" ? row.from : undefined,
        to: row?.type === "line" ? row.to : undefined,
    };
};

describe("one stretch of counts, in every place that words it", () => {
    // A toss written on the show's count 18 (beat 19), 4 counts long: it ends on beat 23. On the
    // ruler that is page 3's counts 3 to 6
    const FROM = 18;
    const TO = 22;

    it("a picked cue's line, the add menu, a row's tooltip and a drag's tag say the ruler's counts", () => {
        expect(said(beatOf(FROM), beatOf(TO))).toBe("Page 3, counts 3–6");
    });

    it("Write's banner says the same for the same stretch", () => {
        expect(
            isolatedTimelineName(
                { start: beatOf(FROM), end: beatOf(TO) },
                PAGES,
            ),
        ).toBe("Page 3, counts 3–6");
    });

    it("a move over the same stretch is worded the same", () => {
        const at = rangeWhere({ start: beatOf(FROM), end: beatOf(TO) }, BOXES);
        expect(at && translateTimelineText(at.where)).toBe(
            "Page 3, counts 3–6",
        );
    });

    it("the exact-moves list has it under the same page with the same counts", () => {
        expect(listed(FROM, TO)).toEqual({ page: "3", from: 3, to: 6 });
    });

    it("one count clicked names the first count a drag from it names", () => {
        expect(said(beatOf(FROM), beatOf(FROM) + 1)).toBe("Page 3, count 3");
        // A lasting cue has no end of its own: the count it starts on
        expect(said(beatOf(FROM), beatOf(FROM))).toBe("Page 3, count 3");
        expect(listed(FROM, null)).toMatchObject({ page: "3", from: 3 });
    });

    it("a cue written on a page's flag is on that page's count 1", () => {
        // Count 16 is written on beat 17, where page 3's box starts
        expect(said(beatOf(16), beatOf(20))).toBe("Page 3, counts 1–4");
        expect(
            isolatedTimelineName({ start: beatOf(16), end: beatOf(20) }, PAGES),
        ).toBe("Page 3, counts 1–4");
        expect(listed(16, 20)).toEqual({ page: "3", from: 1, to: 4 });
        // And the show's first count is page 1's count 1, not before it
        expect(said(beatOf(0), beatOf(0) + 1)).toBe("Page 1, count 1");
        expect(listed(0, 1)).toEqual({ page: "1", from: 1, to: 1 });
    });

    it("a cue over a whole page has that page's counts", () => {
        expect(said(beatOf(8), beatOf(16))).toBe("Page 2, counts 1–8");
        expect(listed(8, 16)).toEqual({ page: "2", from: 1, to: 8 });
    });
});
