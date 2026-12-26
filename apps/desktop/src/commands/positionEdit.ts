import tolgee from "@/global/singletons/Tolgee";
import { showRevision } from "@/agents/showRevision";
import { lockedItemMarcherIdsInTransaction } from "@/db-functions/lockedItems";
import type {
    TimelineEditTarget,
    TimelineMarcherMove,
} from "@/db-functions/timelineMoves";
import type { DbTransaction } from "@/db-functions/types";
import { withoutLockedMarchers } from "@/timeline/basicLocks";
import {
    planCanvasEdit,
    snapIsolatedPlayheadToEnd,
    timelineCoordinateRecords,
    toTimelineMoves,
} from "@/timeline/timelineCoordinateWrites";
import { basicLockedRefusal } from "@/timeline/timelineEditRefusals";
import { moveMarchersAndOfferFollowUp } from "@/timeline/timelineMoveThemToo";
import { timelineResolverSettled } from "@/timeline/timelineStore";
import { refuse, succeed } from "./runCommand";
import { timelineRefusal } from "./timelineRefusals";
import { resolveWhen, targetOf, type When } from "./when";
import type { CommandRefusal, CommandResult, CommandWarning } from "./result";
import type { CommandContext } from "./types";

/**
 * Position edits as commands (fork #1600 phase 2, ADR 0022 second amendment): the marchers'
 * positions where the edit acts are read, a pure function computes their new positions, and the
 * timeline writes them as one undo step, exactly as the person's tools do (the Arrange tools,
 * `moveMarchersAndOfferFollowUp`). Swap, Align, Distribute, Flip, Round, Move and Place all run
 * through here.
 *
 * - **Where:** an agent names it with `when` (a page, or the person's time selection as it read
 *   it); the person's surfaces leave it out and edit where their timeline selects.
 * - **Read, then write, with nothing in between:** an agent's edit remembers the show's revision
 *   when it reads the positions and checks it again inside the write, under the history lock. If
 *   anything changed in between, nothing is written and the call is refused with
 *   `stale_revision`, so an agent never writes positions computed from a show that moved.
 * - **Quiet for agents:** the person gets no toasts or follow-up offers for an agent's edit.
 */

/** A marcher's position where the edit acts, in pixels */
export interface PositionRecord {
    readonly marcher_id: number;
    readonly x: number;
    readonly y: number;
}

/** A marcher's new position, in pixels */
export interface NewPosition {
    readonly marcher_id: number;
    readonly x: number;
    readonly y: number;
}

/** A warning naming `ids`, when there are any */
export const warningFor = (
    code: string,
    key: string,
    ids: readonly number[],
): CommandWarning[] =>
    ids.length > 0 ? [{ code, message: tolgee.t(key), ids: [...ids] }] : [];

/** The write found the show changed since its read */
class ChangedSinceRead extends Error {
    constructor() {
        super("The show changed between reading positions and writing them");
        this.name = "ChangedSinceRead";
    }
}

export interface PositionEditSpec {
    readonly marchers: readonly number[];
    readonly when: When | undefined;
    /**
     * The new positions from the current ones (same order as `marchers`, only those the timeline
     * knows), or a refusal
     */
    readonly compute: (
        records: readonly PositionRecord[],
    ) =>
        | NewPosition[]
        | { refusal: CommandRefusal }
        | Promise<NewPosition[] | { refusal: CommandRefusal }>;
    /** The summary once written, and on a dry run */
    readonly summary: { readonly done: string; readonly dryRun: string };
    /**
     * The parameter that names the marchers, for refusals that name ids ("performers",
     * "positions.performer"); its schema tells their kind at the agent boundary
     */
    readonly param: string;
    /** Refuse when some of `marchers` aren't in the show (`not_found`); else they're skipped */
    readonly allMustExist?: boolean;
    /**
     * Marchers that take another's place, as taker → the marcher whose place it takes (Swap):
     * placed shapes give the spot to whoever takes it (`moveMarchersAndOfferFollowUp`)
     */
    readonly trades?: ReadonlyMap<number, number>;
}

/** What the timeline would write, read at once, before anything waits */
interface PlannedEdit {
    readonly target: TimelineEditTarget;
    readonly moves: TimelineMarcherMove[];
    /** The marchers it moves: all, unless Basic keeps some where they are */
    readonly moved: number[];
    readonly warnings: CommandWarning[];
    readonly revision: number;
}

async function planEdit(
    spec: PositionEditSpec,
    ctx: CommandContext,
): Promise<
    | { plan: PlannedEdit; target: ReturnType<typeof targetOf> | undefined }
    | { refusal: CommandRefusal }
