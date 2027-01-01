import { createResolver, type Resolver } from "@openmarch/core";
import { sql } from "drizzle-orm";
import type { DbConnection, DbTransaction } from "@/db-functions/types";
import {
    TIMELINE_LOG_TRIGGERS,
    timelineBatchesDelivered,
} from "@/db-functions/timelineChanges";
import { readTimelineTables } from "./timelineRows";

/**
 * Where the marchers are now, for an edit that has to know before it writes (ADR 0027).
 *
 * Reading that from the tables means reading all of them and building a resolver, on every drop
 * and nudge. The resolver the views draw from usually holds the same rows already, so an edit may
 * ask it instead, but only when the edit's own transaction proves the two match
 * (`committedResolverIn`). A guess is never enough: an edit writes what it is told here.
 */

/** The resolver session as an edit sees it (`timelineStore` registers it). */
export interface CommittedResolverSource {
    readonly db: DbConnection;
    /** The current resolver, or null while one is being built from the tables */
    readonly resolver: () => Resolver | null;
}

/** What an edit asks: one marcher's position at one beat. */
export type EditPositions = Pick<Resolver, "positionAt">;

let source: CommittedResolverSource | null = null;

/** Sets the running session's resolver, or null when none is running. */
export function setCommittedResolverSource(
    next: CommittedResolverSource | null,
): void {
    source = next;
}

/** A connection shares its Drizzle session with every transaction it opens. */
const sameConnection = (tx: object, db: object): boolean => {
    const session = (tx as { session?: object }).session;
    return (
        session !== undefined &&
        session === (db as { session?: object }).session
    );
};

/** The resolver in memory, when nothing outside the database says it may be behind. */
const currentResolver = (tx: DbConnection | DbTransaction): Resolver | null =>
    source && sameConnection(tx, source.db) && timelineBatchesDelivered()
        ? source.resolver()
        : null;

/**
 * The resolver in memory when it answers exactly as one built from the rows `tx` sees would, else
 * null. It was built from the tables under the write lock and has had every batch since, so it
 * matches them when:
 *
 * - `timeline_change_log` is empty in `tx`. Triggers log every change to the tables the resolver
 *   reads, whoever makes it, so an empty log means neither this edit nor a write outside the
 *   wrapper has changed them since the log was last drained;
 * - all of those triggers are there to do it;
 * - every drained batch reached the listeners (`timelineBatchesDelivered`);
 * - and it is still the same resolver once that has been read.
 *
 * Outside a transaction, ask it with the write lock held.
 */
export async function committedResolverIn(
    tx: DbConnection | DbTransaction,
): Promise<EditPositions | null> {
    const before = currentResolver(tx);
    if (!before) return null;
    const [row] = (await tx.all(
        sql`SELECT (SELECT count(*) FROM timeline_change_log), (SELECT count(*) FROM sqlite_schema WHERE type = 'trigger' AND name GLOB 'timeline_log_*')`,
    )) as unknown[];
    // The proxy returns a row as an array, in SELECT order
    const [logged, triggers] = Object.values(row as object) as number[];
    if (logged !== 0 || triggers !== TIMELINE_LOG_TRIGGERS) return null;
    return currentResolver(tx) === before ? before : null;
}

/**
 * Positions from the rows `tx` sees now: the resolver in memory when it is proven to match them,
 * else one built from the tables. Call it before the edit writes.
 */
export async function readEditPositions(
    tx: DbTransaction,
): Promise<EditPositions> {
    return (
        (await committedResolverIn(tx)) ??
        createResolver((await readTimelineTables(tx)).snapshot)
    );
}
