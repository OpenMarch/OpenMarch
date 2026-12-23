import { useEffect, useMemo, useRef, useState } from "react";
import type { Resolver } from "@openmarch/core";
import { asc } from "drizzle-orm";
import { schema } from "@/global/database/db";
import { withTimelineWriteLock } from "@/db-functions/history";
import { timelineDisplayVersion } from "@/db-functions/timelineDisplay";
import {
    subscribeTimelineChanges,
    timelineBatchesDelivered,
} from "@/db-functions/timelineChanges";
import type { DbConnection, DbTransaction } from "@/db-functions/types";
import type { TimelineInput } from "@/components/timeline/Timeline";
import { assignmentFromRow } from "./timelineRows";
import { resolverSpans, useTimelineResolverStore } from "./timelineStore";
import { useTimelineViewVersions } from "./useTimelineViewVersions";
import {
    buildTimelineClipTracks,
    type TimelineViewTables,
} from "./timelineViewModel";

/**
 * Reads the rows the view-model adapter needs. Call it where no timeline write can commit between
 * its reads, such as inside the write lock.
 */
export async function readTimelineViewTables(
    db: DbConnection | DbTransaction,
): Promise<TimelineViewTables> {
    const timelines = await db.select().from(schema.timelines).all();
    const transitions = await db
        .select()
        .from(schema.timeline_transitions)
        .all();
    const assignments = await db
        .select()
        .from(schema.timeline_assignments)
        .orderBy(asc(schema.timeline_assignments.id))
        .all();
    const shapes = await db
        .select({
            id: schema.timeline_shapes.id,
            name: schema.timeline_shapes.name,
        })
        .from(schema.timeline_shapes)
        .all();
    const marchers = await db
        .select({
            id: schema.marchers.id,
            drill_prefix: schema.marchers.drill_prefix,
            drill_order: schema.marchers.drill_order,
        })
        .from(schema.marchers)
        .all();
    return {
        timelines: timelines.map((t) => ({
            id: t.id,
            name: t.name,
            start: t.start_beat,
            end: t.end_beat,
        })),
        transitions: transitions.map((t) => ({
            id: t.id,
            timelineId: t.timeline_id,
            destShapeId: t.dest_shape_id,
            slotCount: t.slot_count,
            start: t.start_beat,
            end: t.end_beat,
            trail: t.path_style === "follow_the_leader" && t.route_id !== null,
        })),
        assignments: assignments.map(assignmentFromRow),
        shapes,
        marchers: marchers.map((m) => ({
            id: m.id,
            label: `${m.drill_prefix}${m.drill_order}`,
        })),
    };
}

const NO_TRACKS: readonly TimelineInput[] = [];

/** Rows read under the write lock, with the resolver store version they match. */
interface VersionedTables {
    readonly version: number;
    /** The display version (P7.15) at the same moment */
    readonly displayVersion: number;
    readonly tables: TimelineViewTables;
}

/** A read queued for the write lock and not started yet, which later callers can share. */
let queuedRead: {
    readonly database: DbConnection;
    readonly promise: Promise<VersionedTables>;
    started: boolean;
} | null = null;
/** The last read that finished, for callers that come while its rows are still current. */
let lastRead: {
    readonly database: DbConnection;
    /** The resolver at the read: a new session starts its versions again from 0 */
    readonly resolver: unknown;
    /** `rowsEpoch` at the read */
    readonly rowsEpoch: number;
    readonly read: VersionedTables;
} | null = null;

/**
 * The change-log tables none of the rows read here come from. A batch that only touches these
 * moves the resolver version but leaves the rows as they were, as an undo or redo of moved
 * positions does (#1119).
 */
const TABLES_NOT_READ: ReadonlySet<string> = new Set([
    "slot_destinations",
    "routes",
    "lanes",
]);

/**
 * Moves on every delivered batch that touches a table read here, and on a reset. While it hasn't
 * moved since the last read, that read's rows are the tables' rows, whatever the resolver version.
 *
 * Batches are delivered synchronously inside the write lock, before any view effect can run for
 * the version they bump, so a read under the lock and this epoch always agree.
 */
let rowsEpoch = 0;
subscribeTimelineChanges((event) => {
    if (
        event.kind === "reset" ||
        // A batch before this one never came: what it touched is anyone's guess
        !timelineBatchesDelivered() ||
        event.batch.changes.some((change) => !TABLES_NOT_READ.has(change.table))
    )
        rowsEpoch++;
});

/**
 * The last read, tagged with the store's version now, while its rows are still the tables' rows;
 * null once they may not be.
 */
const currentRead = (database: DbConnection): VersionedTables | null => {
    const { resolver, version } = useTimelineResolverStore.getState();
    if (
        lastRead?.database !== database ||
        resolver === null ||
        lastRead.resolver !== resolver ||
        lastRead.rowsEpoch !== rowsEpoch ||
        lastRead.read.displayVersion !== timelineDisplayVersion()
    )
        return null;
    if (lastRead.read.version !== version)
        lastRead = { ...lastRead, read: { ...lastRead.read, version } };
    return lastRead.read;
};

