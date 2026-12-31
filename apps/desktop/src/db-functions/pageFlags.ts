import { eq, inArray } from "drizzle-orm";
import { generatePageNames } from "@openmarch/core";
import { schema } from "@/global/database/db";
import { DbConnection, DbTransaction } from "./types";
import { transactionWithHistory, withTimelineWriteLock } from "./history";
import { refuse, TimelineWriteError } from "./timelineErrors";
import {
    deleteStrayEmptyTimelinesInTransaction,
    planTimelineRipple,
    readPageGrid,
    readPageTimelinesInTransaction,
    readRippleRows,
    withTimelinePageRipple,
    type GridPage,
    type PageGrid,
    type RippleRows,
} from "./timelineRipple";
import {
    createPagesInTransaction,
    FIRST_PAGE_ID,
    realDatabasePageToDatabasePage,
    updateLastPageCounts,
    type DatabasePage,
} from "./page";
import { moveTagAppearancesOffPagesInTransaction } from "./tagAppearancePageDelete";
import {
    splitMovesAtBeatInTransaction,
    type SplitMovesResult,
} from "./timelinePointMoves";
import { ensureCountsInTransaction } from "./endlessCounts";
import { flagFitsAt, pagesWithFlagAt } from "./pageFlagPlaces";

/**
 * Page flags in timeline mode (docs/timeline/ui.md UI-9 **+** and Deleting a flag; P8.13).
 *
 * A page is a cosmetic flag: it owns no motion (C-12). Page N is named by its **end** flag, where
 * marchers arrive, and its box is the range from the previous flag to its own. Pages still store
 * their **start** beat, so in rows a flag at beat `b` is the start beat of the page after it (or,
 * for the last page, its start plus `utility.last_page_counts`).
 *
 * **+** and Delete flag write only page rows, and `last_page_counts` when the last page changes.
 * They never run `withTimelinePageRipple` (P7.4): no timeline, transition or assignment is created,
 * moved or deleted, so motion is unchanged. The exception is **+** in Basic (`splitMoves`), which
 * also splits each marcher's move at the new flag, keeping motion unchanged. Both delete an empty
 * page timeline the edit leaves off its box (`deleteStrayEmptyTimelinesInTransaction`), which
 * moves nothing either. Timelines track flags only when a flag moves, so
 * moving one does run it (`movePageFlagInTransaction`). Each is one undoable edit.
 *
 * Beats here are ordinals (resolver beats), the same as timeline rows and `readPageGrid`: page 0
 * holds the zero-length beat 0 and its flag is at beat 1 (show time 0).
 */

/** What **+** at a beat does, or null where it isn't offered. */
export type PageFlagInsertion =
    /** Split `page` at `beat`: the new page takes `[page.start, beat)`; `page` keeps its flag */
    | { kind: "split"; beat: number; page: GridPage; last: boolean }
    /** Past the last flag: a new last page `[lastPage.end, beat)` */
    | { kind: "append"; beat: number; lastPage: GridPage };

/** The page grid's shape the plan needs. `readPageGrid` returns one, and so does `pageFlagGrid`. */
export interface PageFlagGrid {
    /** How many beats the show has, beat 0 included */
    beatCount: number;
    /** Pages in show order with their ordinal range `[start, end)` */
    pages: readonly GridPage[];
}

/**
 * Builds a `PageFlagGrid` from the renderer's pages (`useTimingObjects`), for deciding whether to
 * show **+**: a page's range is its first beat's index to `pageEndBeat` (the same as `readPageGrid`).
 */
export function pageFlagGrid(
    pages: readonly {
        readonly id: number;
        readonly beats: readonly { readonly index: number }[];
    }[],
    beatCount: number,
): PageFlagGrid {
    const out: GridPage[] = [];
    for (const page of pages) {
        const first = page.beats[0];
        const last = page.beats[page.beats.length - 1];
        if (!first || !last) continue;
        out.push({ id: page.id, start: first.index, end: last.index + 1 });
    }
    out.sort((a, b) => a.start - b.start);
    return { beatCount, pages: out };
}

/**
 * What **+** does at `beat` (UI-9): inside a page (strictly between its start and its flag) it
 * splits that page; past the last flag it appends a page ending there, at any count: the counts
 * never end (docs/timeline/endless-counts.md), and `addPageFlagInTransaction` stores any it needs. On
 * a flag, at or before home's flag (beat 1), or at a fractional beat, there's nothing to add
 * (null).
 */
