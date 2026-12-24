// cspell:words savepoint
/**
 * The undo/redo history triggers: which tables have them, and how they are built, created and
 * dropped. Split from `history.ts` so the main process and its convert-on-open worker (P9.8) can
 * load them without the renderer modules `history.ts` imports. `history.ts` re-exports them.
 */
import { getTableName, sql } from "drizzle-orm";
import * as schema from "@om-electron/database/migrations/schema";
import type { DB } from "../global/database/db";
import { Constants } from "../global/Constants";
import { mainProcessLog } from "../utilities/mainProcessLog";
import type { DbConnection, DbTransaction } from "./types";

export type HistoryType = "undo" | "redo";

export const tablesWithHistory = [
    schema.beats,
    schema.pages,
    schema.measures,
    schema.marchers,
    schema.field_properties,
    schema.section_appearances,
    schema.utility,
    schema.tags,
    schema.tag_appearances,
    schema.marcher_tags,
    // The show's 3D View venue (ADR 0010 D-5)
    schema.view3d_venue,
    // Silk Artwork the venue and cues name (fork #973)
    schema.view3d_silk_artwork,
    // Timeline data tables (ADR 0012 §3, spec §6.1). `timeline_change_log` is bookkeeping and
    // gets no history triggers.
    schema.timelines,
    schema.timeline_shapes,
    schema.timeline_transitions,
    schema.timeline_assignments,
    schema.timeline_slot_destinations,
    // Routes, and the lanes that bind slots to them (spec v0.9 and v0.10, ADR 0016 and 0017)
    schema.timeline_routes,
    schema.timeline_lanes,
    // Where a route came from (K6, spec J.1): Detach's link back to its group path (step 3c)
    schema.timeline_route_sources,
    // App data beside them: where marchers are Held (ADR 0012 amendment 2026-10-30)
    schema.timeline_held_marks,
    // Items and their Outline changes (ADR 0010 D-10)
    schema.items,
    schema.item_geometry,
    // Shape recipes beside the positions they placed (ADR 0006)
    schema.timeline_shape_recipes,
    schema.timeline_shape_recipe_marchers,
    // Tempo mode: the music offset tempo edits change
    schema.tempo_settings,
    // Performer cues and the performers each applies to (ADR 0015 D-9)
    schema.cues,
    schema.cue_marchers,
    // Camera sequences and their shots: the camera lane's cuts (ADR 0021 D-5)
    schema.cinema_sequences,
    schema.cinema_shots,
];

/**
 * Creates triggers for a table to record undo/redo history in the database.
 * These actions happen automatically when a row is inserted, updated, or deleted.
 *
 * @param db The database connection
 * @param tableName name of the table to create triggers for
 */
export async function createUndoTriggers(
    db: DbConnection | DB,
    tableName: string,
) {
    await createTriggers(db, tableName, "undo", true);
}

/**
 * Gives every table that has history its undo triggers. It reads the file's triggers and columns
 * in two queries, then writes only what differs: nothing at all for a file whose triggers are
 * right. It runs when a show opens, holding the write lock, and each statement the renderer sends
 * is an IPC round trip that the first edit waits for.
 *
 * A trigger is right when its stored text is exactly what `buildHistoryTriggerSql` makes for undo
 * mode today. So one with an old column list is replaced, and so is one recording to the redo
 * stack or altered in any other way: with it, an edit couldn't be undone. No undo may be running
 * on the file, since it switches the triggers to redo mode for a while; the write lock sees to
 * that for an open show (`setUpUndoTriggers`).
 *
 * @param db The database connection
 */
