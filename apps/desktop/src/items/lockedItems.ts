import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { queryClient } from "@/global/queryClient";
import { isPerformer } from "@/global/classes/Marcher";
import { allItemsQueryOptions } from "@/hooks/queries/useItems";
import { allMarcherRowsQueryOptions } from "@/hooks/queries/useMarchers";
import { getSelectedMarchers } from "@/stores/SelectedMarchersStore";

/**
 * The marchers rows that are locked: performers by their own flag, props and equipment by their
 * item's (`db-functions/lockedItems.ts`)
 */
const lockedIdsOf = (
    rows:
        | readonly { id: number; type?: string | null; locked?: boolean }[]
        | undefined,
    items: readonly { marcher_id: number; locked: boolean }[] | undefined,
): ReadonlySet<number> =>
    new Set([
        ...(rows ?? [])
            .filter((row) => row.locked && isPerformer(row))
            .map((row) => row.id),
        ...(items ?? [])
            .filter((item) => item.locked)
            .map((item) => item.marcher_id),
    ]);

/**
 * The marchers rows of everyone and everything locked: the pit's players and equipment, and any
 * other marcher or prop locked by hand. A prop is a marcher with a size and a rotation (props
 * epic, fork #1239): every marcher tool takes marchers, props and equipment alike, and leaves
 * only these out.
 */
export function useLockedIds(): ReadonlySet<number> {
    const { data: rows } = useQuery(allMarcherRowsQueryOptions());
    const { data: items } = useQuery(allItemsQueryOptions());
    return useMemo(() => lockedIdsOf(rows, items), [rows, items]);
}

/** `marchers` without the locked ones among them, in their order */
export const withoutLocked = <T extends { id: number }>(
    marchers: readonly T[],
    locked: ReadonlySet<number>,
): T[] =>
    locked.size === 0
        ? [...marchers]
        : marchers.filter((marcher) => !locked.has(marcher.id));

/** The selection a marcher tool acts on: everything selected but the locked ones */
export function useUnlockedOnly<T extends { id: number }>(
    marchers: readonly T[] | undefined,
): T[] {
    const locked = useLockedIds();
    return useMemo(
        () => withoutLocked(marchers ?? [], locked),
        [marchers, locked],
    );
}

/** The ids selected now without the locked ones, as `useUnlockedOnly` gives them, outside React */
export function unlockedSelectionIds(): number[] {
    const locked = lockedIdsOf(
        queryClient.getQueryData(allMarcherRowsQueryOptions().queryKey),
        queryClient.getQueryData(allItemsQueryOptions().queryKey),
    );
    return withoutLocked(getSelectedMarchers(), locked).map((m) => m.id);
}