export function planPageFlagInsertion(
    grid: PageFlagGrid,
    beat: number,
): PageFlagInsertion | null {
    if (!Number.isInteger(beat) || grid.pages.length === 0) return null;
    const pages = grid.pages;
    const lastPage = pages[pages.length - 1]!;
    if (beat > lastPage.end) return { kind: "append", beat, lastPage };
    for (let i = 0; i < pages.length; i++) {
        const page = pages[i]!;
        if (page.start < beat && beat < page.end)
            return page.id === FIRST_PAGE_ID
                ? null
                : { kind: "split", beat, page, last: i === pages.length - 1 };
    }
    return null;
}

/**
 * The names the page added by **+** would have, as a plain page and as a subset page ("3" and
 * "2A"), for the right-click menu. `pages` are the show's pages in order (home first); the new page
 * goes where `insertion` puts it (before the split page, or last). `pageNumberOffset` and
 * `firstPageLetter` are the file's first page (workspace settings), as the pages' own names use.
 */
export function newPageNames(
    pages: readonly { readonly id: number; readonly isSubset: boolean }[],
    insertion: PageFlagInsertion,
    pageNumberOffset = 0,
    firstPageLetter?: string,
): { page: string; subset: string } {
    const index =
        insertion.kind === "split"
            ? Math.max(
                  pages.findIndex((p) => p.id === insertion.page.id),
                  0,
              )
            : pages.length;
    const nameWith = (isSubset: boolean) => {
        const flags = pages.map((p) => p.isSubset);
        flags.splice(index, 0, isSubset);
        return generatePageNames(flags, pageNumberOffset, firstPageLetter)[
            index
        ]!;
    };
    return { page: nameWith(false), subset: nameWith(true) };
}

const gridOf = (grid: PageGrid): PageFlagGrid => ({
    beatCount: grid.beatIds.length,
    pages: grid.pages,
});

const lastPageCountsIn = async (tx: DbTransaction): Promise<number> => {
    const utility = await tx
        .select({ lastPageCounts: schema.utility.last_page_counts })
        .from(schema.utility)
        .get();
    if (!utility) refuse("the file has no utility record");
    return utility.lastPageCounts;
};

/** A page added by **+**: the new page row and its page timeline's range `[startBeat, endBeat)`. */
export interface AddedPageFlag {
    page: DatabasePage;
    startBeat: number;
    endBeat: number;
    /** With `splitMoves` and a split: the marchers split at the new flag, and those left alone */
    splitMoves?: SplitMovesResult;
}

/**
 * **+** (UI-9) at `beat`, inside a `transactionWithHistory`. Refuses (`E-ARGS`) outside timeline
 * mode and where `planPageFlagInsertion` offers nothing.
 *
 * - **Split:** the split page's `start_beat` moves to `beat`, and a new page row takes its old
 *   start, so the split page keeps its flag, id and data (notes, appearance) and the new page comes
 *   before it. Later pages renumber, unless `subset` (**Create subset at playhead**) makes the new page a
 *   subset, which takes a letter and leaves every later page's number. Splitting the last page also
 *   rewrites `last_page_counts` so its flag stays where it was.
 * - **Append:** a new page starts at the last flag and ends at `beat` (`last_page_counts`); a
 *   `subset` one takes the last page's number and the next letter. Past the stored counts, the
 *   counts up to `beat` are stored first (`ensureCountsInTransaction`), in the same edit.
 *
 * With `splitMoves` (Basic, README "Basic's panel"), a split first splits each marcher's move
 * across `beat` there (`splitMovesAtBeatInTransaction` on the split page's box), so no simple
 * move crosses the new flag; motion is unchanged. Without it (Expert), only page rows are written.
 *
 * Returns the new page and its range, which is the page timeline the UI selects.
 */
