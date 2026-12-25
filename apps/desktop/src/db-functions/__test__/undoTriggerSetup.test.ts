// @vitest-environment node
/**
 * What setting up a show's undo triggers costs and leaves behind (#907). It runs when a show
 * opens, holding the write lock, and every call from the renderer is an IPC round trip the first
 * edit waits for. These tests run the renderer's path: statements through the SQL proxy, trigger
 * scripts through `unsafeSqlProxy`, which opens a connection of its own.
 */
import {
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { DatabaseSync } from "node:sqlite";
import { getTableName } from "drizzle-orm";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import { getOrm, schema } from "@om-electron/database/db";
import { handleSqlProxyWithDb } from "@om-electron/database/sqlProxy";
import { createNewTimelineShow } from "@om-electron/database/__test__/convertOnOpenFixtures";
import {
    DatabaseSync as WebDatabaseSync,
    deleteDatabase,
    loadSqlite,
    writeDatabase,
} from "../../../web/worker/sqlite";
import {
    buildHistoryTriggerSql,
    createAllUndoTriggers,
    createUndoTriggers,
    dropAllUndoTriggers,
    tablesWithHistory,
} from "../historyTriggers";

const TABLES = tablesWithHistory.map((table) => getTableName(table));

type Connection = Pick<DatabaseSync, "exec" | "prepare" | "close">;

/** Every trigger in the file, by name, with its table and text */
const allTriggers = (db: Connection) =>
    db
        .prepare(
            "SELECT name, tbl_name, sql FROM sqlite_master WHERE type = 'trigger' ORDER BY name",
        )
        .all() as { name: string; tbl_name: string; sql: string }[];

const triggerSql = (db: Connection, name: string) =>
    allTriggers(db).find((t) => t.name === name)?.sql;

const columnsOf = (db: Connection, table: string) =>
    (
        db.prepare("SELECT name FROM pragma_table_info(?)").all(table) as {
            name: string;
        }[]
    ).map((c) => c.name);

describe("setting up a show's undo triggers", () => {
    let tempDir: string;
    let filePath: string;
    let db: Connection;
    /** What the renderer sent, in order */
    let sent: { via: "proxy" | "script"; sql: string }[];
    let renderer: never;

    const writes = () =>
        sent.filter((s) => s.via === "script" || !/^\s*SELECT/i.test(s.sql));

    /** The renderer's connection to `db`; `openForScript` is what `unsafeSqlProxy` runs on. */
    const connectRenderer = (openForScript: () => Connection) => {
        renderer = drizzle(
            async (sql, params, method) => {
                sent.push({ via: "proxy", sql });
                return handleSqlProxyWithDb(db as never, sql, params, method);
            },
            { schema, casing: "snake_case" },
        ) as never;
        vi.stubGlobal("window", {
            electron: {
                log: async () => {},
                unsafeSqlProxy: async (sql: string) => {
                    sent.push({ via: "script", sql });
                    const own = openForScript();
                    try {
                        own.exec(sql);
                    } finally {
                        own.close();
                    }
                    return { success: true, changes: 0 };
                },
            },
        });
    };

    beforeEach(async () => {
        vi.spyOn(console, "log").mockImplementation(() => {});
        vi.spyOn(console, "info").mockImplementation(() => {});
        tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "openmarch-setup-"));
        filePath = path.join(tempDir, "show.dots");
        await createNewTimelineShow(filePath);
        vi.stubEnv("VITEST", "");
        sent = [];
        db = new DatabaseSync(filePath);
        connectRenderer(() => new DatabaseSync(filePath));
    });

    afterEach(() => {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        db.close();
        fs.rmSync(tempDir, { recursive: true, force: true });
    });

    /** The triggers a file gets when each table's are created on their own */
    const triggersMadeTableByTable = async () => {
        const copyPath = path.join(tempDir, "copy.dots");
        fs.copyFileSync(filePath, copyPath);
        const copy = new DatabaseSync(copyPath);
        const electron = window;
        vi.stubGlobal("window", undefined);
        try {
            const orm = getOrm(copy) as never;
            await dropAllUndoTriggers(orm);
            for (const table of TABLES) await createUndoTriggers(orm, table);
            return allTriggers(copy);
        } finally {
            vi.stubGlobal("window", electron);
            copy.close();
        }
    };

    it("takes two reads and one script on a new file, with the same triggers as table by table", async () => {
        const expected = await triggersMadeTableByTable();

        await createAllUndoTriggers(renderer);

        expect(sent.map((s) => s.via)).toEqual(["proxy", "proxy", "script"]);
        expect(allTriggers(db)).toEqual(expected);
        const names = expected.map((t) => t.name);
        for (const table of TABLES)
            expect(names).toEqual(
                expect.arrayContaining([
                    `${table}_it`,
                    `${table}_ut`,
                    `${table}_dt`,
                ]),
            );
    });

    it("takes two reads and no writes when every trigger is right", async () => {
        await createAllUndoTriggers(renderer);
        const before = allTriggers(db);
        const version = () =>
            Object.values(db.prepare("PRAGMA schema_version").get() as object);
        const versionBefore = version();
        sent = [];

        await createAllUndoTriggers(renderer);

        expect(sent).toHaveLength(2);
        expect(writes()).toEqual([]);
        expect(allTriggers(db)).toEqual(before);
        expect(version()).toEqual(versionBefore);
    });

    it("recreates only the changed table's update and delete triggers after a column is added", async () => {
        await createAllUndoTriggers(renderer);
        db.exec(`ALTER TABLE "marchers" ADD COLUMN "added_later" TEXT`);
        const expected = await triggersMadeTableByTable();
        sent = [];

        await createAllUndoTriggers(renderer);

        expect(sent).toHaveLength(3);
        const script = writes().map((s) => s.sql)[0];
        expect(script.match(/CREATE TRIGGER/g)).toHaveLength(2);
        expect(script).toContain("marchers_ut");
        expect(script).toContain("marchers_dt");
        expect(triggerSql(db, "marchers_ut")).toContain('old."added_later"');
        expect(allTriggers(db)).toEqual(expected);
    });

    it("recreates triggers SQLite rewrote for a renamed column", async () => {
        await createAllUndoTriggers(renderer);
        db.exec(`ALTER TABLE "marchers" RENAME COLUMN "notes" TO "remarks"`);
        const expected = await triggersMadeTableByTable();

        await createAllUndoTriggers(renderer);

        expect(allTriggers(db)).toEqual(expected);
        expect(triggerSql(db, "marchers_ut")).not.toContain('"notes"');
    });

    const DAMAGE: { name: string; damage: (db: Connection) => void }[] = [
        {
            name: "missing",
            damage: (db) => db.exec(`DROP TRIGGER "tags_ut"`),
        },
        {
            name: "altered",
            damage: (db) =>
                db.exec(
                    `DROP TRIGGER "tags_ut"; CREATE TRIGGER 'tags_ut' AFTER UPDATE ON "tags" BEGIN SELECT 1; END;`,
                ),
        },
        {
            name: "on another table",
            damage: (db) =>
                db.exec(
                    `DROP TRIGGER "tags_ut"; CREATE TRIGGER 'tags_ut' AFTER UPDATE ON "beats" BEGIN SELECT 1; END;`,
                ),
        },
        {
            name: "left recording to the redo stack",
            damage: (db) =>
                db.exec(
                    `DROP TRIGGER "tags_ut"; ${buildHistoryTriggerSql("tags", columnsOf(db, "tags"), "redo").update}`,
                ),
        },
        {
            name: "left keeping the redo stack",
            damage: (db) =>
                db.exec(
                    `DROP TRIGGER "tags_ut"; ${buildHistoryTriggerSql("tags", columnsOf(db, "tags"), "undo", false).update}`,
                ),
        },
    ];
    it.each(DAMAGE)(
        "puts back one trigger that is $name",
        async ({ damage }) => {
            await createAllUndoTriggers(renderer);
            const expected = allTriggers(db);
            damage(db);
            expect(allTriggers(db)).not.toEqual(expected);
            sent = [];

            await createAllUndoTriggers(renderer);

            expect(sent).toHaveLength(3);
            expect(writes()[0].sql.match(/CREATE TRIGGER/g)).toHaveLength(1);
            expect(allTriggers(db)).toEqual(expected);
        },
    );

    it("leaves the old triggers whole when the script stops part way", async () => {
        await createAllUndoTriggers(renderer);
        db.exec(`ALTER TABLE "marchers" ADD COLUMN "added_later" TEXT`);
        const before = allTriggers(db);
        const send = window.electron.unsafeSqlProxy;
        window.electron.unsafeSqlProxy = (sql: string) =>
            // Fails after the first drop, as a crash there would leave it
            send(sql.replace(/(DROP TRIGGER [^;]*;)/, "$1 SELECT nope;"));

        await expect(createAllUndoTriggers(renderer)).rejects.toThrow(/nope/);

        expect(allTriggers(db)).toEqual(before);
        window.electron.unsafeSqlProxy = send;
        await createAllUndoTriggers(renderer);
        expect(triggerSql(db, "marchers_ut")).toContain('old."added_later"');
    });

    describe("in the web build, whose connections are all one", () => {
        const webPath = "/shows/undo-trigger-setup.dots";

        // Before the stubs above: SQLite's loader looks at the globals
        beforeAll(() => loadSqlite());

        beforeEach(async () => {
            db.close();
            writeDatabase(webPath, new Uint8Array(fs.readFileSync(filePath)));
            db = new WebDatabaseSync(webPath) as never;
            connectRenderer(() => new WebDatabaseSync(webPath) as never);
        });

        afterEach(() => deleteDatabase(webPath));

        it("creates the same triggers, then finds nothing to do", async () => {
            const expected = await triggersMadeTableByTable();
            await createAllUndoTriggers(renderer);
            expect(allTriggers(db)).toEqual(expected);
            sent = [];
            await createAllUndoTriggers(renderer);
            expect(sent).toHaveLength(2);
        });

        it("leaves no transaction open when the script stops part way", async () => {
            const before = allTriggers(db);
            const send = window.electron.unsafeSqlProxy;
            window.electron.unsafeSqlProxy = (sql: string) =>
                send(sql.replace(/(END;)/, "$1 SELECT nope;"));

            await expect(createAllUndoTriggers(renderer)).rejects.toThrow(
                /nope/,
            );

            expect((db as unknown as DatabaseSync).isTransaction).toBe(false);
            expect(allTriggers(db)).toEqual(before);
        });
    });
});
