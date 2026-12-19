import { z } from "zod";
import { inArray } from "drizzle-orm";
import tolgee from "@/global/singletons/Tolgee";
import { schema } from "@/global/database/db";
import type { DbConnection, DbTransaction } from "@/db-functions/types";
import { splitTimelineAtBeatInTransaction } from "@/db-functions/timelineSplitAtBeat";
import { lockedItemMarcherIdsInTransaction } from "@/db-functions/lockedItems";
import {
    mergeFits,
    mergeMovesInTransaction,
} from "@/db-functions/timelineSplitMoves";
import { readShowTiming } from "@/timeline/showTiming";
import { pageFlags } from "@/timeline/timelinePlayhead";
import {
    pageTimelineIds,
    pageTimelineOver,
} from "@/timeline/timelineViewModel";
import { idSchema } from "@/agents/agentIds";
import { isolationRefusal } from "./when";
import { refuse, succeed } from "./runCommand";
import { RefusedInWrite, writeStep } from "./writeStep";
import type { CommandRefusal, CommandResult, CommandWarning } from "./result";
import type { CommandDefinition } from "./types";

/**
 * The Expert move edits for agents (council plan 2026-12-11, Structure and checks): **Split at
 * playhead** (UI-27, `timelineSplitMoveAtPlayhead`) and **Merge into page** (UI-25,
 * `mergeMoveIntoPage`), each one undo step running the timeline's own writes
 * (`splitTimelineAtBeatInTransaction`, `mergeMovesInTransaction`).
 *
 * Agents don't see moves by id. A move is named the way a person points at its clip: a performer
 * in it and a count (`at`), the page and the count in it as `get_context` reports the playhead.
 */

export const atSchema = z
    .object({
        page: idSchema(
            "pg",
            "A page's id like pg_31 (not its number). Not the first page (Home).",
        ),
        count: z
            .number()
            .int()
            .min(1)
            .describe(
                "The count in that page, 1 to its counts, as get_context's playhead reports it.",
            ),
    })
    .strict();

export const performerSchema = idSchema(
    "m",
    "A performer in the move, like m_41: the move is the one this performer is in at `at`.",
);

/** A stored move as the commands read it */
interface Move {
    readonly id: number;
    readonly start: number;
    readonly end: number;
    readonly marcherIds: ReadonlySet<number>;
}

/** The moves, the page boxes and which moves are pages' own, read in `db` */
async function readMoves(db: DbConnection | DbTransaction) {
    const { pages } = await readShowTiming(db);
    const flags = pageFlags(pages);
    const boxes = flags.flatMap((f) => (f.range ? [f.range] : []));
    const timelines = await db
        .select({
            id: schema.timelines.id,
            start: schema.timelines.start_beat,
            end: schema.timelines.end_beat,
        })
        .from(schema.timelines)
        .all();
    const transitions = await db
        .select({
            id: schema.timeline_transitions.id,
            timeline: schema.timeline_transitions.timeline_id,
        })
        .from(schema.timeline_transitions)
        .all();
    const timelineOf = new Map(transitions.map((t) => [t.id, t.timeline]));
    const ids = transitions.map((t) => t.id);
    const rows =
        ids.length === 0
            ? []
            : await db
                  .select({
                      marcher: schema.timeline_assignments.marcher_id,
                      transition: schema.timeline_assignments.transition_id,
                  })
                  .from(schema.timeline_assignments)
                  .where(
                      inArray(schema.timeline_assignments.transition_id, ids),
                  )
                  .all();
    const members = new Map<number, Set<number>>();
    for (const row of rows) {
        const timeline = timelineOf.get(row.transition);
        if (timeline === undefined) continue;
        let set = members.get(timeline);
        if (!set) members.set(timeline, (set = new Set()));
        set.add(row.marcher);
    }
    const moves: Move[] = timelines.map((t) => ({
        ...t,
        marcherIds: members.get(t.id) ?? new Set(),
    }));
    return {
        flags,
        boxes,
        moves,
        pageMoveIds: pageTimelineIds(moves, boxes),
    };
}