export async function addPageFlagInTransaction({
    tx,
    beat,
    splitMoves = false,
    subset = false,
}: {
    tx: DbTransaction;
    beat: number;
    splitMoves?: boolean;
    /** Make the new page a subset page (**Create subset at playhead**) */
    subset?: boolean;
}): Promise<AddedPageFlag> {
    let grid = await readPageGrid(tx);
    let plan = planPageFlagInsertion(gridOf(grid), beat);
    // A flag past the stored counts stores the counts up to it first (endless counts, rule 3)
    if (plan?.kind === "append" && beat > grid.beatIds.length) {
        await ensureCountsInTransaction({ tx, through: beat });
        grid = await readPageGrid(tx);
        plan = planPageFlagInsertion(gridOf(grid), beat);
    }
    if (!plan)
        refuse(
            `no page can be added at beat ${beat}: it is on a flag, at home, or between counts`,
        );

    if (plan.kind === "split") {
        const { page } = plan;
        const lastPageCounts = plan.last ? await lastPageCountsIn(tx) : 0;
        const pageTimelines = await readPageTimelinesInTransaction(tx, grid);
        // Before the page rows change, while the split page's box is still a page's
        const split = splitMoves
            ? await splitMovesAtBeatInTransaction({
                  tx,
                  beat,
                  box: { start: page.start, end: page.end },
              })
            : undefined;
        // The split page moves off its start first: `pages.start_beat` is unique
        await tx
            .update(schema.pages)
            .set({ start_beat: grid.beatIds[beat]! })
            .where(eq(schema.pages.id, page.id));
        const [created] = await createPagesInTransaction({
            tx,
            newPages: [
                {
                    start_beat: grid.beatIds[page.start]!,
                    is_subset: subset,
                },
            ],
        });
        // Keep the last flag where it was, even where the show's beats end before it
        if (plan.last)
            await updateLastPageCounts({
                tx,
                lastPageCounts: page.start + lastPageCounts - beat,
            });
        // An empty page timeline (everyone split off, #581) now crosses the new flag
        await deleteStrayEmptyTimelinesInTransaction(tx, pageTimelines);
        return {
            page: created!,
            startBeat: page.start,
            endBeat: beat,
            ...(split ? { splitMoves: split } : {}),
        };
    }

    const start = plan.lastPage.end;
    const [created] = await createPagesInTransaction({
        tx,
        newPages: [{ start_beat: grid.beatIds[start]!, is_subset: subset }],
    });
    await updateLastPageCounts({ tx, lastPageCounts: beat - start });
    return { page: created!, startBeat: start, endBeat: beat };
}

/** **+** (UI-9) at `beat` as one undoable edit. See `addPageFlagInTransaction`. */
export async function addPageFlag({
    db,
    beat,
    splitMoves = false,
    subset = false,
}: {
    db: DbConnection;
    beat: number;
    splitMoves?: boolean;
    subset?: boolean;
}): Promise<AddedPageFlag> {
    return await transactionWithHistory(
        db,
        "addPageFlag",
        async (tx) =>
            await addPageFlagInTransaction({ tx, beat, splitMoves, subset }),
    );
}

/**
 * Deletes page flags (UI-9 Deleting a flag), inside a `transactionWithHistory`. Refuses (`E-ARGS`)
 * outside timeline mode and for a page that doesn't exist. Page 0 (home) is skipped, as page mode
 * skips it.
 *
 * Deleting page N's flag removes only that flag; every other flag stays. Page N's row is deleted
 * and the page after it takes N's start, so it keeps its own flag, id and data, and its box now
 * covers N's too (the inverse of **+**). For the last page there is no page after it: its row is
 * deleted and the page before becomes the last one, ending at its own flag (`last_page_counts`).
 * N's per-page data goes with its row, except its tag appearances, which move to the page after it
 * (`moveTagAppearancesOffPagesInTransaction`). No timeline row is written, so motion is unchanged,
 * except that an empty page timeline left off its box is deleted
 * (`deleteStrayEmptyTimelinesInTransaction`).
 *
 * Returns the deleted pages.
 */
