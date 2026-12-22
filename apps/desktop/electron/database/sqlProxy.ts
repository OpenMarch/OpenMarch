/* eslint-disable no-console */
/**
 * Runs Drizzle's proxy queries on a `node:sqlite` connection. Apart from
 * `database.services.ts` (which imports Electron) so the convert-on-open
 * worker (P9.8) can build an ORM on its own connection; `database.services.ts`
 * re-exports it.
 */
import type { DatabaseSync, StatementSync } from "node:sqlite";
import { firstSqlKeyword } from "../main/view3dSql";
import { withStatement } from "./statementCache";

/**
 * Core SQL proxy logic with dependency injection for Drizzle ORM
 *
 * Per Drizzle documentation:
 * - When method is "get", return {rows: string[]}
 * - Otherwise, return {rows: string[][]}
 *
 * https://orm.drizzle.team/docs/connect-drizzle-proxy
 */
export type SqlProxyMethod = "all" | "run" | "get" | "values";

/** One statement of a batch, as Drizzle's `sqlite-proxy` batch callback passes it. */
export interface SqlBatchQuery {
    sql: string;
    params: any[];
    method: SqlProxyMethod;
}

/**
 * A batch of reads: `busy` when the connection was inside a transaction, so nothing ran and the
 * caller tries again.
 */
export type SqlReadBatchResult =
    | { busy: true }
    | { busy: false; results: { rows: any }[] };

export async function handleSqlProxyWithDb(
    db: DatabaseSync,
    sql: string,
    params: any[],
    method: SqlProxyMethod,
) {
    return runSqlProxyStatement(db, sql, params, method);
}

/**
 * Runs reads as one consistent snapshot (#224): every statement runs synchronously in this call,
 * with `PRAGMA query_only` on, so no other IPC call can commit a write between two of them. When
 * the connection is inside a transaction (the editor's writes run one statement per IPC call, on
 * this same connection), the reads would see its uncommitted rows, so nothing runs and the result
 * is `busy`: try again once the transaction has ended.
 */
export function handleSqlReadBatchWithDb(
    db: DatabaseSync,
    queries: readonly SqlBatchQuery[],
): SqlReadBatchResult {
    if (db.isTransaction) return { busy: true };
    db.exec("PRAGMA query_only = ON");
    try {
        return {
            busy: false,
            results: queries.map((query) =>
                runSqlProxyStatement(db, query.sql, query.params, query.method),
            ),
        };
    } finally {
        db.exec("PRAGMA query_only = OFF");
    }
}

/** One statement of an exec batch, run once per set of parameters, in order. */
export interface SqlExecStatement {
    sql: string;
    method: SqlProxyMethod;
    paramSets: any[][];
}

export interface SqlExecBatchOptions {
    /** Stop after the first run that returns no row, as a loop that checks each row would */
    stopAtMissingRow?: boolean;
}

const SQL_METHODS: ReadonlySet<unknown> = new Set<SqlProxyMethod>([
    "all",
    "run",
    "get",
    "values",
]);
const EXEC_BATCH_KEYWORDS: ReadonlySet<string> = new Set([
    "SELECT",
    "WITH",
    "INSERT",
    "UPDATE",
    "DELETE",
    "REPLACE",
]);

/**
 * Checks an exec batch from the renderer. Only statements that read or write rows are allowed: the
 * transaction itself, schema changes and pragmas stay single statements. Throws on anything else.
 */
export function parseSqlExecBatch(statements: unknown): SqlExecStatement[] {
    if (!Array.isArray(statements))
        throw new Error("SQL exec batch: expected an array of statements");
    return statements.map((statement: unknown) => {
        const { sql, method, paramSets } = (statement ?? {}) as Record<
            string,
            unknown
        >;
        if (
            typeof sql !== "string" ||
            !EXEC_BATCH_KEYWORDS.has(firstSqlKeyword(sql))
        )
            throw new Error(
                "SQL exec batch: only statements that read or write rows are allowed",
            );
        if (!SQL_METHODS.has(method))
            throw new Error(
                `SQL exec batch: unsupported SQL method ${String(method)}`,
            );
        if (!Array.isArray(paramSets) || !paramSets.every(Array.isArray))
            throw new Error(
                "SQL exec batch: SQL params must be an array of arrays",
            );
        return { sql, method: method as SqlProxyMethod, paramSets };
    });
}

