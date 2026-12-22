/**
 * Prepared statements kept between calls on one long-lived connection. Drizzle sends the same few
 * hundred statements over and over, and preparing one that fires triggers costs several times what
 * running it does.
 *
 * Only a connection opened with `openStatementCache` keeps any: a kept statement holds on to its
 * connection, so whoever closes the connection must call `closeStatementCache` first.
 */
import type { DatabaseSync, StatementSync } from "node:sqlite";
import { firstSqlKeyword } from "../main/view3dSql";

/** How many statements a connection keeps; the least recently used one goes first. */
export const STATEMENT_CACHE_LIMIT = 500;
/** A statement remembers its last values, so one given a value this long isn't kept. */
const LARGE_VALUE_LENGTH = 10_000;

const KEPT_KEYWORDS: ReadonlySet<string> = new Set([
    "SELECT",
    "WITH",
    "INSERT",
    "UPDATE",
    "DELETE",
    "REPLACE",
]);
// cspell:ignore SAVEPOINT
/** Statements that can't change what a kept one means. Anything else empties the cache. */
const HARMLESS_KEYWORDS: ReadonlySet<string> = new Set([
    "BEGIN",
    "COMMIT",
    "END",
    "SAVEPOINT",
    "RELEASE",
]);

interface StatementCache {
    readonly statements: Map<string, StatementSync>;
    readonly readSchemaVersion: StatementSync;
    /** The file's schema version the kept statements were prepared under */
    schemaVersion: unknown;
}

const caches = new WeakMap<DatabaseSync, StatementCache>();

/** Starts keeping prepared statements for `db`. */
export function openStatementCache(db: DatabaseSync): void {
    caches.set(db, {
        statements: new Map(),
        readSchemaVersion: db.prepare("PRAGMA schema_version"),
        schemaVersion: undefined,
    });
}

/** Lets go of every statement kept for `db`. Call it before closing the connection. */
export function closeStatementCache(db: DatabaseSync): void {
    caches.delete(db);
}

/** The statements kept for `db`, least recently used first, for tests. */
export const keptStatements = (db: DatabaseSync): string[] => [
    ...(caches.get(db)?.statements.keys() ?? []),
];

const isLarge = (value: unknown): boolean =>
    typeof value === "string"
        ? value.length > LARGE_VALUE_LENGTH
        : ArrayBuffer.isView(value) && value.byteLength > LARGE_VALUE_LENGTH;

/**
 * Runs `use` with a prepared statement for `sql`: a kept one on a connection with a cache, else a
 * new one.
 *
 * - **Schema changes.** SQLite prepares an outdated statement again by itself, but `node:sqlite`
 *   counts a row's columns before that happens. So the file's schema version, which every
 *   connection's changes raise, is compared first, and a new one empties the cache. A schema
 *   change or rollback sent through here empties it too, since a rollback puts the old version
 *   back.
 * - **Re-entry.** A statement is out of the cache while it runs, so a call made during `use` gets
 *   one of its own. One that throws isn't put back.
 *
 * @param paramSets the values `use` will run it with; a statement given a large one isn't kept
 */
export function withStatement<T>(
    db: DatabaseSync,
    sql: string,
    paramSets: readonly (readonly unknown[])[],
    use: (statement: StatementSync) => T,
): T {
    const cache = caches.get(db);
    if (!cache) return use(db.prepare(sql));

    const keyword = firstSqlKeyword(sql);
    if (!KEPT_KEYWORDS.has(keyword)) {
        try {
            return use(db.prepare(sql));
        } finally {
            if (!HARMLESS_KEYWORDS.has(keyword)) {
                cache.statements.clear();
                cache.schemaVersion = undefined;
            }
        }
    }

    // A write sent with no values has them in its text, as each undo statement does, so the same
    // text won't come again
    const reads = keyword === "SELECT" || keyword === "WITH";
    if (!reads && paramSets.every((params) => params.length === 0))
        return use(db.prepare(sql));

    const { schema_version: version } = cache.readSchemaVersion.get() as {
        schema_version: unknown;
    };
    if (version !== cache.schemaVersion) {
        cache.statements.clear();
        cache.schemaVersion = version;
    }

    const statement = cache.statements.get(sql) ?? db.prepare(sql);
    cache.statements.delete(sql);
    const result = use(statement);
    if (!paramSets.some((params) => params.some(isLarge))) {
        if (cache.statements.size >= STATEMENT_CACHE_LIMIT) {
            const [oldest] = cache.statements.keys();
            cache.statements.delete(oldest!);
        }
        cache.statements.set(sql, statement);
    }
    return result;
}
