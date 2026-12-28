import { z } from "zod";
import { inArray } from "drizzle-orm";
import tolgee from "@/global/singletons/Tolgee";
import { schema } from "@/global/database/db";
import type { DbConnection, DbTransaction } from "@/db-functions/types";
import { splitTimelineAtBeatInTransaction } from "@/db-functions/timelineSplitAtBeat";
import { lockedItemMarcherIdsInTransaction } from "@/db-functions/lockedItems";
import {
    deleteTimelineAndCompareInTransaction,
    renameTimelineInTransaction,
    shiftTimelineInTransaction,
} from "@/db-functions/timelineCommands";
import { refuse as refuseWrite } from "@/db-functions/timelineErrors";
import {
    readTimelineResizeLimits,
    resizeTimelineInTransaction,
    timelineResizeRefusal,
} from "@/db-functions/timelineResize";
import {
    mergeFits,
    mergeMovesInTransaction,
    splitMarchersIntoNewMoveInTransaction,
    splitMembershipBlocker,
    refuseSplitLanes,
    splitRefusal,
} from "@/db-functions/timelineSplitMoves";
import { readShowTiming } from "@/timeline/showTiming";
import { pageFlags } from "@/timeline/timelinePlayhead";
import { rangeWhere } from "@/timeline/timelineRangeWords";
import { text } from "@/timeline/timelineText";
import {
    autoMoveNumber,
    moveLabels,
    normalizeMoveName,
    pageTimelineIds,
    pageTimelineOver,
} from "@/timeline/timelineViewModel";
import { translateTimelineText } from "@/timeline/translateTimelineText";
import { idSchema } from "@/agents/agentIds";
import { atSchema as momentSchema, playheadOfAt } from "./cueAt";
import { performerIds } from "./holds";
import {
    marcherSnapshotSchema,
    readListedPerformers,
    refuseIfListChanged,
    sameListedPerformers,
    verifyListedSnapshots,
} from "./marchers";
import { isolationRefusal } from "./when";
import { notFound, refuse, refused, succeed } from "./runCommand";
import {
    NothingChanged,
    planAndWrite,
    RefusedInWrite,
    summaryOf,
    writeStep,
} from "./writeStep";
import type { CommandRefusal, CommandResult, CommandWarning } from "./result";
import type { CommandDefinition } from "./types";

/**
 * The Expert move edits for agents (council plan 2026-12-11, Structure and checks; #357 wave 3):
 * **Split at playhead** (UI-27), **Merge** (UI-25), **Split into a new move**, a clip's drag and
 * edge drags (shift, resize), **Rename**, and **Delete** behind the person's request card
 * (`delete_moves`). Each is one undo step running the timeline's own writes, and each plan calls
 * the write's own checks (`checkMerge`, `checkShiftTimeline`, `timelineResizeRefusal`), so a dry
 * run refuses what the write would.
 *
 * A move is named by its `mv_` id (`list_moves`, `get_motion`), or the way a person points at its
 * clip: a performer in it and a count (`at`), the page and the count in it as `get_context`
 * reports the playhead.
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

const moveSchema = (description: string) => idSchema("mv", description);

/** A stored move as the commands read it */
interface Move {
    readonly id: number;
    readonly name: string | null;
    readonly start: number;
    readonly end: number;
    readonly marcherIds: ReadonlySet<number>;
}