export async function createAllUndoTriggers(db: DbConnection | DB) {
    const columnsByTable = await readHistoryTableColumns(db);
    const stored = await readStoredHistoryTriggers(db);

    const statements: string[] = [];
    const replaced: string[] = [];
    // Only the tables the file has: a page-era file gets the tables the timeline-only migrations
    // add when it converts, and the conversion creates their triggers. A
    // table that isn't there can't be edited, so it needs no history.
    for (const [tableName, columnNames] of columnsByTable) {
        const names = historyTriggerNames(tableName);
        const wanted = buildHistoryTriggerSql(tableName, columnNames, "undo");
        for (const event of ["insert", "update", "delete"] as const) {
            const name = names[event];
            const storedSql = stored.get(name);
            if (storedSql === storedTriggerSql(wanted[event])) continue;
            if (storedSql !== undefined) {
                statements.push(`DROP TRIGGER IF EXISTS "${name}";`);
                replaced.push(name);
            }
            statements.push(wanted[event]);
        }
    }
    if (statements.length === 0) return;
    if (replaced.length > 0)
        mainProcessLog(
            "info",
            `Recreating history triggers that are out of date: ${replaced.join(", ")}`,
        );

    if (runsTriggerSqlDirectly()) {
        for (const statement of statements) await db.run(sql.raw(statement));
        return;
    }
    await runTriggerScript(statements);
}

/** The columns of each table with history that the file has, in `pragma_table_info` order */
async function readHistoryTableColumns(
    db: DbConnection | DB,
): Promise<Map<string, string[]>> {
    const tableNames = tablesWithHistory.map((table) => getTableName(table));
    const rows = (await db.all(
        sql`SELECT t.name AS table_name, c.name AS column_name FROM sqlite_master AS t JOIN pragma_table_info(t.name) AS c WHERE t.type = 'table' AND t.name IN ${tableNames} ORDER BY t.name, c.cid`,
    )) as unknown[];
    const columnsByTable = new Map<string, string[]>();
    for (const row of rows) {
        const tableName = String(rowValue(row, 0, "table_name"));
        const columns = columnsByTable.get(tableName) ?? [];
        columns.push(String(rowValue(row, 1, "column_name")));
        columnsByTable.set(tableName, columns);
    }
    return columnsByTable;
}

/** The text of the file's history triggers by name, whichever table each is on */
async function readStoredHistoryTriggers(
    db: DbConnection | DB,
): Promise<Map<string, string>> {
    const rows = (await db.all(
        sql`SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND name GLOB '*_[iud]t'`,
    )) as unknown[];
    return new Map(
        rows.map((row) => [
            String(rowValue(row, 0, "name")),
            String(rowValue(row, 1, "sql")),
        ]),
    );
}

/**
 * How SQLite stores a trigger `buildHistoryTriggerSql` made: `CREATE TRIGGER `, then the statement
 * as written from the trigger's name to `END`. If a release of SQLite stored it differently, no
 * trigger would match and each open would recreate them all: slower, never wrong.
 */
const storedTriggerSql = (createSql: string): string =>
    createSql
        .replace(/^CREATE TRIGGER IF NOT EXISTS /, "CREATE TRIGGER ")
        .replace(/;$/, "");

/**
 * Runs trigger statements from the renderer in one call, all or none, so a crash part way can't
 * leave a table with fewer triggers than it had. A savepoint, not `BEGIN`: in the web build
 * `unsafeSqlProxy` shares the show's one connection and closing it rolls nothing back, so a
 * failure has to undo this script's work and only that.
 */
async function runTriggerScript(statements: readonly string[]): Promise<void> {
    const savepoint = "undo_trigger_setup";
    try {
        await window.electron.unsafeSqlProxy(
            [
                `SAVEPOINT ${savepoint};`,
                ...statements,
                `RELEASE ${savepoint};`,
            ].join("\n"),
        );
    } catch (error) {
        // On the desktop the script's own connection is closed, which rolled it back already, and
        // this finds no savepoint
        await window.electron
            .unsafeSqlProxy(`ROLLBACK TO ${savepoint}; RELEASE ${savepoint};`)
            .catch(() => {});
        throw error;
    }
}

/**
 * Drops the triggers for a table if they exist. I.e. disables undo tracking for the given table.
 *
 * @param db database connection
 * @param tableName name of the table to drop triggers for
 */
export async function dropUndoTriggers(
    db: DbConnection | DB | DbTransaction,
    tableName: string,
) {
    await db.run(sql.raw(`DROP TRIGGER IF EXISTS "${tableName}_it";`));
    await db.run(sql.raw(`DROP TRIGGER IF EXISTS "${tableName}_ut";`));
    await db.run(sql.raw(`DROP TRIGGER IF EXISTS "${tableName}_dt";`));
}

