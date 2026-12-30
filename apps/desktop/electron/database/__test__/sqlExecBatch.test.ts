import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import {
    handleSqlExecBatchWithDb,
    handleSqlProxyWithDb,
    parseSqlExecBatch,
    type SqlExecStatement,
} from "../sqlProxy";
import {
    closePersistentConnection,
    handleSqlExecBatch,
    handleSqlProxy,
    resumeSqlProxy,
    setDbPath,
    suspendSqlProxy,
} from "../database.services";

const run = (sql: string, ...paramSets: any[][]): SqlExecStatement => ({
    sql,
    method: "run",
    paramSets,
});
const all = (sql: string, ...paramSets: any[][]): SqlExecStatement => ({
    sql,
    method: "all",
    paramSets,
});

describe("SQL exec batch", () => {
    let db: DatabaseSync;

    beforeEach(() => {
        db = new DatabaseSync(":memory:");
        db.exec(`
            CREATE TABLE t (id INTEGER PRIMARY KEY, n INTEGER, r REAL, v);
            CREATE TABLE log (seq INTEGER PRIMARY KEY, id INTEGER);
            CREATE TRIGGER t_log AFTER UPDATE ON t BEGIN
                INSERT INTO log (id) VALUES (NEW.id);
            END;
            CREATE TRIGGER t_check BEFORE UPDATE ON t WHEN NEW.n < 0 BEGIN
                SELECT RAISE(ABORT, 'E-A1: n is negative');
            END;
            INSERT INTO t (id, n) VALUES (1, 1), (2, 2), (3, 3);
        `);
    });

    const logged = () =>
        db
            .prepare("SELECT id FROM log ORDER BY seq")
            .all()
            .map((r) => r.id);
    const setN = "UPDATE t SET n = ? WHERE id = ? RETURNING id, n";

    it("runs nothing without an open transaction", () => {
        expect(() =>
            handleSqlExecBatchWithDb(db, [run("DELETE FROM t", [])]),
        ).toThrow(/no transaction is open/);
        expect(db.prepare("SELECT COUNT(*) AS n FROM t").get()!.n).toBe(3);
    });

    it("runs in the order given and answers each set of parameters", () => {
        db.exec("BEGIN");
        expect(
            handleSqlExecBatchWithDb(db, [
                all(setN, [30, 3], [10, 1]),
                all("SELECT n FROM t WHERE id = ?", [3]),
                all(setN, [20, 2]),
                { sql: "SELECT 5", method: "get", paramSets: [[]] },
                run("DELETE FROM t WHERE id = ?", [2]),
            ]),
        ).toEqual([
            { rows: [[3, 30]] },
            { rows: [[1, 10]] },
            { rows: [[30]] },
            { rows: [[2, 20]] },
            { rows: [5] },
            { rows: [] },
        ]);
        expect(logged()).toEqual([3, 1, 2]);
    });

    it("throws the trigger's error, runs nothing after it and leaves the transaction to roll back", () => {
        db.exec("BEGIN");
        expect(() =>
            handleSqlExecBatchWithDb(db, [
                all(setN, [10, 1], [-1, 2], [30, 3]),
                run("DELETE FROM t", []),
            ]),
        ).toThrow("E-A1: n is negative");
        expect(db.isTransaction).toBe(true);
        expect(logged()).toEqual([1]);
        db.exec("ROLLBACK");
        expect(logged()).toEqual([]);
        expect(
            db
                .prepare("SELECT n FROM t")
                .all()
                .map((r) => r.n),
        ).toEqual([1, 2, 3]);
    });

    it("stops at the first missing row when asked", () => {
        db.exec("BEGIN");
        const batch = [all(setN, [10, 1], [90, 9], [-1, 3])];
        expect(
            handleSqlExecBatchWithDb(db, batch, { stopAtMissingRow: true }),
        ).toEqual([{ rows: [[1, 10]] }, { rows: [] }]);
        expect(logged()).toEqual([1]);
    });

    it("stores every kind of value as single statements do", async () => {
        const values = [
            7,
            7.5,
            -0,
            2 ** 53,
            null,
            undefined,
            true,
            "7",
            new Uint8Array([1, 2]),
        ];
        const sql = "INSERT INTO t (n, r, v) VALUES (?, ?, ?)";
        const stored = () =>
            db
                .prepare(
                    "SELECT typeof(n), quote(n), typeof(r), quote(r), typeof(v), quote(v) FROM t ORDER BY id",
                )
                .all();
        const sets = values.map((v) => [v, v, v]);
        db.exec("DELETE FROM t; BEGIN");
        for (const params of sets)
            await handleSqlProxyWithDb(db, sql, params, "run");
        const single = stored();
        db.exec("DELETE FROM t");
        handleSqlExecBatchWithDb(db, [run(sql, ...sets)]);
        expect(stored()).toEqual(single);
        expect(single).toHaveLength(values.length);
    });

    it.each([
        ["not an array", "SELECT 1", /expected an array/],
        ["no statement", [null], /only statements that read or write rows/],
        ...[
            "BEGIN",
            "COMMIT",
            "ROLLBACK",
            "PRAGMA foreign_keys = OFF",
            "ATTACH 'x' AS y",
            "DROP TABLE t",
            "/* SELECT */ VACUUM",
            "",
        ].map(
            (sql) =>
                [
                    sql || "an empty statement",
                    [run(sql, [])],
                    /only statements that read or write rows/,
                ] as const,
        ),
        [
            "an unknown method",
            [{ ...run("SELECT 1", []), method: "exec" }],
            /unsupported SQL method exec/,
        ],
        [
            "params that aren't lists",
            [{ ...run("SELECT 1"), paramSets: [1] }],
            /array of arrays/,
        ],
        ["no params", [{ sql: "SELECT 1", method: "all" }], /array of arrays/],
    ])("refuses %s", (_, batch, message) => {
        expect(() => parseSqlExecBatch(batch)).toThrow(message);
    });

    it("runs only the first statement of a text holding two, as a single call does", () => {
        db.exec("BEGIN");
        handleSqlExecBatchWithDb(db, [run("SELECT 1; DELETE FROM t", [])]);
        expect(db.prepare("SELECT COUNT(*) AS n FROM t").get()!.n).toBe(3);
    });
});

