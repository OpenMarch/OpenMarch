import { pageFlagsToEnd } from "@/timeline/countsPastEnd";
import { ensureCountsInTransaction } from "./endlessCounts";
import { addPageFlagInTransaction, type AddedPageFlag } from "./pageFlags";
import { readPageGrid } from "./timelineRipple";
import { updatePagesInTransaction } from "./page";
import { refuse } from "./timelineErrors";
import { transactionWithHistory, withTimelineWriteLock } from "./history";
import type { DbConnection, DbTransaction } from "./types";

/**
 * Pages after the last one (endless counts: docs/timeline/endless-counts.md): **+ N counts**,
 * "Create pages every N counts to the end" of the music, and a list of pages (CSV import).
 *
 * The counts go on past the last stored one, so these edits only add page flags; each flag stores
 * the counts up to it (`addPageFlagInTransaction` calls `ensureCountsInTransaction`), continuing
 * the last measure. Timeline rows hold plain count numbers, so no row moves: none is ever
 * refused for the drill. Each is one undoable edit.
 */

/**
 * Where the last page's flag is drawn, as an ordinal: its end in the page grid, where a last page
 * that runs past the stored counts ends at the last one (storing counts keeps it there,
 * `appendCountsInTransaction`)
 */
async function lastFlagBeat(tx: DbConnection | DbTransaction): Promise<number> {
    const grid = await readPageGrid(tx);
    return grid.pages[grid.pages.length - 1]?.end ?? 1;
}

/**
 * **+ N counts** after the last page, inside a `transactionWithHistory`: a new last page of
 * `counts` counts after the last page's flag, storing the counts it needs. Its flag is added as
 * **+** adds one (`addPageFlagInTransaction`). Returns the new page and its range, which the UI
 * selects.
 */
export async function appendPageOfCountsInTransaction({
    tx,
    counts,
}: {
    tx: DbTransaction;
    counts: number;
}): Promise<AddedPageFlag> {
    if (!Number.isInteger(counts) || counts < 1)
        refuse(`can't add a page of ${counts} counts`);
    const flag = (await lastFlagBeat(tx)) + counts;
    return await addPageFlagInTransaction({ tx, beat: flag });
}

/** **+ N counts** as one undoable edit. See `appendPageOfCountsInTransaction`. */
export async function appendPageOfCounts({
    db,
    counts,
}: {
    db: DbConnection;
    counts: number;
}): Promise<AddedPageFlag> {
    return await transactionWithHistory(
        db,
        "appendPageOfCounts",
        async (tx) => await appendPageOfCountsInTransaction({ tx, counts }),
    );
}

/**
 * **Pages every N counts to the end of the music** (EC-10), inside a `transactionWithHistory`: a
 * flag every `counts` counts after the last page's flag up to `untilBeat` (the first whole count at
 * or after the music's end), with a shorter last page for the rest (`pageFlagsToEnd`). Each flag
 * is added as **+** adds one, after the counts up to the last flag are stored in one append.
 * Returns the pages added (0 when the last flag is already there).
 */
export async function appendPagesToEndInTransaction({
    tx,
    counts,
    untilBeat,
}: {
    tx: DbTransaction;
    counts: number;
    untilBeat: number;
}): Promise<number> {
    if (!Number.isInteger(counts) || counts < 1)
        refuse(`can't add pages every ${counts} counts`);
    const flags = pageFlagsToEnd(
        await lastFlagBeat(tx),
        Math.floor(untilBeat),
        counts,
    );
    // The counts up to the last flag in one append, so each flag finds its counts stored
    const lastFlag = flags[flags.length - 1];
    if (lastFlag !== undefined)
        await ensureCountsInTransaction({ tx, through: lastFlag });
    for (const beat of flags) await addPageFlagInTransaction({ tx, beat });
    return flags.length;
}

/** **Pages every N counts to the end of the music** (EC-10) as one undoable edit */
export async function appendPagesToEnd({
    db,
    counts,
    untilBeat,
}: {
    db: DbConnection;
    counts: number;
    untilBeat: number;
}): Promise<number> {
    // Under the write lock, so it reads after the edits before it and never half of one
    const last = await withTimelineWriteLock(() => lastFlagBeat(db));
    if (pageFlagsToEnd(last, Math.floor(untilBeat), counts).length === 0)
        return 0;
    return await transactionWithHistory(
        db,
        "appendPagesToEnd",
        async (tx) =>
            await appendPagesToEndInTransaction({ tx, counts, untilBeat }),
    );
}

/** The most counts one page in a list can have: past any real page, so a slip is caught */
export const MAX_COUNTS_PER_PAGE = 256;

/** A page to add after the last one */
export interface PageToAppend {
    readonly counts: number;
    readonly subset?: boolean;
    /** HTML, as pages store them */
    readonly notes?: string | null;
}

/**
 * Adds `pages` in order after the last page, inside a `transactionWithHistory`. Each flag is added
 * as **+** adds one, after the counts up to the last flag are stored in one append. Pages already
 * there are left alone. Returns the new pages' ids, in order.
 */
export async function appendPageListInTransaction({
    tx,
    pages,
}: {
    tx: DbTransaction;
    pages: readonly PageToAppend[];
}): Promise<number[]> {
    const bad = pages.find((p) => !Number.isInteger(p.counts) || p.counts < 1);
    if (bad) refuse(`can't add a page of ${bad.counts} counts`);
    let beat = await lastFlagBeat(tx);
    const total = pages.reduce((sum, p) => sum + p.counts, 0);
    await ensureCountsInTransaction({ tx, through: beat + total });
    const added: number[] = [];
    for (const { counts, subset, notes } of pages) {
        beat += counts;
        const { page } = await addPageFlagInTransaction({ tx, beat, subset });
        if (notes)
            await updatePagesInTransaction({
                tx,
                modifiedPages: [{ id: page.id, notes }],
            });
        added.push(page.id);
    }
    return added;
}

/** A list of pages after the last one (**Import pages from CSV**, #251) as one undoable edit */
export async function appendPageList({
    db,
    pages,
}: {
    db: DbConnection;
    pages: readonly PageToAppend[];
}): Promise<number> {
    if (pages.length === 0) return 0;
    const added = await transactionWithHistory(
        db,
        "appendPageList",
        async (tx) => await appendPageListInTransaction({ tx, pages }),
    );
    return added.length;
}
