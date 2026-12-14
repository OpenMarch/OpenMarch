/**
 * Visible replaces the appearance eye (fork #1245, owner 2026-12-06). Files saved before that hid
 * marchers with a section style's or tag appearance's `visible` = 0, which this build no longer
 * offers. Opening such a file moves them into Visible cues, written as the file opens like the
 * prop-turn move (`propTurnsToFacing.ts`):
 *
 * - `planVisibleFromAppearances` reads who was hidden on which counts as the field did, and plans
 *   one Visible cue per count and value: off where they were hidden, on where they came back. A
 *   section hidden all show becomes Visible off from the first count.
 * - Every appearance is then shown (`visible` = 1), so nothing hides a marcher twice. Its colors,
 *   shape and drill-number switch stay.
 * - The file is written as {@link VISIBLE_USER_VERSION} when it gained a Visible cue: a build that
 *   doesn't know them would draw those marchers. An appearance that hid nobody (a section or tag
 *   with no one in it) is just shown, and the file keeps its version.
 *
 * - The undo and redo stacks are emptied whenever the move writes a Visible cue (the owner is
 *   fine losing them, 2026-12-08): the new cues take the next free ids, so an old step that puts
 *   back a deleted cue under its id would fail. With no cue written they're emptied only when a
 *   step in them would set an appearance's `visible` back to 0 (`historyCouldHide`), which nothing
 *   in this build can show again, as when the eye was turned off, then on again. As the
 *   kept-spots migration did (`legacyForkMigrations.ts`), both stacks go, so no undo step is half
 *   there.
 *
 * Run with the history triggers dropped, so the move is no undo step. The open backs the file up
 * first (`versionMarkPending`). Foreign keys may be on or off here (off when a migration ran on this
 * open), so the move refuses to commit a row it wrote that `PRAGMA foreign_key_check` names, as
 * `propTurnsToFacing.ts` does.
 */
import type { DatabaseSync } from "node:sqlite";
import { planVisibleFromAppearances } from "@/services/appearance/hiddenAppearances";
import { VISIBLE_USER_VERSION } from "./fileVersion";
import { emptyHistory, hasHistoryTables } from "./emptyHistory";

const VISIBLE_OFF = "builtin:visible.off";
const VISIBLE_ON = "builtin:visible.on";

/** Whether `table` exists in the file. */
const hasTable = (db: DatabaseSync, table: string): boolean =>
    db
        .prepare(
            "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?",
        )
        .get(table) !== undefined;

const TABLES = [
    "section_appearances",
    "tag_appearances",
    "marcher_tags",
    "marchers",
    "pages",
    "beats",
    "cues",
    "cue_marchers",
];

/**
 * Whether the file has a section style or tag appearance that hides its marchers, or an undo or
 * redo step that would hide them again (`historyCouldHide`).
 */
export function hiddenAppearancesPending(db: DatabaseSync): boolean {
    for (const table of TABLES) if (!hasTable(db, table)) return false;
    return (
        db
            .prepare(
                `SELECT 1 FROM section_appearances WHERE visible = 0
                 UNION ALL SELECT 1 FROM tag_appearances WHERE visible = 0 LIMIT 1`,
            )
            .get() !== undefined || historyCouldHide(db)
    );
}

const APPEARANCE_TABLES = ["section_appearances", "tag_appearances"];

/**
 * The SQL literals of a `VALUES (...)` list as `quote()` writes them (numbers, NULL, '…' text with
 * '' for a quote, X'…' blobs), split at their top-level commas.
 */
function splitLiterals(list: string): string[] {
    const out: string[] = [];
    let current = "";
    let quoted = false;
    for (let i = 0; i < list.length; i++) {
        const c = list[i]!;
        if (c === "'") {
            // '' inside a quoted literal is a quote
            if (quoted && list[i + 1] === "'") {
                current += "''";
                i++;
                continue;
            }
            quoted = !quoted;
        }
        if (c === "," && !quoted) {
            out.push(current.trim());
            current = "";
        } else current += c;
    }
    out.push(current.trim());
    return out;
}

/**
 * Whether one history step (`historyTriggers.ts`) would set an appearance's `visible` to 0: an
 * UPDATE that writes `"visible"=0`, or an INSERT (undoing a delete) whose `visible` value is 0.
 */
