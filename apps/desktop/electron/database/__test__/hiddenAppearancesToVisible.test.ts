// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import {
    assertNoDanglingRows,
    hiddenAppearancesPending,
    moveHiddenAppearancesToVisible,
} from "../hiddenAppearancesToVisible";
import { readUserVersion, versionMarkPending } from "../fileVersion";
import { buildHistoryTriggerSql } from "@/db-functions/historyTriggers";

/**
 * The tables the move reads, cut down to the columns it uses. 13 beats; pages start on beats 1
 * (home), 2, 6 and 10, so their flags are the first count (beat 2), beats 6 and 10, and the last
 * beat (13).
 */
function file(version = 22): DatabaseSync {
    const db = new DatabaseSync(":memory:");
    db.exec(`
        CREATE TABLE beats (id INTEGER PRIMARY KEY, position INTEGER NOT NULL, duration REAL NOT NULL);
        CREATE TABLE pages (id INTEGER PRIMARY KEY, start_beat INTEGER NOT NULL);
        CREATE TABLE marchers (id INTEGER PRIMARY KEY, section TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'marcher');
        CREATE TABLE section_appearances (
            id INTEGER PRIMARY KEY, section TEXT NOT NULL, fill_color TEXT,
            visible INTEGER NOT NULL DEFAULT 1, label_visible INTEGER NOT NULL DEFAULT 1);
        CREATE TABLE tag_appearances (
            id INTEGER PRIMARY KEY, tag_id INTEGER NOT NULL, start_page_id INTEGER NOT NULL,
            priority INTEGER NOT NULL DEFAULT 0, visible INTEGER NOT NULL DEFAULT 1);
        CREATE TABLE marcher_tags (id INTEGER PRIMARY KEY, marcher_id INTEGER NOT NULL, tag_id INTEGER NOT NULL);
        CREATE TABLE cues (
            id INTEGER PRIMARY KEY, type TEXT NOT NULL, beat_id INTEGER NOT NULL, value TEXT NOT NULL,
            settings_json TEXT NOT NULL DEFAULT '{}', length INTEGER, transition INTEGER,
            label TEXT, notes TEXT);
        CREATE TABLE cue_marchers (id INTEGER PRIMARY KEY, cue_id INTEGER NOT NULL, marcher_id INTEGER NOT NULL);
    `);
    for (let i = 0; i < 13; i++)
        db.prepare(
            "INSERT INTO beats (id, position, duration) VALUES (?, ?, ?)",
        ).run(i + 1, i, i === 0 ? 0 : 0.5);
    for (const [id, start] of [
        [1, 1],
        [2, 2],
        [3, 6],
        [4, 10],
    ])
        db.prepare("INSERT INTO pages (id, start_beat) VALUES (?, ?)").run(
            id,
            start,
        );
    db.exec(`
        INSERT INTO marchers (id, section) VALUES (1, 'Trumpet'), (2, 'Trumpet'), (3, 'Snare');
        INSERT INTO marchers (id, section, type) VALUES (50, 'Trumpet', 'item');
    `);
    db.exec(`PRAGMA user_version = ${version}`);
    return db;
}

const visibleCues = (db: DatabaseSync) =>
    db
        .prepare(
            `SELECT c.beat_id AS beatId, c.value, group_concat(m.marcher_id) AS marchers
             FROM cues c JOIN cue_marchers m ON m.cue_id = c.id
             WHERE c.type = 'visible' GROUP BY c.id ORDER BY c.id`,
        )
        .all()
        .map((row) => ({ ...row }));

