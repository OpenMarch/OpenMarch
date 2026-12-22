// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { movePropTurnsToFacing, propTurnsPending } from "../propTurnsToFacing";
import { readUserVersion, versionMarkPending } from "../fileVersion";

/**
 * The tables the move reads, cut down to the columns it uses, with their foreign keys. Beat 1 has
 * no length.
 */
function file(version = 21): DatabaseSync {
    const db = new DatabaseSync(":memory:");
    db.exec(`
        CREATE TABLE beats (id INTEGER PRIMARY KEY, position INTEGER NOT NULL, duration REAL NOT NULL);
        CREATE TABLE marchers (id INTEGER PRIMARY KEY);
        CREATE TABLE items (id INTEGER PRIMARY KEY, marcher_id INTEGER NOT NULL, kind TEXT NOT NULL);
        CREATE TABLE item_geometry (
            id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL, beat_id INTEGER NOT NULL,
            rotation REAL NOT NULL DEFAULT 0, transition_length INTEGER NOT NULL DEFAULT 1);
        CREATE TABLE cues (
            id INTEGER PRIMARY KEY, type TEXT NOT NULL,
            beat_id INTEGER NOT NULL REFERENCES beats(id), value TEXT NOT NULL,
            settings_json TEXT NOT NULL DEFAULT '{}', length INTEGER, transition INTEGER,
            label TEXT, notes TEXT);
        CREATE TABLE cue_marchers (
            id INTEGER PRIMARY KEY, cue_id INTEGER NOT NULL REFERENCES cues(id),
            marcher_id INTEGER NOT NULL REFERENCES marchers(id));
    `);
    for (let i = 0; i < 12; i++)
        db.prepare(
            "INSERT INTO beats (id, position, duration) VALUES (?, ?, ?)",
        ).run(i + 1, i, i === 0 ? 0 : 0.5);
    db.exec(`PRAGMA user_version = ${version}`);
    return db;
}

const addItem = (
    db: DatabaseSync,
    id: number,
    marcherId: number,
    kind: "prop" | "equipment",
    changes: readonly [beatId: number, rotation: number, transition?: number][],
) => {
    db.prepare("INSERT OR IGNORE INTO marchers (id) VALUES (?)").run(marcherId);
    db.prepare("INSERT INTO items (id, marcher_id, kind) VALUES (?, ?, ?)").run(
        id,
        marcherId,
        kind,
    );
    for (const [beatId, rotation, transition = 1] of changes)
        db.prepare(
            "INSERT INTO item_geometry (item_id, beat_id, rotation, transition_length) VALUES (?, ?, ?, ?)",
        ).run(id, beatId, rotation, transition);
};

const cues = (db: DatabaseSync) =>
    db
        .prepare(
            `SELECT c.beat_id AS beatId, c.settings_json AS settings, c.transition, m.marcher_id AS marcherId
             FROM cues c JOIN cue_marchers m ON m.cue_id = c.id ORDER BY c.id`,
        )
        .all()
        .map((row) => ({
            ...row,
            settings: JSON.parse(String(row.settings)),
        }));

const rotations = (db: DatabaseSync) =>
    db
        .prepare("SELECT rotation FROM item_geometry ORDER BY id")
        .all()
        .map((row) => row.rotation);