type Show = Awaited<ReturnType<typeof readMoves>>;

/** `at` as a beat, or why it can't be one */
function beatOf(
    at: { page: number; count: number },
    show: Show,
): { beat: number } | { refusal: CommandRefusal } {
    const flag = show.flags.find((f) => f.page.id === at.page);
    if (!flag)
        return {
            refusal: refuse(
                "not_found",
                tolgee.t("commands.refusals.notFound", { param: "at.page" }),
                { param: "at.page", ids: [at.page] },
            ),
        };
    if (!flag.range)
        return {
            refusal: refuse(
                "invalid_params",
                tolgee.t("commands.refusals.invalidParams", {
                    param: "at.page",
                }),
                {
                    param: "at.page",
                    expected: "a page after the first one (Home has no moves)",
                },
            ),
        };
    const counts = flag.range.end - flag.range.start;
    if (at.count > counts)
        return {
            refusal: refuse(
                "invalid_params",
                tolgee.t("commands.refusals.invalidParams", {
                    param: "at.count",
                }),
                {
                    param: "at.count",
                    expected: `1 to ${counts}, the counts of that page`,
                },
            ),
        };
    return { beat: flag.range.start + at.count };
}

/** The performer exists and is a performer or prop of the show, or the refusal */
async function performerRefusal(
    db: DbConnection | DbTransaction,
    performer: number,
): Promise<CommandRefusal | undefined> {
    const row = await db
        .select({ id: schema.marchers.id })
        .from(schema.marchers)
        .where(inArray(schema.marchers.id, [performer]))
        .get();
    if (row) return undefined;
    return refuse(
        "not_found",
        tolgee.t("commands.refusals.notFound", { param: "performer" }),
        { param: "performer", ids: [performer] },
    );
}

/**
 * The move `performer` is in around `beat`: moves they are in that contain it (`inside` says how),
 * a move of its own before a page's, as the timeline's Split at playhead prefers. Or the refusal.
 */
function moveOf(
    show: Show,
    performer: number,
    inside: (move: Move) => boolean,
    { pagesToo }: { pagesToo: boolean },
): Move | { refusal: CommandRefusal } {
    const theirs = show.moves.filter(
        (m) => m.marcherIds.has(performer) && inside(m),
    );
    const own = theirs.filter((m) => !show.pageMoveIds.has(m.id));
    const candidates = own.length > 0 || !pagesToo ? own : theirs;
    if (candidates.length === 1) return candidates[0]!;
    return {
        refusal: refuse(
            "edit_refused",
            tolgee.t(
                candidates.length === 0
                    ? "commands.moves.refusedNoMove"
                    : "commands.moves.refusedSeveral",
            ),
            { param: "performer" },
        ),
    };
}

/** Checks shared by both commands, before anything is written */
async function checked(
    db: DbConnection | DbTransaction,
    performer: number,
    at: { page: number; count: number },
): Promise<{ show: Show; beat: number } | { refusal: CommandRefusal }> {
    const isolated = isolationRefusal();
    if (isolated) return { refusal: { ...isolated, param: "at" } };
    const missing = await performerRefusal(db, performer);
    if (missing) return { refusal: missing };
    const show = await readMoves(db);
    const beat = beatOf(at, show);
    if ("refusal" in beat) return beat;
    return { show, beat: beat.beat };
}

/**
 * The move `performer` is in at `at` (its own before a page's), as Merge into page finds it: for
 * go_to's isolate, which works inside isolation too
 */
export async function moveAt(
    db: DbConnection | DbTransaction,
    performer: number,
    at: { page: number; count: number },
): Promise<{ id: number } | { refusal: CommandRefusal }> {
    const missing = await performerRefusal(db, performer);
    if (missing) return { refusal: missing };
    const show = await readMoves(db);
    const beat = beatOf(at, show);
    if ("refusal" in beat) return beat;
    const move = moveOf(
        show,
        performer,
        (m) => m.start < beat.beat && beat.beat <= m.end,
        { pagesToo: true },
    );
    return "refusal" in move ? move : { id: move.id };
}

