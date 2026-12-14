import { z } from "zod";
import type { Resolver } from "@openmarch/core";
import tolgee from "@/global/singletons/Tolgee";
import { idSchema } from "@/agents/agentIds";
import {
    dragTrailInTransaction,
    followOrderAt,
    tailFirstOf,
    trailDragInputRefusal,
    trailDragRefusalFor,
    type TrailDragInput,
} from "@/db-functions/timelineTrailDrag";
import { isBasicMode } from "@/stores/EditorModeStore";
import { followWindowIn } from "@/pathways/followTool";
import { groupMoveAt } from "@/pathways/pathTarget";
import { TimelineEditRefusedError } from "@/timeline/timelineEditRefusals";
import type { TimelineText } from "@/timeline/timelineText";
import { refuse, succeed } from "./runCommand";
import { timelineRefusal } from "./timelineRefusals";
import { resolveWhen, targetOf, whenSchema, type ResolvedWhen } from "./when";
import { writeStep } from "./writeStep";
import {
    fieldProperties,
    pathPointSchema,
    pathRefusalOfText,
    performerIds,
    performersRefusal,
    pointsInField,
    settledResolver,
    withPathRefusals,
} from "./paths";
import { N_TO_5_HINT } from "./spacing";
import type { CommandRefusal, CommandResult } from "./result";
import type { CommandContext, CommandDefinition } from "./types";

/**
 * **Follow the leader** for agents (fork #1600, pathways): the person's Follow tool (Shift+L) with
 * the trail given instead of dragged. The line is the performers named; the leader is the end the
 * trail starts from; the trail's points are where the leader walks, the last where it ends. The
 * write is the tool's own (`dragTrailInTransaction`, AP-T8 and AP-T9), with what the tool reads
 * when it opens worked out from the show rather than the screen: the window from the `when` as the
 * tool takes it from the start flag and the playhead (`followWindowIn`), and the leader it offers
 * from the line's order (`followOrderAt`). One undo step, quiet, checked against the show's
 * revision from when the call arrived.
 *
 * Ripple in waits: it needs the form's entrance, which the person picks with the pointer.
 */

const params = z
    .object({
        performers: performerIds(
            2,
            "The line, by id like m_41: two or more marchers standing in a line, curve or arc where the page starts. Name the whole line and nobody else.",
        ),
        when: whenSchema.describe(
            "Where: a page (by id), or the person's time selection as you read it with get_context (its `context` token). The line walks the trail over that page's counts, from where it stands at the page's start.",
        ),
        trail: z
            .array(pathPointSchema)
            .min(1)
            .max(200)
            .describe(
                'Where the leader walks, in steps from the field\'s center front, in walking order: corners (or smooth points) of the trail, the last where the leader ends. Everyone behind walks the same trail. With `ends: "keep"` the last point is where the trail meets the end spots.',
            ),
        leader: idSchema(
            "m",
            "The marcher at the end of the line that leads, by id like m_41. Left out: the line's leader from its order (set_marcher_order), or else the end the app offers.",
        ).optional(),
        spacing_steps: z
            .number()
            .min(0.25)
            .max(100)
            .optional()
            .describe(
                `Even: every marcher ends this many steps from the next along the trail. Left out: each keeps its distance to the next (Keep spacing). Not used with \`ends: "keep"\`. ${N_TO_5_HINT}`,
            ),
        ends: z
            .enum(["trail", "keep"])
            .optional()
            .describe(
                "`trail` (default): where the line stops along the trail becomes its end spots. `keep`: the line follows the trail into the end spots it already has on this page.",
            ),
    })
    .strict();

export type SetFollowParams = z.infer<typeof params>;

/** What the agent hears for one of the person's refusal texts */
const agentRefusal = (text: TimelineText): CommandRefusal =>
    pathRefusalOfText(text) ??
    refuse("edit_refused", tolgee.t("commands.refusals.editRefused"));

/**
 * The leader Follow offers for the line `sorted` over `span` (the start flag to the end flag, or
 * with Keep end spots the move it follows into): the last of the line's order there, tail first.
 * Null when they stand in no line, curve or arc.
 */
async function offeredLeader(
    ctx: CommandContext,
    resolver: Pick<Resolver, "positionAt">,
    sorted: readonly number[],
    span: { start: number; end: number },
): Promise<number | null> {
    const starts = sorted.map((m): [number, number] => {
        const [x, y] = resolver.positionAt(m, span.start);
        return [x, y];
    });
    const along = await followOrderAt(
        ctx.db,
        sorted,
        span.start,
        starts,
        span.end,
    );
    return along ? sorted[tailFirstOf(along).at(-1)!]! : null;
}

/**
 * Keep end spots' move (`followKeepAt`'s, step 4's target rule): the one move every one of
 * `sorted` is in at `beat` (the playhead), or null, when Follow doesn't offer Keep end spots
 */
async function keptMoveAt(
    ctx: CommandContext,
    sorted: readonly number[],
    beat: number,
): Promise<{ timelineId: number; start: number; end: number } | null> {
    const move = await groupMoveAt(ctx.db, sorted, beat);
    return move.kind === "move"
        ? { timelineId: move.timelineId, start: move.start, end: move.end }
        : null;
}