describe("moveHiddenAppearancesToVisible (fork #1245)", () => {
    let db: DatabaseSync;
    afterEach(() => db?.close());

    it("does nothing when no appearance hides", () => {
        db = file();
        db.exec(
            "INSERT INTO section_appearances (section, fill_color) VALUES ('Trumpet', 'red')",
        );
        expect(hiddenAppearancesPending(db)).toBe(false);
        expect(versionMarkPending(db)).toBe(false);
        moveHiddenAppearancesToVisible(db);
        expect(visibleCues(db)).toEqual([]);
        expect(readUserVersion(db)).toBe(22);
    });

    it("turns a hidden section into Visible off from the first count, keeping its colors", () => {
        db = file();
        db.exec(
            "INSERT INTO section_appearances (section, fill_color, visible) VALUES ('Trumpet', 'red', 0)",
        );
        expect(hiddenAppearancesPending(db)).toBe(true);
        expect(versionMarkPending(db)).toBe(true);
        moveHiddenAppearancesToVisible(db);
        // Props (type item) had no eye
        expect(visibleCues(db)).toEqual([
            { beatId: 2, value: "builtin:visible.off", marchers: "1,2" },
        ]);
        expect(
            db
                .prepare("SELECT fill_color, visible FROM section_appearances")
                .all(),
        ).toEqual([{ fill_color: "red", visible: 1 }]);
        expect(readUserVersion(db)).toBe(24);
        expect(hiddenAppearancesPending(db)).toBe(false);
        expect(versionMarkPending(db)).toBe(false);
    });

    it("hides a tag's marchers from its page's flag and brings them back at the next one", () => {
        db = file();
        db.exec(`
            INSERT INTO marcher_tags (marcher_id, tag_id) VALUES (1, 7), (3, 7);
            INSERT INTO tag_appearances (tag_id, start_page_id, visible) VALUES (7, 2, 0), (7, 3, 1);
        `);
        moveHiddenAppearancesToVisible(db);
        expect(visibleCues(db)).toEqual([
            { beatId: 6, value: "builtin:visible.off", marchers: "1,3" },
            { beatId: 10, value: "builtin:visible.on", marchers: "1,3" },
        ]);
        expect(
            db.prepare("SELECT visible FROM tag_appearances ORDER BY id").all(),
        ).toEqual([{ visible: 1 }, { visible: 1 }]);
    });

    it("shows an appearance that hid nobody, and keeps the file's version", () => {
        db = file();
        // No one is in the Flute section
        db.exec(
            "INSERT INTO section_appearances (section, visible) VALUES ('Flute', 0)",
        );
        moveHiddenAppearancesToVisible(db);
        expect(visibleCues(db)).toEqual([]);
        expect(
            db.prepare("SELECT visible FROM section_appearances").all(),
        ).toEqual([{ visible: 1 }]);
        expect(readUserVersion(db)).toBe(22);
        expect(hiddenAppearancesPending(db)).toBe(false);
    });

    /** The history tables, with `steps` on the undo stack (one group each). */
    const withHistory = (steps: string[]) => {
        db.exec(`
            CREATE TABLE history_undo (sequence INTEGER PRIMARY KEY, history_group INTEGER NOT NULL, sql TEXT NOT NULL);
            CREATE TABLE history_redo (sequence INTEGER PRIMARY KEY, history_group INTEGER NOT NULL, sql TEXT NOT NULL);
            CREATE TABLE history_stats (id INTEGER PRIMARY KEY, cur_undo_group INTEGER NOT NULL, cur_redo_group INTEGER NOT NULL, group_limit INTEGER NOT NULL);
        `);
        db.prepare("INSERT INTO history_stats VALUES (1, ?, 1, 500)").run(
            steps.length + 1,
        );
        steps.forEach((sql, i) =>
            db
                .prepare(
                    "INSERT INTO history_undo (history_group, sql) VALUES (?, ?)",
                )
                .run(i + 1, sql),
        );
    };
    const undoSteps = () =>
        (
            db.prepare("SELECT count(*) AS n FROM history_undo").get() as {
                n: number;
            }
        ).n;

    it("empties the undo history when a step in it would hide marchers again", () => {
        db = file();
        db.exec(
            "INSERT INTO section_appearances (section, visible) VALUES ('Trumpet', 0)",
        );
        withHistory([
            `UPDATE "marchers" SET "section"='Trumpet' WHERE rowid=1`,
            `UPDATE "section_appearances" SET "id"=1,"section"='Trumpet',"fill_color"=NULL,"visible"=0,"label_visible"=1 WHERE rowid=1`,
        ]);
        moveHiddenAppearancesToVisible(db);
        // Undoing the old step would hide the section again, with no eye to show it
        expect(undoSteps()).toBe(0);
        expect(
            db
                .prepare(
                    "SELECT cur_undo_group, cur_redo_group FROM history_stats",
                )
                .get(),
        ).toEqual({ cur_undo_group: 1, cur_redo_group: 1 });
    });

    it("empties the undo history whenever it writes a cue, whose id an old step could reuse", () => {
        db = file();
        db.exec(
            "INSERT INTO section_appearances (section, visible) VALUES ('Trumpet', 0)",
        );
        // Undoing the delete of cue 1, the newest: the move's first cue takes id 1 too
        withHistory([
            `INSERT INTO "cues" ("id","type","beat_id","value","settings_json","length","transition","label","notes") VALUES (1,'facing',3,'builtin:facing.angle','{"degrees":90}',NULL,NULL,NULL,NULL)`,
        ]);
        moveHiddenAppearancesToVisible(db);
        expect(
            db.prepare("SELECT id FROM cues WHERE type = 'visible'").all(),
        ).toEqual([{ id: 1 }]);
        expect(undoSteps()).toBe(0);
    });

    it("keeps an undo history whose appearance steps only change colors, when it writes no cue", () => {
        db = file();
        // No one is in the Flute section: nothing to move into a cue
        db.exec(
            "INSERT INTO section_appearances (section, visible) VALUES ('Flute', 0)",
        );
        withHistory([
            `UPDATE "section_appearances" SET "id"=1,"section"='Trumpet',"fill_color"='rgba(1, 2, 3, 1)',"visible"=1,"label_visible"=0 WHERE rowid=1`,
            `INSERT INTO "tag_appearances" ("id","tag_id","start_page_id","priority","visible") VALUES (5,7,2,10,1)`,
        ]);
        moveHiddenAppearancesToVisible(db);
        expect(undoSteps()).toBe(2);
    });

    it("clears a history that would hide marchers even when none is hidden now", () => {
        db = file();
        // The eye turned off, then on again: undoing would turn it off
        db.exec(
            "INSERT INTO section_appearances (section, visible) VALUES ('Trumpet', 1)",
        );
        withHistory([
            `UPDATE "section_appearances" SET "id"=1,"section"='Trumpet',"fill_color"=NULL,"visible"=0,"label_visible"=1 WHERE rowid=1`,
        ]);
        // Backed up first, like any move
        expect(hiddenAppearancesPending(db)).toBe(true);
        expect(versionMarkPending(db)).toBe(true);
        moveHiddenAppearancesToVisible(db);
        expect(undoSteps()).toBe(0);
        expect(visibleCues(db)).toEqual([]);
        expect(readUserVersion(db)).toBe(22);
        expect(hiddenAppearancesPending(db)).toBe(false);
    });

    it("counts a deleted hidden appearance's undo, which would bring it back hidden", () => {
        db = file();
        withHistory([
            `INSERT INTO "section_appearances" ("id","section","fill_color","visible","label_visible") VALUES (3,'Snare','rgba(1, 2, 3, 1)',0,1)`,
        ]);
        expect(hiddenAppearancesPending(db)).toBe(true);
        moveHiddenAppearancesToVisible(db);
        expect(undoSteps()).toBe(0);
    });

    it("never lowers a newer version", () => {
        db = file(24);
        db.exec(
            "INSERT INTO section_appearances (section, visible) VALUES ('Snare', 0)",
        );
        moveHiddenAppearancesToVisible(db);
        expect(readUserVersion(db)).toBe(24);
        expect(visibleCues(db)).toEqual([
            { beatId: 2, value: "builtin:visible.off", marchers: "3" },
        ]);
    });

    it("leaves a file without the cue tables alone", () => {
        db = new DatabaseSync(":memory:");
        db.exec(
            "CREATE TABLE section_appearances (id INTEGER PRIMARY KEY, section TEXT, visible INTEGER)",
        );
        expect(hiddenAppearancesPending(db)).toBe(false);
    });
});