/** The moves, the named page boxes and which moves are pages' own, read in `db` */
export async function readMoves(db: DbConnection | DbTransaction) {
    const { pages } = await readShowTiming(db);
    const flags = pageFlags(pages);
    const boxes = flags.flatMap((f) =>
        f.range ? [{ ...f.range, name: f.page.name }] : [],
    );
    const timelines = await db
        .select({
            id: schema.timelines.id,
            name: schema.timelines.name,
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
        labels: moveLabels(moves, boxes),
        /** Each transition's move */
        timelineOf,
    };
}

type Show = Awaited<ReturnType<typeof readMoves>>;

/** The page whose own move `move` is, or undefined for a move of its own */
export const pageOfMove = (show: Show, move: Move) =>
    show.pageMoveIds.has(move.id)
        ? show.flags.find(
              (f) => f.range?.start === move.start && f.range.end === move.end,
          )?.page
        : undefined;

/** How the timeline names `move`: "Page 2", or "Move 2 (Page 2, counts 1–4)" */
export function moveLabel(show: Show, move: Move): string {
    const page = pageOfMove(show, move);
    if (page)
        return translateTimelineText(
            text.t("timeline.where.page", { page: page.name }),
        );
    const name = show.labels.get(move.id) ?? move.name ?? "";
    const where = rangeWhere(move, show.boxes)?.where;
    return translateTimelineText(
        where ? text.t("timeline.where.movesAt", { names: name, where }) : name,
    );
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

/**
 * The move a call names: by its `mv_` id in `param`, or the one `performer` is in around a beat
 * (`moveOf`). `inside` says which beats count; a page's own move only when `pagesToo`.
 */
function namedMove(
    show: Show,
    { move: id, performer }: { move?: number; performer?: number },
    inside: (move: Move) => boolean,
    { pagesToo, param = "move" }: { pagesToo: boolean; param?: string },
): Move | { refusal: CommandRefusal } {
    if (performer !== undefined)
        return moveOf(show, performer, inside, { pagesToo });
    const move = show.moves.find((m) => m.id === id);
    if (!move) return notFound(param, [id!]);
    if (!pagesToo && show.pageMoveIds.has(move.id))
        return refused("edit_refused", "commands.moves.refusedPageMove", {
            param,
            ids: [move.id],
        });
    if (!inside(move))
        return refused("edit_refused", "commands.moves.refusedNotInside", {
            param: "at",
        });
    return move;
}

/** Checks shared by the commands, before anything is written: `at` is a beat when given */
async function checked(
    db: DbConnection | DbTransaction,
    {
        performer,
        at,
    }: { performer?: number; at?: { page: number; count: number } },
): Promise<{ show: Show; beat?: number } | { refusal: CommandRefusal }> {
    const isolated = isolationRefusal();
    if (isolated)
        return { refusal: { ...isolated, param: at ? "at" : "move" } };
    const missing =
        performer === undefined
            ? undefined
            : await performerRefusal(db, performer);
    if (missing) return { refusal: missing };
    const show = await readMoves(db);
    if (!at) return { show };
    const beat = beatOf(at, show);
    return "refusal" in beat ? beat : { show, beat: beat.beat };
}

/** `at` as a beat: a count on a page after the first one. Or the refusal */
function beatOf(
    at: { page: number; count: number },
    show: Show,
): { beat: number } | { refusal: CommandRefusal } {
    if (show.flags.some((f) => f.page.id === at.page && !f.range))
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
    const head = playheadOfAt(at, show.flags);
    return "refusal" in head ? head : { beat: head.playhead };
}

/**
 * The move `performer` is in at `at` (its own before a page's), as Merge into page finds it: for
 * go_to's isolate, which works inside isolation too
 */
export async function moveAt(
    db: DbConnection | DbTransaction,
    performer: number,
    at: { page: number; count: number },
): Promise<
    { id: number; start: number; end: number } | { refusal: CommandRefusal }
> {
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
    return "refusal" in move
        ? move
        : { id: move.id, start: move.start, end: move.end };
}

const ids = (set: ReadonlySet<number>) => [...set].sort((a, b) => a - b);

/**
 * A locked item isn't edited by accident: when the edit would change the motion of locked items
 * among `marcherIds`, the refusal naming them
 */
async function lockedRefusal(
    db: DbConnection | DbTransaction,
    marcherIds: Iterable<number>,
    param = "performer",
): Promise<CommandRefusal | undefined> {
    const locked = await lockedItemMarcherIdsInTransaction(
        db as unknown as DbTransaction,
        [...marcherIds],
    );
    if (locked.size === 0) return undefined;
    return refuse("locked", tolgee.t("commands.refusals.locked"), {
        param,
        ids: ids(locked),
        idsKind: "m",
    });
}

// ---------------------------------------------------------------------------------------------
// split_move

const splitParams = z
    .object({
        performer: performerSchema.optional(),
        move: moveSchema(
            "Or the move's id, like mv_5 (list_moves, get_motion). Give `move` or `performer`.",
        ).optional(),
        at: atSchema.describe(
            "Where to split: the page and the count in it. The count must be strictly inside the move, not its first or last count.",
        ),
    })
    .strict()
    .refine((p) => (p.performer === undefined) !== (p.move === undefined), {
        message: "give performer or move",
        path: ["performer"],
    });

export type SplitMoveParams = z.infer<typeof splitParams>;

/** The move to split and the beat, or the refusal */
async function splitPlan(
    db: DbConnection | DbTransaction,
    params: SplitMoveParams,
) {
    const base = await checked(db, params);
    if ("refusal" in base) return base;
    const beat = base.beat!;
    const move = namedMove(
        base.show,
        params,
        (m) => m.start < beat && beat < m.end,
        { pagesToo: true },
    );
    if ("refusal" in move) return move;
    return { move, beat };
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
        const member = params.move === undefined ? "performer" : "move";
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
                    member,
                );
                if (locked) throw new RefusedInWrite(locked);
                return { move: now.move, ...split };
            },
            { marcherParam: member },
        );
        if ("refusal" in written) return written.refusal;
        const { move, motionChanged, before } = written.result;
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
            changed: {
                moves: [before.id, move.id],
                marchers: ids(move.marcherIds),
            },
            ...(warnings.length > 0 ? { warnings } : {}),
        });
    },
};

