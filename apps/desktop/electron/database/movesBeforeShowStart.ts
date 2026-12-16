/**
 * Moves that end before the show starts (fork #1764). Every show starts with the fixed,
 * zero-length beat 0 (`src/timeline/timeMap.ts`), so beat 1 is show time 0, the same moment as
 * beat 0. A move over `[0, 1)` has no counts: the timeline doesn't draw it (UI-5), Home shows and
 * edits the starting spots at beat 0, yet playback and every page after it read the move's
 * destinations from beat 1 on. Older builds could store one (a move dragged or resized down to
 * the show's start), and then the show played from wherever it went, not from the set made on
 * Home, while Home kept showing that set.
 *
 * Opening such a file deletes those moves, written as the file opens like the prop-turn move
 * (`propTurnsToFacing.ts`), so the show starts from its starting spots as Home shows them:
 *
 * - every transition ending at or before beat 1 goes, with its lanes, destinations and
 *   assignments, and so does any other assignment or Held mark ending there;
 * - a timeline ending at or before beat 1 then holds nothing and goes, with the shape recipes
 *   saved on it (a recipe's `ON DELETE CASCADE`, done by hand since foreign keys may be off here);
 * - a route those moves walked that nobody walks any more goes too, with its lanes and links,
 *   as `sweepOrphanRoutesInTransaction` does after an edit (E-R3: every route is walked).
 *
 * The file keeps its version: older builds read it as before, just without the moves. The undo
 * and redo stacks are emptied when anything goes, so no step puts a deleted row back. Run with the
 * history triggers dropped, so the cleanup is no undo step; the open backs the file up first
 * (`versionMarkPending`). One transaction.
 */
import type { DatabaseSync } from "node:sqlite";
import { SHOW_START_BEAT } from "@/timeline/timeMap";
import { emptyHistory } from "./emptyHistory";

const TABLES = [
    "timelines",
    "timeline_transitions",
    "timeline_assignments",
    "timeline_slot_destinations",
];

/** Whether `table` has `column`. */
const hasColumn = (db: DatabaseSync, table: string, column: string): boolean =>
    db
        .prepare(`SELECT 1 FROM pragma_table_info('${table}') WHERE name = ?`)
        .get(column) !== undefined;

/** Whether `table` exists in the file. */
const hasTable = (db: DatabaseSync, table: string): boolean =>
    db
        .prepare(
            "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?",
        )
        .get(table) !== undefined;

/** Whether the file stores a move, a part of one, or a Held mark that ends before the show starts. */
export function movesBeforeShowStartPending(db: DatabaseSync): boolean {
    if (!TABLES.every((t) => hasTable(db, t))) return false;
    const ends = [
        "timelines",
        "timeline_transitions",
        "timeline_assignments",
        ...(hasTable(db, "timeline_held_marks") ? ["timeline_held_marks"] : []),
    ];
    return ends.some(
        (table) =>
            db
                .prepare(
                    `SELECT 1 FROM ${table} WHERE end_beat <= ${SHOW_START_BEAT} LIMIT 1`,
                )
                .get() !== undefined,
    );
}

/** Deletes the moves that end before the show starts (see the file comment). */
export function dropMovesBeforeShowStart(db: DatabaseSync): void {
    if (!movesBeforeShowStartPending(db)) return;
    const early = `SELECT id FROM timeline_transitions WHERE end_beat <= ${SHOW_START_BEAT}`;
    const earlyTimelines = `SELECT id FROM timelines WHERE end_beat <= ${SHOW_START_BEAT}`;
    const lanes = hasTable(db, "timeline_lanes");
    const routes = hasTable(db, "timeline_routes");
    db.exec("BEGIN IMMEDIATE");
    try {
        // The routes the early moves walk, read before their rows go
        if (routes) {
            db.exec("CREATE TEMP TABLE early_routes (id INTEGER PRIMARY KEY)");
            if (lanes)
                db.exec(
                    `INSERT OR IGNORE INTO early_routes
                     SELECT route_id FROM timeline_lanes WHERE transition_id IN (${early})`,
                );
            if (hasColumn(db, "timeline_transitions", "route_id"))
                db.exec(
                    `INSERT OR IGNORE INTO early_routes
                     SELECT route_id FROM timeline_transitions
                      WHERE end_beat <= ${SHOW_START_BEAT} AND route_id IS NOT NULL`,
                );
        }
        if (lanes)
            db.exec(
                `DELETE FROM timeline_lanes WHERE transition_id IN (${early})`,
            );
        db.exec(
            `DELETE FROM timeline_slot_destinations WHERE transition_id IN (${early})`,
        );
        db.exec(
            `DELETE FROM timeline_assignments
             WHERE transition_id IN (${early}) OR end_beat <= ${SHOW_START_BEAT}`,
        );
        db.exec(
            `DELETE FROM timeline_transitions WHERE end_beat <= ${SHOW_START_BEAT}`,
        );
        if (hasTable(db, "timeline_held_marks"))
            db.exec(
                `DELETE FROM timeline_held_marks WHERE end_beat <= ${SHOW_START_BEAT}`,
            );
        if (hasTable(db, "timeline_shape_recipes")) {
            if (hasTable(db, "timeline_shape_recipe_marchers"))
                db.exec(
                    `DELETE FROM timeline_shape_recipe_marchers WHERE recipe_id IN
                     (SELECT id FROM timeline_shape_recipes WHERE timeline_id IN (${earlyTimelines}))`,
                );
            db.exec(
                `DELETE FROM timeline_shape_recipes WHERE timeline_id IN (${earlyTimelines})`,
            );
        }
        db.exec(
            `DELETE FROM timelines WHERE end_beat <= ${SHOW_START_BEAT}
             AND id NOT IN (SELECT timeline_id FROM timeline_transitions)`,
        );
        if (routes) {
            sweepEarlyRoutes(db, lanes);
            db.exec("DROP TABLE temp.early_routes");
        }
        emptyHistory(db);
        db.exec("COMMIT");
    } catch (error) {
        db.exec("ROLLBACK");
        throw error;
    }
}

/**
 * Deletes the routes in `temp.early_routes` that nobody walks now: no lane of theirs holds a
 * marcher and no move follows them (the rule `sweepOrphanRoutesInTransaction` and E-R3 use).
 * Their lanes go first, then their links in `timeline_route_sources`, then the routes.
 */
function sweepEarlyRoutes(db: DatabaseSync, lanes: boolean): void {
    const walkedByLane = lanes
        ? `EXISTS (SELECT 1 FROM timeline_lanes l
                     JOIN timeline_assignments a
                       ON a.transition_id = l.transition_id AND a.slot_index = l.slot_index
                    WHERE l.route_id = r.id)`
        : "0";
    const walkedByMove = hasColumn(db, "timeline_transitions", "route_id")
        ? "EXISTS (SELECT 1 FROM timeline_transitions t WHERE t.route_id = r.id)"
        : "0";
    db.exec(
        `DELETE FROM temp.early_routes WHERE id IN
         (SELECT r.id FROM timeline_routes r WHERE ${walkedByLane} OR ${walkedByMove})`,
    );
    const orphans = "SELECT id FROM temp.early_routes";
    if (lanes)
        db.exec(`DELETE FROM timeline_lanes WHERE route_id IN (${orphans})`);
    if (hasTable(db, "timeline_route_sources"))
        db.exec(
            `DELETE FROM timeline_route_sources
             WHERE route_id IN (${orphans}) OR source_route_id IN (${orphans})`,
        );
    db.exec(`DELETE FROM timeline_routes WHERE id IN (${orphans})`);
}
