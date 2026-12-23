import { useSyncExternalStore } from "react";
import {
    keepPreviousData,
    queryOptions,
    useQuery,
} from "@tanstack/react-query";
import { db } from "@/global/database/db";
import { readBasicRows } from "@/db-functions/basicRows";
import { withTimelineWriteLock } from "@/db-functions/history";
import { timelineRowsEpoch } from "@/timeline/timelineRowsEpoch";
import { useTimelineResolverStore } from "@/timeline/timelineStore";

const KEY_BASE = "timeline_basic_rows";

/** Moves whenever the tables `readBasicRows` reads may have changed; the change log covers all. */
const rowsEpoch = timelineRowsEpoch(["assignments", "transitions", "lanes"]);

/** Counts the resolvers installed: another one means another file, or tables read from scratch. */
let builds = 0;
useTimelineResolverStore.subscribe((state, previous) => {
    if (state.resolver !== previous.resolver) builds++;
});

const subscribe = (notify: () => void) => {
    const stops = [
        rowsEpoch.subscribe(notify),
        useTimelineResolverStore.subscribe(notify),
    ];
    return () => stops.forEach((stop) => stop());
};
const snapshot = () => `${builds}:${rowsEpoch.now()}`;

/**
 * Keys for Basic mode's rows (`readBasicRows`). They carry a count that every committed edit,
 * undo, redo and cold build that may have changed the rows moves, so nothing has to invalidate
 * them: like the other timeline views, they follow the change log (`hooks/queries/utils.ts` maps
 * the timeline tables to no keys for that reason). An edit of where people go changes none of the
 * rows, so it reads nothing.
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
        // Under the write lock, so no write lands while the rows are read
        queryFn: () => withTimelineWriteLock(() => readBasicRows(db)),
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
