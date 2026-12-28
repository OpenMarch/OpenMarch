import { z } from "zod";
import tolgee from "@/global/singletons/Tolgee";
import { idSchema } from "@/agents/agentIds";
import { showRevision } from "@/agents/showRevision";
import { readBasicRows } from "@/db-functions/basicRows";
import { setStepLabel, transactionWithHistory } from "@/db-functions/history";
import { lockedItemMarcherIdsInTransaction } from "@/db-functions/lockedItems";
import { getMarcherRowsIncludingItems } from "@/db-functions/marcher";
import { readHeldMarks } from "@/db-functions/timelineHeldMarks";
import {
    isInsideHeldMark,
    type HeldMark,
} from "@/db-functions/timelineHeldArrival";
import { NothingToDo } from "@/db-functions/timelineErrors";
import {
    holdFromPreviousPageInTransaction,
    type HoldFromPreviousSkipReason,
} from "@/db-functions/timelineHoldFromPrevious";
import {
    holdOverWindowInTransaction,
    type HoldOverWindowSkipReason,
} from "@/db-functions/timelineHoldOverWindow";
import {
    holdEdgeBlockedIds,
    setHoldEdgeInTransaction,
    splitHoldAtInTransaction,
} from "@/db-functions/timelineHoldExtent";
import { setHoldStyleInTransaction } from "@/db-functions/timelineHoldStyle";
import {
    setAsShownOnPageInTransaction,
    type SetAsShownSkip,
} from "@/db-functions/timelineSetAsShown";
import { unsetMarchersAtInTransaction } from "@/db-functions/timelineUnset";
import type { DbConnection, DbTransaction } from "@/db-functions/types";
import { isBasicMode } from "@/stores/EditorModeStore";
import { lockedMarchersByPage } from "@/timeline/basicSimple";
import { TimelineNotReadyError } from "@/timeline/timelineCoordinateWrites";
import { holdEntryIds } from "@/timeline/holdMenuState";
import type { HoldStyle } from "@/timeline/holdStyle";
import { holdTerms } from "@/timeline/holdTerms";
import { readShowTiming } from "@/timeline/showTiming";
import { pageKeepStates } from "@/timeline/timelineKeepLater";
import { pageFlags } from "@/timeline/timelinePlayhead";
import {
    resolverSpans,
    timelineResolverSettled,
    useTimelineResolverStore,
} from "@/timeline/timelineStore";
import { planUnset } from "@/timeline/timelineUnset";
import { keepPagesOf } from "@/timeline/useKeepLaterPages";
import { atSchema, momentOfIndex, playheadOfAt, type CueAt } from "./cueAt";
import { refuse, succeed } from "./runCommand";
import { timelineRefusal } from "./timelineRefusals";
import {
    resolveSpan,
    spanFormOf,
    spanTarget,
    spanWhen,
    type ResolvedSpan,
    type SpanPage,
    type SpanWhen,
} from "./whenSpan";
import { isolationRefusal } from "./when";
import type { CommandRefusal, CommandResult, CommandWarning } from "./result";
import type { CommandContext, CommandDefinition } from "./types";

/**
 * Holds for agents (fork #1600 phase 2, "Positions and holds"): the person's **Hold from last
 * keyframe** (#472), **Hold from start flag to playhead** (#476), **Hold style** (#775), **Define as
 * shown** (#466) and **Unset here** / **Unset here, later pages move back too** (#304, #305), as
 * four tools: `set_hold`, `set_hold_style`, `define_as_shown` and `unset_keyframes`.
 *
 * Each runs the same timeline writes the person's actions run (the `…InTransaction` functions
 * their own one-step writes wrap), as one undo step, and chooses the same marchers: Unset reads
 * who has a keyframe at the count, less Basic's locks, through `planUnset`, which the person's
 * Unset runs too; a dry run names who would change through `holdEntryIds`, which the page box
 * menu reads. What the person would have been told in a toast (who was left alone, and why) comes
 * back as warnings naming the marchers by id. An agent's write checks the show's revision inside
 * the write, as every agent edit does (`positionEdit.ts`).
 */

// ---------------------------------------------------------------------------------------------
// Shared

const performers = z
    .union([
        z.literal("all"),
        z
            .array(idSchema("m"))
            .min(1)
            .max(1000)
            .refine((ids) => new Set(ids).size === ids.length, {
                message: "each marcher once",
            }),
    ])
    .describe(
        'The marchers and props, by id like m_41, or "all" for every unlocked marcher (locked marchers, props and equipment are left alone).',
    );

type Performers = z.infer<typeof performers>;

const ascending = (ids: Iterable<number>) =>
    [...new Set(ids)].sort((a, b) => a - b);

/** Hold styles by the names agents give and read them */
export const AGENT_HOLD_STYLES = {
    stand: "stand",
    mark_time: "markTime",
    high_mark_time: "highMarkTime",
    show_setting: null,
} as const satisfies Record<string, HoldStyle | null>;

type StyleName = keyof typeof AGENT_HOLD_STYLES;

