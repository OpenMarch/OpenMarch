import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import { schema } from "@/global/database/db";
import { resetTimelineChangeLog } from "../history";
import {
    subscribeTimelineChanges,
    type TimelineChangeEvent,
} from "../timelineChanges";
import type { DbConnection } from "../types";

/**
 * Every open clears `timeline_change_log`. With working-copy saves (ADR 0018) a commit that
 * changes the file counts as an edit and publishes the show again, so clearing a log that is
 * already empty must not write.
 */
describe("resetTimelineChangeLog", () => {
    let dir: string;
    let file: string;
    let db: DatabaseSync;
    /** A second connection, as the working copy's watcher is. */
    let watcher: DatabaseSync;
    let orm: DbConnection;

    const dataVersion = () =>
        (
            watcher.prepare("PRAGMA data_version").get() as {
                data_version: number;
            }
        ).data_version;
    const rows = () =>
        (
            db
                .prepare("SELECT count(*) AS n FROM timeline_change_log")
                .get() as { n: number }
        ).n;

    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), "openmarch-change-log-"));
        file = path.join(dir, "show.dots");
        db = new DatabaseSync(file);
        db.exec("PRAGMA journal_mode = WAL");
        db.exec(
            "CREATE TABLE timeline_change_log (seq INTEGER PRIMARY KEY, tbl TEXT NOT NULL, row_id INTEGER NOT NULL, before TEXT, after TEXT)",
        );
        watcher = new DatabaseSync(file);
        orm = drizzle(
            async (sql, params, method) => {
                const statement = db.prepare(sql);
                if (method === "run") {
                    statement.run(...(params as never[]));
                    return { rows: [] };
                }
                return {
                    rows: statement
                        .all(...(params as never[]))
                        .map((row) => Object.values(row)),
                };
            },
            { schema, casing: "snake_case" },
        ) as unknown as DbConnection;
    });

    afterEach(() => {
        watcher.close();
        db.close();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    /** The events `run` delivers. */
    const eventsOf = async (run: () => Promise<void>) => {
        const events: TimelineChangeEvent[] = [];
        const stop = subscribeTimelineChanges((event) => events.push(event));
        try {
            await run();
        } finally {
            stop();
        }
        return events;
    };

    it("writes nothing and rebuilds nothing when the log is already empty", async () => {
        const before = dataVersion();

        const events = await eventsOf(() => resetTimelineChangeLog(orm));

        expect(dataVersion()).toBe(before);
        expect(events).toEqual([]);
    });

    it("still clears the rows a write left", async () => {
        db.exec(
            "INSERT INTO timeline_change_log (tbl, row_id) VALUES ('marchers', 1), ('shapes', 2)",
        );

        const events = await eventsOf(() => resetTimelineChangeLog(orm));

        expect(rows()).toBe(0);
        expect(events).toEqual([{ kind: "reset" }]);
    });
});