/**
 * Drops all undo triggers from all user tables in the database.
 * Excludes SQLite internal tables and history/undo/redo tables.
 *
 * @param db database connection
 */
export async function dropAllUndoTriggers(db: DbConnection | DB) {
    for (const table of tablesWithHistory) {
        const name = getTableName(table);
        await dropUndoTriggers(db, name);
    }
}

const historyTriggerNames = (tableName: string) => ({
    insert: `${tableName}_it`,
    update: `${tableName}_ut`,
    delete: `${tableName}_dt`,
});

/**
 * Builds the three history triggers for a table. It is pure, so tests can also build the
 * triggers an older file would hold, such as ones from before a column was added.
 *
 * @param tableName name of the table the triggers are on
 * @param columnNames the table's columns, in `pragma_table_info` order
 * @param type either "undo" or "redo"
 * @param deleteRedoRows see `createTriggers`
 * @returns the `CREATE TRIGGER IF NOT EXISTS` statements
 */
export function buildHistoryTriggerSql(
    tableName: string,
    columnNames: readonly string[],
    type: HistoryType,
    deleteRedoRows: boolean = true,
): { insert: string; update: string; delete: string } {
    const names = historyTriggerNames(tableName);
    const historyTableName =
        type === "undo"
            ? Constants.UndoHistoryTableName
            : Constants.RedoHistoryTableName;
    const groupColumn = type === "undo" ? "cur_undo_group" : "cur_redo_group";

    // When the triggers are in undo mode, we need to delete all of the items from the redo table once an item is entered in the redo table
    const sideEffect =
        type === "undo" && deleteRedoRows
            ? `DELETE FROM ${Constants.RedoHistoryTableName};
            UPDATE ${Constants.HistoryStatsTableName} SET "cur_redo_group" = 0;`
            : "";

    // INSERT trigger
    const insertTrigger = `CREATE TRIGGER IF NOT EXISTS '${names.insert}'
        AFTER INSERT ON "${tableName}"
        BEGIN
            INSERT INTO ${historyTableName} ("sequence" , "history_group", "sql")
            VALUES(
                NULL,
                (SELECT ${groupColumn} FROM history_stats),
                'DELETE FROM "${tableName}" WHERE rowid=' || NEW.rowid
            );
            ${sideEffect}
        END;`;

    // UPDATE trigger
    const updateTrigger = `CREATE TRIGGER IF NOT EXISTS '${names.update}' AFTER UPDATE ON "${tableName}"
        BEGIN
        INSERT INTO ${historyTableName} ("sequence" , "history_group", "sql")
            VALUES(
                NULL,
                (SELECT ${groupColumn} FROM history_stats),
                'UPDATE "${tableName}" SET ${columnNames
                    .map((c) => `"${c}"='||quote(old."${c}")||'`)
                    .join(",")} WHERE rowid='||old.rowid);
        ${sideEffect}
    END;`;

    // DELETE trigger
    const deleteTrigger = `CREATE TRIGGER IF NOT EXISTS '${names.delete}' BEFORE DELETE ON "${tableName}"
        BEGIN
        INSERT INTO ${historyTableName} ("sequence" , "history_group", "sql")
        VALUES(NULL, (
            SELECT ${groupColumn} FROM history_stats),
            'INSERT INTO "${tableName}" (${columnNames
                .map((c) => `"${c}"`)
                .join(",")}) VALUES (${columnNames
                .map((c) => `'||quote(old."${c}")||'`)
                .join(",")})');
          ${sideEffect}
      END;`;

    return {
        insert: insertTrigger,
        update: updateTrigger,
        delete: deleteTrigger,
    };
}

/**
 * Whether trigger statements run on the given connection rather than through `unsafeSqlProxy`.
 *
 * This had to be done because using the drizzle proxy led to SQLITE syntax errors
 * Likely, because drizzle tries to prepare the SQL statement and then execute it.
 * Tests, the main process and its workers (convert on open) have no renderer bridge, and run
 * the statement on their own `node:sqlite` connection.
 */
const runsTriggerSqlDirectly = (): boolean =>
    (typeof process !== "undefined" && !!process.env.VITEST) ||
    typeof window === "undefined";

/** `db.all` returns rows as objects or, through the proxy, as arrays in SELECT order. */
const rowValue = (row: unknown, index: number, key: string): unknown =>
    Array.isArray(row) ? row[index] : (row as Record<string, unknown>)[key];