const styleSchema = z
    .enum(Object.keys(AGENT_HOLD_STYLES) as [StyleName, ...StyleName[]])
    .describe(
        'What their feet do while held: "stand", "mark_time", "high_mark_time", or "show_setting" for the show\'s own setting (Show settings, "On a hold").',
    );

/**
 * The marchers `who` names, or the refusal for ids that aren't in the show (`not_found`) or are
 * locked (`locked`), as every agent position edit refuses them (`positionEdit.ts`). "all" is every
 * unlocked performer.
 */
export async function performerIds(
    db: DbConnection,
    who: Performers,
): Promise<number[] | { refusal: CommandRefusal }> {
    const rows = await getMarcherRowsIncludingItems({ db });
    if (who === "all")
        return rows
            .filter((row) => row.type !== "item" && !row.locked)
            .map((row) => row.id)
            .sort((a, b) => a - b);
    const known = new Set(rows.map((row) => row.id));
    const unknown = who.filter((id) => !known.has(id));
    if (unknown.length > 0)
        return {
            refusal: refuse(
                "not_found",
                tolgee.t("commands.refusals.notFound", {
                    param: "performers",
                }),
                { param: "performers", ids: unknown },
            ),
        };
    // A locked item isn't edited by accident: naming one is refused rather than half done
    const locked = await lockedItemMarcherIdsInTransaction(
        db as unknown as DbTransaction,
        who,
    );
    if (locked.size > 0)
        return {
            refusal: refuse("locked", tolgee.t("commands.refusals.locked"), {
                param: "performers",
                ids: ascending(locked),
            }),
        };
    return [...who];
}

/** The write found the show changed since the call arrived */
class ChangedSinceRead extends Error {
    constructor() {
        super("The show changed between reading and writing");
        this.name = "ChangedSinceRead";
    }
}

/**
 * Runs `write` as the command's one undo step. An agent's write first checks that the show hasn't
 * changed since the call arrived; a write that changes nothing (`changedAny` false) rolls back and
 * adds no step, and its result still comes back.
 */
async function writeOnce<R>(
    ctx: CommandContext,
    name: string,
    write: (tx: DbTransaction) => Promise<{ result: R; changedAny: boolean }>,
): Promise<{ result: R; committed: boolean } | { refusal: CommandRefusal }> {
    // From when the call arrived (`runCommand`), before anything was read
    const revision = ctx.revisionAtStart ?? showRevision();
    try {
        const result = await transactionWithHistory(
            ctx.db,
            name,
            async (tx) => {
                if (ctx.surface === "agent" && showRevision() !== revision)
                    throw new ChangedSinceRead();
                const out = await write(tx);
                if (!out.changedAny) throw new NothingToDo(out.result);
                return out.result;
            },
        );
        // The next read sees the edit (ADR 0022 §4.6)
        await timelineResolverSettled();
        return { result, committed: true };
    } catch (error) {
        if (error instanceof NothingToDo)
            return { result: error.result as R, committed: false };
        if (ctx.committed()) throw error;
        if (error instanceof ChangedSinceRead)
            return {
                refusal: refuse(
                    "stale_revision",
                    tolgee.t("commands.refusals.changedWhilePlanning"),
                ),
            };
        // A refusal from the write that names marchers names them by the parameter they came in
        const refusal = timelineRefusal(error);
        return {
            refusal: refusal.ids
                ? { ...refusal, param: "performers" }
                : refusal,
        };
    }
}

/** What a skipped marcher's warning says, by code */
const WARNING_KEYS = {
    already_held: "commands.holds.warnings.alreadyHeld",
    partly_held: "commands.holds.warnings.partlyHeld",
    already_defined: "commands.holds.warnings.alreadyDefined",
    mid_move: "commands.holds.warnings.midMove",
    expert_moves: "commands.holds.warnings.expertMoves",
    in_shape: "commands.holds.warnings.inShape",
    follows_leader: "commands.holds.warnings.followsLeader",
    no_arrival: "commands.holds.warnings.noArrival",
    arrival_in_shape: "commands.holds.warnings.arrivalInShape",
    arrival_follows_leader: "commands.holds.warnings.arrivalFollowsLeader",
    not_held: "commands.holds.warnings.notHeld",
    no_keyframe: "commands.holds.warnings.noKeyframe",
    expert_moves_here: "commands.warnings.expertMovesHere",
    not_joined: "commands.holds.warnings.notJoined",
    kept_in_move: "commands.warnings.keptInMove",
} as const;

type WarningCode = keyof typeof WARNING_KEYS;

/** One warning per code, naming its marchers, in the order the codes first appear */
function warningsOf(
    skips: readonly { marcherId: number; code: WarningCode }[],
): CommandWarning[] {
    const byCode = new Map<WarningCode, Set<number>>();
    for (const { marcherId, code } of skips)
        byCode.set(code, (byCode.get(code) ?? new Set()).add(marcherId));
    return [...byCode].map(([code, ids]) => ({
        code,
        message: tolgee.t(WARNING_KEYS[code], holdTerms()),
        ids: [...ids].sort((a, b) => a - b),
    }));
}

