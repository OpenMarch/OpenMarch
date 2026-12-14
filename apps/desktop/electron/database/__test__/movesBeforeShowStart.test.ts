// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import {
    dropMovesBeforeShowStart,
    movesBeforeShowStartPending,
} from "../movesBeforeShowStart";
import { versionMarkPending } from "../fileVersion";

/**
 * The tables the cleanup reads, cut down to the columns it uses. A move's rows are a timeline, one
 * transition per marcher, its destination and the marcher's assignment, as Basic writes them.
 */
function file(): DatabaseSync {
    const db = new DatabaseSync(":memory:");
    db.exec(`
        CREATE TABLE timelines (id INTEGER PRIMARY KEY, name TEXT, start_beat INTEGER NOT NULL, end_beat INTEGER NOT NULL);
        CREATE TABLE timeline_transitions (
            id INTEGER PRIMARY KEY, timeline_id INTEGER NOT NULL REFERENCES timelines(id),
            start_beat INTEGER NOT NULL, end_beat INTEGER NOT NULL,
            path_style TEXT NOT NULL DEFAULT 'direct', route_id INTEGER);
        CREATE TABLE timeline_slot_destinations (
            id INTEGER PRIMARY KEY, transition_id INTEGER NOT NULL REFERENCES timeline_transitions(id),
            slot_index INTEGER NOT NULL, x REAL NOT NULL, y REAL NOT NULL);
        CREATE TABLE timeline_assignments (
            id INTEGER PRIMARY KEY, marcher_id INTEGER NOT NULL,
            transition_id INTEGER NOT NULL REFERENCES timeline_transitions(id),
            slot_index INTEGER NOT NULL, start_beat INTEGER NOT NULL, end_beat INTEGER NOT NULL);
        CREATE TABLE timeline_lanes (
            id INTEGER PRIMARY KEY, transition_id INTEGER NOT NULL REFERENCES timeline_transitions(id),
            slot_index INTEGER NOT NULL, route_id INTEGER NOT NULL);
        CREATE TABLE timeline_routes (id INTEGER PRIMARY KEY, geometry TEXT NOT NULL);
        CREATE TABLE timeline_route_sources (
            id INTEGER PRIMARY KEY, route_id INTEGER NOT NULL, kind TEXT NOT NULL, source_route_id INTEGER);
        CREATE TABLE timeline_held_marks (
            id INTEGER PRIMARY KEY, marcher_id INTEGER NOT NULL, start_beat INTEGER NOT NULL, end_beat INTEGER NOT NULL);
        CREATE TABLE timeline_shape_recipes (
            id INTEGER PRIMARY KEY, timeline_id INTEGER REFERENCES timelines(id) ON DELETE CASCADE, kind TEXT NOT NULL);
        CREATE TABLE timeline_shape_recipe_marchers (
            id INTEGER PRIMARY KEY, recipe_id INTEGER NOT NULL REFERENCES timeline_shape_recipes(id) ON DELETE CASCADE,
            marcher_id INTEGER NOT NULL);
        CREATE TABLE history_undo (sequence INTEGER PRIMARY KEY, history_group INTEGER, sql TEXT);
        CREATE TABLE history_redo (sequence INTEGER PRIMARY KEY, history_group INTEGER, sql TEXT);
        CREATE TABLE history_stats (id INTEGER PRIMARY KEY, cur_undo_group INTEGER, cur_redo_group INTEGER);
        INSERT INTO history_stats VALUES (1, 7, 3);
    `);
    db.exec("PRAGMA user_version = 21");
    return db;
}

