// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import {
    closeDatabase,
    connectToWorkingCopy,
    handleReadPerformerFigures,
    handleSqlExecBatch,
    handleSqlProxy,
    handleWritePerformerFigures,
    insertAudioFileBetweenEdits,
    resumeSqlProxy,
    suspendSqlProxy,
} from "../database.services";

/**
 * An edit's `BEGIN` and `COMMIT` are separate calls from a page, and the connection they share is
 * main's, so it outlives the page (#1238). `e2e/tests/reload-open-edit.spec.mts` checks the same in
 * Electron, whose events these stand in for.
 */

/**
 * A window's page: `sender` is its `webContents`, `mainFrame` its document now, and `senderFrame`
 * the one that called
 */
class FakePage extends EventEmitter {
    mainFrame: object = {};
    sql(statement: string, frame: object | null = this.mainFrame) {
        const event = { sender: this, senderFrame: frame };
        return handleSqlProxy(event, statement, [], "all");
    }
    /** Adds `note` as an edit's batched writes do (ADR 0027) */
    batch(note: string, frame: object | null = this.mainFrame) {
        const event = { sender: this, senderFrame: frame };
        const sql = "INSERT INTO notes VALUES (?)";
        const statements = [{ sql, method: "run", paramSets: [[note]] }];
        return handleSqlExecBatch(
            event as unknown as Parameters<typeof handleSqlExecBatch>[0],
            statements,
            undefined,
        );
    }
    /** The document is replaced; returns the old one */
    navigate() {
        const old = this.mainFrame;
        this.mainFrame = {};
        this.emit("did-navigate");
        return old;
    }
}