const HOLD_SKIP_CODES: Record<
    HoldFromPreviousSkipReason | HoldOverWindowSkipReason,
    WarningCode
> = {
    held: "already_held",
    crossesFlag: "mid_move",
    expertMoves: "expert_moves",
    shape: "in_shape",
    followLeader: "follows_leader",
    followLeaderOrder: "follows_leader",
    noArrival: "no_arrival",
    endsWithoutArriving: "no_arrival",
    arrivalShape: "arrival_in_shape",
    arrivalFollowLeader: "arrival_follows_leader",
};

const DEFINE_SKIP_CODES: Record<SetAsShownSkip["state"], WarningCode> = {
    own: "already_defined",
    held: "already_held",
    midMove: "mid_move",
};

/** The success after a write: what changed, or that nothing did and the warnings say why */
function resultOf({
    span,
    target,
    dryRun,
    changed,
    warnings,
    summaryKey,
    summary: given,
}: {
    span?: ResolvedSpan;
    /** The target when there's no `span` */
    target?: Record<string, unknown>;
    dryRun?: boolean;
    changed: readonly number[];
    warnings: CommandWarning[];
    summaryKey: string;
    /** The summary when something changed, if not `summaryKey` counting `changed` */
    summary?: string;
}): CommandResult {
    const summary =
        changed.length > 0
            ? (given ??
              tolgee.t(summaryKey, { ...holdTerms(), count: changed.length }))
            : tolgee.t(
                  warnings.length > 0
                      ? "commands.holds.noneChanged"
                      : "commands.results.unchanged",
              );
    return succeed(summary, {
        target: target ?? spanTarget(span!),
        changed: { marchers: [...changed] },
        ...(warnings.length > 0 ? { warnings } : {}),
        dryRun: dryRun || undefined,
    });
}

/**
 * A dry run's result: who would change, when that can be told before the write. When it can't
 * (a hold over counts, or before the timeline has loaded), the summary gives no count.
 */
function dryRunOf(
    span: ResolvedSpan,
    summaryKey: string,
    wouldChange: readonly number[] | null,
    /** The summary when the count is known, if not `summaryKey` counting `wouldChange` */
    summary?: string,
): CommandResult {
    return succeed(
        wouldChange
            ? (summary ??
                  tolgee.t(summaryKey, {
                      ...holdTerms(),
                      count: wouldChange.length,
                  }))
            : tolgee.t("commands.holds.dryRunUncounted"),
        {
            target: spanTarget(span),
            ...(wouldChange ? { changed: { marchers: [...wouldChange] } } : {}),
            dryRun: true,
        },
    );
}

/**
 * Which of `marcherIds` a page command would change on each of `pages` (`holdEntryIds`, as the
 * page box menu reads it), from the resolver and the Held marks; null before the resolver is ready
 */
async function wouldChangeOnPages(
    db: DbConnection,
    pages: readonly SpanPage[],
    marcherIds: readonly number[],
    command: "defineAsShown" | "holdFromPrevious",
): Promise<number[] | null> {
    await timelineResolverSettled();
    const resolver = useTimelineResolverStore.getState().resolver;
    if (!resolver) return null;
    const timing = await readShowTiming(db);
    const marks = await readHeldMarks(db);
    const states = pageKeepStates({
        pages: keepPagesOf(timing.pages),
        marcherIds,
        spansOf: (id) => resolverSpans(resolver, id),
    });
    const ids = pages.flatMap((page) => {
        const state = states.find((s) => s.pageId === page.id);
        return state ? holdEntryIds(state, marcherIds, marks)[command] : [];
    });
    return ascending(ids);
}

/** The command's title, for a refusal that names it */
const expertOnlyRefusal = (titleKey: string) =>
    refuse(
        "expert_only",
        tolgee.t("commands.refusals.expertOnly", {
            command: tolgee.t(titleKey),
        }),
        { param: "when" },
    );

/** Whether `when` asks for counts or beats rather than whole pages (Expert only) */
const asksForWindow = (when: SpanWhen) =>
    spanFormOf(when) === "counts" || spanFormOf(when) === "beats";

// ---------------------------------------------------------------------------------------------
// set_hold

/**
 * The warnings for `skips`, less the skips a marcher changed elsewhere in the same call doesn't
 * need: `done`, the command's own "already as asked" code ("already held" for set_hold, "already
 * defined" for define_as_shown), on one page when it was changed on another. Any other reason
 * (a shape, a move across the page's edge, or Define as shown leaving a Held page Held) is still
 * named, page by page.
 */
const skipWarnings = (
    skips: readonly { marcherId: number; code: WarningCode }[],
    changed: ReadonlySet<number>,
    done: WarningCode,
) =>
    warningsOf(
        skips.filter((s) => !(s.code === done && changed.has(s.marcherId))),
    );