/**
 * Runs an edit's statements in one call, inside the transaction the renderer opened on this
 * connection and in the order given, so triggers, undo rows and change-log rows are the ones that
 * sending them one at a time makes. A statement that fails throws and the ones after it don't run;
 * the transaction stays open for the renderer to roll back, as after a failed single statement.
 *
 * Refused when no transaction is open, where a failure part way would leave the first ones applied.
 *
 * @returns one result per set of parameters that ran
 */
export function handleSqlExecBatchWithDb(
    db: DatabaseSync,
    statements: readonly SqlExecStatement[],
    { stopAtMissingRow = false }: SqlExecBatchOptions = {},
): { rows: any }[] {
    if (!db.isTransaction)
        throw new Error("SQL exec batch: no transaction is open");
    const results: { rows: any }[] = [];
    for (const { sql, method, paramSets } of statements) {
        /** The values running now, for the log of a failure */
        let current: any[] = paramSets[0] ?? [];
        const run = (statement: StatementSync): boolean => {
            for (const params of paramSets) {
                current = params;
                const result = runPrepared(statement, params, method);
                results.push(result);
                if (
                    stopAtMissingRow &&
                    method !== "run" &&
                    !(result.rows?.length > 0)
                )
                    return true;
            }
            return false;
        };
        const stopped = loggingSqlErrors(
            sql,
            () => current,
            method,
            () => withStatement(db, sql, paramSets, run),
        );
        if (stopped) break;
    }
    return results;
}

/** {@link handleSqlProxyWithDb}, synchronously. */
function runSqlProxyStatement(
    db: DatabaseSync,
    sql: string,
    params: any[],
    method: SqlProxyMethod,
) {
    return loggingSqlErrors(
        sql,
        () => params,
        method,
        () =>
            withStatement(db, sql, [params], (statement) =>
                runPrepared(statement, params, method),
            ),
    );
}

function runPrepared(
    statement: StatementSync,
    params: any[],
    method: SqlProxyMethod,
): { rows: any } {
    // node:sqlite rejects `undefined` bind values while previous drivers
    // tolerated them. Coerce to null for compatibility.
    const normalizedParams = params.map((param) =>
        param === undefined ? null : param,
    );
    switch (method) {
        // values() is used by the migrator; like all(), it returns raw array values
        case "all":
        case "values":
            // Drizzle's mapResultRow expects all results to be arrays
            statement.setReturnArrays(true);
            return { rows: statement.all(...normalizedParams) };
        case "get":
            statement.setReturnArrays(true);
            return { rows: statement.get(...normalizedParams) };
        case "run":
            statement.run(...normalizedParams);
            return { rows: [] }; // no data returned for run
        default:
            throw new Error(`Unknown method: ${method}`);
    }
}

/** Runs `run`, logging what was sent when it fails. */
function loggingSqlErrors<T>(
    sql: string,
    sentParams: () => any[],
    method: SqlProxyMethod,
    run: () => T,
): T {
    try {
        return run();
    } catch (error: any) {
        const describeParam = (value: unknown): string => {
            if (value === null) return "null";
            if (value === undefined) return "undefined";
            if (value instanceof Uint8Array) return "Uint8Array";
            if (value instanceof Date) return "Date";
            if (Array.isArray(value)) return "Array";
            return typeof value;
        };

        const params = sentParams();
        console.error("Error from SQL proxy:", error);
        console.error("SQL proxy context:", {
            method,
            sql,
            params: params.map((param) => (param === undefined ? null : param)),
            paramTypes: params.map(describeParam),
        });
        throw error;
    }
}
