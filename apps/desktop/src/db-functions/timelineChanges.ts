import type { ChangeBatch, RowImage } from "@openmarch/core";
import { asc, count, sql } from "drizzle-orm";
import * as schema from "@om-electron/database/migrations/schema";
import { assert } from "../utilities/assert";
import type { DbTransaction } from "./types";
import { hasHeldMarksTable } from "./timelineHeldArrival";
import {
    heldConflictInTransaction,
    type HeldConflict,
} from "./timelineHeldConflict";

/**
 * The timeline change-log listener contract (ADR 0012 §5, spec §6 and §10.2).
 *
 * The write wrapper (`transactionWithHistory`, and undo and redo in `executeHistoryAction`) checks
 * `timeline_commit_violations` and drains `timeline_change_log` inside each transaction, then hands
 * the drained batch to the listeners registered here once the transaction has committed. The
 * registry is renderer-local; it is not an IPC channel.
 */

/** What a listener receives. */
export type TimelineChangeEvent =
    | { kind: "batch"; batch: ChangeBatch }
    /** Discard derived state and cold-build from the tables */
    | { kind: "reset" };

export type TimelineChangeListener = (event: TimelineChangeEvent) => void;

type ChangeTable = ChangeBatch["changes"][number]["table"];

const CHANGE_TABLES: ReadonlySet<string> = new Set<ChangeTable>([
    "marchers",
    "shapes",
    "transitions",
    "assignments",
    "slot_destinations",
    "routes",
    "lanes",
]);

/** How many `timeline_log_*` triggers a file has: insert, update and delete, per logged table. */
export const TIMELINE_LOG_TRIGGERS = CHANGE_TABLES.size * 3;

const listeners = new Set<TimelineChangeListener>();

/** The batch drained from the log and not delivered yet. */
let undelivered: ChangeBatch | null = null;
/** Whether a drained batch may have committed without being delivered. */
let missedBatch = false;

/**
 * Whether the listeners have had every batch drained from the change log. False from a drain until
 * its batch is delivered, and for good when that never happens: the edit rolled back after its
 * drain, or something between its commit and the delivery threw. State built from the batches may
 * then be behind the tables until it is built from them again (`timelineTablesRead`).
 */
export function timelineBatchesDelivered(): boolean {
    return undelivered === null && !missedBatch;
}

/**
 * Says the listeners' state was just built from the tables, so batches missed before no longer
 * matter. Call it only under the write lock the tables were read under.
 */
export function timelineTablesRead(): void {
    undelivered = null;
    missedBatch = false;
}

/**
 * Registers a listener for committed timeline changes.
 *
 * @returns a function that unsubscribes the listener
 */
export function subscribeTimelineChanges(
    listener: TimelineChangeListener,
): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

/** How many listeners are registered, for tests and debug checks. */
export function timelineChangeListenerCount(): number {
    return listeners.size;
}

/**
 * Delivers an event to every listener. A listener that throws is logged and skipped; the others
 * still run, and the commit that produced the event stands.
 */
export function emitTimelineChange(event: TimelineChangeEvent): void {
    for (const listener of Array.from(listeners)) {
        try {
            listener(event);
        } catch (error) {
            console.error("A timeline change listener failed", error);
        }
    }
}

/** Delivers a committed batch. A batch with no changes is not delivered. */
export function notifyTimelineBatch(batch: ChangeBatch | undefined): void {
    if (!batch || batch.changes.length === 0) return;
    if (batch === undelivered) undelivered = null;
    emitTimelineChange({ kind: "batch", batch });
}

/** One row of the `timeline_commit_violations` view. */
export interface TimelineCommitViolation {
    code: string;
    /** The transition at fault; null for a Held mark's (`E-H1`, `E-H3`), whose detail says who */
    transitionId: number | null;
    detail: string;
}

/**
 * An edit left the timeline tables in a state that only a complete edit can be judged on (spec
 * §6, I-T6), so the whole edit is rolled back.
 */
export class TimelineCommitViolationError extends Error {
    readonly code: string;
    readonly violations: readonly TimelineCommitViolation[];
    /** For an E-H1, who has a move inside their Held hold, and where, for the message */
    readonly held: HeldConflict | undefined;

    constructor(
        violations: readonly TimelineCommitViolation[],
        held?: HeldConflict,
    ) {
        const [first] = violations;
        super(
            violations
                .map((v) =>
                    v.transitionId === null
                        ? `${v.code}: ${v.detail}`
                        : `${v.code}: transition ${v.transitionId}: ${v.detail}`,
                )
                .join("; "),
        );
        this.name = "TimelineCommitViolationError";
        this.code = first?.code ?? "E-T6";
        this.violations = violations;
        this.held = held;
    }
}

/** `tx.all` returns rows as objects or, through the proxy, as arrays in SELECT order. */
const rowValue = (row: unknown, index: number, key: string): unknown =>
    Array.isArray(row) ? row[index] : (row as Record<string, unknown>)[key];

