// @vitest-environment node
import {
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import * as webSqlite from "../../../web/worker/sqlite";
import {
    closeDatabase,
    connectToWorkingCopy,
    deleteAudioFile,
    getConnectionPath,
    getSelectedAudioFile,
    handleSqlProxy,
    insertAudioFile,
    insertAudioFileBetweenEdits,
    setDbPath,
    setSelectAudioFile,
    updateAudioFiles,
} from "../database.services";
import { insertPickedAudio } from "../../main/audioInsert";

/**
 * Main writes audio on a connection of its own (#907). Each write must be whole or not there at
 * all, and must never disturb an edit the window has open on the shared connection. That edit
 * can only end through a later call to this same thread, so a write that blocks for it stops both.
 */

const SCHEMA = `
    CREATE TABLE audio_files (
        id INTEGER PRIMARY KEY,
        path TEXT NOT NULL,
        nickname TEXT,
        data BLOB,
        selected INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    );
    INSERT INTO audio_files VALUES
        (1, 'a.mp3', 'a', X'01', 1, '', ''),
        (2, 'b.mp3', 'b', X'02', 0, '', '');
    CREATE TABLE notes (note TEXT);
`;

const sql = (statement: string) => handleSqlProxy(null, statement, [], "all");
const files = async () =>
    (await sql("SELECT id, nickname, selected FROM audio_files ORDER BY id"))
        .rows;
const notes = async () => (await sql("SELECT note FROM notes")).rows;

const UNTOUCHED = [
    [1, "a", 1],
    [2, "b", 0],
];

/** `refuse` makes SQLite fail the statement `when` describes, as a full disk would */
const refuse = (when: string) =>
    sql(
        `CREATE TRIGGER refuse ${when} BEGIN SELECT RAISE(ABORT, 'refused'); END`,
    );

/** What a write came to, whether it answers with a failure or throws one */
const outcome = async (write: Promise<unknown>) => {
    try {
        const result = (await write) as { success?: boolean } | null;
        return result?.success === false ? "failed" : "done";
    } catch {
        return "failed";
    }
};

const WRITES = {
    select: () => setSelectAudioFile(2),
    update: () => updateAudioFiles([{ id: 1, nickname: "renamed" }]),
    delete: () => deleteAudioFile(1),
    insert: () => insertAudioFile({ path: "c.mp3", nickname: "c" }),
};
const EACH_WRITE = Object.entries(WRITES);

function describeAudioWrites() {
    it("keeps the selection when the new one can't be selected", async () => {
        await refuse("BEFORE UPDATE ON audio_files WHEN NEW.selected = 1");
        expect(await outcome(setSelectAudioFile(2))).toBe("failed");
        expect(await files()).toEqual(UNTOUCHED);
    });

    it("keeps the selection when the new music can't be stored", async () => {
        await refuse("BEFORE INSERT ON audio_files");
        expect(await outcome(WRITES.insert())).toBe("failed");
        expect(await files()).toEqual(UNTOUCHED);
    });

    it("keeps the file when nothing can be selected in its place", async () => {
        await refuse("BEFORE UPDATE ON audio_files WHEN NEW.selected = 1");
        expect(await outcome(deleteAudioFile(1))).toBe("failed");
        expect(await files()).toEqual(UNTOUCHED);
    });

    it("renames every file or none", async () => {
        await refuse("BEFORE UPDATE ON audio_files WHEN NEW.id = 2");
        const renames = [
            { id: 1, nickname: "one" },
            { id: 2, nickname: "two" },
        ];
        expect(await outcome(updateAudioFiles(renames))).toBe("failed");
        expect(await files()).toEqual(UNTOUCHED);
    });

    it("works when no edit is open", async () => {
        expect(await setSelectAudioFile(2)).toMatchObject({
            id: 2,
            selected: 1,
        });
        expect(await outcome(WRITES.update())).toBe("done");
        expect(await deleteAudioFile(2)).toMatchObject({ id: 1, selected: 1 });
        expect(await outcome(WRITES.insert())).toBe("done");
        expect(await files()).toEqual([
            [1, "renamed", 0],
            [2, "c", 1],
        ]);
        expect(await deleteAudioFile(1)).toMatchObject({ id: 2 });
        expect(await deleteAudioFile(2)).toBeNull();
    });

    it.each(EACH_WRITE)(
        "%s leaves an edit that has only read so far able to commit",
        async (_, write) => {
            await sql("BEGIN");
            await files();
            const started = performance.now();
            expect(await outcome(write())).toBe("failed");
            // Blocking here only holds up the statements that would end the edit
            expect(performance.now() - started).toBeLessThan(1000);
            await sql("INSERT INTO notes VALUES ('edit')");
            await sql("COMMIT");
            expect(await notes()).toEqual([["edit"]]);
            expect(await files()).toEqual(UNTOUCHED);
        },
    );

    it.each(EACH_WRITE)(
        "%s is never reported saved and then lost with an edit that rolls back",
        async (_, write) => {
            await sql("BEGIN");
            await sql("INSERT INTO notes VALUES ('edit')");
            const started = performance.now();
            expect(await outcome(write())).toBe("failed");
            expect(performance.now() - started).toBeLessThan(1000);
            await sql("ROLLBACK");
            expect(await files()).toEqual(UNTOUCHED);
        },
    );

    it("reads the first file during an edit when none is selected, and selects it later", async () => {
        await sql("UPDATE audio_files SET selected = 0");
        await sql("BEGIN");
        await sql("INSERT INTO notes VALUES ('edit')");
        expect(await getSelectedAudioFile()).toMatchObject({ id: 1 });
        await sql("ROLLBACK");
        expect(await files()).toEqual([
            [1, "a", 0],
            [2, "b", 0],
        ]);
        expect(await getSelectedAudioFile()).toMatchObject({
            id: 1,
            selected: 1,
        });
        expect(await files()).toEqual(UNTOUCHED);
    });
}

const connectTo = (path: string) =>
    connectToWorkingCopy({
        showPath: path,
        workingPath: path,
        onActivity: () => {},
    });

describe.each(["WAL", "DELETE"])("audio writes, %s journal", (journal) => {
    let folder: string;

    beforeEach(() => {
        folder = mkdtempSync(join(tmpdir(), "openmarch-audio-writes-"));
        for (const name of ["show.dots", "other.dots"]) {
            const db = new DatabaseSync(join(folder, name));
            db.exec(`PRAGMA journal_mode = ${journal}; ${SCHEMA}`);
            db.close();
        }
        connectTo(join(folder, "show.dots"));
        vi.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
        closeDatabase();
        rmSync(folder, { recursive: true, force: true });
    });

    describeAudioWrites();

    describe("music picked in a dialog, which can't take the window's lock", () => {
        const pick = (waitMs?: number) =>
            insertAudioFileBetweenEdits(
                { path: "c.mp3", nickname: "c" },
                getConnectionPath(),
                waitMs,
            );

        it.each(["COMMIT", "ROLLBACK"])(
            "is stored as soon as the open edit ends in a %s",
            async (end) => {
                await sql("BEGIN");
                await files();
                const picked = pick();
                await sql("INSERT INTO notes VALUES ('edit')");
                // The next edit may be right behind: the music goes in between the two
                await sql(end);
                await new Promise((resolve) => setImmediate(resolve));
                await sql("BEGIN");
                await sql("INSERT INTO notes VALUES ('next edit')");
                await sql("ROLLBACK");

                expect((await picked)?.success).toBe(true);
                expect(await notes()).toEqual(
                    end === "COMMIT" ? [["edit"]] : [],
                );
                expect(await files()).toEqual([
                    [1, "a", 0],
                    [2, "b", 0],
                    [3, "c", 1],
                ]);
            },
        );

        it("gives up on an edit that never ends", async () => {
            await sql("BEGIN");
            expect(await pick(20)).toBe("editOpen");
            await sql("COMMIT");
            expect(await files()).toEqual(UNTOUCHED);
        });

        it("never goes into another show opened meanwhile", async () => {
            await sql("BEGIN");
            const picked = pick();
            connectTo(join(folder, "other.dots"));
            expect(await picked).toBe("otherShow");
            expect(await files()).toEqual(UNTOUCHED);
        });

        describe("through the picker", () => {
            const insert = (
                pick: () => Promise<string | null>,
                waitMs?: number,
            ) =>
                insertPickedAudio({
                    pick,
                    read: async () => new Uint8Array([3]),
                    waitMs,
                });

            it("adds nothing when the person cancels", async () => {
                expect(await insert(async () => null)).toEqual({
                    success: false,
                    cancelled: true,
                });
                expect(await files()).toEqual(UNTOUCHED);
            });

            it("waits for an edit still open after the pick", async () => {
                const added = insert(async () => {
                    await sql("BEGIN");
                    return "/music/c.mp3";
                });
                await new Promise((resolve) => setTimeout(resolve, 5));
                expect(await files()).toEqual(UNTOUCHED);
                await sql("COMMIT");
                expect((await added).success).toBe(true);
                expect((await files()).at(-1)).toEqual([3, "c.mp3", 1]);
            });

            it("says why when that edit never ends", async () => {
                await sql("BEGIN");
                const added = await insert(async () => "/music/c.mp3", 5);
                expect(added).toMatchObject({
                    success: false,
                    error: {
                        message: expect.stringContaining("another change"),
                    },
                });
                await sql("ROLLBACK");
                expect(await files()).toEqual(UNTOUCHED);
            });

            it("never goes into a show opened while the dialog is up", async () => {
                const added = await insert(async () => {
                    connectTo(join(folder, "other.dots"));
                    return "/music/c.mp3";
                });
                expect(added).toMatchObject({
                    success: false,
                    error: {
                        message: expect.stringContaining("no longer open"),
                    },
                });
                expect(await files()).toEqual(UNTOUCHED);
            });
        });
    });
});

/** In the web worker every connection to a show is one SQLite connection (`web/worker/sqlite.ts`) */
describe("audio writes in the web editor's worker", () => {
    beforeAll(() => webSqlite.loadSqlite());

    beforeEach(() => {
        vi.spyOn(process, "getBuiltinModule").mockReturnValue(
            webSqlite as never,
        );
        vi.spyOn(console, "error").mockImplementation(() => {});
        new webSqlite.DatabaseSync("/show.dots").exec(SCHEMA);
        // As the worker opens one: in place, never as a working copy. "New" skips the disk check
        expect(setDbPath("/show.dots", true)).toBe(200);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        closeDatabase();
        webSqlite.deleteDatabase("/show.dots");
    });

    describeAudioWrites();
});
