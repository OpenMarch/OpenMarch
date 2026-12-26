import { useCallback, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import {
    allMarchersQueryOptions,
    allMarcherRowsQueryOptions,
    allTagsQueryOptions,
    marcherIdsForAllTagIdsQueryOptions,
} from "@/hooks/queries";
import { useUnlockedOnly } from "@/items/lockedItems";
import { useSelectedMarchers } from "@/context/SelectedMarchersContext";
import { performersOnly } from "@/global/classes/Marcher";
import {
    familiesOf,
    idsAmong,
    drillPrefixesOf,
    idsInFamily,
    idsInSameSections,
    idsInSections,
    idsWithDrillPrefix,
    sectionsOf,
    selectionWith,
    tagsWithMembers,
} from "./selectBy";

/**
 * The groups a selection can be picked by, and picking one: what the Select tab's "Select by"
 * and the field menu's Select submenu both list and run. Sections, tags and drill prefixes take
 * props too (props epic, fork #1239), families the performers alone; none takes a locked one.
 * `add` adds the group to the selection instead of replacing it (Shift, or Add on a tablet).
 */
export function useSelectBy() {
    const { data: marchers, isSuccess: loaded } = useQuery(
        allMarchersQueryOptions(),
    );
    const { data: rows } = useQuery(allMarcherRowsQueryOptions());
    const unlocked = useUnlockedOnly(rows ?? marchers);
    const { data: tagList, isSuccess: tagsLoaded } = useQuery(
        allTagsQueryOptions(),
    );
    const { data: tagMembers, isSuccess: tagMembersLoaded } = useQuery(
        marcherIdsForAllTagIdsQueryOptions(),
    );
    const selection = useSelectedMarchers();

    const selectIds = useCallback(
        (ids: readonly number[], add: boolean) => {
            if (!selection) return;
            selection.setSelectedMarchers(
                selectionWith(
                    rows ?? marchers ?? [],
                    selection.selectedMarchers,
                    ids,
                    add,
                ),
            );
        },
        [marchers, rows, selection],
    );

    return useMemo(() => {
        const performers = performersOnly(unlocked);
        return {
            loaded,
            /** Who can be selected by section, tag or prefix (unlocked rows, props included) */
            unlocked,
            // Only groups someone is in, so none selects nobody
            sections: sectionsOf(unlocked),
            families: familiesOf(performers),
            tags:
                tagsLoaded && tagMembersLoaded
                    ? tagsWithMembers(tagList ?? [], tagMembers, unlocked)
                    : [],
            /** Whether the tags' members are known, so a tag can be picked */
            tagsKnown: tagMembersLoaded,
            drillPrefixes: drillPrefixesOf(unlocked),
            selectIds,
            selectSection: (name: string, add: boolean) =>
                selectIds(idsInSections(unlocked, new Set([name])), add),
            selectFamily: (family: string, add: boolean) =>
                selectIds(idsInFamily(performers, family), add),
            /** False when the tag's performers aren't known yet */
            selectTag: (tagId: number, add: boolean) => {
                const ids = tagMembersLoaded
                    ? tagMembers.get(tagId)
                    : undefined;
                if (ids == null) return false;
                // never a locked one, as Select all and the other groups
                selectIds(idsAmong(ids, unlocked), add);
                return true;
            },
            selectDrillPrefix: (prefix: string, add: boolean) =>
                selectIds(idsWithDrillPrefix(unlocked, prefix), add),
            /** Everyone in the selected performers' sections (Select same section) */
            sameSectionIds: () =>
                idsInSameSections(
                    unlocked,
                    (selection?.selectedMarchers ?? []).map((m) => m.id),
                ),
        };
    }, [
        loaded,
        unlocked,
        tagList,
        tagsLoaded,
        tagMembers,
        tagMembersLoaded,
        selectIds,
        selection,
    ]);
}

export type SelectBy = ReturnType<typeof useSelectBy>;