/** The person's Follow for `params`, as `TrailDragInput`, with what it reads checked; or why not */
// eslint-disable-next-line max-lines-per-function, complexity
async function followInput(
    { performers: ids, trail, leader, spacing_steps, ends }: SetFollowParams,
    resolved: ResolvedWhen,
    ctx: CommandContext,
): Promise<TrailDragInput | CommandRefusal> {
    const { selection, pageBoxes } = resolved.state;
    // Nothing selected: no page, as the other path tools say
    if (selection.kind === "none")
        return timelineRefusal(new TimelineEditRefusedError("noTimeline"));
    // The window Follow drags a trail in: the page, as the tool takes it from the start flag and
    // the playhead (in Basic, the page box at the playhead)
    const window = followWindowIn({ selection, pageBoxes }, isBasicMode());
    if (!window)
        return refuse(
            "edit_refused",
            tolgee.t("commands.paths.refusals.noWindow"),
            { param: "when" },
        );
    const named = await performersRefusal(ids, ctx);
    if (named) return named;
    if (leader !== undefined && !ids.includes(leader))
        return refuse(
            "invalid_params",
            tolgee.t("commands.setFollow.leaderNotInLine"),
            { param: "leader", ids: [leader] },
        );
    const field = await fieldProperties();
    const settled = await settledResolver();
    if ("refusal" in settled) return settled.refusal;
    const { resolver } = settled;
    const sorted = [...ids].sort((a, b) => a - b);

    // What Follow asks when it opens, before anything is drawn (`openFollowTool`): the line at the
    // start flag, the leader it offers there, and From trail's refusals for it, a line that
    // already follows a trail or has a path among them, whichever Ends is picked after
    const offered = await offeredLeader(ctx, resolver, sorted, window);
    if (offered === null)
        return refuse(
            "edit_refused",
            tolgee.t("commands.paths.refusals.notFitted"),
            { param: "performers" },
        );
    const opening = await trailDragRefusalFor(
        ctx.db,
        window,
        sorted,
        offered,
        "trail",
    );
    if (opening) return agentRefusal(opening);

    // Keep end spots follows into the move every one of them is in at the playhead (the page's
    // end), offered only when there is one; its line is where that move starts, so the leader it
    // offers is read over the move (`followKeepAt`), else the one at the start flag
    const playhead = selection.kind === "range" ? selection.end : 0;
    const kept =
        ends === "keep" ? await keptMoveAt(ctx, sorted, playhead) : null;
    if (ends === "keep" && !kept)
        return refuse(
            "edit_refused",
            tolgee.t("commands.paths.refusals.noSpots"),
            { param: "ends" },
        );
    const leaderId =
        leader ??
        (kept ? await offeredLeader(ctx, resolver, sorted, kept) : null) ??
        offered;
    return {
        window,
        marcherIds: sorted,
        leaderId,
        points: pointsInField(trail, field),
        spacing:
            spacing_steps === undefined
                ? { kind: "keep" }
                : { kind: "even", steps: spacing_steps },
        step: field.pixelsPerStep,
        ends: ends ?? "trail",
        keepMove: kept?.timelineId ?? null,
    };
}

async function runSetFollow(
    params: SetFollowParams,
    ctx: CommandContext,
): Promise<CommandResult> {
    const resolved = await resolveWhen(params.when, ctx.db);
    if ("refusal" in resolved) return resolved.refusal;
    const at = targetOf(resolved);
    const input = await followInput(params, resolved, ctx);
    if ("ok" in input) return input;
    const count = input.marcherIds.length;
    // The write's own refusals, asked of the show without writing, so a dry run says what the
    // write would (the revision check keeps the write on the show they were asked of)
    const refusal = await trailDragInputRefusal(ctx.db, input);
    if (refusal) return agentRefusal(refusal);
    if (ctx.dryRun)
        return succeed(
            tolgee.t("commands.setFollow.summaryDryRun", { count }),
            {
                target: at,
                changed: { marchers: [...input.marcherIds] },
                dryRun: true,
            },
        );
    const written = await writeStep(
        ctx,
        "dragTrail",
        withPathRefusals((tx) => dragTrailInTransaction(tx, input)),
        { marcherParam: "performers" },
    );
    if ("refusal" in written) return written.refusal;
    const { result } = written;
    return succeed(tolgee.t("commands.setFollow.summary", { count }), {
        target: at,
        changed: {
            marchers: [...input.marcherIds],
            ...(result.recipeId !== undefined
                ? { shapes: [result.recipeId] }
                : {}),
        },
    });
}

export const setFollowCommand: CommandDefinition<SetFollowParams> = {
    id: "setFollow",
    params,
    writes: true,
    forAgents: {
        name: "set_follow",
        titleKey: "commands.setFollow.title",
        descriptionKey: "commands.setFollow.description",
        destructive: true,
        idempotent: false,
    },
    stepLabel: () => tolgee.t("commands.setFollow.step"),
    stepPage: ({ when }) => ("page" in when ? when.page : null),
    run: runSetFollow,
};
