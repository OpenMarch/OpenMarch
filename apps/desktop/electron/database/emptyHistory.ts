import type { DatabaseSync } from "node:sqlite";

const HISTORY_TABLES = ["history_undo", "history_redo", "history_stats"];

/** Whether the file has the undo and redo tables (`history_undo`, `history_redo`, `history_stats`). */
export function hasHistoryTables(db: DatabaseSync): boolean {
    return HISTORY_TABLES.every(
        (table) =>
            db
                .prepare(
                    "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?",
                )
                .get(table) !== undefined,
    );
}

/**
 * Empties the undo and redo stacks, as the kept-spots migration did (`legacyForkMigrations.ts`):
 * both go, so no step is half there. An open-time move that writes cues calls it (the owner is
 * fine losing the history, 2026-12-08): its new cues take the next free ids (`cues.id` isn't
 * AUTOINCREMENT), so a stored undo that puts back a deleted cue under the same id would fail.
 * Nothing when the file has no history tables.
 */
export function emptyHistory(db: DatabaseSync): void {
    if (!hasHistoryTables(db)) return;
    db.exec("DELETE FROM history_undo");
    db.exec("DELETE FROM history_redo");
    db.exec("UPDATE history_stats SET cur_undo_group = 1, cur_redo_group = 1");
}
