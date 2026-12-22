import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import {
    closeStatementCache,
    keptStatements,
    openStatementCache,
    STATEMENT_CACHE_LIMIT,
    withStatement,
} from "../statementCache";
import {
    closePersistentConnection,
    handleSqlProxy,
    handleSqlProxyWithDb,
    setDbPath,
} from "../database.services";

const all = (db: DatabaseSync, sql: string, ...params: any[]) =>
    withStatement(db, sql, [params], (statement) => {
        statement.setReturnArrays(true);
        return statement.all(...params) as unknown as unknown[][];
    });

describe("prepared statement cache", () => {
    let dir: string;
    let path: string;
    let db: DatabaseSync;

    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), "openmarch-statement-cache-"));
        path = join(dir, "a.dots");
        db = new DatabaseSync(path);
        db.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT)");
        db.exec("INSERT INTO t (name) VALUES ('a'), ('b')");
        openStatementCache(db);
    });

    afterEach(() => {
        closeStatementCache(db);
        if (db.isOpen) db.close();
        rmSync(dir, { recursive: true, force: true });
    });

    it("prepares a statement once", () => {
        const prepare = vi.spyOn(db, "prepare");
        for (const id of [1, 2, 1])
            all(db, "SELECT name FROM t WHERE id = ?", id);
        expect(prepare).toHaveBeenCalledTimes(1);
    });

    it("keeps nothing on a connection that didn't ask", () => {
        closeStatementCache(db);
        const prepare = vi.spyOn(db, "prepare");
        all(db, "SELECT 1");
        all(db, "SELECT 1");
        expect(prepare).toHaveBeenCalledTimes(2);
        expect(keptStatements(db)).toEqual([]);
    });

    it("drops the least recently used statement at the limit", () => {
        for (let i = 0; i < STATEMENT_CACHE_LIMIT; i++) all(db, `SELECT ${i}`);
        all(db, "SELECT 0");
        all(db, "SELECT 'one more'");
        const kept = keptStatements(db);
        expect(kept).toHaveLength(STATEMENT_CACHE_LIMIT);
        expect(kept).toContain("SELECT 0");
        expect(kept).not.toContain("SELECT 1");
    });

    it("reads a column added on this connection", () => {
        expect(all(db, "SELECT * FROM t WHERE id = 1")).toEqual([[1, "a"]]);
        all(db, "ALTER TABLE t ADD COLUMN extra TEXT DEFAULT 'x'");
        expect(all(db, "SELECT * FROM t WHERE id = 1")).toEqual([
            [1, "a", "x"],
        ]);
    });

    it("reads a column added around the cache, or by another connection", () => {
        all(db, "SELECT * FROM t WHERE id = 1");
        db.exec("ALTER TABLE t ADD COLUMN extra TEXT DEFAULT 'x'");
        expect(all(db, "SELECT * FROM t WHERE id = 1")).toEqual([
            [1, "a", "x"],
        ]);
        const other = new DatabaseSync(path);
        other.exec("ALTER TABLE t ADD COLUMN more TEXT DEFAULT 'y'");
        other.close();
        expect(all(db, "SELECT * FROM t WHERE id = 1")).toEqual([
            [1, "a", "x", "y"],
        ]);
    });

    it("forgets statements prepared under a schema that was rolled back", () => {
        all(db, "BEGIN");
        all(db, "ALTER TABLE t ADD COLUMN first TEXT DEFAULT 'x'");
        expect(all(db, "SELECT * FROM t WHERE id = 1")).toEqual([
            [1, "a", "x"],
        ]);
        all(db, "ROLLBACK");
        // The same schema version as before the rollback, with other columns
        all(db, "CREATE TABLE unrelated (id INTEGER)");
        expect(all(db, "SELECT * FROM t WHERE id = 1")).toEqual([[1, "a"]]);
    });

    it("runs a trigger changed since the statement was kept", () => {
        db.exec("CREATE TABLE log (what TEXT)");
        const insert = "INSERT INTO t (name) VALUES (?)";
        const log = () => all(db, "SELECT what FROM log").flat();
        db.exec(
            "CREATE TRIGGER tr AFTER INSERT ON t BEGIN INSERT INTO log VALUES ('undo'); END",
        );
        all(db, insert, "c");
        db.exec("DROP TRIGGER tr");
        all(db, insert, "d");
        db.exec(
            "CREATE TRIGGER tr AFTER INSERT ON t BEGIN INSERT INTO log VALUES ('redo'); END",
        );
        all(db, insert, "e");
        expect(log()).toEqual(["undo", "redo"]);
    });

    it("gives a call made while a statement runs one of its own", () => {
        const sql = "SELECT id FROM t ORDER BY id";
        const seen = withStatement(db, sql, [[]], (outer) => {
            const rows: unknown[] = [];
            for (const row of outer.iterate()) {
                rows.push([(row as { id: number }).id, all(db, sql).flat()]);
            }
            return rows;
        });
        expect(seen).toEqual([
            [1, [1, 2]],
            [2, [1, 2]],
        ]);
        expect(keptStatements(db)).toEqual([sql]);
    });

    it("doesn't keep a statement that failed, and runs it again", () => {
        const sql = "INSERT INTO t (id, name) VALUES (?, ?)";
        all(db, sql, 3, "c");
        expect(() => all(db, sql, 3, "again")).toThrow(/UNIQUE/);
        expect(keptStatements(db)).not.toContain(sql);
        all(db, sql, 4, "d");
        expect(all(db, "SELECT COUNT(*) FROM t")).toEqual([[4]]);
    });

    it("doesn't hold on to large values", () => {
        const sql = "INSERT INTO t (name) VALUES (?)";
        all(db, sql, "x".repeat(20_000));
        all(db, sql, new Uint8Array(20_000));
        expect(keptStatements(db)).not.toContain(sql);
        all(db, sql, "short");
        expect(keptStatements(db)).toContain(sql);
    });

    it("doesn't keep a write with its values in its text, as undo sends", () => {
        const kept = "UPDATE t SET name = ? WHERE id = ?";
        all(db, kept, "x", 1);
        all(db, "UPDATE t SET name = 'y' WHERE id = 1");
        expect(keptStatements(db)).toEqual([kept]);
        expect(all(db, "SELECT name FROM t WHERE id = 1")).toEqual([["y"]]);
    });

    it("answers in arrays and leaves no value behind for the next call", async () => {
        const sql = "SELECT ? AS a, ? AS b";
        expect(await handleSqlProxyWithDb(db, sql, [1, "x"], "get")).toEqual({
            rows: [1, "x"],
        });
        expect(
            await handleSqlProxyWithDb(db, sql, [undefined, null], "all"),
        ).toEqual({ rows: [[null, null]] });
    });
});

