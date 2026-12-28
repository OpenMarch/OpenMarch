import { z } from "zod";
import tolgee from "@/global/singletons/Tolgee";
import { idSchema } from "@/agents/agentIds";
import { showRevision } from "@/agents/showRevision";
import { getMarcherRowsIncludingItems } from "@/db-functions/marcher";
import { lockedItemMarcherIdsInTransaction } from "@/db-functions/lockedItems";
import type { TimelineMoveResult } from "@/db-functions/timelineMoves";
import type { DbTransaction } from "@/db-functions/types";
import { withoutLockedMarchers } from "@/timeline/basicLocks";
import { readShowTiming } from "@/timeline/showTiming";
import {
    copyPagePositions,
    neighborPageTarget,
    timelinePositionsSettled,
} from "@/timeline/timelineCoordinateWrites";
import { basicLockedRefusal } from "@/timeline/timelineEditRefusals";
import { moveMarchersAndOfferFollowUp } from "@/timeline/timelineMoveThemToo";
import { timelineResolverSettled } from "@/timeline/timelineStore";
import { warningFor } from "./positionEdit";
import { refuse, succeed } from "./runCommand";
import { timelineRefusal } from "./timelineRefusals";
import { resolveWhen, targetOf } from "./when";
import type { CommandRefusal, CommandResult, CommandWarning } from "./result";
import type { CommandContext, CommandDefinition } from "./types";

/**
 * **Clear this page** and **Next page spots** for agents (fork #1600 phase 2), built from the same
 * pieces as the person's batch-edit actions (`setMarchersToNeighborPage`): `copyPagePositions`
 * plans the spots from the neighbor page, `neighborPageTarget` the page's box, and
 * `moveMarchersAndOfferFollowUp` writes them as one undo step, with Clear this page's `clearPage`
 * and `keepLaterPages` exactly as the person's action sends them. Around that, the checks every
 * agent position edit makes (`positionEdit.ts`): unknown marchers are `not_found` and locked items
 * `locked`, both refused before anything is written; Basic's locked marchers are named in an
 * `expert_moves_here` warning (refused when that's everyone); shape and follow-the-leader members
 * the write left alone in a `kept_in_move` warning; the write is quiet and checked against the
 * show's revision from when the call arrived; and `changed` lists who the write actually changed.
 */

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
        'The marchers, by id like m_41, or "all" for every unlocked marcher (locked marchers, props and equipment stay put).',
    );

const page = idSchema(
    "pg",
    "The page whose positions change, by id like pg_31 (not its number).",
);

/** The write found the show changed since the read */
class ChangedSinceRead extends Error {
    constructor() {
        super("The show changed between reading positions and writing them");
        this.name = "ChangedSinceRead";
    }
}

/** The marchers a timeline write changed: homes and slots set, and those taken off the page */
function changedMarchers(written: TimelineMoveResult): number[] {
    return [
        ...new Set([
            ...written.homes,
            ...written.slots.map((s) => s.marcherId),
            ...(written.cleared ?? []),
            ...(written.keptLaterPages ?? []),
        ]),
    ].sort((a, b) => a - b);
}

interface NeighborPageRun {
    readonly pageId: number;
    readonly who: "all" | number[];
    /** The page the spots come from: a neighbor, or any other page (copy_positions) */
    readonly direction: "previous" | "next" | { readonly page: number };
    readonly followBack?: boolean;
    readonly summaryKey: string;
}

/** A refusal naming `ids` in `performers` */
const performersRefusal = (
    code: "not_found" | "locked",
    reason: string,
    ids: number[],
): CommandRefusal => refuse(code, reason, { param: "performers", ids });

/**
 * The page's place in the show, as its own parameter: `page` (`resolveWhen` names `when.page`),
 * and a move isolated on the timeline without one (these tools have no `when`)
 */
async function resolvePage(
    ctx: CommandContext,
    pageId: number,
): Promise<
    { target: ReturnType<typeof targetOf> } | { refusal: CommandRefusal }
> {
    const where = await resolveWhen({ page: pageId }, ctx.db);
    if (!("refusal" in where)) return { target: targetOf(where) };
    const { code, reason } = where.refusal;
    if (code === "not_found")
        return {
            refusal: refuse(
                "not_found",
                tolgee.t("commands.refusals.notFound", { param: "page" }),
                { param: "page", ids: [pageId] },
            ),
        };
    return { refusal: refuse(code, reason) };
}

/**
 * Runs one of the neighbor-page actions on `pageId` for `who`, as the person's batch-edit action
 * would (see the module comment), and says what it did.
 */
