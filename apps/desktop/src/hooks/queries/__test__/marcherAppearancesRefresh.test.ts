import { describe, expect, it, vi } from "vitest";
import { hashKey, QueryClient } from "@tanstack/react-query";

vi.mock("@/global/queryClient", () => ({ queryClient: undefined }));

const {
    createMarchersMutationOptions,
    updateMarchersMutationOptions,
    deleteMarchersMutationOptions,
    marcherKeys,
} = await import("../useMarchers");
const {
    createSectionAppearancesMutationOptions,
    updateSectionAppearancesMutationOptions,
    deleteSectionAppearancesMutationOptions,
    sectionAppearanceKeys,
} = await import("../useSectionAppearances");
const { invalidateItemsAndMarchers, itemKeys } = await import("../useItems");
const { tagKeys } = await import("../tags/queries");
const { marcherAppearancesKeys } = await import("../marcherAppearancesKeys");
const { tableNamesToQueryKeys } = await import("../utils");

/*
 * The 3D View colors performers from the marcher appearances, a query built from the marchers, the
 * section and tag styles and the field's theme. It never goes stale on its own, so everything that
 * writes those must refresh it, after the query it's built from.
 */

const looks = marcherAppearancesKeys.all();

/** The keys refreshed by a mutation's success, in the order they were asked for */
async function refreshedBy(
    options: (qc: QueryClient) => { onSuccess?: unknown },
): Promise<unknown[]> {
    const qc = new QueryClient();
    const invalidate = vi
        .spyOn(qc, "invalidateQueries")
        .mockResolvedValue(undefined);
    await (options(qc).onSuccess as (...args: unknown[]) => unknown)([], []);
    // The update and delete mutations don't wait for their refresh
    await vi.waitFor(() =>
        expect(
            invalidate.mock.calls.map(([filters]) => filters?.queryKey),
        ).toContainEqual(looks),
    );
    return invalidate.mock.calls.map(([filters]) => filters?.queryKey);
}

describe("the marcher appearances are refreshed", () => {
    it.each([
        ["creating marchers", createMarchersMutationOptions],
        ["updating marchers", updateMarchersMutationOptions],
        ["deleting marchers", deleteMarchersMutationOptions],
    ])("after the marchers by %s", async (_, options) => {
        const keys = await refreshedBy(options as never);
        expect(keys).toContainEqual(marcherKeys.all());
        expect(keys.at(-1)).toEqual(looks);
    });

    it("after the deleted marchers' tags, whose ids a new marcher can take", async () => {
        const keys = await refreshedBy(deleteMarchersMutationOptions as never);
        expect(keys).toContainEqual(tagKeys.allMarcherTags());
    });

    it("after a deleted item's tags, whose id a new marcher can take", async () => {
        const qc = new QueryClient();
        let tagsRead = () => {};
        const invalidate = vi
            .spyOn(qc, "invalidateQueries")
            .mockImplementation((filters) =>
                hashKey(filters!.queryKey!) ===
                hashKey(tagKeys.allMarcherTags())
                    ? new Promise((resolve) => (tagsRead = resolve))
                    : Promise.resolve(),
            );
        const refreshed = invalidateItemsAndMarchers(qc);
        // The items don't wait for the tags, the looks do
        await vi.waitFor(() =>
            expect(invalidate).toHaveBeenCalledWith({
                queryKey: itemKeys.all(),
            }),
        );
        expect(invalidate).not.toHaveBeenCalledWith({ queryKey: looks });
        tagsRead();
        await refreshed;
        expect(invalidate).toHaveBeenLastCalledWith({ queryKey: looks });
    });

    it("by a front ensemble preset, which adds performers", async () => {
        const qc = new QueryClient();
        const invalidate = vi.spyOn(qc, "invalidateQueries");
        await invalidateItemsAndMarchers(qc);
        expect(invalidate).toHaveBeenLastCalledWith({ queryKey: looks });
    });

    it.each([
        ["creating", createSectionAppearancesMutationOptions],
        ["updating", updateSectionAppearancesMutationOptions],
        ["deleting", deleteSectionAppearancesMutationOptions],
    ])("after the section styles by %s one", async (_, options) => {
        expect(await refreshedBy(options as never)).toEqual([
            sectionAppearanceKeys.all(),
            looks,
        ]);
    });

    it.each([
        "marchers",
        "section_appearances",
        "tags",
        "tag_appearances",
        "marcher_tags",
        "field_properties",
    ])("last, by an undo or redo that touches %s", (table) => {
        expect(tableNamesToQueryKeys(new Set([table, "pages"]))).toEqual([
            [table],
            ["pages"],
            looks,
        ]);
    });

    it("not by an undo that leaves them alone", () => {
        expect(tableNamesToQueryKeys(new Set(["pages"]))).toEqual([["pages"]]);
    });
});