// ---------------------------------------------------------------------------------------------
// merge_move_into_page

const mergeParams = z
    .object({
        performer: performerSchema.optional(),
        at: atSchema
            .describe(
                "A count the move covers, in the page to merge it into: the page and the count in it. The move is one of its own, not a page's.",
            )
            .optional(),
        move: moveSchema(
            "Or the move to merge away by id, like mv_5 (list_moves), with `into`. Not a page's own move.",
        ).optional(),
        into: moveSchema(
            "The move it joins, like mv_2: another move, or a page's own move (list_moves says which). Its counts and name stay.",
        ).optional(),
    })
    .strict()
    .refine(
        (p) =>
            p.move === undefined
                ? p.performer !== undefined &&
                  p.at !== undefined &&
                  p.into === undefined
                : p.into !== undefined &&
                  p.performer === undefined &&
                  p.at === undefined,
        {
            message: "give performer with at, or move with into",
            path: ["move"],
        },
    );

export type MergeMoveParams = z.infer<typeof mergeParams>;

/** The move, the move it merges into and the page `at` names, or the refusal */
async function mergePlan(
    db: DbConnection | DbTransaction,
    params: MergeMoveParams,
) {
    const base = await checked(db, params);
    if ("refusal" in base) return base;
    const { show, beat } = base;
    const move = namedMove(
        show,
        params,
        (m) => beat === undefined || (m.start < beat && beat <= m.end),
        { pagesToo: false },
    );
    if ("refusal" in move) return move;
    // Into the move `into` names, or the page `at` names, one of the pages the move overlaps, as
    // the person's move menu offers Merge into each page it overlaps (`overlappedPageTimelines`)
    const into =
        params.into === undefined
            ? pageTimelineOver(
                  show.moves,
                  show.boxes,
                  show.flags.find((f) => f.page.id === params.at!.page)!.range!,
              )
            : show.moves.find((m) => m.id === params.into);
    if (params.into !== undefined && !into)
        return notFound("into", [params.into]);
    if (!into || into.id === move.id)
        return refused("edit_refused", "commands.mergeMove.refusedNoPage", {
            param: params.into === undefined ? "at" : "into",
        });
    const member = params.move === undefined ? "performer" : "move";
    const both = ids(move.marcherIds).filter((id) => into.marcherIds.has(id));
    if (both.length > 0)
        return refused(
            "edit_refused",
            "commands.mergeMove.refusedInBoth",
            { param: member, ids: both, idsKind: "m" },
            { count: both.length },
        );
    // Fitting retimes the move's members; nothing moves when the counts are the same
    if (mergeFits(move, into)) {
        const locked = await lockedRefusal(db, move.marcherIds, member);
        if (locked) return { refusal: locked };
    }
    // The merge's own refusals (a drawn path, a fit that can't be made), as the write makes them
    await mergeMovesInTransaction({
        tx: db as unknown as DbTransaction,
        sourceId: move.id,
        targetId: into.id,
        checkOnly: true,
    });
    const intoPage = show.pageMoveIds.has(into.id);
    return { move, into, intoPage, pageId: params.at?.page };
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
    stepPage: ({ at }) => at?.page ?? null,
    run: async (params, ctx): Promise<CommandResult> => {
        // The plan runs the merge's own checks, which throw as the write would
        const out = await planAndWrite(
            ctx,
            "mergeMoveIntoPage",
            (db) => mergePlan(db, params),
            (tx, { move, into }) =>
                mergeMovesInTransaction({
                    tx,
                    sourceId: move.id,
                    targetId: into.id,
                }),
            {
                marcherParam: params.move === undefined ? "performer" : "move",
                param: params.move === undefined ? "at" : "into",
            },
        );
        if ("refusal" in out) return out.refusal;
        const { move, into, intoPage, pageId } = out.planned;
        const fit = mergeFits(move, into) ? "yes" : "no";
        const summary = ctx.dryRun
            ? intoPage
                ? tolgee.t("commands.mergeMove.summaryDryRun", { fit })
                : tolgee.t("commands.mergeMove.summaryMoveDryRun", { fit })
            : intoPage
              ? tolgee.t("commands.mergeMove.summary", { fit })
              : tolgee.t("commands.mergeMove.summaryMove", { fit });
        return succeed(summary, {
            target: {
                // Only when `at` named it: a result has no undefined values
                ...(pageId === undefined ? {} : { page: pageId }),
                start_beat: into.start,
                end_beat: into.end,
            },
            changed: {
                moves: [into.id],
                removed_moves: [move.id],
                marchers: out.written?.marcherIds ?? ids(move.marcherIds),
            },
            dryRun: ctx.dryRun || undefined,
        });
    },
};