/** Whether `mark` covers all of `box`: Held through every count of it */
const coversBox = (mark: HeldMark, box: { start: number; end: number }) =>
    mark.start <= box.start && box.end <= mark.end;

/**
 * `set_hold`'s write: Hold from last keyframe on each page, or Hold over the window. With a
 * style, the style then goes on the holds of the marchers held there: newly, or already (their
 * hold covers the page or the window). A marcher the hold skipped keeps its holds as they were;
 * Hold from last keyframe skips one Held over any of the page, and only one Held over all of it
 * is "already held" there (one Held over some counts is `partly_held`, and isn't styled).
 */
async function holdInTransaction(
    tx: DbTransaction,
    span: Exclude<ResolvedSpan, { kind: "beat" }>,
    ids: readonly number[],
    style: StyleName | undefined,
): Promise<{
    result: { held: number[]; styled: number[]; warnings: CommandWarning[] };
    changedAny: boolean;
}> {
    const held = new Set<number>();
    const skips: { marcherId: number; code: WarningCode }[] = [];
    // Each page's end, or the window's end, and the marchers held there
    const heldAt: { end: number; ids: number[] }[] = [];
    // Page by page in show order: touching holds join, as the person holding page 6 and then
    // page 7 gets
    const parts = span.kind === "pages" ? span.pages : [span];
    for (const part of parts) {
        const result =
            span.kind === "pages"
                ? await holdFromPreviousPageInTransaction({
                      tx,
                      pageBox: part,
                      marcherIds: ids,
                  })
                : await holdOverWindowInTransaction({
                      tx,
                      window: part,
                      marcherIds: ids,
                  });
        result.held.forEach((id) => held.add(id));
        const heldSkips = result.skipped
            .filter((skip) => skip.reason === "held")
            .map((skip) => skip.marcherId);
        // A window's "held" is a hold over all of it already; a page's, over any of it
        const heldThrough =
            span.kind === "pages" && heldSkips.length > 0
                ? new Set(
                      (await readHeldMarks(tx, heldSkips))
                          .filter((m) => coversBox(m, part))
                          .map((m) => m.marcherId),
                  )
                : new Set(heldSkips);
        for (const skip of result.skipped)
            skips.push({
                marcherId: skip.marcherId,
                code:
                    skip.reason === "held" && !heldThrough.has(skip.marcherId)
                        ? "partly_held"
                        : HOLD_SKIP_CODES[skip.reason],
            });
        heldAt.push({ end: part.end, ids: [...result.held, ...heldThrough] });
    }
    const styled = new Set<number>();
    if (style !== undefined)
        for (const { end, ids: there } of heldAt)
            (
                await setHoldStyleInTransaction({
                    tx,
                    marcherIds: there,
                    beat: end,
                    style: AGENT_HOLD_STYLES[style],
                })
            ).changed.forEach((id) => styled.add(id));
    return {
        result: {
            held: ascending(held),
            styled: ascending(styled),
            warnings: skipWarnings(
                skips,
                new Set([...held, ...styled]),
                "already_held",
            ),
        },
        changedAny: held.size > 0 || styled.size > 0,
    };
}

/**
 * set_hold's summary: how many it held, then how many holds it restyled. Styling a hold they were
 * already in isn't holding them, so those are said apart.
 */
function holdSummary(
    held: readonly number[],
    styled: readonly number[],
    heldKey: string,
    styledKey: string,
): string {
    const restyled = styled.filter((id) => !held.includes(id));
    return [
        ...(held.length > 0
            ? [tolgee.t(heldKey, { ...holdTerms(), count: held.length })]
            : []),
        ...(restyled.length > 0
            ? [tolgee.t(styledKey, { ...holdTerms(), count: restyled.length })]
            : []),
    ].join(" ");
}

/**
 * Which of `marcherIds` a whole-page set_hold with `style` would restyle: those already Held
 * through a page (left as they are by the hold) whose hold there has another style, as the write
 * styles them (`holdInTransaction`)
 */
async function wouldRestyleOnPages(
    db: DbConnection,
    pages: readonly SpanPage[],
    marcherIds: readonly number[],
    style: HoldStyle | null,
): Promise<number[]> {
    const marks = await readHeldMarks(db, marcherIds);
    return ascending(
        pages.flatMap((page) =>
            marks
                .filter(
                    (m) =>
                        coversBox(m, page) &&
                        isInsideHeldMark(m, page.end) &&
                        (m.style ?? null) !== style,
                )
                .map((m) => m.marcherId),
        ),
    );
}

/** set_hold's step label: Hold from last keyframe on whole pages, else over the window */
const holdLabel = (overWindow: boolean) =>
    tolgee.t(
        overWindow
            ? "actions.batchEdit.holdOverWindow"
            : "actions.batchEdit.holdFromPrevious",
        holdTerms(),
    );

const setHoldParams = z
    .object({
        performers,
        when: spanWhen(
            ["page", "pages", "counts", "beats", "context"],
            "Where they hold. `page` or `pages`: each whole page (Basic or Expert). `page` with `counts`, or `start_beat`/`end_beat`: only those counts (Expert only). `context`: the person's time selection as you read it, a page or, in Expert, counts.",
        ),
        style: styleSchema.optional(),
    })
    .strict();