// eslint-disable-next-line max-lines-per-function
async function runNeighborPage(
    ctx: CommandContext,
    { pageId, who, direction, followBack = false, summaryKey }: NeighborPageRun,
): Promise<CommandResult> {
    const resolved = await resolvePage(ctx, pageId);
    if ("refusal" in resolved) return resolved.refusal;
    const { target } = resolved;
    const { pages } = await readShowTiming(ctx.db);
    const selectedPage = pages.find((p) => p.id === pageId)!;
    const neighborId =
        direction === "previous"
            ? selectedPage.previousPageId
            : direction === "next"
              ? selectedPage.nextPageId
              : direction.page;
    const neighbor = pages.find((p) => p.id === neighborId);
    if (
        typeof direction === "object" &&
        (!neighbor || neighbor === selectedPage)
    )
        return refuse(
            neighbor ? "invalid_params" : "not_found",
            tolgee.t(
                neighbor
                    ? "commands.copyPositions.samePage"
                    : "commands.refusals.notFound",
                { param: "from.page" },
            ),
            neighbor
                ? { param: "from.page", expected: "a page other than `page`" }
                : { param: "from.page", ids: [direction.page] },
        );
    if (!neighbor)
        return refuse(
            "edit_refused",
            tolgee.t(
                direction === "previous"
                    ? "commands.clearPositions.firstPage"
                    : "commands.copyPositions.lastPage",
            ),
            { param: "page" },
        );

    // From when the call arrived (`runCommand`), before anything was read
    const revision = ctx.revisionAtStart ?? showRevision();
    // "all" is the unlocked performers: locked ones, props and equipment stay put, as the
    // person's action leaves them
    const marcherIds =
        who === "all"
            ? (await getMarcherRowsIncludingItems({ db: ctx.db }))
                  .filter((row) => row.type !== "item" && !row.locked)
                  .map((row) => row.id)
            : who;
    // A write still in flight must reach the resolver first, or the plan starts from stale spots
    await timelinePositionsSettled();
    let copy;
    let editTarget;
    try {
        copy = copyPagePositions({
            page: selectedPage,
            source: neighbor,
            marcherIds,
        });
        editTarget = neighborPageTarget(selectedPage);
    } catch (error) {
        return timelineRefusal(error);
    }
    // The resolver drops a marcher it doesn't know: one not in the show
    if (who !== "all") {
        const known = new Set(copy.marcherIds);
        const unknown = who.filter((id) => !known.has(id));
        if (unknown.length > 0)
            return performersRefusal(
                "not_found",
                tolgee.t("commands.refusals.notFound", { param: "performers" }),
                unknown,
            );
        // A locked item stays put: naming one is refused rather than half done
        const locked = await lockedItemMarcherIdsInTransaction(
            ctx.db as unknown as DbTransaction,
            who,
        );
        if (locked.size > 0)
            return performersRefusal(
                "locked",
                tolgee.t("commands.refusals.locked"),
                [...locked],
            );
    }

    // Clear this page sends every marcher, even one whose own move already goes nowhere, so it
    // is cleared too; Basic's point target on the page's flag clears them as well
    const clearPage = direction === "previous" && editTarget.kind !== "home";
    const moves = clearPage ? copy.targets : copy.moves;
    // Basic leaves a marcher it can't edit on this page where it is (V-203)
    const basicLocked = withoutLockedMarchers(editTarget, moves).locked;
    if (moves.length > 0 && basicLocked.length === moves.length)
        return {
            ...timelineRefusal(basicLockedRefusal(basicLocked)),
            param: "performers",
        };
    const lockedWarnings = warningFor(
        "expert_moves_here",
        "commands.warnings.expertMovesHere",
        basicLocked,
    );
    const planned = moves
        .map((m) => m.marcherId)
        .filter((id) => !basicLocked.includes(id));
    if (ctx.dryRun)
        return succeed(tolgee.t("commands.results.wouldApply"), {
            target,
            changed: { marchers: planned },
            dryRun: true,
            ...(lockedWarnings.length > 0 ? { warnings: lockedWarnings } : {}),
        });
    // Nothing to move (everyone already stands there): nothing is written, as for the person
    if (moves.length === 0)
        return succeed(tolgee.t(summaryKey, { count: 0 }), {
            target,
            changed: { marchers: [] },
        });

    let written: TimelineMoveResult;
    try {
        written = await moveMarchersAndOfferFollowUp({
            database: ctx.db,
            target: editTarget,
            moves,
            clearPage,
            ...(clearPage ? { keepLaterPages: !followBack } : {}),
            quiet: ctx.surface === "agent",
            // The spots were read from the show: nothing may have changed since
            beforeWrite: () => {
                if (showRevision() !== revision) throw new ChangedSinceRead();
            },
        });
    } catch (error) {
        // Past the commit, the write stands: the runner says so
        if (ctx.committed()) throw error;
        if (error instanceof ChangedSinceRead)
            return refuse(
                "stale_revision",
                tolgee.t("commands.refusals.changedWhilePlanning"),
            );
        // A refusal from the write that names marchers names them by the parameter they came in
        const refusal = timelineRefusal(error);
        return refusal.ids ? { ...refusal, param: "performers" } : refusal;
    }
    // Shape and follow-the-leader members the write left in their move, by id
    const skipped = written.skipped?.marcherIds ?? [];
    const warnings: CommandWarning[] = [
        ...lockedWarnings,
        ...warningFor("kept_in_move", "commands.warnings.keptInMove", skipped),
        ...(written.clearedLaterHolds &&
        written.clearedLaterHolds.names.length > 0
            ? [
                  {
                      code: "later_holds_cleared",
                      message: tolgee.t("commands.warnings.laterHoldsCleared"),
                  },
              ]
            : []),
    ];
    const changed = ctx.committed() ? changedMarchers(written) : [];
    // The next read sees the edit (ADR 0022 §4.6)
    if (ctx.committed()) await timelineResolverSettled();
    // Everyone named was left alone (the warnings say why): nothing changed, not "already there"
    const summary =
        changed.length === 0 && warnings.length > 0
            ? tolgee.t("commands.results.leftAlone")
            : tolgee.t(summaryKey, { count: changed.length });
    return succeed(summary, {
        target,
        changed: { marchers: changed },
        ...(warnings.length > 0 ? { warnings } : {}),
    });
}