describe("the editor's exec batch", () => {
    let dir: string;

    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), "openmarch-exec-batch-"));
        const path = join(dir, "a.dots");
        const db = new DatabaseSync(path);
        db.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT)");
        db.close();
        setDbPath(path);
    });

    afterEach(() => {
        closePersistentConnection();
        setDbPath("", false);
        rmSync(dir, { recursive: true, force: true });
    });

    const insert = [run("INSERT INTO t (name) VALUES (?)", ["a"], ["b"])];
    const names = async () =>
        (await handleSqlProxy(null, "SELECT name FROM t", [], "all")).rows;

    it("joins the transaction opened over the single-statement channel", async () => {
        expect(() => handleSqlExecBatch(null, insert, undefined)).toThrow(
            /no transaction is open/,
        );
        await handleSqlProxy(null, "begin", [], "run");
        handleSqlExecBatch(null, insert, undefined);
        expect(await names()).toEqual([["a"], ["b"]]);
        await handleSqlProxy(null, "rollback", [], "run");
        expect(await names()).toEqual([]);
    });

    it("is refused while an open suspends the renderer's SQL", async () => {
        await handleSqlProxy(null, "begin", [], "run");
        const token = suspendSqlProxy("a file is being opened");
        try {
            expect(() => handleSqlExecBatch(null, insert, undefined)).toThrow(
                /not available: a file is being opened/,
            );
        } finally {
            resumeSqlProxy(token);
        }
        await handleSqlProxy(null, "rollback", [], "run");
    });
});