export type SetHoldParams = z.infer<typeof setHoldParams>;

export const setHoldCommand: CommandDefinition<SetHoldParams> = {
    id: "setHold",
    params: setHoldParams,
    writes: true,
    expertOnly: ({ when }) => asksForWindow(when),
    forAgents: {
        name: "set_hold",
        titleKey: "commands.setHold.title",
        descriptionKey: "commands.setHold.description",
        destructive: true,
        idempotent: true,
    },
    // A context token's label is set once its time selection is read (`run`)
    stepLabel: ({ when }) => holdLabel(asksForWindow(when)),
    stepPage: ({ when }) => ("page" in when ? when.page : null),
    run: async ({ performers: who, when, style }, ctx) => {
        const span = await resolveSpan(when, ctx.db);
        if ("refusal" in span) return span.refusal;
        if (span.kind === "beat") throw new Error("set_hold takes no count");
        if (spanFormOf(when) === "context")
            setStepLabel(ctx.db, holdLabel(span.kind === "window"));
        // A context's selection that isn't a whole page holds over counts, which needs Expert
        if (span.kind === "window" && isBasicMode())
            return expertOnlyRefusal("commands.setHold.title");
        const ids = await performerIds(ctx.db, who);
        if ("refusal" in ids) return ids.refusal;
        if (ctx.dryRun) {
            if (span.kind !== "pages")
                return dryRunOf(span, "commands.setHold.summaryDryRun", null);
            const wouldHold = await wouldChangeOnPages(
                ctx.db,
                span.pages,
                ids,
                "holdFromPrevious",
            );
            const wouldRestyle =
                style === undefined
                    ? []
                    : await wouldRestyleOnPages(
                          ctx.db,
                          span.pages,
                          ids,
                          AGENT_HOLD_STYLES[style],
                      );
            return dryRunOf(
                span,
                "commands.setHold.summaryDryRun",
                wouldHold && ascending([...wouldHold, ...wouldRestyle]),
                wouldHold
                    ? holdSummary(
                          wouldHold,
                          wouldRestyle,
                          "commands.setHold.summaryDryRun",
                          "commands.setHoldStyle.summaryDryRun",
                      )
                    : undefined,
            );
        }
        const written = await writeOnce(ctx, "setHold", (tx) =>
            holdInTransaction(tx, span, ids, style),
        );
        if ("refusal" in written) return written.refusal;
        const { held, styled, warnings } = written.result;
        return resultOf({
            span,
            changed: ascending([...held, ...styled]),
            warnings,
            summaryKey: "commands.setHold.summary",
            summary: holdSummary(
                held,
                styled,
                "commands.setHold.summary",
                "commands.setHoldStyle.summary",
            ),
        });
    },
};

// ---------------------------------------------------------------------------------------------
// set_hold_style

const setHoldStyleParams = z
    .object({
        performers,
        when: spanWhen(
            ["page", "count", "context"],
            "Which hold: the one each marcher is in at that count. `page`: at the page's last count. `page` with `count`: at that count of the page. `context`: at the end of the person's time selection (the paused playhead), as you read it.",
        ),
        style: styleSchema,
    })
    .strict();

export type SetHoldStyleParams = z.infer<typeof setHoldStyleParams>;

export const setHoldStyleCommand: CommandDefinition<SetHoldStyleParams> = {
    id: "setHoldStyle",
    params: setHoldStyleParams,
    writes: true,
    forAgents: {
        name: "set_hold_style",
        titleKey: "commands.setHoldStyle.title",
        descriptionKey: "commands.setHoldStyle.description",
        destructive: true,
        idempotent: true,
    },
    stepLabel: ({ style }) =>
        tolgee.t(
            {
                stand: "actions.batchEdit.holdStyleStand",
                mark_time: "actions.batchEdit.holdStyleMarkTime",
                high_mark_time: "actions.batchEdit.holdStyleHighMarkTime",
                show_setting: "actions.batchEdit.holdStyleDefault",
            }[style],
        ),
    stepPage: ({ when }) => ("page" in when ? when.page : null),
    run: async ({ performers: who, when, style }, ctx) => {
        const span = await resolveSpan(when, ctx.db, { atOneCount: true });
        if ("refusal" in span) return span.refusal;
        if (span.kind !== "beat")
            throw new Error("a hold style acts at a count");
        const ids = await performerIds(ctx.db, who);
        if ("refusal" in ids) return ids.refusal;
        // The person's Hold style changes the holds the count is inside (`useSelectionHoldStyle`)
        const heldThere = async (db: DbConnection | DbTransaction) =>
            new Set(
                (await readHeldMarks(db, ids))
                    .filter((m) => isInsideHeldMark(m, span.beat))
                    .map((m) => m.marcherId),
            );
        if (ctx.dryRun) {
            const target = AGENT_HOLD_STYLES[style];
            const marks = (await readHeldMarks(ctx.db, ids)).filter(
                (m) =>
                    isInsideHeldMark(m, span.beat) &&
                    (m.style ?? null) !== target,
            );
            return dryRunOf(
                span,
                "commands.setHoldStyle.summaryDryRun",
                ascending(marks.map((m) => m.marcherId)),
            );
        }
        const written = await writeOnce(ctx, "setHoldStyle", async (tx) => {
            const held = await heldThere(tx);
            const { changed } = await setHoldStyleInTransaction({
                tx,
                marcherIds: ids,
                beat: span.beat,
                style: AGENT_HOLD_STYLES[style],
            });
            return {
                result: {
                    changed,
                    warnings: warningsOf(
                        ids
                            .filter((id) => !held.has(id))
                            .map((marcherId) => ({
                                marcherId,
                                code: "not_held" as const,
                            })),
                    ),
                },
                changedAny: changed.length > 0,
            };
        });
        if ("refusal" in written) return written.refusal;
        return resultOf({
            span,
            changed: written.result.changed,
            warnings: written.result.warnings,
            summaryKey: "commands.setHoldStyle.summary",
        });
    },
};