export async function deletePageFlagsInTransaction({
    tx,
    pageIds,
}: {
    tx: DbTransaction;
    pageIds: ReadonlySet<number>;
}): Promise<DatabasePage[]> {
    const ids = [...pageIds].filter((id) => id !== FIRST_PAGE_ID);
    if (ids.length === 0) return [];
    const initial = await readPageGrid(tx);
    const order = new Map(initial.pages.map((p, i) => [p.id, i]));
    for (const id of ids)
        if (!order.has(id)) refuse(`page ${id} doesn't exist`);
    const pageTimelines = await readPageTimelinesInTransaction(tx, initial);
    // Latest first, re-reading the grid each time, so each delete sees the pages it leaves
    ids.sort((a, b) => order.get(b)! - order.get(a)!);

    const deleted: DatabasePage[] = [];
    for (const id of ids) {
        const grid = await readPageGrid(tx);
        const index = grid.pages.findIndex((p) => p.id === id);
        const page = grid.pages[index]!;
        const next = grid.pages[index + 1];
        const previous = grid.pages[index - 1]!;

        const row = await tx
            .select()
            .from(schema.pages)
            .where(eq(schema.pages.id, id))
            .get();
        // Its tag appearances move to the next page first, which takes over its box
        await moveTagAppearancesOffPagesInTransaction({
            tx,
            pageIds: new Set([id]),
        });
        // The page goes before the next one takes its start: `pages.start_beat` is unique.
        await tx.delete(schema.pages).where(eq(schema.pages.id, id));

        if (next) {
            await tx
                .update(schema.pages)
                .set({ start_beat: grid.beatIds[page.start]! })
                .where(eq(schema.pages.id, next.id));
            // The last page's flag is its start plus `last_page_counts`: keep it where it was
            if (index + 1 === grid.pages.length - 1)
                await updateLastPageCounts({
                    tx,
                    lastPageCounts:
                        next.start + (await lastPageCountsIn(tx)) - page.start,
                });
        } else if (previous.id !== FIRST_PAGE_ID)
            // The page before keeps its flag (this page's start) as the show's last flag
            await updateLastPageCounts({
                tx,
                lastPageCounts: page.start - previous.start,
            });

        if (row) deleted.push(realDatabasePageToDatabasePage(row));
    }
    // An empty page timeline (everyone split off, #581) is no longer on a box
    await deleteStrayEmptyTimelinesInTransaction(tx, pageTimelines);
    return deleted;
}

/**
 * Deletes page flags (UI-9) as one undoable edit, after the flag moves sent before it. See
 * `deletePageFlagsInTransaction`.
 */
export async function deletePageFlags({
    db,
    pageIds,
}: {
    db: DbConnection;
    pageIds: ReadonlySet<number>;
}): Promise<DatabasePage[]> {
    if (![...pageIds].some((id) => id !== FIRST_PAGE_ID)) return [];
    askToWriteWaitingFlagMoves();
    return await transactionWithHistory(
        db,
        "deletePageFlags",
        async (tx) => await deletePageFlagsInTransaction({ tx, pageIds }),
    );
}

// ---------------------------------------------------------------------------
// Moving a flag
// ---------------------------------------------------------------------------

/**
 * Why a page flag can't move any further (docs/timeline/research/move-page-flag, cases 1, 4, 6, 9
 * and 10):
 *
 * - `flag`: the neighboring flag (page `pageId`'s; home's is page 0). Every page keeps a count.
 * - `open`: nothing, for the last flag past every move: the counts never end
 *   (docs/timeline/endless-counts.md), so its `max` is `Infinity`.
 * - `move`: a timeline in the way. `timelineId` is set when one timeline is to blame: one with an
 *   edge on the flag that the flag would leave behind (`reason` "leftBehind"), or one whose range
 *   the page timeline would take (C-12, "sharesRange"). Otherwise the ripple refused
 *   ("inTheWay"). `reason` is what the screen words; `message` is the refusal for logs only,
 *   in English.
 */
export type PageFlagMoveBlock =
    | { kind: "flag"; pageId: number }
    | { kind: "open" }
    | {
          kind: "move";
          timelineId?: number;
          reason: PageFlagMoveBlockReason;
          message: string;
      };

/** Why a timeline stops a page flag (`PageFlagMoveBlock`'s `move`). */
export type PageFlagMoveBlockReason = "leftBehind" | "sharesRange" | "inTheWay";

/** Where page `pageId`'s flag can go: any beat in `[min, max]`, and what stops it at each end. */
export interface PageFlagMoveLimits {
    pageId: number;
    /** The flag's beat now */
    flag: number;
    min: number;
    max: number;
    minBlock: PageFlagMoveBlock;
    maxBlock: PageFlagMoveBlock;
    /**
     * Beats between `min` and `max` the flag can't land on, though it can pass them: say, the one
     * beat where the page's timeline would have a clip's range (C-12). In beat order.
     */
    holes: { beat: number; block: PageFlagMoveBlock }[];
}

/** The page grid with page `index`'s flag at `beat`: the page and the one after it change. */
const gridWithFlagAt = (
    grid: PageGrid,
    index: number,
    beat: number,
): PageGrid => ({
    beatIds: grid.beatIds,
    pages: pagesWithFlagAt(grid.pages, index, beat),
});

/**
 * What stops the flag at `from` from moving to `to`, or null when nothing does. `after` is the grid
 * with it there. The ripple's own refusals (`planTimelineRipple`), plus two of its own:
 *
 * - every row edge on the flag must follow it. The ripple keeps an edge on its beat when following
 *   would empty the row, which would quietly leave a clip behind, off the flag (case 6);
 * - no two timelines may end up with one range (C-12, case 10).
 */