> {
    let target: ReturnType<typeof targetOf> | undefined;
    let plan;
    if (spec.when) {
        const resolved = await resolveWhen(spec.when, ctx.db);
        if ("refusal" in resolved) return resolved;
        target = targetOf(resolved);
        plan = planCanvasEdit(resolved.state);
    } else plan = planCanvasEdit();
    if (!plan.ok) return { refusal: timelineRefusal(plan.error) };
    // From before the command read anything, so a change while it read is caught (an edit, or the
    // cold build after one, that the resolver hasn't caught up with yet)
    const revision = ctx.revisionAtStart ?? showRevision();
    // Every committed write has reached the resolver before positions are read from it
    await timelineResolverSettled();
    let records;
    try {
        records = timelineCoordinateRecords(plan.beat, spec.marchers);
    } catch (error) {
        return { refusal: timelineRefusal(error) };
    }
    // The resolver drops a marcher it doesn't know: one not in the show
    const known = new Set(records.map((r) => r.marcher_id));
    const unknown = spec.marchers.filter((id) => !known.has(id));
    if (unknown.length > 0 && (spec.allMustExist ?? true))
        return {
            refusal: refuse(
                "not_found",
                tolgee.t("commands.refusals.notFound", { param: spec.param }),
                { param: spec.param, ids: unknown },
            ),
        };
    // A locked item stays put: an edit naming one is refused rather than half done
    const locked = await lockedItemMarcherIdsInTransaction(
        ctx.db as unknown as DbTransaction,
        [...known],
    );
    if (locked.size > 0)
        return {
            refusal: refuse("locked", tolgee.t("commands.refusals.locked"), {
                param: spec.param,
                ids: [...locked],
            }),
        };
    const computed = await spec.compute(records);
    if ("refusal" in computed) return computed;
    const moves = toTimelineMoves(
        computed.map((p) => ({ ...p, page_id: 0, notes: null })),
    );
    // Basic leaves a marcher it can't edit on this page where it is (V-203), with its toast
    const basicLocked = withoutLockedMarchers(plan.target, moves).locked;
    if (moves.length > 0 && basicLocked.length === moves.length)
        return {
            refusal: {
                ...timelineRefusal(basicLockedRefusal(basicLocked)),
                param: spec.param,
            },
        };
    return {
        plan: {
            target: plan.target,
            moves,
            moved: computed
                .map((p) => p.marcher_id)
                .filter((id) => !basicLocked.includes(id)),
            warnings: warningFor(
                "expert_moves_here",
                "commands.warnings.expertMovesHere",
                basicLocked,
            ),
            revision,
        },
        target,
    };
}

/** Runs a position edit as the command's one undo step, and its result */
export async function runPositionEdit(
    spec: PositionEditSpec,
    ctx: CommandContext,
): Promise<CommandResult> {
    // An agent always says where (ADR 0022 §3: never the person's timeline by itself)
    if (ctx.surface === "agent" && !spec.when)
        return refuse(
            "invalid_params",
            tolgee.t("commands.refusals.invalidParams", { param: "when" }),
            { param: "when" },
        );
    const planned = await planEdit(spec, ctx);
    if ("refusal" in planned) return planned.refusal;
    const { plan, target } = planned;
    if (ctx.dryRun)
        return succeed(spec.summary.dryRun, {
            target,
            changed: { marchers: plan.moved },
            dryRun: true,
            ...(plan.warnings.length > 0 ? { warnings: plan.warnings } : {}),
        });

    // The person's playhead follows their own edit, as their tools always did
    if (ctx.surface === "person") snapIsolatedPlayheadToEnd();
    let written;
    try {
        written = await moveMarchersAndOfferFollowUp({
            database: ctx.db,
            target: plan.target,
            moves: plan.moves,
            quiet: ctx.surface === "agent",
            trades: spec.trades,
            // An agent's positions were computed from a read: nothing may have changed since
            ...(ctx.surface === "agent"
                ? {
                      beforeWrite: () => {
                          if (showRevision() !== plan.revision)
                              throw new ChangedSinceRead();
                      },
                  }
                : {}),
        });
    } catch (error) {
        // Past the commit, the write stands: the runner says so
        if (ctx.committed()) throw error;
        if (error instanceof ChangedSinceRead)
            return refuse(
                "stale_revision",
                tolgee.t("commands.refusals.changedWhilePlanning"),
            );
        return timelineRefusal(error);
    }
    if (!ctx.committed())
        return succeed(tolgee.t("commands.results.unchanged"), {
            target,
            changed: { marchers: [] },
        });
    // The next read sees the edit (ADR 0022 §4.6)
    await timelineResolverSettled();
    const skipped = written.skipped?.marcherIds ?? [];
    const warnings = [
        ...plan.warnings,
        ...warningFor("kept_in_move", "commands.warnings.keptInMove", skipped),
    ];
    return succeed(spec.summary.done, {
        target,
        changed: {
            marchers: plan.moved.filter((id) => !skipped.includes(id)),
        },
        ...(warnings.length > 0 ? { warnings } : {}),
    });
}