// ---------------------------------------------------------------------------------------------
// define_as_shown

const defineParams = z
    .object({
        performers,
        when: spanWhen(
            ["page", "pages", "context"],
            "The page or pages, by id, or the person's time selection as you read it (a whole page).",
        ),
    })
    .strict();

export type DefineAsShownParams = z.infer<typeof defineParams>;

export const defineAsShownCommand: CommandDefinition<DefineAsShownParams> = {
    id: "defineAsShown",
    params: defineParams,
    writes: true,
    forAgents: {
        name: "define_as_shown",
        titleKey: "commands.defineAsShown.title",
        descriptionKey: "commands.defineAsShown.description",
        destructive: false,
        idempotent: true,
    },
    stepLabel: () => tolgee.t("actions.batchEdit.defineAsShown", holdTerms()),
    stepPage: ({ when }) => ("page" in when ? when.page : null),
    run: async ({ performers: who, when }, ctx) => {
        const span = await resolveSpan(when, ctx.db);
        if ("refusal" in span) return span.refusal;
        if (span.kind !== "pages")
            return refuse(
                "edit_refused",
                tolgee.t("commands.defineAsShown.wholePage", holdTerms()),
                { param: "when" },
            );
        const ids = await performerIds(ctx.db, who);
        if ("refusal" in ids) return ids.refusal;
        if (ctx.dryRun)
            return dryRunOf(
                span,
                "commands.defineAsShown.summaryDryRun",
                await wouldChangeOnPages(
                    ctx.db,
                    span.pages,
                    ids,
                    "defineAsShown",
                ),
            );
        const written = await writeOnce(ctx, "defineAsShown", async (tx) => {
            const changed = new Set<number>();
            const skips: { marcherId: number; code: WarningCode }[] = [];
            for (const page of span.pages) {
                const result = await setAsShownOnPageInTransaction({
                    tx,
                    pageBox: page,
                    marcherIds: ids,
                });
                result.changed.forEach((id) => changed.add(id));
                for (const skip of result.skipped)
                    skips.push({
                        marcherId: skip.marcherId,
                        code: DEFINE_SKIP_CODES[skip.state],
                    });
            }
            return {
                result: {
                    changed: ascending(changed),
                    warnings: skipWarnings(skips, changed, "already_defined"),
                },
                changedAny: changed.size > 0,
            };
        });
        if ("refusal" in written) return written.refusal;
        return resultOf({
            span,
            changed: written.result.changed,
            warnings: written.result.warnings,
            summaryKey: "commands.defineAsShown.summary",
        });
    },
};

// ---------------------------------------------------------------------------------------------
// unset_keyframes

/**
 * Basic's locks on the page holding `beat` (`lockedMarchersByPage`), read from the show as the
 * Basic locks store reads it: Basic leaves those marchers' keyframes there alone. Empty in Expert.
 */
async function basicLockedAt(
    db: DbConnection | DbTransaction,
    beat: number,
): Promise<Set<number>> {
    if (!isBasicMode()) return new Set();
    const { pages } = await readShowTiming(db);
    const boxes = pageFlags(pages).flatMap((f) => (f.range ? [f.range] : []));
    const index = boxes.findIndex((b) => b.start < beat && beat <= b.end);
    if (index < 0) return new Set();
    const locked = lockedMarchersByPage(
        await readBasicRows(db),
        boxes,
        await readHeldMarks(db),
    ).get(index);
    return new Set(locked?.keys() ?? []);
}

/** Who an Unset plan leaves alone, and why: no keyframe there, or locked by Basic */
const plannedSkips = (
    ids: readonly number[],
    plan: { targets: readonly number[]; locked: readonly number[] },
): { marcherId: number; code: WarningCode }[] => [
    ...ids
        .filter((id) => !plan.targets.includes(id) && !plan.locked.includes(id))
        .map((marcherId) => ({ marcherId, code: "no_keyframe" as const })),
    ...plan.locked.map((marcherId) => ({
        marcherId,
        code: "expert_moves_here" as const,
    })),
];