export function pageFlagMoveBlock(
    before: PageGrid,
    after: PageGrid,
    rows: RippleRows,
    from: number,
    to: number,
): PageFlagMoveBlock | null {
    let plan: ReturnType<typeof planTimelineRipple>;
    try {
        plan = planTimelineRipple(before, after, rows);
    } catch (error) {
        if (error instanceof TimelineWriteError)
            return {
                kind: "move",
                reason: "inTheWay",
                message: error.message,
            };
        throw error;
    }
    const left = (
        row: { start_beat: number; end_beat: number },
        next: readonly [number, number] | undefined,
    ) =>
        next !== undefined &&
        ((row.start_beat === from && next[0] !== to) ||
            (row.end_beat === from && next[1] !== to));
    for (const l of rows.timelines)
        if (left(l, plan.newTimeline.get(l.id)))
            return {
                kind: "move",
                timelineId: l.id,
                reason: "leftBehind",
                message: "a move on the flag would be left behind",
            };
    for (const t of rows.transitions)
        if (left(t, plan.newTransition.get(t.id)))
            return {
                kind: "move",
                timelineId: t.timeline_id,
                reason: "leftBehind",
                message: "a move on the flag would be left behind",
            };
    const timelineOf = new Map(
        rows.transitions.map((t) => [t.id, t.timeline_id]),
    );
    for (const a of rows.assignments)
        if (left(a, plan.newAssignment.get(a.id)))
            return {
                kind: "move",
                timelineId: timelineOf.get(a.transition_id),
                reason: "leftBehind",
                message: "a move on the flag would be left behind",
            };
    // C-12: one timeline per range. Only a timeline that changed can newly share a range. Moves
    // that already shared one (a move split off a page's timeline, UI-25) move together and
    // keep sharing it, which is allowed
    const rangeBefore = new Map(
        rows.timelines.map((l) => [l.id, `${l.start_beat}:${l.end_beat}`]),
    );
    for (const l of rows.timelines) {
        const r = plan.newTimeline.get(l.id);
        if (!r || (r[0] === l.start_beat && r[1] === l.end_beat)) continue;
        const other = [...plan.newTimeline].find(
            ([id, q]) =>
                id !== l.id &&
                q[0] === r[0] &&
                q[1] === r[1] &&
                rangeBefore.get(id) !== rangeBefore.get(l.id),
        );
        if (other)
            return {
                kind: "move",
                timelineId: other[0],
                reason: "sharesRange",
                message: `two moves would share beats [${r[0]}, ${r[1]})`,
            };
    }
    return null;
}

/**
 * The last flag can go anywhere past the stored counts (they are stored when it lands): only
 * moves stop it, so past the beat after the furthest edge nothing can.
 */
const furthestEdge = (grid: PageGrid, rows: RippleRows, from: number) => {
    let furthest = Math.max(grid.beatIds.length, from);
    for (const row of [
        ...rows.timelines,
        ...rows.transitions,
        ...rows.assignments,
    ])
        furthest = Math.max(furthest, row.end_beat);
    return furthest;
};

/**
 * Where page `pageId`'s flag can go (`PageFlagMoveLimits`), from the grid and timeline rows read
 * once: the beats reachable from the flag, one at a time outward, before something stops it.
 * Null for home, a page that doesn't exist, and outside timeline mode's grid rules.
 */
export function planPageFlagMoveLimits(
    grid: PageGrid,
    rows: RippleRows,
    pageId: number,
): PageFlagMoveLimits | null {
    const index = grid.pages.findIndex((p) => p.id === pageId);
    if (index <= 0) return null;
    const page = grid.pages[index]!;
    const next = grid.pages[index + 1];
    const previous = grid.pages[index - 1]!;
    const from = page.end;
    const furthest = furthestEdge(grid, rows, from);
    const walk = (step: -1 | 1) => {
        const bound =
            step < 0 ? page.start + 1 : next ? next.end - 1 : furthest + 1;
        const edge: PageFlagMoveBlock =
            step < 0
                ? { kind: "flag", pageId: previous.id }
                : next
                  ? { kind: "flag", pageId: next.id }
                  : { kind: "open" };
        // Walk every beat to the neighbor: a refused beat with an allowed one past it is a hole
        // the flag passes over; the refused beats past the last allowed one stop it
        let reached = from;
        let stop: PageFlagMoveBlock | null = null;
        const refused: { beat: number; block: PageFlagMoveBlock }[] = [];
        const holes: { beat: number; block: PageFlagMoveBlock }[] = [];
        for (
            let beat = from + step;
            step < 0 ? beat >= bound : beat <= bound;
            beat += step
        ) {
            const block = pageFlagMoveBlock(
                grid,
                gridWithFlagAt(grid, index, beat),
                rows,
                from,
                beat,
            );
            if (block) {
                refused.push({ beat, block });
                stop ??= block;
                continue;
            }
            holes.push(...refused.splice(0));
            stop = null;
            reached = beat;
        }
        // Past every move, the last flag is free
        if (step > 0 && !next && reached === bound)
            return { beat: Infinity, block: edge, holes };
        return { beat: reached, block: stop ?? edge, holes };
    };
    const down = walk(-1);
    const up = walk(1);
    return {
        pageId,
        flag: from,
        min: down.beat,
        max: up.beat,
        minBlock: down.block,
        maxBlock: up.block,
        holes: [...down.holes, ...up.holes].sort((a, b) => a.beat - b.beat),
    };
}