describe("movePropTurnsToFacing (ADR 0015, 2026-12-05)", () => {
    let db: DatabaseSync;
    afterEach(() => db?.close());

    it("empties the undo history when it writes a cue, whose id an old step could reuse", () => {
        db = file();
        db.exec(`
            PRAGMA foreign_keys = OFF;
            CREATE TABLE history_undo (sequence INTEGER PRIMARY KEY, history_group INTEGER NOT NULL, sql TEXT NOT NULL);
            CREATE TABLE history_redo (sequence INTEGER PRIMARY KEY, history_group INTEGER NOT NULL, sql TEXT NOT NULL);
            CREATE TABLE history_stats (id INTEGER PRIMARY KEY, cur_undo_group INTEGER NOT NULL, cur_redo_group INTEGER NOT NULL, group_limit INTEGER NOT NULL);
            INSERT INTO history_stats VALUES (1, 2, 1, 500);
            INSERT INTO history_undo (history_group, sql) VALUES
                (1, 'INSERT INTO "cues" ("id","type","beat_id","value") VALUES (1,''facing'',3,''builtin:facing.angle'')');
        `);
        addItem(db, 1, 50, "prop", [[3, 90]]);
        movePropTurnsToFacing(db);
        // Undoing that old delete would put cue 1 back where the move's cue now is
        expect(db.prepare("SELECT id FROM cues").all()).toEqual([{ id: 1 }]);
        expect(
            db.prepare("SELECT count(*) AS n FROM history_undo").get(),
        ).toEqual({ n: 0 });
    });

    it("moves a prop's turns into Facing cues and its Outline stops turning", () => {
        db = file();
        // Made turned 90° on beat 3, turned to 180° over 4 counts landing on beat 9
        addItem(db, 1, 50, "prop", [
            [3, 90],
            [6, 90],
            [9, 180, 4],
        ]);
        expect(propTurnsPending(db)).toBe(true);
        expect(versionMarkPending(db)).toBe(true);
        movePropTurnsToFacing(db);
        expect(cues(db)).toEqual([
            {
                beatId: 3,
                settings: { degrees: -90 },
                transition: null,
                marcherId: 50,
            },
            {
                beatId: 9,
                settings: { degrees: -180 },
                transition: 4,
                marcherId: 50,
            },
        ]);
        expect(rotations(db)).toEqual([0, 0, 0]);
        expect(readUserVersion(db)).toBe(22);
        expect(propTurnsPending(db)).toBe(false);
    });

    it("turns a prop made unturned from front, and a first change's turn is instant", () => {
        db = file();
        addItem(db, 1, 50, "prop", [
            [2, 0],
            [5, 45, 3],
        ]);
        addItem(db, 2, 51, "prop", [[4, 30, 6]]);
        movePropTurnsToFacing(db);
        expect(cues(db)).toEqual([
            {
                beatId: 5,
                settings: { degrees: -45 },
                transition: 3,
                marcherId: 50,
            },
            {
                beatId: 4,
                settings: { degrees: -30 },
                transition: null,
                marcherId: 51,
            },
        ]);
    });

    it("puts a turn on beat 0 on the first count, and the later one there wins", () => {
        db = file();
        addItem(db, 1, 50, "prop", [
            [1, 90],
            [2, 45],
        ]);
        movePropTurnsToFacing(db);
        expect(cues(db)).toEqual([
            {
                beatId: 2,
                settings: { degrees: -45 },
                transition: null,
                marcherId: 50,
            },
        ]);
    });

    it("leaves equipment turned in its Outline, and a file without turned props alone", () => {
        db = file();
        addItem(db, 1, 60, "equipment", [[2, 180]]);
        addItem(db, 2, 61, "prop", [[2, 0]]);
        expect(propTurnsPending(db)).toBe(false);
        movePropTurnsToFacing(db);
        expect(cues(db)).toEqual([]);
        expect(rotations(db)).toEqual([180, 0]);
        expect(readUserVersion(db)).toBe(21);
    });

    it("writes no cue for a prop whose marcher is missing, and still stops it turning", () => {
        db = file();
        addItem(db, 1, 50, "prop", [[3, 90]]);
        addItem(db, 2, 51, "prop", [[4, 45]]);
        // Foreign keys off (as when a migration ran on this open): a dangling item
        db.exec(
            "PRAGMA foreign_keys = OFF; DELETE FROM marchers WHERE id = 51",
        );
        movePropTurnsToFacing(db);
        expect(cues(db).map((c) => c.marcherId)).toEqual([50]);
        expect(rotations(db)).toEqual([0, 0]);
        expect(
            db.prepare("PRAGMA foreign_key_check(cue_marchers)").all(),
        ).toEqual([]);
    });

    it("leaves a file without the tables alone", () => {
        db = new DatabaseSync(":memory:");
        expect(propTurnsPending(db)).toBe(false);
        movePropTurnsToFacing(db);
    });
});