const ids = (set: ReadonlySet<number>) => [...set].sort((a, b) => a - b);

/**
 * A locked item isn't edited by accident: when the edit would change the motion of locked items
 * among `marcherIds`, the refusal naming them
 */
async function lockedRefusal(
    db: DbConnection | DbTransaction,
    marcherIds: Iterable<number>,
): Promise<CommandRefusal | undefined> {
    const locked = await lockedItemMarcherIdsInTransaction(
        db as unknown as DbTransaction,
        [...marcherIds],
    );
    if (locked.size === 0) return undefined;
    return refuse("locked", tolgee.t("commands.refusals.locked"), {
        param: "performer",
        ids: ids(locked),
    });
}

// ---------------------------------------------------------------------------------------------
// split_move

const splitParams = z
    .object({
        performer: performerSchema,
        at: atSchema.describe(
            "Where to split: the page and the count in it. The count must be strictly inside the move, not its first or last count.",
        ),
    })
    .strict();

export type SplitMoveParams = z.infer<typeof splitParams>;

/** The move to split and the beat, or the refusal */
async function splitPlan(
    db: DbConnection | DbTransaction,
    { performer, at }: SplitMoveParams,
) {
    const base = await checked(db, performer, at);
    if ("refusal" in base) return base;
    const move = moveOf(
        base.show,
        performer,
        (m) => m.start < base.beat && base.beat < m.end,
        { pagesToo: true },
    );
    if ("refusal" in move) return move;
    return { move, beat: base.beat };
}

export const splitMoveCommand: CommandDefinition<SplitMoveParams> = {
    id: "splitMove",
    params: splitParams,
    actionId: "timelineSplitMoveAtPlayhead",
    expertOnly: true,
    writes: true,
    forAgents: {
        name: "split_move",
        titleKey: "commands.splitMove.title",
        descriptionKey: "commands.splitMove.description",
        destructive: false,
        idempotent: false,
    },
    stepLabel: ({ at }) =>
        tolgee.t("commands.splitMove.step", { count: at.count }),
    stepPage: ({ at }) => at.page,
    run: async (params, ctx): Promise<CommandResult> => {
        const planned = await splitPlan(ctx.db, params);
        if ("refusal" in planned) return planned.refusal;
        const target = {
            page: params.at.page,
            count: params.at.count,
            beat: planned.beat,
        };
        if (ctx.dryRun)
            return succeed(tolgee.t("commands.splitMove.summaryDryRun"), {
                target,
                changed: { marchers: ids(planned.move.marcherIds) },
                dryRun: true,
            });
        const written = await writeStep(
            ctx,
            "splitMove",
            async (tx) => {
                // Again inside the write: a change while it waited for the lock could have moved it
                const now = await splitPlan(tx, params);
                if ("refusal" in now) throw new RefusedInWrite(now.refusal);
                const split = await splitTimelineAtBeatInTransaction({
                    tx,
                    timelineId: now.move.id,
                    beat: now.beat,
                });
                // Positions at the split stay; a locked item whose motion around it changed is refused
                const locked = await lockedRefusal(
                    tx,
                    split.motionChanged.map((m) => m.marcherId),
                );
                if (locked) throw new RefusedInWrite(locked);
                return { move: now.move, motionChanged: split.motionChanged };
            },
            { marcherParam: "performer" },
        );
        if ("refusal" in written) return written.refusal;
        const { move, motionChanged } = written.result;
        const warnings: CommandWarning[] =
            motionChanged.length === 0
                ? []
                : [
                      {
                          code: "motion_changed",
                          message: tolgee.t(
                              "commands.splitMove.warnings.motionChanged",
                              { count: motionChanged.length },
                          ),
                          ids: motionChanged.map((m) => m.marcherId),
                      },
                  ];
        return succeed(tolgee.t("commands.splitMove.summary"), {
            target,
            changed: { marchers: ids(move.marcherIds) },
            ...(warnings.length > 0 ? { warnings } : {}),
        });
    },
};