/**
 * Whether the flag of the page at `index` can land on `beat`: what `planPageFlagMoveLimits` says
 * of that beat (inside its `min` and `max`, and not a hole), from one plan instead of one for
 * every beat between the flag's neighbors.
 */
export function pageFlagCanLandOn(
    grid: PageGrid,
    rows: RippleRows,
    index: number,
    beat: number,
): boolean {
    if (index <= 0) return false;
    const from = grid.pages[index]!.end;
    if (beat === from) return true;
    if (!flagFitsAt(grid.pages, index, beat)) return false;
    const free = (at: number) =>
        pageFlagMoveBlock(
            grid,
            gridWithFlagAt(grid, index, at),
            rows,
            from,
            at,
        ) === null;
    if (beat < from || grid.pages[index + 1]) return free(beat);
    // The last flag can go anywhere past every move, when it can go just past them
    return free(Math.min(beat, furthestEdge(grid, rows, from) + 1));
}

/** `planPageFlagMoveLimits` read from the database (`tx`, or a connection under the write lock). */
export async function pageFlagMoveLimitsInTransaction({
    tx,
    pageId,
}: {
    tx: DbConnection | DbTransaction;
    pageId: number;
}): Promise<PageFlagMoveLimits | null> {
    return planPageFlagMoveLimits(
        await readPageGrid(tx),
        await readRippleRows(tx),
        pageId,
    );
}

/** Where page `pageId`'s flag can go now (`planPageFlagMoveLimits`), for a drag that starts. */
export async function pageFlagMoveLimits({
    db,
    pageId,
}: {
    db: DbConnection;
    pageId: number;
}): Promise<PageFlagMoveLimits | null> {
    // Under the write lock, so it reads after the edits before it and never half of one
    return await withTimelineWriteLock(() =>
        pageFlagMoveLimitsInTransaction({ tx: db, pageId }),
    );
}

/** A flag that moved: page `pageId`'s flag went from beat `from` to beat `to`. */
export interface MovedPageFlag {
    pageId: number;
    from: number;
    to: number;
}

/**
 * Moves page `pageId`'s flag to `beat` (a roll edit: docs/timeline/research/move-page-flag),
 * inside a `transactionWithHistory`. Page N gains what page N+1 loses; every other flag stays.
 * The page after it starts at `beat` instead (for the last page, `last_page_counts` changes), and
 * `last_page_counts` is rewritten when that page is the last, so the last flag stays where it was.
 * The last flag can move past the stored counts: they are stored up to it first
 * (`ensureCountsInTransaction`), in the same edit.
 *
 * Unlike **+** and Delete flag, this runs `withTimelinePageRipple`: timelines track a flag that
 * moves (ui.md U-Q5), so every row edge on the flag follows it and every other edge keeps its
 * beat. Refuses (`E-ARGS`) outside timeline mode, for home or a page that doesn't exist, and past
 * `planPageFlagMoveLimits` (a neighboring flag or a timeline in the way).
 */
