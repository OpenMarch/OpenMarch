import { DrizzleQueryError, is } from "drizzle-orm";
import {
    drizzle,
    type AsyncBatchRemoteCallback,
} from "drizzle-orm/sqlite-proxy";
import { SQLiteTransaction } from "drizzle-orm/sqlite-core";
import type {
    SqlExecBatchOptions,
    SqlExecStatement,
} from "@om-electron/database/sqlProxy";
import type { DbTransaction } from "@/db-functions/types";

/**
 * Sends several statements of an open transaction in one call (ADR 0027): one result per set of
 * parameters that ran, in order.
 */
export type SqlExecBatch = (
    statements: SqlExecStatement[],
    options?: SqlExecBatchOptions,
) => Promise<{ rows: any }[]>;

/**
 * The most statements one call carries, so a very large edit doesn't hold the main process (or the
 * web editor's worker) for all of it at once.
 */
export const EXEC_BATCH_LIMIT = 1000;

/** Keyed by Drizzle session, which a connection shares with every transaction it opens. */
const execBatches = new WeakMap<object, SqlExecBatch>();

const sessionOf = (db: object): object | undefined =>
    (db as { session?: object }).session;

/** Lets transactions on `db` send batches with `send`. Without it they send one at a time. */
export function registerExecBatch(db: object, send: SqlExecBatch): void {
    const session = sessionOf(db);
    if (session) execBatches.set(session, send);
}

/** A Drizzle query not awaited yet: a builder, or `tx.all(sql...)` */
type BatchQuery = PromiseLike<unknown>;
type BatchResults<Queries extends readonly BatchQuery[]> = {
    -readonly [K in keyof Queries]: Awaited<Queries[K]>;
};

/** Runs of the same statement become one, with a set of parameters each. */
function groupStatements(
    queries: Parameters<AsyncBatchRemoteCallback>[0],
): SqlExecStatement[] {
    const statements: SqlExecStatement[] = [];
    for (const { sql, params, method } of queries) {
        const last = statements[statements.length - 1];
        if (last && last.sql === sql && last.method === method)
            last.paramSets.push(params);
        else statements.push({ sql, method, paramSets: [params] });
    }
    return statements;
}

/** Drizzle maps the rows, as it does for the same query awaited on its own. */
async function sendBatch(
    send: SqlExecBatch,
    queries: readonly BatchQuery[],
    options: SqlExecBatchOptions,
): Promise<unknown[]> {
    const mapper = drizzle(
        async () => {
            throw new Error("A batch sends no single statements");
        },
        async (built) => {
            const statements = groupStatements(built);
            try {
                return await send(statements, options);
            } catch (error) {
                // As a failed single query is wrapped; main logs which one it was and its values
                throw new DrizzleQueryError(
                    [...new Set(statements.map((s) => s.sql))].join(";\n"),
                    [],
                    error as Error,
                );
            }
        },
    );
    return (await mapper.batch(
        queries as unknown as Parameters<typeof mapper.batch>[0],
    )) as unknown as unknown[];
}

/**
 * Awaits `queries` in order, in as few round trips to the database as it can: one per
 * `EXEC_BATCH_LIMIT` of them, where awaiting each takes one per query. They run in `tx`, on its
 * connection, in the order given, so everything they cause (triggers, undo rows, change-log rows)
 * is what awaiting them one at a time causes. The first that fails rejects, and none after it runs.
 *
 * Use it for a loop of writes, or for reads that don't depend on each other. Each query is a
 * Drizzle query that hasn't been awaited: a builder without `.get()`, `.all()` or `.run()`, or
 * `tx.all(sql...)`.
 *
 * Where the connection has no batch (the conversion worker, some tests) or `tx` is a connection
 * outside a transaction, it awaits them one at a time.
 *
 * @param options.stopAtMissingRow for writes with `.returning()`: stop after the first that
 *   changed no row, so the results end with its empty list. A loop that refuses a missing row
 *   stops there too.
 */
export async function batchInTransaction<
    const Queries extends readonly BatchQuery[],
>(
    tx: Pick<DbTransaction, "select">,
    queries: Queries,
    options: SqlExecBatchOptions = {},
): Promise<BatchResults<Queries>> {
    const session = sessionOf(tx);
    const send =
        session && is(tx, SQLiteTransaction)
            ? execBatches.get(session)
            : undefined;
    const stops = (result: unknown) =>
        options.stopAtMissingRow === true &&
        Array.isArray(result) &&
        result.length === 0;

    const results: unknown[] = [];
    if (send)
        for (let i = 0; i < queries.length; i += EXEC_BATCH_LIMIT) {
            results.push(
                ...(await sendBatch(
                    send,
                    queries.slice(i, i + EXEC_BATCH_LIMIT),
                    options,
                )),
            );
            if (stops(results[results.length - 1])) break;
        }
    else
        for (const query of queries) {
            results.push(await query);
            if (stops(results[results.length - 1])) break;
        }
    return results as BatchResults<Queries>;
}