/** The commit-time checks (spec §6), one view each. They always all run. */
export const commitViolationQueries = (tx: DbTransaction) => ({
    commit: tx.all(
        sql`SELECT code, transition_id, detail FROM timeline_commit_violations`,
    ),
    /** Only in a file with Held marks */
    held: tx.all(
        sql`SELECT code, transition_id, detail FROM timeline_held_violations`,
    ),
    /** Only in a file with lanes (v0.10) */
    routes: tx.all(
        sql`SELECT code, transition_id, detail FROM timeline_route_violations`,
    ),
});

/**
 * Throws `TimelineCommitViolationError` if `timeline_commit_violations`, or
 * `timeline_held_violations` once the file has Held marks (a page-era file being converted
 * doesn't yet), or `timeline_route_violations` once it has lanes (v0.10), returns any row.
 */
export async function assertNoTimelineCommitViolationsInTransaction(
    tx: DbTransaction,
): Promise<void> {
    const queries = commitViolationQueries(tx);
    const rows = (await queries.commit) as unknown[];
    if (await hasHeldMarksTable(tx))
        rows.push(...((await queries.held) as unknown[]));
    if (await hasLanesTable(tx))
        rows.push(...((await queries.routes) as unknown[]));
    await throwCommitViolations(tx, rows);
}

/** Throws `TimelineCommitViolationError` if the commit-time checks returned any `rows`. */
export async function throwCommitViolations(
    tx: DbTransaction,
    rows: readonly unknown[],
): Promise<void> {
    if (rows.length === 0) return;
    const violations = rows.map((row): TimelineCommitViolation => {
        const transitionId = rowValue(row, 1, "transition_id");
        return {
            code: String(rowValue(row, 0, "code")),
            transitionId:
                transitionId === null || transitionId === undefined
                    ? null
                    : Number(transitionId),
            detail: String(rowValue(row, 2, "detail")),
        };
    });
    throw new TimelineCommitViolationError(
        violations,
        violations.some((v) => v.code === "E-H1")
            ? await heldConflictInTransaction(tx)
            : undefined,
    );
}

/**
 * Whether the file has the lanes table (spec v0.10; migration 0025, which comes after the routes
 * table, 0024). A page-era file being converted has neither until its timeline migrations run.
 */
async function hasLanesTable(tx: DbTransaction): Promise<boolean> {
    const rows = (await tx.all(
        sql`SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'timeline_lanes'`,
    )) as unknown[];
    return rows.length > 0;
}

const parseImage = (image: string | null): RowImage | null =>
    image === null ? null : (JSON.parse(image) as RowImage);

/** Debug builds (dev and tests) check that a drain leaves the log empty (ADR 0012 §5). */
const isDebugBuild = () => process.env.NODE_ENV !== "production";

/** Reading `timeline_change_log` in `seq` order, and emptying it. */
export const changeLogQueries = (tx: DbTransaction) => {
    const log = schema.timeline_change_log;
    return {
        read: tx.select().from(log).orderBy(asc(log.seq)),
        clear: tx.delete(log),
    };
};

/**
 * The drained `rows` as a batch. The log's triggers already write the spec's logical table names
 * and JSON row images, so the rows only need parsing.
 *
 * @param remaining how many rows the log held after the drain
 */
export function batchFromChangeLog(
    rows: readonly (typeof schema.timeline_change_log.$inferSelect)[],
    remaining: number,
): ChangeBatch {
    if (rows.length === 0) return { changes: [] };
    if (isDebugBuild())
        assert(
            remaining === 0,
            `timeline_change_log still holds ${remaining} rows after a drain`,
        );
    const batch: ChangeBatch = {
        changes: rows.map((row) => {
            assert(
                CHANGE_TABLES.has(row.tbl),
                `Unknown table in timeline_change_log: ${row.tbl}`,
            );
            return {
                table: row.tbl as ChangeTable,
                rowId: row.row_id,
                before: parseImage(row.before),
                after: parseImage(row.after),
            };
        }),
    };
    if (undelivered !== null) missedBatch = true;
    undelivered = batch;
    return batch;
}

/**
 * Reads `timeline_change_log` in `seq` order and deletes its rows, inside the caller's
 * transaction.
 *
 * @returns the drained batch, in raw log order (the resolver coalesces it)
 */
export async function drainTimelineChangeLogInTransaction(
    tx: DbTransaction,
): Promise<ChangeBatch> {
    const log = changeLogQueries(tx);
    const rows = await log.read.all();
    if (rows.length === 0) return { changes: [] };

    await log.clear.run();
    const remaining = isDebugBuild()
        ? await tx
              .select({ count: count() })
              .from(schema.timeline_change_log)
              .get()
        : undefined;
    return batchFromChangeLog(rows, remaining?.count ?? 0);
}

/**
 * The part of the spec §6 write wrapper that runs inside the transaction, after the edit's
 * statements: the commit-time check, then the drain.
 */
export async function checkAndDrainTimelineChangesInTransaction(
    tx: DbTransaction,
): Promise<ChangeBatch> {
    await assertNoTimelineCommitViolationsInTransaction(tx);
    return drainTimelineChangeLogInTransaction(tx);
}