// ---------------------------------------------------------------------------------------------
// split_marchers_out

const splitOutParams = z
    .object({
        move: moveSchema(
            "The move to take them out of, like mv_5 (list_moves, get_motion): a page's own move or another.",
        ),
        performers: z
            .array(idSchema("m"))
            .min(1)
            .max(1000)
            .refine((list) => new Set(list).size === list.length, {
                message: "each performer once",
            })
            .describe(
                "Who leaves it for a new move over the same counts, by id like m_41.",
            ),
    })
    .strict();

export type SplitMarchersOutParams = z.infer<typeof splitOutParams>;

/** The move and who leaves it, or why they can't, as the person's Split into a new move checks */
async function splitOutPlan(
    db: DbConnection | DbTransaction,
    { move: id, performers }: SplitMarchersOutParams,
) {
    const base = await checked(db, {});
    if ("refusal" in base) return base;
    const known = await performerIds(db as DbConnection, performers);
    if ("refusal" in known) return known;
    const move = namedMove(base.show, { move: id }, () => true, {
        pagesToo: true,
    });
    if ("refusal" in move) return move;
    const blocker = splitMembershipBlocker(
        move.marcherIds,
        performers,
        tolgee.t("timeline.where.thisMove"),
        { pageMove: base.show.pageMoveIds.has(move.id) },
    );
    if (blocker)
        return {
            refusal: refuse("edit_refused", translateTimelineText(blocker), {
                param: "performers",
            }),
        };
    const chosen = performers.filter((m) => move.marcherIds.has(m));
    const shared = await splitRefusal(db as DbTransaction, move.id, chosen);
    if (shared)
        return refused(
            "edit_refused",
            shared.reason === "shape"
                ? "commands.splitMarchersOut.refusedShape"
                : "commands.splitMarchersOut.refusedFollow",
            { param: "performers", ids: shared.leaving },
        );
    // The split's own drawn-path refusals, as the write makes them
    await refuseSplitLanes(db as DbTransaction, move.id, chosen);
    return { move, chosen: ids(new Set(chosen)) };
}

/** Who was named but isn't in the move, left alone */
const notInMove = (performers: number[]): CommandWarning[] | undefined =>
    performers.length === 0
        ? undefined
        : [
              {
                  code: "not_in_move",
                  message: tolgee.t(
                      "commands.splitMarchersOut.warnings.notInMove",
                      { count: performers.length },
                  ),
                  ids: performers,
              },
          ];