// ---------------------------------------------------------------------------------------------
// merge_move_into_page

const mergeParams = z
    .object({
        performer: performerSchema,
        at: atSchema.describe(
            "A count the move covers, in the page to merge it into: the page and the count in it. The move is one of its own, not a page's.",
        ),
    })
    .strict();

export type MergeMoveParams = z.infer<typeof mergeParams>;

/** The move, the page move it merges into and that page, or the refusal */
async function mergePlan(
    db: DbConnection | DbTransaction,
    { performer, at }: MergeMoveParams,
) {
    const base = await checked(db, performer, at);
    if ("refusal" in base) return base;
    const { show, beat } = base;
    const move = moveOf(
        show,
        performer,
        (m) => m.start < beat && beat <= m.end,
        { pagesToo: false },
    );
    if ("refusal" in move) return move;
    // Into the page `at` names, one of the pages the move overlaps, as the person's move menu
    // offers Merge into each page it overlaps (`overlappedPageTimelines`)
    const flag = show.flags.find((f) => f.page.id === at.page)!;
    const pageMove = pageTimelineOver(show.moves, show.boxes, flag.range!);
    const into =
        pageMove && pageMove.id !== move.id
            ? { page: pageMove, flag }
            : undefined;
    if (!into)
        return {
            refusal: refuse(
                "edit_refused",
                tolgee.t("commands.mergeMove.refusedNoPage"),
                { param: "at" },
            ),
        };
    const both = ids(move.marcherIds).filter((id) =>
        into.page.marcherIds.has(id),
    );
    if (both.length > 0)
        return {
            refusal: refuse(
                "edit_refused",
                tolgee.t("commands.mergeMove.refusedInBoth", {
                    count: both.length,
                }),
                { param: "performer", ids: both },
            ),
        };
    // Fitting retimes the move's members; nothing moves when the counts are the same
    if (mergeFits(move, into.page)) {
        const locked = await lockedRefusal(db, move.marcherIds);
        if (locked) return { refusal: locked };
    }
    return { move, into: into.page, pageId: into.flag.page.id };
}

export const mergeMoveCommand: CommandDefinition<MergeMoveParams> = {
    id: "mergeMoveIntoPage",
    params: mergeParams,
    actionId: "mergeMoveIntoPage",
    expertOnly: true,
    writes: true,
    forAgents: {
        name: "merge_move_into_page",
        titleKey: "commands.mergeMove.title",
        descriptionKey: "commands.mergeMove.description",
        destructive: true,
        idempotent: false,
    },
    stepLabel: () => tolgee.t("commands.mergeMove.step"),
    stepPage: ({ at }) => at.page,
    run: async (params, ctx): Promise<CommandResult> => {
        const planned = await mergePlan(ctx.db, params);
        if ("refusal" in planned) return planned.refusal;
        const fits = mergeFits(planned.move, planned.into);
        const summaryOf = (dryRun: boolean) =>
            tolgee.t(
                dryRun
                    ? "commands.mergeMove.summaryDryRun"
                    : "commands.mergeMove.summary",
                { fit: fits ? "yes" : "no" },
            );
        const target = {
            page: planned.pageId,
            start_beat: planned.into.start,
            end_beat: planned.into.end,
        };
        if (ctx.dryRun)
            return succeed(summaryOf(true), {
                target,
                changed: { marchers: ids(planned.move.marcherIds) },
                dryRun: true,
            });
        const written = await writeStep(
            ctx,
            "mergeMoveIntoPage",
            async (tx) => {
                const now = await mergePlan(tx, params);
                if ("refusal" in now) throw new RefusedInWrite(now.refusal);
                return await mergeMovesInTransaction({
                    tx,
                    sourceId: now.move.id,
                    targetId: now.into.id,
                });
            },
            { marcherParam: "performer" },
        );
        if ("refusal" in written) return written.refusal;
        return succeed(summaryOf(false), {
            target,
            changed: { marchers: written.result.marcherIds },
        });
    },
};