describe.each(["WAL", "DELETE"])("an edit left open, %s journal", (journal) => {
    let folder: string;
    let main: FakePage;

    const open = (name: string) =>
        connectToWorkingCopy({
            showPath: join(folder, name),
            workingPath: join(folder, name),
            onActivity: () => {},
        });
    const notes = async (page = main) =>
        (await page.sql("SELECT note FROM notes")).rows.flat();

    beforeEach(async () => {
        folder = mkdtempSync(join(tmpdir(), "openmarch-edit-left-open-"));
        for (const name of ["show.dots", "other.dots"]) {
            const db = new DatabaseSync(join(folder, name));
            db.exec(
                `PRAGMA journal_mode = ${journal}; CREATE TABLE notes (note TEXT)`,
            );
            db.close();
        }
        open("show.dots");
        main = new FakePage();
        vi.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
        closeDatabase();
        rmSync(folder, { recursive: true, force: true });
    });

    const begin = async (page = main) => {
        await page.sql("BEGIN");
        await page.sql("INSERT INTO notes VALUES ('half')");
    };

    it.each(["did-navigate", "render-process-gone", "destroyed"])(
        "is rolled back on %s, and the next page can edit",
        async (gone) => {
            await begin();
            main.emit(gone);
            const next = new FakePage();
            expect(await notes(next)).toEqual([]);
            await next.sql("BEGIN");
            await next.sql("INSERT INTO notes VALUES ('next')");
            await next.sql("COMMIT");
            expect(await notes(next)).toEqual(["next"]);
        },
    );

    it("saves nothing the old page asks for afterwards", async () => {
        await begin();
        const old = main.navigate();
        await expect(
            main.sql("INSERT INTO notes VALUES ('stray')", old),
        ).rejects.toThrow();
        // Electron also answers null for a document that is gone
        await expect(
            main.sql("INSERT INTO notes VALUES ('stray')", null),
        ).rejects.toThrow();
        expect(await notes()).toEqual([]);
    });

    it("never puts the old page's batched writes in the next page's edit", async () => {
        await begin();
        const old = main.navigate();
        await main.sql("BEGIN");
        for (const frame of [old, null])
            expect(() => main.batch("stray", frame)).toThrow("has gone");
        main.batch("next");
        await main.sql("COMMIT");
        expect(await notes()).toEqual(["next"]);
    });

    it("stays open while its page only starts a navigation, or moves within the document", async () => {
        await begin();
        main.emit("did-start-navigation");
        main.emit("did-navigate-in-page");
        await main.sql("COMMIT");
        expect(await notes()).toEqual(["half"]);
    });

    it("stays open when another window's page goes", async () => {
        const other = new FakePage();
        await notes(other);
        await begin();
        await notes(other);
        other.navigate();
        other.emit("destroyed");
        await main.sql("COMMIT");
        expect(await notes()).toEqual(["half"]);
    });

    it("belongs to the page that began it, not to one that edited before", async () => {
        const other = new FakePage();
        await begin(other);
        await other.sql("COMMIT");
        await begin();
        other.navigate();
        await main.sql("COMMIT");
        expect(await notes()).toEqual(["half", "half"]);
    });

    it("never goes on in another show opened over it", async () => {
        await begin();
        open("other.dots");
        await expect(
            main.sql("INSERT INTO notes VALUES ('stray')"),
        ).rejects.toThrow();
        expect(() => main.batch("stray")).toThrow("closed during this edit");
        // The edit's own way of giving up, which has nothing left to roll back
        await expect(main.sql("rollback")).rejects.toThrow();
        expect(await notes()).toEqual([]);
        await main.sql("INSERT INTO notes VALUES ('next')");
        expect(await notes()).toEqual(["next"]);
    });

    it("doesn't keep the next page out when its page reloads before giving up", async () => {
        await begin();
        open("other.dots");
        main.navigate();
        await main.sql("BEGIN");
        await main.sql("INSERT INTO notes VALUES ('next')");
        await main.sql("COMMIT");
        expect(await notes()).toEqual(["next"]);
    });

    it("lets music picked during it in as soon as its page goes", async () => {
        await main.sql(
            "CREATE TABLE audio_files (id INTEGER PRIMARY KEY, path TEXT, nickname TEXT, data BLOB, selected INTEGER, created_at TEXT, updated_at TEXT)",
        );
        await begin();
        const picked = insertAudioFileBetweenEdits(
            { path: "a.mp3", nickname: "a" },
            join(folder, "show.dots"),
            500,
        );
        main.navigate();
        expect(await picked).toMatchObject({ success: true });
        expect(await notes()).toEqual([]);
    });

    it("is known to be over when it gives up while SQL is suspended", async () => {
        await begin();
        open("other.dots");
        const suspension = suspendSqlProxy("test");
        await expect(main.sql("rollback")).rejects.toThrow();
        resumeSqlProxy(suspension);
        await main.sql("BEGIN");
        await main.sql("INSERT INTO notes VALUES ('next')");
        await main.sql("COMMIT");
        expect(await notes()).toEqual(["next"]);
    });

    // Undo and redo turn the foreign keys off for their replay (`executeHistoryAction`)
    it.each([
        ["before its BEGIN", []],
        ["during its replay", ["BEGIN", "INSERT INTO notes VALUES ('half')"]],
        ["after its COMMIT", ["BEGIN", "COMMIT"]],
    ])(
        "leaves the foreign keys on when it is an undo cut off %s",
        async (_, statements) => {
            await main.sql("CREATE TABLE marchers (id INTEGER PRIMARY KEY)");
            await main.sql(
                "CREATE TABLE marcher_pages (marcher_id INTEGER REFERENCES marchers (id) ON DELETE CASCADE)",
            );
            await main.sql("INSERT INTO marchers VALUES (1)");
            await main.sql("INSERT INTO marcher_pages VALUES (1)");

            await main.sql("PRAGMA foreign_keys = OFF;");
            for (const statement of statements) await main.sql(statement);
            main.navigate();

            // The reloaded page deletes a marcher, whose rows go with it
            await main.sql("DELETE FROM marchers WHERE id = 1");
            const left = await main.sql("SELECT marcher_id FROM marcher_pages");
            expect(left.rows).toEqual([]);
        },
    );

    const foreignKeys = async () =>
        (await main.sql("PRAGMA foreign_keys")).rows.flat();

    it("leaves the foreign keys off for an undo when another window's page goes", async () => {
        const other = new FakePage();
        await other.sql("PRAGMA foreign_keys = OFF;");
        await main.sql("PRAGMA foreign_keys = OFF;");
        other.navigate();
        expect(await foreignKeys()).toEqual([0]);
        await main.sql("PRAGMA foreign_keys = ON;");
        expect(await foreignKeys()).toEqual([1]);

        // One that had its own back on is no reason to touch them either
        await main.sql("PRAGMA foreign_keys = OFF;");
        other.navigate();
        expect(await foreignKeys()).toEqual([0]);
    });

    it("turns the foreign keys on once another page's edit is over, as SQLite can't during it", async () => {
        const other = new FakePage();
        await other.sql("PRAGMA foreign_keys = OFF;");
        await begin();
        other.navigate();
        await main.sql("COMMIT");
        expect(await foreignKeys()).toEqual([1]);
        expect(await notes()).toEqual(["half"]);
    });

    it("turns the foreign keys on after an undo that ends during another page's edit", async () => {
        const other = new FakePage();
        await other.sql("PRAGMA foreign_keys = OFF;");
        await begin();
        await other.sql("PRAGMA foreign_keys = ON;");
        expect(await foreignKeys()).toEqual([0]);
        await main.sql("COMMIT");
        expect(await foreignKeys()).toEqual([1]);
    });

    it("is no concern of a caller without a page, such as the web editor's worker", async () => {
        const event = {} as Parameters<typeof handleSqlProxy>[0];
        for (const statement of ["BEGIN", "COMMIT"])
            await handleSqlProxy(event, statement, [], "all");
        expect(await notes()).toEqual([]);
    });

    it("isn't broken by performer figures saved meanwhile", async () => {
        const figures = {
            put: [
                {
                    fingerprint: "a".repeat(64),
                    image: new Uint8Array([1]),
                    layout: "{}",
                },
            ],
            keep: null,
        };
        await main.sql("BEGIN");
        await notes();
        let refused = false;
        try {
            handleWritePerformerFigures(figures);
        } catch {
            refused = true;
        }
        // A commit on another connection here made this fail with "database is locked" in WAL
        await main.sql("INSERT INTO notes VALUES ('edit')");
        await main.sql("COMMIT");
        expect(refused).toBe(true);
        expect(await notes()).toEqual(["edit"]);
        handleWritePerformerFigures(figures);
        expect(handleReadPerformerFigures(null)).toHaveLength(1);
    });
});