/**
 * Reads the rows under the write lock, tagged with the store version at that moment. Batches are
 * applied to the resolver before the lock is released, so the rows and that version's resolver
 * describe the same commit.
 *
 * The views that follow these versions (the tracks, the inspector, the stored timelines) share one
 * read per version pair rather than each reading the five tables after every edit:
 * - while the last finished read's display version and resolver (one is ready) are still the
 *   store's, and no batch since touched a table read here (`rowsEpoch`), its rows are the answer,
 *   tagged with the store's version now: the tables only change with those versions, which is what
 *   these views already assume by reloading on them alone. So an undo or redo that only moves slot
 *   destinations reads nothing (#1119);
 * - otherwise a read still waiting for the lock is joined: it starts after the call, so it sees
 *   everything committed before the call;
 * - otherwise a new read is queued.
 *
 * The result is shared: treat it as read only.
 */
export const readVersionedTimelineViewTables = (
    database: DbConnection,
): Promise<VersionedTables> => {
    const current = currentRead(database);
    if (current) return Promise.resolve(current);
    if (queuedRead?.database === database && !queuedRead.started)
        return queuedRead.promise;
    const entry: {
        database: DbConnection;
        promise: Promise<VersionedTables>;
        started: boolean;
    } = {
        database,
        started: false,
        promise: withTimelineWriteLock(async () => {
            entry.started = true;
            const tables = await readTimelineViewTables(database);
            const { version, resolver } = useTimelineResolverStore.getState();
            const read = {
                version,
                displayVersion: timelineDisplayVersion(),
                tables,
            };
            lastRead = { database, resolver, rowsEpoch, read };
            return read;
        }),
    };
    queuedRead = entry;
    const clear = () => {
        if (queuedRead === entry) queuedRead = null;
    };
    entry.promise.then(clear, clear);
    return entry.promise;
};

/**
 * The timeline's tracks for the open file (P8.8): the view-model adapter over the stored tables
 * and the resolver. It rebuilds whenever the resolver store's version changes, which every
 * committed timeline edit, undo, redo and cold build bumps. With `enabled` false, or before the
 * resolver is ready, it reads nothing and returns no tracks.
 *
 * - Tracks are only built from rows and a resolver of the same version. While the next version's
 *   rows load, the last tracks stay, so nothing flickers and no mismatched pair is ever built.
 * - Rows the last edit left as they were are used at once, without waiting for a read.
 * - The tracks are built again only for other rows or other spans (`spansVersion`): an edit that
 *   only moves people keeps them, the same array.
 * - One track per stored timeline (`buildTimelineClipTracks`, ui.md UI-9 "Tracks"), so the tracks
 *   don't depend on the selected marchers.
 */
export function useTimelineTracks(options: {
    database: DbConnection;
    enabled: boolean;
}): readonly TimelineInput[] {
    return useTimelineTracksState(options).tracks;
}

/**
 * `useTimelineTracks`, and whether the tracks are `current`: built from rows of the store's
 * versions now. After a timeline edit they aren't until the new rows are read (the last tracks
 * stay meanwhile), so a view that pairs them with other data, such as the page boxes, can keep
 * that data as the tracks saw it until they catch up.
 */
export function useTimelineTracksState({
    database,
    enabled,
}: {
    database: DbConnection;
    enabled: boolean;
}): { readonly tracks: readonly TimelineInput[]; readonly current: boolean } {
    const resolver = useTimelineResolverStore((s) => s.resolver);
    const spansVersion = useTimelineResolverStore((s) => s.spansVersion);
    const { version, displayVersion } = useTimelineViewVersions();
    const active = enabled && resolver !== null;

    const [loaded, setLoaded] = useState<VersionedTables | null>(null);
    useEffect(() => {
        if (!active) {
            setLoaded(null);
            return;
        }
        let current = true;
        readVersionedTimelineViewTables(database).then(
            (read) => {
                if (current) setLoaded(read);
            },
            (error: unknown) =>
                console.error("Couldn't read the timeline's tracks", error),
        );
        return () => {
            current = false;
        };
    }, [active, database, version, displayVersion]);

    const rows = useMemo(() => {
        if (!active) return null;
        const matches = (read: VersionedTables | null) =>
            read?.version === version && read.displayVersion === displayVersion;
        if (matches(loaded)) return loaded;
        // Before the first read nothing is drawn, as while the rows of another version load
        const current = loaded && currentRead(database);
        return matches(current) ? current : null;
    }, [active, loaded, database, version, displayVersion]);

    const lastBuild = useRef<{
        readonly tables: TimelineViewTables;
        readonly resolver: Resolver;
        readonly spansVersion: number;
        readonly tracks: readonly TimelineInput[];
    } | null>(null);
    const built = useMemo(() => {
        if (!active || !loaded) return NO_TRACKS;
        // Rows of another version: wait for the matching read
        if (!rows || !resolver) return null;
        const { tables } = rows;
        const previous = lastBuild.current;
        if (
            previous?.tables === tables &&
            previous.resolver === resolver &&
            previous.spansVersion === spansVersion
        )
            return previous.tracks;
        const tracks = buildTimelineClipTracks({
            tables,
            spansOf: (marcherId) => resolverSpans(resolver, marcherId),
        });
        lastBuild.current = { tables, resolver, spansVersion, tracks };
        return tracks;
    }, [active, loaded, rows, resolver, spansVersion]);

    const last = useRef<readonly TimelineInput[]>(NO_TRACKS);
    if (built !== null) last.current = built;
    return {
        tracks: built ?? last.current,
        // Not before the first rows are read either
        current: built !== null && (!active || loaded !== null),
    };
}