// ---------------------------------------------------------------------------------------------
// clear_positions

const clearParams = z
    .object({
        performers,
        page,
        later_pages: z
            .enum(["keep", "follow_back"])
            .optional()
            .describe(
                '"keep" (default): the next page keeps where everyone stood. "follow_back": later pages that followed this one follow back too (Clear Page N, Pages N–M follow back).',
            ),
    })
    .strict();

export type ClearPositionsParams = z.infer<typeof clearParams>;

export const clearPositionsCommand: CommandDefinition<ClearPositionsParams> = {
    id: "clearPositions",
    params: clearParams,
    writes: true,
    forAgents: {
        name: "clear_positions",
        titleKey: "commands.clearPositions.title",
        descriptionKey: "commands.clearPositions.description",
        destructive: true,
        idempotent: true,
    },
    stepPage: ({ page: pageId }) => pageId,
    run: async ({ performers: who, page: pageId, later_pages }, ctx) =>
        runNeighborPage(ctx, {
            pageId,
            who,
            direction: "previous",
            followBack: later_pages === "follow_back",
            summaryKey: "commands.clearPositions.summary",
        }),
};

// ---------------------------------------------------------------------------------------------
// copy_positions

const copyParams = z
    .object({
        performers,
        page,
        from: z
            .union([
                z.literal("next_page"),
                z
                    .object({
                        page: idSchema(
                            "pg",
                            "Any other page, by id like pg_12: each marcher takes the spot it has at the end of that page (where it was on page 3, say).",
                        ),
                    })
                    .strict(),
            ])
            .describe(
                '"next_page": each marcher takes the spot it has on the page after (the app\'s Next page spots). Or `{ page }`: the spots it has on that page.',
            ),
    })
    .strict();

export type CopyPositionsParams = z.infer<typeof copyParams>;

export const copyPositionsCommand: CommandDefinition<CopyPositionsParams> = {
    id: "copyPositions",
    params: copyParams,
    writes: true,
    forAgents: {
        name: "copy_positions",
        titleKey: "commands.copyPositions.title",
        descriptionKey: "commands.copyPositions.description",
        destructive: true,
        idempotent: true,
    },
    stepPage: ({ page: pageId }) => pageId,
    run: async ({ performers: who, page: pageId, from }, ctx) =>
        runNeighborPage(ctx, {
            pageId,
            who,
            direction: from === "next_page" ? "next" : from,
            summaryKey:
                from === "next_page"
                    ? "commands.copyPositions.summary"
                    : "commands.copyPositions.summaryFromPage",
        }),
};
