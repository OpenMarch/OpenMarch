// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { copyFileSync, mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import {
    createAllUndoTriggers,
    performUndo,
    transactionWithHistory,
} from "@/db-functions/history";
import { getOrm, schema } from "../db";
import {
    closeDatabase,
    connectToWorkingCopy,
    handleSqlProxy,
} from "../database.services";
import { createNewTimelineShow } from "./convertOnOpenFixtures";

/**
 * The app's own undo, cut off after each of its statements in turn by its page reloading, and the
 * delete the person makes next (#1329). `editLeftOpen.test.ts` covers the rest of what a page can
 * leave behind.
 */

type Statement = [sql: string, params: any[], method: "all" | "run" | "get"];

let folder: string;
let page: EventEmitter & { mainFrame: object };

beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "openmarch-undo-cut-off-"));
    page = Object.assign(new EventEmitter(), { mainFrame: {} });
    for (const method of ["error", "debug", "log"] as const)
        vi.spyOn(console, method).mockImplementation(() => {});
});
afterEach(() => {
    vi.restoreAllMocks();
    closeDatabase();
    rmSync(folder, { recursive: true, force: true });
});

/** Two marchers, each with one move, in a show with its undo triggers set up */
async function createShow(path: string) {
    await createNewTimelineShow(path);
    const db = new DatabaseSync(path);
    try {
        db.exec(`
            INSERT INTO beats (id, duration, position) VALUES (1, 0.5, 1), (2, 0.5, 2);
            INSERT INTO marchers (id, section, drill_prefix, drill_order)
                VALUES (1, 'Trumpet', 'T', 1), (2, 'Trumpet', 'T', 2);
            INSERT INTO timelines (id, start_beat, end_beat) VALUES (1, 1, 2);
            INSERT INTO timeline_transitions (id, timeline_id, slot_count, start_beat, end_beat)
                VALUES (1, 1, 2, 1, 2);
            INSERT INTO timeline_slot_destinations (transition_id, slot_index, x, y)
                VALUES (1, 0, 300, 300), (1, 1, 340, 300);
            INSERT INTO timeline_assignments (marcher_id, transition_id, slot_index, start_beat, end_beat)
                VALUES (1, 1, 0, 1, 2), (2, 1, 1, 1, 2);
        `);
        await createAllUndoTriggers(getOrm(db) as never);
    } finally {
        db.close();
    }
}

const open = (path: string) =>
    connectToWorkingCopy({
        showPath: path,
        workingPath: path,
        onActivity: () => {},
    });

const send = (...statement: Statement | [string, any[], "values"]) =>
    handleSqlProxy(
        { sender: page, senderFrame: page.mainFrame } as unknown as Parameters<
            typeof handleSqlProxy
        >[0],
        ...statement,
    );
const rows = async (sql: string) => (await send(sql, [], "all")).rows;

it("leaves none of its moves behind when a marcher is deleted after a reload cut an undo off", async () => {
    const show = join(folder, "show.dots");
    await createShow(show);
    open(show);
    const sent: Statement[] = [];
    const db = drizzle(
        async (sql, params, method) => {
            sent.push([sql, params, method as Statement[2]]);
            return send(sql, params, method);
        },
        { schema, casing: "snake_case" },
    );
    await transactionWithHistory(db, "test", async (tx) => {
        await tx
            .update(schema.marchers)
            .set({ notes: "Section leader" })
            .where(eq(schema.marchers.id, 2));
    });
    closeDatabase();
    const edited = join(folder, "edited.dots");
    copyFileSync(show, edited);

    open(show);
    sent.length = 0;
    expect(await performUndo(db)).toMatchObject({ success: true });
    const undo = [...sent];
    const off = undo.findIndex(([sql]) => /foreign_keys = OFF/.test(sql));
    expect(off).toBeGreaterThan(-1);
    expect(undo.at(-1)![0]).toMatch(/foreign_keys = ON/);

    const leftBehind: string[] = [];
    for (let ran = off + 1; ran < undo.length; ran++) {
        closeDatabase();
        copyFileSync(edited, show);
        open(show);
        for (const statement of undo.slice(0, ran)) await send(...statement);
        page.mainFrame = {};
        page.emit("did-navigate");

        await send("DELETE FROM marchers WHERE id = 1", [], "run");
        expect(await rows("SELECT id FROM marchers")).toEqual([[2]]);
        const moves = await rows("SELECT marcher_id FROM timeline_assignments");
        const orphans = await rows("PRAGMA foreign_key_check");
        if (moves.length !== 1 || orphans.length > 0)
            leftBehind.push(undo[ran - 1][0]);
    }
    expect(leftBehind).toEqual([]);
});
