import { useSyncExternalStore } from "react";
import {
    keepPreviousData,
    queryOptions,
    useQuery,
} from "@tanstack/react-query";
import { db } from "@/global/database/db";
import { readBasicRows } from "@/db-functions/basicRows";
import { withTimelineWriteLock } from "@/db-functions/history";
import { timelineBatchesDelivered } from "@/db-functions/timelineChanges";
import { useTimelineDisplayStore } from "@/db-functions/timelineDisplay";
import { timelineRowsEpoch } from "@/timeline/timelineRowsEpoch";
import { useTimelineResolverStore } from "@/timeline/timelineStore";

const KEY_BASE = "timeline_basic_rows";

/** Moves whenever the tables `readBasicRows` reads may have changed; the change log covers all. */
const rowsEpoch = timelineRowsEpoch(["assignments", "transitions", "lanes"]);

/**
 * Counts the reads started over for another reason than the rows: another resolver, since it means
 * another file or tables read from scratch, and any edit after a read that failed (`failed`) or a
 * batch that was lost.
 */
let restarts = 0;
/** The rows whose last read failed: nothing is shown for them until one succeeds */
let failed: string | null = null;

const snapshot = () => `${restarts}:${rowsEpoch.now()}`;

/** Any edit reads rows that couldn't be read again, whether or not it may have changed them. */
const retryFailed = () => {
    if (failed === snapshot()) restarts++;
};
// Before any view follows these stores, so a view sees an edit and its new key together
useTimelineResolverStore.subscribe((state, previous) => {
    if (state.resolver !== previous.resolver) restarts++;
    else if (state.version !== previous.version) retryFailed();
});
useTimelineDisplayStore.subscribe(() => {
    // The rows' own count hears only of logged edits, so it can't say a batch before was lost
    if (!timelineBatchesDelivered()) restarts++;
    else retryFailed();
});

const subscribe = (notify: () => void) => {
    const stops = [
        rowsEpoch.subscribe(notify),
        useTimelineResolverStore.subscribe(notify),
        useTimelineDisplayStore.subscribe(notify),
    ];
    return () => stops.forEach((stop) => stop());
};

/** Reads the rows named `rows`, noting whether they could be read. */
const readRows = async (rows: string) => {
    try {
        // Under the write lock, so no write lands while the rows are read
        const read = await withTimelineWriteLock(() => readBasicRows(db));
        if (failed === rows) failed = null;
        return read;
    } catch (error) {
        // A read for rows since replaced says nothing about the ones now
        if (rows === snapshot()) failed = rows;
        throw error;
    }
};

/**
 * Keys for Basic mode's rows (`readBasicRows`). They carry a count that every committed edit,
 * undo, redo and cold build that may have changed the rows moves, so nothing has to invalidate
 * them: like the other timeline views, they follow the change log (`hooks/queries/utils.ts` maps
 * the timeline tables to no keys for that reason). An edit of where people go changes none of the
 * rows, so it reads nothing, unless the last read failed: then every edit tries again.
 */
export const basicRowsKeys = {
    all: () => [KEY_BASE] as const,
    at: (rows: string) => [KEY_BASE, rows] as const,
};

/** The key of the rows as they are now. */
export const currentBasicRowsKey = () => basicRowsKeys.at(snapshot());

export const basicRowsQueryOptions = (rows: string) =>
    queryOptions({
        queryKey: basicRowsKeys.at(rows),
        queryFn: () => readRows(rows),
        staleTime: Infinity,
        // Keep showing the last rows while the next ones load, so locks and ticks don't flicker
        placeholderData: keepPreviousData,
    });

/**
 * Every assignment row as Basic mode reads it (`BasicRow`), current after every timeline edit.
 * Reads nothing while `enabled` is false (Expert), since every edit would otherwise re-read them.
 */
export function useBasicRows(enabled = true) {
    const rows = useSyncExternalStore(subscribe, snapshot);
    return useQuery({ ...basicRowsQueryOptions(rows), enabled });
}