/** A move over `[start, end)` taking each marcher to its spot, one transition per marcher. */
function addMove(
    db: DatabaseSync,
    timelineId: number,
    [start, end]: [number, number],
    marchers: readonly [id: number, x: number, y: number][],
) {
    db.prepare(
        "INSERT INTO timelines (id, start_beat, end_beat) VALUES (?, ?, ?)",
    ).run(timelineId, start, end);
    for (const [marcherId, x, y] of marchers) {
        const t = db
            .prepare(
                "INSERT INTO timeline_transitions (timeline_id, start_beat, end_beat) VALUES (?, ?, ?)",
            )
            .run(timelineId, start, end);
        const transitionId = Number(t.lastInsertRowid);
        db.prepare(
            "INSERT INTO timeline_slot_destinations (transition_id, slot_index, x, y) VALUES (?, 0, ?, ?)",
        ).run(transitionId, x, y);
        db.prepare(
            "INSERT INTO timeline_assignments (marcher_id, transition_id, slot_index, start_beat, end_beat) VALUES (?, ?, 0, ?, ?)",
        ).run(marcherId, transitionId, start, end);
    }
}

const rows = (db: DatabaseSync, table: string) =>
    db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all();

const ranges = (db: DatabaseSync, table: string) =>
    db
        .prepare(`SELECT start_beat, end_beat FROM ${table} ORDER BY id`)
        .all()
        .map((r) => [r.start_beat, r.end_beat]);

