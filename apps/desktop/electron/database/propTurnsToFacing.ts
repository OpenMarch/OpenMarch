/**
 * A prop's turn is its Facing (ADR 0015, 2026-12-05 amendment; fork #1094). Files saved before
 * that kept a prop's turn as `item_geometry.rotation`, one value per Outline change, which this
 * build no longer reads. Opening such a file moves each prop's turns into Facing cues, written as
 * the file opens like the version marks in `fileVersion.ts`:
 *
 * - The prop's first change with a turn becomes a lasting Angle cue on its count. Before it the
 *   prop faces as it did: front, or, before the count it was made on, as it was made (#1242).
 * - Each later change whose turn differs becomes an Angle cue on its count, taking that change's
 *   transition length (none when it is 1, an instant turn).
 * - Every prop's `rotation` is then 0, so nothing reads a stale turn.
 *
 * An Outline's rotation turns clockwise on screen and a Facing angle anticlockwise, so a cue's
 * angle is the rotation negated. A change on beat 0, which has no count, gets its cue on the first
 * count, where the show starts. Equipment keeps its rotation: it takes no cues.
 *
 * - The undo and redo history is emptied when a cue is written (`emptyHistory`): the new cues take
 *   the next free ids, which an old step putting back a deleted cue would clash with.
 *
 * Run with the history triggers dropped, so the move is no undo step. Foreign keys may be on or
 * off here (off when a migration ran on this open), so the move checks its own rows: it reads only
 * props whose marcher and beats exist, and refuses to commit a row `PRAGMA foreign_key_check`
 * names.
 */
import type { DatabaseSync } from "node:sqlite";
import { PROP_FACING_USER_VERSION } from "./fileVersion";
import { emptyHistory } from "./emptyHistory";

/** Whether `table` exists in the file. */
const hasTable = (db: DatabaseSync, table: string): boolean =>
    db
        .prepare(
            "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?",
        )
        .get(table) !== undefined;

/** Whether the file has a prop whose stored Outline still turns. */
export function propTurnsPending(db: DatabaseSync): boolean {
    for (const table of [
        "beats",
        "marchers",
        "items",
        "item_geometry",
        "cues",
        "cue_marchers",
    ])
        if (!hasTable(db, table)) return false;
    return (
        db
            .prepare(
                `SELECT 1 FROM item_geometry g JOIN items i ON i.id = g.item_id
                 WHERE i.kind = 'prop' AND g.rotation <> 0 LIMIT 1`,
            )
            .get() !== undefined
    );
}

interface TurnRow {
    marcher_id: number;
    beat_id: number;
    duration: number;
    rotation: number;
    transition_length: number;
}

/** The Facing angle an Outline rotation draws: the same number, negated. */
const facingOf = (rotation: number) => (rotation === 0 ? 0 : -rotation);

/** A Facing cue the move writes for one prop. */
interface PropFacingCue {
    marcherId: number;
    beatId: number;
    degrees: number;
    transition: number | null;
}

/**
 * The Facing cues for props' stored turns, from their Outline changes in show order by prop (see
 * the file comment). `firstCount` is the first beat with a count, for a change on beat 0.
 */
function facingCuesOf(
    rows: readonly TurnRow[],
    firstCount: number | undefined,
): PropFacingCue[] {
    const out: PropFacingCue[] = [];
    let marcher: number | null = null;
    let previous = 0;
    let first = true;
    for (const row of rows) {
        if (row.marcher_id !== marcher) {
            marcher = row.marcher_id;
            previous = 0;
            first = true;
        }
        const isFirst = first;
        first = false;
        if (row.rotation === previous) continue;
        previous = row.rotation;
        const beatId = row.duration > 0 ? row.beat_id : firstCount;
        if (beatId === undefined) continue;
        const cue: PropFacingCue = {
            marcherId: row.marcher_id,
            beatId,
            degrees: facingOf(row.rotation),
            // The first change has nothing to turn from: it is in place on its count
            transition:
                !isFirst && row.transition_length > 1
                    ? row.transition_length
                    : null,
        };
        // Changes on beat 0 and the first count share that count: the later one wins
        const last = out.at(-1);
        if (last?.marcherId === cue.marcherId && last.beatId === cue.beatId)
            out[out.length - 1] = cue;
        else out.push(cue);
    }
    return out;
}

/**
 * Throws when a row this move wrote in `table` (by rowid, `written`) names a row that doesn't
 * exist (`PRAGMA foreign_key_check`), so the move never commits one. Rows that were there before
 * are left to the file's own repair.
 */
function assertNoDanglingRows(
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
            `Moving props' turns to Facing cues wrote ${dangling.length} ${table} row(s) naming a missing row`,
        );
}

/**
 * Moves every prop's stored turns into Facing cues (see the file comment) and writes the file as
 * {@link PROP_FACING_USER_VERSION}. Nothing when no prop turns. One transaction.
 */
export function movePropTurnsToFacing(db: DatabaseSync): void {
    if (!propTurnsPending(db)) return;
    const firstCount = db
        .prepare(
            "SELECT id FROM beats WHERE duration > 0 ORDER BY position LIMIT 1",
        )
        .get() as { id: number } | undefined;
    const rows = db
        .prepare(
            `SELECT i.marcher_id, g.beat_id, b.duration, g.rotation, g.transition_length
             FROM item_geometry g
             JOIN items i ON i.id = g.item_id
             JOIN marchers m ON m.id = i.marcher_id
             JOIN beats b ON b.id = g.beat_id
             WHERE i.kind = 'prop'
               AND i.id IN (SELECT item_id FROM item_geometry WHERE rotation <> 0)
             ORDER BY i.id, b.position`,
        )
        .all() as unknown as TurnRow[];
    const insertCue = db.prepare(
        `INSERT INTO cues (type, beat_id, value, settings_json, length, transition)
         VALUES ('facing', ?, 'builtin:facing.angle', ?, NULL, ?)`,
    );
    const insertMarcher = db.prepare(
        "INSERT INTO cue_marchers (cue_id, marcher_id) VALUES (?, ?)",
    );
    db.exec("BEGIN IMMEDIATE");
    try {
        const made = { cues: new Set<number>(), links: new Set<number>() };
        for (const cue of facingCuesOf(rows, firstCount?.id)) {
            const row: { lastInsertRowid: number | bigint } = insertCue.run(
                cue.beatId,
                JSON.stringify({ degrees: cue.degrees }),
                cue.transition,
            );
            const cueId = Number(row.lastInsertRowid);
            made.cues.add(cueId);
            const link: { lastInsertRowid: number | bigint } =
                insertMarcher.run(cueId, cue.marcherId);
            made.links.add(Number(link.lastInsertRowid));
        }
        assertNoDanglingRows(db, "cues", made.cues);
        assertNoDanglingRows(db, "cue_marchers", made.links);
        if (made.cues.size > 0) emptyHistory(db);
        db.exec(
            `UPDATE item_geometry SET rotation = 0
             WHERE rotation <> 0 AND item_id IN (SELECT id FROM items WHERE kind = 'prop')`,
        );
        const version = (
            db.prepare("PRAGMA user_version").get() as { user_version: number }
        ).user_version;
        if (version < PROP_FACING_USER_VERSION)
            db.exec(`PRAGMA user_version = ${PROP_FACING_USER_VERSION}`);
        db.exec("COMMIT");
    } catch (error) {
        db.exec("ROLLBACK");
        throw error;
    }
}
