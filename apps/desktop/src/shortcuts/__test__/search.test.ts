// @vitest-environment node
import { describe, expect, it } from "vitest";
import { searchItems, searchScore } from "../search";

describe("searchScore", () => {
    it("requires every word, in any order", () => {
        expect(
            searchScore("move up", ["Move selected marcher(s) up"]),
        ).toBeDefined();
        expect(
            searchScore("up move", ["Move selected marcher(s) up"]),
        ).toBeDefined();
        expect(
            searchScore("move left", ["Move selected marcher(s) up"]),
        ).toBeUndefined();
    });

    it("matches words across fields", () => {
        expect(
            searchScore("print sheets", [
                "Export coordinate sheets",
                "File",
                "print",
                "pdf",
            ]),
        ).toBeDefined();
    });
});

describe("searchItems", () => {
    it("puts a label typed in full first, ahead of an earlier item that only contains its words", () => {
        const items = [
            "Position: Flag pop toss",
            "Position: Flag toss",
            "Position: Rifle toss",
        ];
        const found = (query: string, boost?: (item: string) => number) =>
            searchItems(items, query, (item) => [item, "toss"], boost);
        expect(found("Position: Flag toss")[0]).toBe("Position: Flag toss");
        // however it is cased and spaced, and whatever is used more often
        expect(
            found("  position:  flag TOSS ", (item) =>
                item.includes("pop") ? 5 : 0,
            )[0],
        ).toBe("Position: Flag toss");
        // short of the whole label, the order is the score's, then the list's
        expect(found("flag toss")).toEqual(items.slice(0, 2));
    });

    const items = ["Export video", "Play video", "Video export settings"];

    it("ranks prefix, then word start, then substring", () => {
        expect(
            searchItems(
                ["Export video", "Import portfolio", "Port settings"],
                "port",
                (i) => [i],
            ),
        ).toEqual(["Port settings", "Import portfolio", "Export video"]);
    });

    it("returns everything for an empty query", () => {
        expect(searchItems(items, "  ", (i) => [i])).toEqual(items);
    });
});