describe("assertNoDanglingRows", () => {
    let db: DatabaseSync;
    afterEach(() => db?.close());

    it("refuses a row the move wrote that names a missing row, and leaves older ones", () => {
        db = new DatabaseSync(":memory:");
        // Off, as when a migration ran on the same open
        db.exec(`
            PRAGMA foreign_keys = OFF;
            CREATE TABLE marchers (id INTEGER PRIMARY KEY);
            CREATE TABLE cue_marchers (
                id INTEGER PRIMARY KEY,
                marcher_id INTEGER NOT NULL REFERENCES marchers(id));
            INSERT INTO marchers (id) VALUES (1);
            INSERT INTO cue_marchers (id, marcher_id) VALUES (10, 1), (11, 99), (12, 98);
        `);
        // 11 was there before the move; 12 is one it wrote
        expect(() =>
            assertNoDanglingRows(db, "cue_marchers", new Set([10])),
        ).not.toThrow();
        expect(() =>
            assertNoDanglingRows(db, "cue_marchers", new Set([10, 12])),
        ).toThrow(/1 cue_marchers row/);
    });
});

describe("the undo history as the app's own triggers write it", () => {
    let db: DatabaseSync;
    afterEach(() => db?.close());

    /** The history tables and the real undo triggers on the appearance and cue tables. */
    function recordHistory() {
        db.exec(`
            CREATE TABLE history_undo (sequence INTEGER PRIMARY KEY, history_group INTEGER NOT NULL, sql TEXT NOT NULL);
            CREATE TABLE history_redo (sequence INTEGER PRIMARY KEY, history_group INTEGER NOT NULL, sql TEXT NOT NULL);
            CREATE TABLE history_stats (id INTEGER PRIMARY KEY, cur_undo_group INTEGER NOT NULL, cur_redo_group INTEGER NOT NULL, group_limit INTEGER NOT NULL);
            INSERT INTO history_stats VALUES (1, 1, 1, 500);
        `);
        for (const table of ["section_appearances", "cues"]) {
            const columns = (
                db
                    .prepare(`SELECT name FROM pragma_table_info('${table}')`)
                    .all() as { name: string }[]
            ).map((c) => c.name);
            const sql = buildHistoryTriggerSql(table, columns, "undo");
            db.exec(sql.insert);
            db.exec(sql.update);
            db.exec(sql.delete);
        }
    }
    /** The move runs with the history triggers dropped. */
    const stopRecording = () => {
        for (const t of ["section_appearances", "cues"])
            for (const k of ["it", "ut", "dt"])
                db.exec(`DROP TRIGGER IF EXISTS "${t}_${k}"`);
    };
    const undoSteps = () =>
        (
            db.prepare("SELECT count(*) AS n FROM history_undo").get() as {
                n: number;
            }
        ).n;

    it("clears it after the eye was turned off, then on again", () => {
        db = file();
        db.exec(
            "INSERT INTO section_appearances (section, visible) VALUES ('Trumpet', 1)",
        );
        recordHistory();
        db.exec("UPDATE section_appearances SET visible = 0");
        db.exec("UPDATE section_appearances SET visible = 1");
        stopRecording();
        expect(undoSteps()).toBe(2);
        expect(hiddenAppearancesPending(db)).toBe(true);
        moveHiddenAppearancesToVisible(db);
        expect(undoSteps()).toBe(0);
        expect(readUserVersion(db)).toBe(22);
    });

    it("keeps it when the steps only change colors and no cue is written", () => {
        db = file();
        db.exec(
            "INSERT INTO section_appearances (section, fill_color, visible) VALUES ('Trumpet', 'red', 1)",
        );
        recordHistory();
        db.exec("UPDATE section_appearances SET fill_color = 'blue'");
        stopRecording();
        expect(hiddenAppearancesPending(db)).toBe(false);
        moveHiddenAppearancesToVisible(db);
        expect(undoSteps()).toBe(1);
    });

    it("clears it after a hidden style was deleted, whose undo would bring it back hidden", () => {
        db = file();
        db.exec(
            "INSERT INTO section_appearances (section, fill_color, visible) VALUES ('Flute', 'rgba(1, 2, 3, 1)', 0)",
        );
        recordHistory();
        db.exec("DELETE FROM section_appearances");
        stopRecording();
        expect(hiddenAppearancesPending(db)).toBe(true);
        moveHiddenAppearancesToVisible(db);
        expect(undoSteps()).toBe(0);
    });

    it("clears it when it writes a cue, so undoing a deleted cue can't clash with its id", () => {
        db = file();
        db.exec(`
            INSERT INTO section_appearances (section, visible) VALUES ('Trumpet', 0);
            INSERT INTO cues (id, type, beat_id, value) VALUES (1, 'facing', 3, 'builtin:facing.angle');
        `);
        recordHistory();
        db.exec("DELETE FROM cues WHERE id = 1");
        stopRecording();
        moveHiddenAppearancesToVisible(db);
        expect(
            db.prepare("SELECT id FROM cues WHERE type = 'visible'").all(),
        ).toEqual([{ id: 1 }]);
        expect(undoSteps()).toBe(0);
    });
});