export const splitMarchersOutCommand: CommandDefinition<SplitMarchersOutParams> =
    {
        id: "splitMarchersOut",
        params: splitOutParams,
        actionId: "splitSelectedIntoNewMove",
        expertOnly: true,
        writes: true,
        forAgents: {
            name: "split_marchers_out",
            titleKey: "commands.splitMarchersOut.title",
            descriptionKey: "commands.splitMarchersOut.description",
            destructive: false,
            idempotent: false,
        },
        stepLabel: ({ performers }) =>
            tolgee.t("commands.splitMarchersOut.step", {
                count: performers.length,
            }),
        run: async (params, ctx): Promise<CommandResult> => {
            const out = await planAndWrite(
                ctx,
                "splitMarchersOut",
                (db) => splitOutPlan(db, params),
                (tx, { move, chosen }) =>
                    splitMarchersIntoNewMoveInTransaction({
                        tx,
                        timelineId: move.id,
                        marcherIds: chosen,
                    }),
                { marcherParam: "performers" },
            );
            if ("refusal" in out) return out.refusal;
            const { move, chosen } = out.planned;
            const left = params.performers.filter((m) => !chosen.includes(m));
            return succeed(
                summaryOf(
                    ctx,
                    true,
                    [
                        "commands.splitMarchersOut.summary",
                        "commands.splitMarchersOut.summaryDryRun",
                    ],
                    { count: chosen.length },
                ),
                {
                    target: { start_beat: move.start, end_beat: move.end },
                    changed: {
                        moves: out.written
                            ? [
                                  out.written.timeline.id,
                                  out.written.fromTimelineId,
                              ]
                            : [move.id],
                        marchers: chosen,
                    },
                    warnings: notInMove(ids(new Set(left))),
                    dryRun: ctx.dryRun || undefined,
                },
            );
        },
    };

// ---------------------------------------------------------------------------------------------
// retime_move

const retimeParams = z
    .object({
        move: moveSchema(
            "The move to retime, like mv_5 (list_moves): a move of its own. A page's own move follows its flags: use move_page_flag.",
        ),
        by_counts: z
            .number()
            .int()
            .min(-10000)
            .max(10000)
            .optional()
            .describe(
                "Drag the whole move this many counts: positive later, negative earlier. Or give `start` and/or `end`.",
            ),
        start: momentSchema
            .optional()
            .describe(
                "Where its start goes: a page and the count it starts after, or a beat (list_moves' start_beat). Left out, the start stays.",
            ),
        end: momentSchema
            .optional()
            .describe(
                "Where its end goes: a page and its new last count, or a beat (list_moves' end_beat). Left out, the end stays.",
            ),
    })
    .strict()
    .refine(
        (p) =>
            (p.by_counts === undefined) !==
            (p.start === undefined && p.end === undefined),
        { message: "give by_counts, or start and/or end", path: ["by_counts"] },
    );

export type RetimeMoveParams = z.infer<typeof retimeParams>;

/** The move and its new counts, or why not, from the drag's own limits */
async function retimePlan(
    db: DbConnection | DbTransaction,
    params: RetimeMoveParams,
) {
    const base = await checked(db, {});
    if ("refusal" in base) return base;
    const { show } = base;
    const move = namedMove(show, params, () => true, { pagesToo: false });
    if ("refusal" in move) return move;
    const locked = await lockedRefusal(db, move.marcherIds, "move");
    if (locked) return { refusal: locked };
    if (params.by_counts !== undefined) {
        const delta = params.by_counts;
        // A clip's drag: refused before the show, over a page's move or onto another move
        await shiftTimelineInTransaction({
            tx: db as DbTransaction,
            timelineId: move.id,
            delta,
            checkOnly: true,
        });
        return { move, start: move.start + delta, end: move.end + delta };
    }
    const edge = (at: RetimeMoveParams["start"], param: string, now: number) =>
        at === undefined
            ? { playhead: now }
            : playheadOfAt(at, show.flags, param);
    const start = edge(params.start, "start", move.start);
    if ("refusal" in start) return start;
    const end = edge(params.end, "end", move.end);
    if ("refusal" in end) return end;
    const range = { move, start: start.playhead, end: end.playhead };
    if (range.start === move.start && range.end === move.end) return range;
    // Edge drags: other moves, partway members and the shortest move stop them
    const limits = await readTimelineResizeLimits(db, move.id);
    const why = limits && timelineResizeRefusal(limits, range.start, range.end);
    if (why) refuseWrite(why);
    return range;
}

