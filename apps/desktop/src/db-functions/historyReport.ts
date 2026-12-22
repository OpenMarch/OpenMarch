import { eq, max } from "drizzle-orm";
import { schema } from "@/global/database/db";
import type { DbConnection, DbTransaction } from "./types";
import type { StepStack } from "./historySteps";

/**
 * What an undo step changed, read from the history table (fork #1600): rows added, changed and
 * removed in each table of the show file. Agents get it with their edits' results and from the
 * recent changes tools, so they can say what an edit did without reading the show again.
 *
 * Each history row is the statement that takes one row change back (`historyTriggers.ts`): on the
 * undo stack a `DELETE` takes back an insert, an `UPDATE` a change and an `INSERT` a delete. The
 * redo stack holds the statements that put an undone step back, so there the meaning flips:
 * `INSERT` is an add and `DELETE` a removal.
 *
 * Counts are per statement and row, so they are close, not exact: a redo stack's `INSERT` names no
 * rowid, so a row added and changed in one step counts as added and changed once undone (added
 * only while applied), and a row changed and removed in one step counts as both.
 */

/** One table's changes in a step */
export interface TableChanges {
    added: number;
    changed: number;
    removed: number;
}

/** A step's changes, by table name; tables it didn't touch are left out */
export type StepReport = Record<string, TableChanges>;

/** Statement kinds as the history writes them: `DELETE FROM "t" WHERE rowid=1` and so on */
const STATEMENT = /^\s*(DELETE FROM|UPDATE|INSERT INTO)\s+"([^"]+)"/;
const ROWID = /WHERE rowid=(-?\d+)\s*$/;

/** The report for one group's history statements, from `stack` */
export function reportFromStatements(
    statements: readonly string[],
    stack: StepStack,
): StepReport {
    const tables = new Map<
        string,
        { added: Set<string>; changed: Set<string>; removed: number }
    >();
    const entry = (table: string) => {
        let found = tables.get(table);
        if (!found) {
            found = { added: new Set(), changed: new Set(), removed: 0 };
            tables.set(table, found);
        }
        return found;
    };
    statements.forEach((statement, index) => {
        const match = STATEMENT.exec(statement);
        if (!match) return;
        const [, verb, table] = match as unknown as [string, string, string];
        const row = entry(table);
        // A statement without a rowid (an insert's) counts once by its place in the group
        const rowid = ROWID.exec(statement)?.[1] ?? `#${index}`;
        const add =
            stack === "undo" ? verb === "DELETE FROM" : verb === "INSERT INTO";
        if (verb === "UPDATE") row.changed.add(rowid);
        else if (add) row.added.add(rowid);
        else row.removed++;
    });
    const report: StepReport = {};
    for (const [table, { added, changed, removed }] of [...tables].sort(
        ([a], [b]) => a.localeCompare(b),
    )) {
        // A row added in the step and then changed in it is only added
        const changedOnly = [...changed].filter((id) => !added.has(id));
        report[table] = {
            added: added.size,
            changed: changedOnly.length,
            removed,
        };
    }
    return report;
}

/** What undo group (or redo group) `group` changed, read from its history rows */
export async function readStepReport(
    db: DbConnection | DbTransaction,
    stack: StepStack,
    group: number,
): Promise<StepReport> {
    const table = stack === "undo" ? schema.history_undo : schema.history_redo;
    const rows = await db
        .select({ sql: table.sql })
        .from(table)
        .where(eq(table.history_group, group))
        .orderBy(table.sequence)
        .all();
    return reportFromStatements(
        rows.map((row) => row.sql),
        stack,
    );
}

/** The newest undo group (the one Undo takes back), or null when the undo stack is empty */
export async function newestUndoGroup(
    db: DbConnection | DbTransaction,
): Promise<number | null> {
    const row = await db
        .select({ group: max(schema.history_undo.history_group) })
        .from(schema.history_undo)
        .get();
    return row?.group ?? null;
}