const unsetParams = z
    .object({
        performers,
        when: spanWhen(
            ["page", "count", "context"],
            "Which count. `page`: the page's last count, where its positions are. `page` with `count`: that count of the page (a keyframe inside it). `context`: the end of the person's time selection (the paused playhead), as you read it.",
        ),
        later_pages: z
            .enum(["keep", "follow_back"])
            .optional()
            .describe(
                '"keep" (default): later pages keep where everyone stood. "follow_back": later pages that followed this spot follow back to the earlier one too (the app\'s Remove keyframe, later pages move back too).',
            ),
    })
    .strict();

export type UnsetKeyframesParams = z.infer<typeof unsetParams>;

export const unsetKeyframesCommand: CommandDefinition<UnsetKeyframesParams> = {
    id: "unsetKeyframes",
    params: unsetParams,
    writes: true,
    forAgents: {
        name: "unset_keyframes",
        titleKey: "commands.unsetKeyframes.title",
        descriptionKey: "commands.unsetKeyframes.description",
        destructive: true,
        idempotent: true,
    },
    stepLabel: ({ later_pages }) =>
        tolgee.t(
            later_pages === "follow_back"
                ? "actions.timeline.unsetHereAndFollowing"
                : "actions.timeline.unsetHere",
            holdTerms(),
        ),
    stepPage: ({ when }) => ("page" in when ? when.page : null),
    run: async ({ performers: who, when, later_pages }, ctx) => {
        const span = await resolveSpan(when, ctx.db, { atOneCount: true });
        if ("refusal" in span) return span.refusal;
        if (span.kind !== "beat") throw new Error("an unset acts at a count");
        const ids = await performerIds(ctx.db, who);
        if ("refusal" in ids) return ids.refusal;
        // Who has a keyframe there, from the resolver once every write has reached it, less
        // Basic's locks: as the person's Unset chooses (`planUnset`)
        await timelineResolverSettled();
        const { resolver } = useTimelineResolverStore.getState();
        // Before the timeline has loaded nobody seems to have a keyframe: wait, don't say so
        if (!resolver) return timelineRefusal(new TimelineNotReadyError());
        const plan = planUnset({
            resolver,
            marcherIds: ids,
            beat: span.beat,
            locked: await basicLockedAt(ctx.db, span.beat),
        });
        const planned = plannedSkips(ids, plan);
        // Everyone with a keyframe there is locked: Basic won't take it (as positionEdit refuses)
        if (plan.targets.length === 0 && plan.locked.length > 0)
            return refuse(
                "edit_refused",
                tolgee.t("commands.warnings.expertMovesHere"),
                { param: "performers", ids: plan.locked },
            );
        if (ctx.dryRun)
            return dryRunOf(
                span,
                "commands.unsetKeyframes.summaryDryRun",
                plan.targets,
            );
        const basic = isBasicMode();
        const written = await writeOnce(ctx, "unsetKeyframes", async (tx) => {
            const result = await unsetMarchersAtInTransaction({
                tx,
                beat: span.beat,
                marcherIds: plan.targets,
                keepLaterPages: later_pages !== "follow_back",
                tidyShared: basic,
            });
            const skips = [
                ...planned,
                ...result.notJoined.flatMap((group) =>
                    group.marcherIds.map((marcherId) => ({
                        marcherId,
                        code: "not_joined" as const,
                    })),
                ),
                ...(result.notTakenApart?.marcherIds ?? []).map(
                    (marcherId) => ({
                        marcherId,
                        code: "kept_in_move" as const,
                    }),
                ),
            ];
            return {
                result: {
                    changed: result.unset,
                    warnings: warningsOf(skips),
                },
                changedAny: result.unset.length > 0,
            };
        });
        if ("refusal" in written) return written.refusal;
        return resultOf({
            span,
            changed: written.result.changed,
            warnings: written.result.warnings,
            summaryKey: "commands.unsetKeyframes.summary",
        });
    },
};

// ---------------------------------------------------------------------------------------------
// set_hold_end and split_hold: a hold's end dragged, and Split hold here

/** `at`'s beat and the marchers `who` names, or the refusal, outside isolation */
async function holdEdgePlan(
    db: DbConnection,
    who: Performers,
    at: CueAt,
    param: string,
) {
    const isolated = isolationRefusal();
    if (isolated) return { refusal: { ...isolated, param } };
    const flags = pageFlags((await readShowTiming(db)).pages);
    const head = playheadOfAt(at, flags, param);
    if ("refusal" in head) return head;
    const ids = await performerIds(db, who);
    if ("refusal" in ids) return ids;
    const { pageId, count } = momentOfIndex(head.playhead, flags);
    const target = {
        beat: head.playhead,
        ...(pageId === null ? {} : { page: pageId, count }),
    };
    return { beat: head.playhead, ids, target };
}