function stepCouldHide(sql: string): boolean {
    if (/"visible"=0(?![\d.])/.test(sql)) return true;
    const insert = /^INSERT INTO "[a-z_]+" \(([^)]*)\) VALUES \((.*)\)$/s.exec(
        sql.trim(),
    );
    if (!insert) return false;
    const columns = insert[1]!
        .split(",")
        .map((c) => c.trim().replace(/"/g, ""));
    const index = columns.indexOf("visible");
    return index >= 0 && splitLiterals(insert[2]!)[index] === "0";
}

/** Whether an undo or redo step would set a section style's or tag appearance's `visible` to 0. */
function historyCouldHide(db: DatabaseSync): boolean {
    if (!hasHistoryTables(db)) return false;
    const names = APPEARANCE_TABLES.map((t) => `instr(sql, '"${t}"') > 0`).join(
        " OR ",
    );
    const steps = db
        .prepare(
            `SELECT sql FROM history_undo WHERE ${names}
             UNION ALL SELECT sql FROM history_redo WHERE ${names}`,
        )
        .all() as unknown as { sql: string }[];
    return steps.some((step) => stepCouldHide(step.sql));
}

/**
 * Throws when a row this move wrote in `table` (by rowid, `written`) names a row that doesn't
 * exist (`PRAGMA foreign_key_check`), so the move never commits one. Rows that were there before
 * are left to the file's own repair.
 */
export function assertNoDanglingRows(
    db: DatabaseSync,
    table: "cues" | "cue_marchers",
    written: ReadonlySet<number>,
): void {
    const dangling = (
        db.prepare(`PRAGMA foreign_key_check(${table})`).all() as {
            rowid: number | bigint | null;
        }[]
    ).filter((row) => row.rowid !== null && written.has(Number(row.rowid)));
    if (dangling.length > 0)
        throw new Error(
            `Moving hidden appearances to Visible cues wrote ${dangling.length} ${table} row(s) naming a missing row`,
        );
}

/**
 * Empties the undo and redo stacks: `always` when the move wrote a cue, else only when a step in
 * either would hide marchers again (see the file comment).
 */
function clearHistory(db: DatabaseSync, always: boolean): void {
    if (!always && !historyCouldHide(db)) return;
    emptyHistory(db);
}

/**
 * Moves every hidden appearance into Visible cues (see the file comment) and, when it wrote one,
 * writes the file as {@link VISIBLE_USER_VERSION}. Nothing when no appearance hides. One
 * transaction.
 */
export function moveHiddenAppearancesToVisible(db: DatabaseSync): void {
    if (!hiddenAppearancesPending(db)) return;
    const beats = db
        .prepare("SELECT id FROM beats ORDER BY position")
        .all() as unknown as { id: number }[];
    const indexOfBeat = new Map(beats.map((b, i) => [b.id, i]));
    const pages = (
        db.prepare("SELECT id, start_beat FROM pages").all() as unknown as {
            id: number;
            start_beat: number;
        }[]
    )
        .flatMap((p) => {
            const startIndex = indexOfBeat.get(p.start_beat);
            return startIndex === undefined ? [] : [{ id: p.id, startIndex }];
        })
        .sort((a, b) => a.startIndex - b.startIndex);
    const marchers = db
        .prepare(
            "SELECT id, section FROM marchers WHERE type <> 'item' ORDER BY id",
        )
        .all() as unknown as { id: number; section: string }[];
    const sections = (
        db
            .prepare(
                "SELECT section, visible FROM section_appearances ORDER BY id",
            )
            .all() as unknown as { section: string; visible: number }[]
    ).map((s) => ({ section: s.section, visible: s.visible !== 0 }));
    const tagAppearances = (
        db
            .prepare(
                "SELECT id, tag_id, start_page_id, priority, visible FROM tag_appearances",
            )
            .all() as unknown as {
            id: number;
            tag_id: number;
            start_page_id: number;
            priority: number;
            visible: number;
        }[]
    ).map((a) => ({ ...a, visible: a.visible !== 0 }));
    const marcherIdsByTagId = new Map<number, number[]>();
    for (const row of db
        .prepare("SELECT tag_id, marcher_id FROM marcher_tags")
        .all() as unknown as { tag_id: number; marcher_id: number }[]) {
        const list = marcherIdsByTagId.get(row.tag_id) ?? [];
        list.push(row.marcher_id);
        marcherIdsByTagId.set(row.tag_id, list);
    }
    const lastPageCounts = hasTable(db, "utility")
        ? ((
              db
                  .prepare("SELECT last_page_counts FROM utility LIMIT 1")
                  .get() as { last_page_counts: number } | undefined
          )?.last_page_counts ?? 8)
        : 8;
    const cues = planVisibleFromAppearances({
        beatCount: beats.length,
        pages,
        lastPageCounts,
        marchers,
        sections,
        marcherIdsByTagId,
        tagAppearances,
    });

    const insertCue = db.prepare(
        `INSERT INTO cues (type, beat_id, value, settings_json, length, transition)
         VALUES ('visible', ?, ?, '{}', NULL, NULL)`,
    );
    const insertMarcher = db.prepare(
        "INSERT INTO cue_marchers (cue_id, marcher_id) VALUES (?, ?)",
    );
    db.exec("BEGIN IMMEDIATE");
    try {
        const made = { cues: new Set<number>(), links: new Set<number>() };
        for (const cue of cues) {
            const row: { lastInsertRowid: number | bigint } = insertCue.run(
                beats[cue.beatIndex]!.id,
                cue.hidden ? VISIBLE_OFF : VISIBLE_ON,
            );
            const cueId = Number(row.lastInsertRowid);
            made.cues.add(cueId);
            for (const id of cue.marcherIds) {
                const link: { lastInsertRowid: number | bigint } =
                    insertMarcher.run(cueId, id);
                made.links.add(Number(link.lastInsertRowid));
            }
        }
        assertNoDanglingRows(db, "cues", made.cues);
        assertNoDanglingRows(db, "cue_marchers", made.links);
        // New cue ids could clash with a stored undo of a deleted cue (see the file comment)
        clearHistory(db, cues.length > 0);
        db.exec("UPDATE section_appearances SET visible = 1 WHERE visible = 0");
        db.exec("UPDATE tag_appearances SET visible = 1 WHERE visible = 0");
        const version = (
            db.prepare("PRAGMA user_version").get() as { user_version: number }
        ).user_version;
        if (cues.length > 0 && version < VISIBLE_USER_VERSION)
            db.exec(`PRAGMA user_version = ${VISIBLE_USER_VERSION}`);
        db.exec("COMMIT");
    } catch (error) {
        db.exec("ROLLBACK");
        throw error;
    }
}
