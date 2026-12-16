import { eq, inArray } from "drizzle-orm";
import { text, type TimelineText } from "@/timeline/timelineText";
import * as schema from "@om-electron/database/migrations/schema";
import { readShowTiming } from "@/timeline/showTiming";
import { pageFlags } from "@/timeline/timelinePlayhead";
import { autoMoveNumber, moveLabels } from "@/timeline/timelineViewModel";
import type { NamedMove, NamedPageBox } from "@/timeline/timelineRangeWords";
import type { DbConnection, DbTransaction } from "./types";
import { readPageGrid } from "./timelineRipple";
import {
    createTimelinesInTransaction,
    findTimelineByRange,
    timelinesWithRange,
    type DatabaseTimeline,
} from "./timelines";

/**
 * Stable move numbers (docs/timeline/ui.md UI-14, round-2 review). A move, a stored timeline off
 * the page boxes, stores its "Move N" as its name when it is made, so its number survives deletes,
 * undo, redo and reload: nothing renumbers it, and SQLite reusing a deleted id doesn't matter.
 * A new move takes one more than the highest stored "Move N". Moves from before this (unnamed,
 * labelled by `moveLabels`) get the number they show the first time a new move is made, so the
 * new one never takes a number already on screen.
 */

/** The page boxes, previous flag to flag (UI-9), as `[start, end)` spec beats. */
export const readPageBoxes = async (
    db: DbConnection | DbTransaction,
): Promise<{ start: number; end: number }[]> => {
    const { pages } = await readShowTiming(db);
    return pageFlags([...pages].sort((a, b) => a.order - b.order)).flatMap(
        (f) => (f.range ? [{ start: f.range.start, end: f.range.end }] : []),
    );
};

/**
 * The page's own timeline that timeline `timelineId` would take over by landing on exactly `range`
 * (a resize or a clip move), or `undefined`. A page box stands for the oldest timeline over it
 * (UI-25), so an older move landing there would become the page's move and turn the page's real
 * one into a clip. Until the stored page-move mark (ADR 0012, 2026-10-16) replaces that inference,
 * such a landing is refused. A box with no stored timeline is fine: the move becomes its page's
 * move (resize-move E9).
 */
export const pageMoveTakenOver = async (
    db: DbTransaction,
    timelineId: number,
    range: { start: number; end: number },
): Promise<DatabaseTimeline | undefined> => {
    if (
        !(await readPageBoxes(db)).some(
            (b) => b.start === range.start && b.end === range.end,
        )
    )
        return undefined;
    const page = (await timelinesWithRange(db, range)).find(
        (t) => t.id !== timelineId,
    );
    return page && timelineId < page.id ? page : undefined;
};

/** Each marcher's drill number ("T3"), for refusals. */
export const marcherLabels = async (
    tx: DbConnection | DbTransaction,
    marcherIds: readonly number[],
): Promise<Map<number, string>> => {
    if (marcherIds.length === 0) return new Map();
    const rows = await tx
        .select({
            id: schema.marchers.id,
            prefix: schema.marchers.drill_prefix,
            order: schema.marchers.drill_order,
        })
        .from(schema.marchers)
        .where(inArray(schema.marchers.id, [...marcherIds]))
        .all();
    return new Map(rows.map((r) => [r.id, `${r.prefix}${r.order}`]));
};

/** Says why `pageMoveTakenOver` refuses a landing. */
export const pageTakeoverRefusal = (): TimelineText =>
    text.t("timeline.refusals.pageTakeover");

/**
 * What a refusal needs to name a moment or a move in pages and counts (`beatWhere`, `moveName` in
 * `timelineRangeWords`): the named page boxes and every stored timeline.
 */
export const readMoveWords = async (
    db: DbConnection | DbTransaction,
): Promise<{ boxes: NamedPageBox[]; moves: NamedMove[] }> => {
    // A page's grid range is its box (`pageEndBeat` of the page before it to its own); home has none
    const boxes = (await readPageGrid(db)).pages.slice(1);
    const moves = await db
        .select({
            id: schema.timelines.id,
            start: schema.timelines.start_beat,
            end: schema.timelines.end_beat,
            name: schema.timelines.name,
        })
        .from(schema.timelines)
        .all();
    return { boxes, moves };
};

type PageBoxes = readonly { start: number; end: number }[];

/**
 * Whether `[start, end)` is exactly a page box: a page's timeline, not a move. `pageBoxes`, when
 * the caller has read them already, saves reading them again.
 */
export const isPageBoxRange = async (
    db: DbConnection | DbTransaction,
    { start, end }: { start: number; end: number },
    pageBoxes?: PageBoxes,
): Promise<boolean> =>
    (pageBoxes ?? (await readPageBoxes(db))).some(
        (b) => b.start === start && b.end === end,
    );

/**
 * The name for a move being made now: "Move N", one more than any stored. Unnamed moves first
 * store the label they show (`moveLabels`), so their numbers stay put. `pageBoxes`, when the
 * caller has read them already, saves reading them again.
 */
export const nextMoveNameInTransaction = async (
    tx: DbTransaction,
    pageBoxes?: PageBoxes,
): Promise<string> => {
    const rows = await tx
        .select({
            id: schema.timelines.id,
            name: schema.timelines.name,
            start: schema.timelines.start_beat,
            end: schema.timelines.end_beat,
        })
        .from(schema.timelines)
        .all();
    const labels = moveLabels(rows, pageBoxes ?? (await readPageBoxes(tx)));
    let highest = 0;
    for (const row of rows) {
        const label = row.name ?? labels.get(row.id);
        if (row.name === null && label !== undefined)
            await tx
                .update(schema.timelines)
                .set({ name: label })
                .where(eq(schema.timelines.id, row.id));
        highest = Math.max(highest, autoMoveNumber(label) ?? 0);
    }
    return `Move ${highest + 1}`;
};

/**
 * Creates the timeline over `[startBeat, endBeat)`: a move gets its number
 * (`nextMoveNameInTransaction`), a page box's timeline stays unnamed.
 *
 * With `allowSharedRanges`, a range another timeline already has is allowed (as a split by
 * marcher, UI-25), and the new one is always numbered, so it never reads as the page's own move.
 */
export const createRangeTimelineInTransaction = async (
    tx: DbTransaction,
    {
        startBeat,
        endBeat,
        allowSharedRanges = false,
    }: { startBeat: number; endBeat: number; allowSharedRanges?: boolean },
): Promise<DatabaseTimeline> => {
    // The beats and pages read once, for both
    const pageBoxes = await readPageBoxes(tx);
    const range = { start: startBeat, end: endBeat };
    const shared =
        allowSharedRanges &&
        (await findTimelineByRange(tx, range)) !== undefined;
    const name =
        !shared && (await isPageBoxRange(tx, range, pageBoxes))
            ? null
            : await nextMoveNameInTransaction(tx, pageBoxes);
    const [timeline] = await createTimelinesInTransaction({
        tx,
        newTimelines: [{ name, startBeat, endBeat }],
        allowSharedRanges,
    });
    return timeline!;
};