/** Marchers among `ids` with no hold there: the `not_held` warning */
const notHeld = (ids: readonly number[], held: readonly number[]) =>
    warningsOf(
        ids
            .filter((id) => !held.includes(id))
            .map((marcherId) => ({ marcherId, code: "not_held" as const })),
    );

const setHoldEndParams = z
    .object({
        performers,
        from: atSchema.describe(
            "Where the hold ends now: a page and count, or a beat (get_motion's hold end_beat).",
        ),
        to: atSchema.describe(
            "Where it ends instead: earlier to shorten it (the counts after it become Not defined; at least 1 count stays), or later to lengthen it, up to the marcher's next move or the show's end.",
        ),
    })
    .strict();

export type SetHoldEndParams = z.infer<typeof setHoldEndParams>;

export const setHoldEndCommand: CommandDefinition<SetHoldEndParams> = {
    id: "setHoldEnd",
    params: setHoldEndParams,
    writes: true,
    forAgents: {
        name: "set_hold_end",
        titleKey: "commands.setHoldEnd.title",
        descriptionKey: "commands.setHoldEnd.description",
        destructive: false,
        idempotent: true,
    },
    stepLabel: () => tolgee.t("commands.setHoldEnd.step", holdTerms()),
    stepPage: ({ to }) => ("page" in to ? to.page : null),
    run: async ({ performers: who, from, to }, ctx) => {
        const start = await readShowTiming(ctx.db);
        const head = playheadOfAt(from, pageFlags(start.pages), "from");
        if ("refusal" in head) return head.refusal;
        const planned = await holdEdgePlan(ctx.db, who, to, "to");
        if ("refusal" in planned) return planned.refusal;
        const { ids, target } = planned;
        const dragged = (await readHeldMarks(ctx.db, ids)).filter(
            (m) => m.end === head.playhead,
        );
        const draggedIds = ascending(dragged.map((m) => m.marcherId));
        const result = (changed: readonly number[], summaryKey: string) =>
            resultOf({
                target,
                changed,
                warnings: notHeld(ids, draggedIds),
                summaryKey,
                dryRun: ctx.dryRun,
            });
        // The end stays where it is
        if (head.playhead === planned.beat)
            return result([], "commands.setHoldEnd.summary");
        // The drag's own limits (`holdEdgeLimits`), as the write checks them
        const blocked = await holdEdgeBlockedIds(
            ctx.db as unknown as DbTransaction,
            dragged,
            planned.beat,
        );
        if (blocked.length > 0)
            return refuse(
                "edit_refused",
                tolgee.t("timeline.refusals.holdEdge.outside"),
                { param: "to", ids: blocked, idsKind: "m" },
            );
        if (ctx.dryRun)
            return result(draggedIds, "commands.setHoldEnd.summaryDryRun");
        const written = await writeOnce(ctx, "setHoldEdge", async (tx) => {
            const { changed } = await setHoldEdgeInTransaction({
                tx,
                marcherIds: ids,
                from: head.playhead,
                to: planned.beat,
            });
            return { result: changed, changedAny: changed.length > 0 };
        });
        if ("refusal" in written) return written.refusal;
        return result(written.result, "commands.setHoldEnd.summary");
    },
};

const splitHoldParams = z
    .object({
        performers,
        at: atSchema.describe(
            "Where the hold ends instead: strictly inside it, after its start and before its end. What follows becomes Not defined.",
        ),
    })
    .strict();

export type SplitHoldParams = z.infer<typeof splitHoldParams>;

export const splitHoldCommand: CommandDefinition<SplitHoldParams> = {
    id: "splitHold",
    params: splitHoldParams,
    writes: true,
    forAgents: {
        name: "split_hold",
        titleKey: "commands.splitHold.title",
        descriptionKey: "commands.splitHold.description",
        destructive: false,
        idempotent: true,
    },
    stepLabel: () => tolgee.t("timeline.rangeMenu.splitHold", holdTerms()),
    stepPage: ({ at }) => ("page" in at ? at.page : null),
    run: async ({ performers: who, at }, ctx) => {
        const planned = await holdEdgePlan(ctx.db, who, at, "at");
        if ("refusal" in planned) return planned.refusal;
        const { beat, ids, target } = planned;
        const inside = ascending(
            (await readHeldMarks(ctx.db, ids))
                .filter((m) => m.start < beat && beat < m.end)
                .map((m) => m.marcherId),
        );
        const result = (changed: readonly number[], summaryKey: string) =>
            resultOf({
                target,
                changed,
                warnings: notHeld(ids, inside),
                summaryKey,
                dryRun: ctx.dryRun,
            });
        if (ctx.dryRun)
            return result(inside, "commands.splitHold.summaryDryRun");
        const written = await writeOnce(ctx, "splitHold", async (tx) => {
            const { split } = await splitHoldAtInTransaction({
                tx,
                marcherIds: ids,
                beat,
            });
            return { result: split, changedAny: split.length > 0 };
        });
        if ("refusal" in written) return written.refusal;
        return result(written.result, "commands.splitHold.summary");
    },
};
