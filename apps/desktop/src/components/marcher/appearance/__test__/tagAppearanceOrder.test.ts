// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { TagAppearance } from "@/db-functions";
import { byTagAppearancePriority } from "@/services/appearance/tagAppearancePages";
import {
    carriedTagAppearance,
    reorderTagAppearances,
} from "../tagAppearanceOrder";

const list = [
    { id: 10, priority: 2 },
    { id: 11, priority: 1 },
    { id: 12, priority: 0 },
];

describe("reorderTagAppearances", () => {
    it("moves an item up and renumbers priorities, highest first", () => {
        expect(reorderTagAppearances(list, 2, 1)).toEqual([
            { id: 10, priority: 2 },
            { id: 12, priority: 1 },
            { id: 11, priority: 0 },
        ]);
    });

    it("moves an item down", () => {
        expect(reorderTagAppearances(list, 0, 1)?.map((a) => a.id)).toEqual([
            11, 10, 12,
        ]);
    });

    it("moves across several places, as a drag does", () => {
        expect(reorderTagAppearances(list, 0, 2)?.map((a) => a.id)).toEqual([
            11, 12, 10,
        ]);
    });

    it("does nothing past either end or in place", () => {
        expect(reorderTagAppearances(list, 0, -1)).toBeNull();
        expect(reorderTagAppearances(list, 2, 3)).toBeNull();
        expect(reorderTagAppearances(list, 1, 1)).toBeNull();
    });

    it("does not change the input", () => {
        reorderTagAppearances(list, 0, 2);
        expect(list.map((a) => a.id)).toEqual([10, 11, 12]);
    });
});

describe("carriedTagAppearance", () => {
    const style = (id: number, tag_id: number, priority = 0) =>
        ({
            id,
            tag_id,
            priority,
            start_page_id: 1,
            shape_type: "square",
            visible: true,
            label_visible: false,
            created_at: "then",
            updated_at: "then",
        }) as TagAppearance;

    it("starts from the look the tag has on the page", () => {
        expect(carriedTagAppearance([style(5, 1, 3)], 1, 7)).toEqual({
            tag_id: 1,
            start_page_id: 7,
            priority: 3,
            shape_type: "square",
            visible: true,
            label_visible: false,
        });
    });

    it("is blank for a tag with no look there", () => {
        expect(carriedTagAppearance([style(5, 2)], 1, 7)).toEqual({
            tag_id: 1,
            start_page_id: 7,
        });
    });

    it("keeps which of two tags is drawn", () => {
        for (const [a, b] of [
            [style(1, 1), style(2, 2)],
            [style(2, 1), style(1, 2)],
            [style(1, 1, 4), style(2, 2, 1)],
        ] as const) {
            const before = [a, b].sort(byTagAppearancePriority)[0]!.tag_id;
            const added = {
                ...carriedTagAppearance([a, b], 1, 7),
                id: 99,
            } as TagAppearance;
            expect([added, b].sort(byTagAppearancePriority)[0]!.tag_id).toBe(
                before,
            );
        }
    });
});