/**
 * The columns a history trigger copies from `old`. The update and delete triggers both quote
 * every column as `old."<column>"`.
 */
const columnsInHistoryTrigger = (triggerSql: string): Set<string> =>
    new Set(Array.from(triggerSql.matchAll(/old\."([^"]+)"/g), (m) => m[1]));

/**
 * Drops a table's history triggers when their column list no longer matches the table.
 *
 * The triggers are stored in the file and created with `IF NOT EXISTS`, so a file that had them
 * before a migration added a column (such as `marchers.home_x`/`home_y` in 0017) would keep
 * triggers that don't record the new column, and undo would silently skip it. Dropping them lets
 * `createTriggers` rebuild them from the current `pragma_table_info`. Triggers that match are
 * left alone, whichever mode (undo or redo) they are in.
 *
 * @returns true if stale triggers were dropped
 */
async function dropStaleHistoryTriggers(
    db: DbConnection | DB | DbTransaction,
    tableName: string,
    columnNames: readonly string[],
): Promise<boolean> {
    const names = historyTriggerNames(tableName);
    const rows = (await db.all(
        sql`SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND tbl_name = ${tableName} AND name IN (${names.update}, ${names.delete});`,
    )) as unknown[];

    const expected = new Set(columnNames);
    const isStale = rows.some((row) => {
        const actual = columnsInHistoryTrigger(
            String(rowValue(row, 1, "sql") ?? ""),
        );
        return (
            actual.size !== expected.size ||
            [...expected].some((c) => !actual.has(c))
        );
    });
    if (isStale) {
        mainProcessLog(
            "info",
            `Recreating history triggers for "${tableName}": its columns changed`,
        );
        await dropUndoTriggers(db, tableName);
    }
    return isStale;
}

/**
 * Creates triggers for a table to insert undo/redo history.
 *
 * Existing triggers are kept (`IF NOT EXISTS`) unless their column list no longer matches the
 * table; then they are dropped and recreated (see `dropStaleHistoryTriggers`).
 *
 * @param db The database connection
 * @param tableName name of the table to create triggers for
 * @param type either "undo" or "redo"
 * @param deleteRedoRows True if the redo rows should be deleted when inserting new undo rows.
 * This is only used when switching to "undo" mode.
 * The default behavior of the application has this to true so that the redo history is cleared when a new undo action is inserted.
 * It should be false when a redo is being performed and there are triggers inserting into the undo table.
 * @param onConnection True to create the triggers on `db` itself, as every other statement here is.
 * Required inside a transaction (`db` is then the transaction): the renderer's default path runs
 * them on a separate connection, which would wait on the transaction's lock.
 */
export async function createTriggers(
    db: DbConnection | DB | DbTransaction,
    tableName: string,
    type: HistoryType,
    deleteRedoRows: boolean = true,
    onConnection: boolean = false,
) {
    const forbiddenTables = new Set<string>([
        Constants.UndoHistoryTableName,
        Constants.RedoHistoryTableName,
        Constants.HistoryStatsTableName,
    ]);

    if (forbiddenTables.has(tableName))
        throw new Error(
            `Cannot create triggers for ${tableName} as it is a forbidden table`,
        );

    const columns = (await db.all(
        sql`SELECT name FROM pragma_table_info(${tableName});`,
    )) as { name: string }[];

    const columnNames = columns.map((c) => {
        let columnName: string;
        if (Array.isArray(c)) columnName = c[0];
        else if (typeof c === "object") columnName = c.name;
        else throw new Error(`Unknown column type: ${typeof c}`);
        return columnName;
    });

    await dropStaleHistoryTriggers(db, tableName, columnNames);

    const triggers = buildHistoryTriggerSql(
        tableName,
        columnNames,
        type,
        deleteRedoRows,
    );

    const runDirectly = onConnection || runsTriggerSqlDirectly();
    for (const triggerSql of [
        triggers.insert,
        triggers.update,
        triggers.delete,
    ]) {
        if (runDirectly) await db.run(sql.raw(triggerSql));
        else await window.electron.unsafeSqlProxy(triggerSql);
    }
}