export const retimeMoveCommand: CommandDefinition<RetimeMoveParams> = {
    id: "retimeMove",
    params: retimeParams,
    expertOnly: true,
    writes: true,
    forAgents: {
        name: "retime_move",
        titleKey: "commands.retimeMove.title",
        descriptionKey: "commands.retimeMove.description",
        destructive: false,
        idempotent: false,
    },
    stepLabel: () => tolgee.t("commands.retimeMove.step"),
    run: async (params, ctx): Promise<CommandResult> => {
        const out = await planAndWrite(
            ctx,
            "retimeMove",
            (db) => retimePlan(db, params),
            async (tx, { move, start, end }) => {
                if (start === move.start && end === move.end)
                    throw new NothingChanged(false);
                if (params.by_counts !== undefined)
                    await shiftTimelineInTransaction({
                        tx,
                        timelineId: move.id,
                        delta: params.by_counts,
                    });
                else
                    await resizeTimelineInTransaction({
                        tx,
                        timelineId: move.id,
                        start,
                        end,
                    });
                return true;
            },
            {
                marcherParam: "move",
                // The timeline's own reason says which limit; this says which value to change
                param:
                    params.by_counts !== undefined
                        ? "by_counts"
                        : params.start !== undefined
                          ? "start"
                          : "end",
            },
        );
        if ("refusal" in out) return out.refusal;
        const { move, start, end } = out.planned;
        const changed =
            out.written ?? (start !== move.start || end !== move.end);
        return succeed(
            summaryOf(ctx, changed, [
                "commands.retimeMove.summary",
                "commands.retimeMove.summaryDryRun",
            ]),
            {
                target: { start_beat: start, end_beat: end },
                changed: changed
                    ? { moves: [move.id], marchers: ids(move.marcherIds) }
                    : { moves: [] },
                dryRun: ctx.dryRun || undefined,
            },
        );
    },
};

// ---------------------------------------------------------------------------------------------
// rename_move

const renameParams = z
    .object({
        move: moveSchema(
            "The move to rename, like mv_5 (list_moves): a move of its own. A page's own move is called by its page.",
        ),
        name: z
            .string()
            .max(100)
            .nullable()
            .describe(
                'Its new name. "" or null gives it back a numbered name ("Move 4").',
            ),
    })
    .strict();

export type RenameMoveParams = z.infer<typeof renameParams>;

async function renamePlan(
    db: DbConnection | DbTransaction,
    params: RenameMoveParams,
) {
    const show = await readMoves(db);
    const move = namedMove(show, params, () => true, { pagesToo: false });
    if ("refusal" in move) return move;
    const next = normalizeMoveName(params.name);
    // As `renameTimelineInTransaction` decides: clearing a numbered name keeps it
    const same =
        move.name === next ||
        (next === null && autoMoveNumber(move.name) !== null);
    return { move, same };
}

export const renameMoveCommand: CommandDefinition<RenameMoveParams> = {
    id: "renameMove",
    params: renameParams,
    expertOnly: true,
    writes: true,
    forAgents: {
        name: "rename_move",
        titleKey: "commands.renameMove.title",
        descriptionKey: "commands.renameMove.description",
        destructive: false,
        idempotent: true,
    },
    stepLabel: () => tolgee.t("commands.renameMove.step"),
    run: async (params, ctx): Promise<CommandResult> => {
        const out = await planAndWrite(
            ctx,
            "renameMove",
            (db) => renamePlan(db, params),
            async (tx, { move }) => {
                const renamed = await renameTimelineInTransaction({
                    tx,
                    timelineId: move.id,
                    name: params.name,
                });
                if (!renamed) throw new NothingChanged(false);
                return true;
            },
        );
        if ("refusal" in out) return out.refusal;
        const changed = out.written ?? !out.planned.same;
        return succeed(
            summaryOf(ctx, changed, [
                "commands.renameMove.summary",
                "commands.renameMove.summaryDryRun",
            ]),
            {
                changed: { moves: changed ? [out.planned.move.id] : [] },
                dryRun: ctx.dryRun || undefined,
            },
        );
    },
};

// ---------------------------------------------------------------------------------------------
// deleteMoves (internal: `delete_moves` runs it once the person approves its card)

export const moveSnapshotSchema = z
    .object({
        id: z.number().int().positive(),
        /** How the card names it: its name and where it is (`moveLabel`) */
        label: z.string(),
        performers: z.array(marcherSnapshotSchema),
    })
    .strict();

export type MoveSnapshot = z.infer<typeof moveSnapshotSchema>;

/** `moves` (moves of their own) as the card lists them: name, counts and every performer */
async function snapshotsOf(
    db: DbConnection | DbTransaction,
    show: Show,
    moves: readonly Move[],
): Promise<MoveSnapshot[]> {
    const listed = await readListedPerformers(
        db,
        moves.flatMap((m) => [...m.marcherIds]),
    );
    return moves.map((m) => ({
        id: m.id,
        label: moveLabel(show, m),
        performers: listed.filter((p) => m.marcherIds.has(p.id)),
    }));
}