export async function movePageFlagInTransaction({
    tx,
    pageId,
    beat,
}: {
    tx: DbTransaction;
    pageId: number;
    beat: number;
}): Promise<MovedPageFlag> {
    if (pageId === FIRST_PAGE_ID) refuse("home's flag can't move");
    if (!Number.isInteger(beat))
        refuse(`page flags are on whole beats, not beat ${beat}`);
    let grid = await readPageGrid(tx);
    const last = grid.pages[grid.pages.length - 1];
    // The last flag past the stored counts stores them first; nothing else moves for it
    if (last?.id === pageId && beat > grid.beatIds.length) {
        await ensureCountsInTransaction({ tx, through: beat });
        grid = await readPageGrid(tx);
    }
    const index = grid.pages.findIndex((p) => p.id === pageId);
    if (index < 0) refuse(`page ${pageId} doesn't exist`);
    const page = grid.pages[index]!;
    const from = page.end;
    if (beat === from) return { pageId, from, to: beat };
    const rows = await readRippleRows(tx);
    if (!pageFlagCanLandOn(grid, rows, index, beat)) {
        // Every beat is planned only to word the refusal
        const limits = planPageFlagMoveLimits(grid, rows, pageId)!;
        const hole = limits.holes.find((h) => h.beat === beat);
        const block =
            hole?.block ??
            (beat < limits.min ? limits.minBlock : limits.maxBlock);
        refuse(
            `page ${pageId}'s flag can't move to beat ${beat}: ${
                block.kind === "flag"
                    ? "it would pass the next flag"
                    : block.kind === "open"
                      ? "nothing is in the way"
                      : block.message
            }`,
        );
    }
    const next = grid.pages[index + 1];
    await withTimelinePageRipple(
        tx,
        async () => {
            if (next) {
                const nextIsLast = index + 1 === grid.pages.length - 1;
                const lastPageCounts = nextIsLast
                    ? await lastPageCountsIn(tx)
                    : 0;
                await tx
                    .update(schema.pages)
                    .set({ start_beat: grid.beatIds[beat]! })
                    .where(eq(schema.pages.id, next.id));
                // The last flag is its page's start plus `last_page_counts`: keep it where it was
                if (nextIsLast)
                    await updateLastPageCounts({
                        tx,
                        lastPageCounts: next.start + lastPageCounts - beat,
                    });
            } else
                await updateLastPageCounts({
                    tx,
                    lastPageCounts: beat - page.start,
                });
        },
        { grid, rows },
    );
    return { pageId, from, to: beat };
}

/** Ends a flag move that has nothing to write, so it makes no history step */
class NoFlagMove extends Error {
    constructor(readonly moved: MovedPageFlag | null) {
        super("the page flag is already there");
    }
}

/** The flag moves that haven't asked for their turn to write yet, in the order they were sent */
const waitingFlagMoves: { askToWrite: () => void }[] = [];
/** How many flag moves have asked for their turn to write and aren't over */
let flagMovesBeingWritten = 0;

/**
 * Asks for the writes of the flag moves still waiting for a turn, in the order they were sent. A
 * page delete calls it right before asking for its own: arrow key steps are saved one at a time, so
 * the delete would get in front of the last of them, and an undo pressed after it would take back a
 * step instead of the delete. It doesn't wait for them, as an undo pressed meanwhile would then get
 * in front of the delete.
 */
export const askToWriteWaitingFlagMoves = (): void => {
    for (const { askToWrite } of waitingFlagMoves.splice(0)) askToWrite();
};

/**
 * Runs a flag move as one undoable edit, after a turn in the edit queue for each of `reads`. A
 * second undo press joins the queue only once the first is over, and a command that reads before
 * it writes only once it has read. A move sent after them would otherwise be saved first, and the
 * undo would take back the move. Each turn has to last as long as a read does, for them to join
 * meanwhile. The move decides nothing by what is read there: it reads again in its own turn.
 *
 * Only one that changes nothing is over in its first turn, when no flag move sent before it is still
 * to be written. An undo pressed after it would otherwise get in front of its write, which would
 * then find the flag somewhere else and move it.
 *
 * Flag moves keep the order they were sent in, though a step takes more turns than a drop: one
 * that has had its turns first asks for the writes of the moves still waiting before it. It never
 * waits for them: an undo pressed meanwhile would get in front of it and take back an older edit.
 */
