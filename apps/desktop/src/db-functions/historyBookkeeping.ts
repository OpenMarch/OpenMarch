import { count, desc, max, notInArray, sql } from "drizzle-orm";
import * as schema from "@om-electron/database/migrations/schema";
import type { ChangeBatch } from "@openmarch/core";
import { batchInTransaction } from "@/global/database/transactionBatch";
import type { DbTransaction } from "./types";
import {
    batchFromChangeLog,
    changeLogQueries,
    checkAndDrainTimelineChangesInTransaction,
    commitViolationQueries,
    throwCommitViolations,
} from "./timelineChanges";

/**
 * What `transactionWithHistory` reads and writes around every edit, in as few round trips as it
 * can (ADR 0027). The statements and their order are those of `incrementHistoryGroupInTransaction`,
 * `checkAndDrainTimelineChangesInTransaction` and the reads between them. Undo, redo and the
 * conversion of an older show still use those one at a time.
 */

/** Which tables a file has; one being converted doesn't have these yet. */
export interface TimelineTablesPresent {
    readonly heldMarks: boolean;
    readonly lanes: boolean;
}

/**
 * `incrementHistoryGroupInTransaction(tx, "undo")` as statements that don't wait for each other:
 * the undo group becomes the one after the newest logged, and all but the newest `group_limit`
 * groups are deleted.
 */
const incrementUndoGroupQueries = (tx: DbTransaction) => {
    const { history_stats: stats, history_undo: undo } = schema;
    const recentGroups = tx
        .selectDistinct({ history_group: undo.history_group })
        .from(undo)
        .orderBy(desc(undo.history_group))
        .limit(
            sql`COALESCE((SELECT ${stats.group_limit} FROM ${stats} LIMIT 1), 500)` as unknown as number,
        );
    return [
        tx.update(stats).set({
            cur_undo_group: sql`(SELECT COALESCE(MAX(${undo.history_group}), 0) + 1 FROM ${undo})`,
        }),
        tx.delete(undo).where(notInArray(undo.history_group, recentGroups)),
    ] as const;
};

const currentUndoGroupQuery = (tx: DbTransaction) =>
    tx
        .select({ group: schema.history_stats.cur_undo_group })
        .from(schema.history_stats)
        .limit(1);

/** `tx.all` returns rows as objects or, through the proxy, as arrays in SELECT order. */
const firstValue = (row: unknown): unknown =>
    Array.isArray(row) ? row[0] : Object.values(row as object)[0];

/**
 * Opens an edit's undo group.
 *
 * @returns the group, undefined in a file with no history stats, and which tables the file has
 */
export async function openUndoGroupInTransaction(tx: DbTransaction): Promise<{
    group: number | undefined;
    tables: TimelineTablesPresent;
}> {
    const [, , stats, tableRows] = await batchInTransaction(tx, [
        ...incrementUndoGroupQueries(tx),
        currentUndoGroupQuery(tx),
        tx.all(
            sql`SELECT name FROM sqlite_schema WHERE type = 'table' AND name IN ('timeline_held_marks', 'timeline_lanes')`,
        ),
    ]);
    const names = new Set((tableRows as unknown[]).map(firstValue));
    return {
        group: stats[0]?.group,
        tables: {
            heldMarks: names.has("timeline_held_marks"),
            lanes: names.has("timeline_lanes"),
        },
    };
}

/** What `closeUndoGroupInTransaction` read. */
export interface ClosedUndoGroup {
    /** The newest group logged once the edit's function ran, or the current one with none */
    readonly groupAfter: number | null | undefined;
    /** The current group once it was raised again */
    readonly groupAfterIncremented: number;
    /**
     * The commit-time checks (spec §6), then the change log's rows, already deleted. Throws
     * `TimelineCommitViolationError` when a check found anything. Call it before the commit.
     */
    readonly checkAndDrain: () => Promise<ChangeBatch>;
}

/**
 * Closes an edit's undo group, runs every commit-time check and drains the change log. It decides
 * nothing: the caller compares the groups, then calls `checkAndDrain`, and rolls back if either
 * fails.
 *
 * @param tables what the file had when the edit began. A table it lacked then may have been made
 *   since, so without one the checks ask again, one at a time.
 */
export async function closeUndoGroupInTransaction(
    tx: DbTransaction,
    tables: TimelineTablesPresent,
): Promise<ClosedUndoGroup> {
    const groupQueries = [
        tx
            .select({ max: max(schema.history_undo.history_group) })
            .from(schema.history_undo),
        currentUndoGroupQuery(tx),
        ...incrementUndoGroupQueries(tx),
        currentUndoGroupQuery(tx),
    ] as const;
    const groups = (
        maxRows: { max: number | null }[],
        before: { group: number }[],
        after: { group: number }[],
    ) => ({
        groupAfter: maxRows[0]?.max ?? before[0]?.group,
        groupAfterIncremented: after[0]?.group ?? 0,
    });

    if (!tables.heldMarks || !tables.lanes) {
        const [maxRows, before, , , after] = await batchInTransaction(
            tx,
            groupQueries,
        );
        return {
            ...groups(maxRows, before, after),
            checkAndDrain: () => checkAndDrainTimelineChangesInTransaction(tx),
        };
    }

    const violationQueries = commitViolationQueries(tx);
    const log = changeLogQueries(tx);
    const [
        maxRows,
        before,
        ,
        ,
        after,
        commitRows,
        heldRows,
        routeRows,
        logRows,
        ,
        remaining,
    ] = await batchInTransaction(tx, [
        ...groupQueries,
        violationQueries.commit,
        violationQueries.held,
        violationQueries.routes,
        log.read,
        log.clear,
        tx.select({ count: count() }).from(schema.timeline_change_log),
    ]);
    return {
        ...groups(maxRows, before, after),
        checkAndDrain: async () => {
            await throwCommitViolations(tx, [
                ...(commitRows as unknown[]),
                ...(heldRows as unknown[]),
                ...(routeRows as unknown[]),
            ]);
            return batchFromChangeLog(logRows, remaining[0]?.count ?? 0);
        },
    };
}