/** The card's list for deleting `moveIds`, or why they can't go (a page's move, a locked prop) */
export async function moveDeletePlan(
    db: DbConnection | DbTransaction,
    moveIds: readonly number[],
): Promise<{ snapshots: MoveSnapshot[] } | { refusal: CommandRefusal }> {
    const base = await checked(db, {});
    if ("refusal" in base)
        return { refusal: { ...base.refusal, param: "moves" } };
    const moves: Move[] = [];
    for (const id of moveIds) {
        const move = namedMove(base.show, { move: id }, () => true, {
            pagesToo: false,
            param: "moves",
        });
        if ("refusal" in move) return move;
        moves.push(move);
    }
    const locked = await lockedRefusal(
        db,
        moves.flatMap((m) => [...m.marcherIds]),
        "moves",
    );
    if (locked) return { refusal: locked };
    return { snapshots: await snapshotsOf(db, base.show, moves) };
}

/** Whether the moves the card listed are still those moves: name, counts and performers */
export async function verifyListedMoves(
    db: DbConnection | DbTransaction,
    expected: readonly MoveSnapshot[],
) {
    const show = await readMoves(db);
    const moves = show.moves.filter(
        (m) =>
            !show.pageMoveIds.has(m.id) && expected.some((e) => e.id === m.id),
    );
    return verifyListedSnapshots(
        await snapshotsOf(db, show, moves),
        expected,
        (now, listed) =>
            now.label === listed.label &&
            sameListedPerformers(now.performers, listed.performers),
    );
}

/** What `delete_moves` takes, its card and the command alike */
export const deleteMovesInput = z
    .object({
        moves: z
            .array(moveSchema("A move of its own, not a page's."))
            .min(1)
            .max(100)
            .refine((list) => new Set(list).size === list.length, {
                message: "each move once",
            })
            .describe(
                "The moves to delete, by id like mv_5 (list_moves gives them): moves of their own, not a page's.",
            ),
    })
    .strict();

const deleteMovesParams = deleteMovesInput
    .extend({ expected: z.array(moveSnapshotSchema) })
    .strict()
    // The card lists `expected`; deleting a move it didn't list would skip the person's check
    .refine(
        ({ moves, expected }) =>
            expected.length === moves.length &&
            expected.every((s) => moves.includes(s.id)),
        { message: "moves must be exactly the listed ids", path: ["moves"] },
    );

export type DeleteMovesParams = z.infer<typeof deleteMovesParams>;

/**
 * Deletes moves of their own, one undo step. Not `forAgents`: an agent reaches it only through
 * `delete_moves`' request card, and it deletes only what the card listed, checked again inside
 * the write (and in a dry run, which the card runs when the person approves).
 */
export const deleteMovesCommand: CommandDefinition<DeleteMovesParams> = {
    id: "deleteMoves",
    params: deleteMovesParams,
    expertOnly: true,
    writes: true,
    stepLabel: ({ moves }) =>
        tolgee.t("commands.deleteMoves.step", { count: moves.length }),
    run: async ({ moves, expected }, ctx): Promise<CommandResult> => {
        const out = await planAndWrite(
            ctx,
            "deleteMoves",
            async (db) => {
                const now = await moveDeletePlan(db, moves);
                if (!("refusal" in now))
                    refuseIfListChanged(
                        await verifyListedMoves(db, expected),
                        "agents.tools.deleteMoves.listChanged",
                        "moves",
                    );
                return now;
            },
            async (tx) => {
                const pages = new Set<number>();
                for (const timelineId of moves) {
                    const { changedPages } =
                        await deleteTimelineAndCompareInTransaction({
                            tx,
                            timelineId,
                        });
                    for (const page of changedPages) pages.add(page.id);
                }
                return [...pages];
            },
            { marcherParam: "moves" },
        );
        if ("refusal" in out) return out.refusal;
        const pages = out.written ?? [];
        return succeed(
            summaryOf(
                ctx,
                true,
                [
                    "commands.deleteMoves.summary",
                    "commands.deleteMoves.summaryDryRun",
                ],
                { count: moves.length, pages: pages.length },
            ),
            {
                changed: {
                    removed_moves: [...moves],
                    marchers: ids(
                        new Set(
                            expected.flatMap((m) =>
                                m.performers.map((p) => p.id),
                            ),
                        ),
                    ),
                    ...(out.written ? { pages } : {}),
                },
                dryRun: ctx.dryRun || undefined,
            },
        );
    },
};