const runFlagMove = async <T extends MovedPageFlag | null>({
    db,
    after,
    nothingToMove,
    reads,
    move,
}: {
    db: DbConnection;
    /** Its turns start once this is over. Never rejects */
    after?: Promise<unknown>;
    /** Its first turn: where the flag stays, if the move changes nothing as the show is now */
    nothingToMove: (db: DbConnection) => Promise<{ stays: T } | null>;
    /** Its turns after that */
    reads: readonly ((db: DbConnection) => Promise<unknown>)[];
    move: (tx: DbTransaction) => Promise<T>;
}): Promise<T> => {
    const written = new Promise<T>((resolve, reject) => {
        const waiting = {
            askToWrite: () => {
                flagMovesBeingWritten++;
                resolve(
                    transactionWithHistory(db, "movePageFlag", async (tx) => {
                        const moved = await move(tx);
                        if (!moved || moved.from === moved.to)
                            throw new NoFlagMove(moved);
                        return moved;
                    }).finally(() => flagMovesBeingWritten--),
                );
            },
        };
        waitingFlagMoves.push(waiting);
        const takeTurns = async () => {
            if (after) await after;
            if (!waitingFlagMoves.includes(waiting)) return;
            await withTimelineWriteLock(async () => {
                const nothing = await nothingToMove(db);
                if (
                    !nothing ||
                    waitingFlagMoves[0] !== waiting ||
                    flagMovesBeingWritten > 0
                )
                    return;
                waitingFlagMoves.shift();
                resolve(nothing.stays);
            });
            for (const read of reads) {
                // A later move has asked for this one's write
                if (!waitingFlagMoves.includes(waiting)) return;
                await withTimelineWriteLock(() => read(db));
            }
        };
        takeTurns().then(
            () => {
                const upToThis = waitingFlagMoves.indexOf(waiting) + 1;
                for (const { askToWrite } of waitingFlagMoves.splice(
                    0,
                    upToThis,
                ))
                    askToWrite();
            },
            (error) => {
                const index = waitingFlagMoves.indexOf(waiting);
                // Once a later move has asked for this one's write, that decides
                if (index < 0) return;
                waitingFlagMoves.splice(index, 1);
                reject(error as Error);
            },
        );
    });
    try {
        return await written;
    } catch (error) {
        if (error instanceof NoFlagMove) return error.moved as T;
        throw error;
    }
};

/**
 * Moves a page flag (`movePageFlagInTransaction`) as one undoable edit. A flag that is already on
 * `beat` makes no history step. That is checked in the move's own turn, so a drop is judged
 * against where the edits before it left the flag.
 */
export async function movePageFlag({
    db,
    pageId,
    beat,
}: {
    db: DbConnection;
    pageId: number;
    beat: number;
}): Promise<MovedPageFlag> {
    return await runFlagMove({
        db,
        nothingToMove: async (db) => {
            const page = (await readPageGrid(db)).pages.find(
                (p) => p.id === pageId,
            );
            return page?.end === beat && pageId !== FIRST_PAGE_ID
                ? { stays: { pageId, from: beat, to: beat } }
                : null;
        },
        reads: [],
        move: async (tx) =>
            await movePageFlagInTransaction({ tx, pageId, beat }),
    });
}

/**
 * Moves a page flag one beat left or right (its arrow keys) as one undoable edit, from where the
 * edits before it left the flag and over the beats it can't land on. At its limit it does nothing.
 * Null for a flag that can't move at all.
 *
 * A run of presses gives the press before as `after`. Asking for them all at once would fill the
 * edit queue with their reads, and their writes would come up together some time later, where an
 * undo meant for the next edit would take back one of them.
 */
export async function stepPageFlag({
    db,
    pageId,
    by,
    after,
}: {
    db: DbConnection;
    pageId: number;
    by: -1 | 1;
    /** The step before it, until the views show it. Never rejects */
    after?: Promise<unknown>;
}): Promise<MovedPageFlag | null> {
    /** Where the step takes the flag from `flag`: to `flag` itself at its limit. Null if it can't move */
    const plan = async (tx: DbConnection | DbTransaction) => {
        const limits = await pageFlagMoveLimitsInTransaction({ tx, pageId });
        if (!limits) return null;
        const holes = new Set(limits.holes.map((h) => h.beat));
        let beat = limits.flag + by;
        while (holes.has(beat)) beat += by;
        if (beat < limits.min || beat > limits.max) beat = limits.flag;
        return { flag: limits.flag, beat };
    };
    return await runFlagMove<MovedPageFlag | null>({
        db,
        after,
        nothingToMove: async (db) => {
            const step = await plan(db);
            if (!step) return { stays: null };
            if (step.beat !== step.flag) return null;
            return { stays: { pageId, from: step.flag, to: step.flag } };
        },
        // One more, so a step pressed after several undo presses or a slower command stays after them
        reads: [readPageGrid],
        move: async (tx) => {
            const step = await plan(tx);
            if (!step) return null;
            return await movePageFlagInTransaction({
                tx,
                pageId,
                beat: step.beat,
            });
        },
    });
}