describe("dropMovesBeforeShowStart (fork #1764)", () => {
    let db: DatabaseSync;
    afterEach(() => db?.close());

    it("deletes a move over [0, 1), which played instead of the starting spots, and keeps every later move", () => {
        db = file();
        // The report: everyone's opening set is on Home, but a move over [0, 1) takes them to the
        // block the show was made with, so the show plays from the block
        addMove(
            db,
            2,
            [0, 1],
            [
                [1, 300, 226],
                [2, 322, 226],
            ],
        );
        db.exec(
            "INSERT INTO timeline_lanes (transition_id, slot_index, route_id) VALUES (1, 0, 9)",
        );
        db.exec(
            "INSERT INTO timeline_shape_recipes (id, timeline_id, kind) VALUES (5, 2, 'line'), (6, NULL, 'ungrouped')",
        );
        db.exec(
            "INSERT INTO timeline_shape_recipe_marchers (recipe_id, marcher_id) VALUES (5, 1), (6, 2)",
        );
        // Page 1's own move, and an Expert window from Home, both have counts and stay
        addMove(db, 3, [1, 17], [[1, 10, 10]]);
        addMove(db, 4, [0, 9], [[2, 20, 20]]);
        expect(movesBeforeShowStartPending(db)).toBe(true);
        expect(versionMarkPending(db)).toBe(true);

        dropMovesBeforeShowStart(db);

        expect(ranges(db, "timelines")).toEqual([
            [1, 17],
            [0, 9],
        ]);
        expect(ranges(db, "timeline_transitions")).toEqual([
            [1, 17],
            [0, 9],
        ]);
        expect(ranges(db, "timeline_assignments")).toEqual([
            [1, 17],
            [0, 9],
        ]);
        expect(
            rows(db, "timeline_slot_destinations").map((r) => [r.x, r.y]),
        ).toEqual([
            [10, 10],
            [20, 20],
        ]);
        expect(rows(db, "timeline_lanes")).toEqual([]);
        // The deleted move's recipe goes with it; one saved on the homes stays
        expect(rows(db, "timeline_shape_recipes").map((r) => r.id)).toEqual([
            6,
        ]);
        expect(
            rows(db, "timeline_shape_recipe_marchers").map((r) => r.recipe_id),
        ).toEqual([6]);
        expect(movesBeforeShowStartPending(db)).toBe(false);
        expect(versionMarkPending(db)).toBe(false);
    });

    it("deletes the routes only the early move walked, with their lanes and links, and keeps a route a later move still walks", () => {
        db = file();
        // Marcher 1 walks route 9 and marcher 2 follows route 10 over [0, 1); route 11 is walked
        // by the [0, 1) move and by page 1's move, so it stays
        addMove(
            db,
            2,
            [0, 1],
            [
                [1, 300, 226],
                [2, 322, 226],
            ],
        );
        addMove(db, 3, [1, 17], [[1, 10, 10]]);
        db.exec(`
            INSERT INTO timeline_routes (id, geometry) VALUES (9, '{}'), (10, '{}'), (11, '{}');
            UPDATE timeline_transitions SET path_style = 'follow_the_leader', route_id = 10 WHERE id = 2;
            INSERT INTO timeline_lanes (transition_id, slot_index, route_id) VALUES (1, 0, 9), (1, 0, 11), (3, 0, 11);
            INSERT INTO timeline_route_sources (route_id, kind, source_route_id)
                VALUES (9, 'detached_from', 11), (11, 'mirror_of', 10), (11, 'pasted_from', NULL);
        `);

        dropMovesBeforeShowStart(db);

        expect(rows(db, "timeline_routes").map((r) => r.id)).toEqual([11]);
        expect(
            rows(db, "timeline_lanes").map((r) => [
                r.transition_id,
                r.route_id,
            ]),
        ).toEqual([[3, 11]]);
        expect(
            rows(db, "timeline_route_sources").map((r) => [r.route_id, r.kind]),
        ).toEqual([[11, "pasted_from"]]);
        // Every route left is walked (E-R3)
        expect(
            db
                .prepare(
                    `SELECT r.id FROM timeline_routes r
                      WHERE NOT EXISTS (SELECT 1 FROM timeline_lanes l
                                          JOIN timeline_assignments a
                                            ON a.transition_id = l.transition_id AND a.slot_index = l.slot_index
                                         WHERE l.route_id = r.id)
                        AND NOT EXISTS (SELECT 1 FROM timeline_transitions t
                                         WHERE t.route_id = r.id AND t.path_style = 'follow_the_leader')`,
                )
                .all(),
        ).toEqual([]);
        expect(db.prepare("SELECT name FROM temp.sqlite_schema").all()).toEqual(
            [],
        );
    });

    it("empties the undo history, so no step puts a deleted row back, and keeps the file's version", () => {
        db = file();
        addMove(db, 1, [0, 1], [[1, 0, 0]]);
        db.exec(
            "INSERT INTO history_undo (history_group, sql) VALUES (6, 'DELETE FROM timeline_transitions WHERE rowid=1')",
        );
        dropMovesBeforeShowStart(db);
        expect(rows(db, "history_undo")).toEqual([]);
        expect(rows(db, "history_redo")).toEqual([]);
        expect(db.prepare("PRAGMA user_version").get()?.user_version).toBe(21);
    });

    it("deletes a Held mark or an assignment that ends at beat 1", () => {
        db = file();
        addMove(db, 1, [0, 9], [[1, 0, 0]]);
        db.exec(
            "INSERT INTO timeline_held_marks (marcher_id, start_beat, end_beat) VALUES (1, 0, 1), (2, 1, 9)",
        );
        expect(movesBeforeShowStartPending(db)).toBe(true);
        dropMovesBeforeShowStart(db);
        expect(ranges(db, "timeline_held_marks")).toEqual([[1, 9]]);
        expect(ranges(db, "timeline_transitions")).toEqual([[0, 9]]);
    });

    it("leaves a file with no such move alone, history included", () => {
        db = file();
        addMove(db, 1, [1, 9], [[1, 0, 0]]);
        db.exec(
            "INSERT INTO history_undo (history_group, sql) VALUES (6, 'SELECT 1')",
        );
        expect(movesBeforeShowStartPending(db)).toBe(false);
        dropMovesBeforeShowStart(db);
        expect(rows(db, "history_undo")).toHaveLength(1);
        expect(ranges(db, "timeline_transitions")).toEqual([[1, 9]]);
    });

    it("isn't pending in a file without the timeline tables (a page-model file)", () => {
        db = new DatabaseSync(":memory:");
        expect(movesBeforeShowStartPending(db)).toBe(false);
        expect(() => dropMovesBeforeShowStart(db)).not.toThrow();
    });
});