describe("the statement cache across shows", () => {
    let dir: string;

    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), "openmarch-statement-shows-"));
        for (const [name, extra] of [
            ["a", ""],
            ["b", ", extra TEXT DEFAULT 'x'"],
        ]) {
            const db = new DatabaseSync(join(dir, `${name}.dots`));
            db.exec(
                `CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT${extra})`,
            );
            db.exec(`INSERT INTO t (name) VALUES ('${name}')`);
            db.close();
        }
    });

    afterEach(() => {
        closePersistentConnection();
        setDbPath("", false);
        rmSync(dir, { recursive: true, force: true });
    });

    it("reads the show that is open, whichever was before it", async () => {
        const read = async () =>
            (await handleSqlProxy(null, "SELECT * FROM t", [], "all")).rows;
        const [a, b] = [join(dir, "a.dots"), join(dir, "b.dots")];
        setDbPath(a);
        expect(await read()).toEqual([[1, "a"]]);
        setDbPath(b);
        expect(await read()).toEqual([[1, "b", "x"]]);
        setDbPath(a);
        expect(await read()).toEqual([[1, "a"]]);
    });

    it("reads what a migration on another connection made", async () => {
        const path = join(dir, "a.dots");
        setDbPath(path);
        const read = async () =>
            (await handleSqlProxy(null, "SELECT * FROM t", [], "all")).rows;
        await read();
        const migration = new DatabaseSync(path);
        migration.exec(
            "BEGIN; ALTER TABLE t ADD COLUMN added INTEGER DEFAULT 7; COMMIT",
        );
        migration.close();
        expect(await read()).toEqual([[1, "a", 7]]);
    });
});
