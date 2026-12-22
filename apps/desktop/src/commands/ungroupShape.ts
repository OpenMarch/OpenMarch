import { z } from "zod";
import tolgee from "@/global/singletons/Tolgee";
import { idSchema } from "@/agents/agentIds";
import { showRevision } from "@/agents/showRevision";
import { saveShapeRecipeInTransaction } from "@/db-functions/shapeRecipes";
import { withoutLockedMarchers } from "@/timeline/basicLocks";
import { basicLockedRefusal } from "@/timeline/timelineEditRefusals";
import {
    planCanvasEdit,
    TimelineNotReadyError,
} from "@/timeline/timelineCoordinateWrites";
import {
    timelineResolverSettled,
    useTimelineResolverStore,
} from "@/timeline/timelineStore";
import { carriedOnto } from "@/shapes/placed/commitBox";
import { invalidatePlacedBoxes } from "@/shapes/placed/placedBoxStore";
import { UNGROUPED_RECIPE } from "@/shapes/placed/ungroupShape";
import { writePlacementIn } from "@/shapes/tool/shapePlacement";
import { refuse, succeed } from "./runCommand";
import {
    agentKindOf,
    ChangedSinceRead,
    partlyHeldRefusal,
    readPlacedShapesAt,
    shapeMemberRefusal,
} from "./shapeHelpers";
import { timelineRefusal } from "./timelineRefusals";
import { resolveWhen, targetOf, whenSchema } from "./when";
import { writeStep } from "./writeStep";
import type { CommandResult } from "./result";
import type { CommandContext, CommandDefinition } from "./types";

/**
 * **Ungroup a shape** for agents: keeps every marcher where it stands and stops treating them as
 * a placed shape, as one undo step, matching `shapes/placed/ungroupShape.ts`:
 *
 * - On the shape's own page (or an edit window reaching back over its move), its recipe becomes an
 *   ungrouped mark (`UNGROUPED_RECIPE`) in place, so no earlier shape over the same spots shows
 *   again there and later pages holding the form follow.
 * - On a later page it is carried onto, its members are set where they stand in that page's move
 *   with an ungrouped mark, so earlier pages keep the shape and this page and later ones drop it.
 */

const params = z
    .object({
        shape: idSchema(
            "sh",
            "The placed shape's id like sh_7, from list_shapes or place_shape.",
        ),
        when: whenSchema.describe(
            "Where the shape stands: a page (by id) or the person's time selection as read with get_context.",
        ),
    })
    .strict();

export type UngroupShapeParams = z.infer<typeof params>;

// eslint-disable-next-line max-lines-per-function
async function runUngroupShape(
    { shape, when }: UngroupShapeParams,
    ctx: CommandContext,
): Promise<CommandResult> {
    const resolved = await resolveWhen(when, ctx.db);
    if ("refusal" in resolved) return resolved.refusal;
    const target = targetOf(resolved);
    const plan = planCanvasEdit(resolved.state);
    if (!plan.ok) return timelineRefusal(plan.error);

    const revision = ctx.revisionAtStart ?? showRevision();
    await timelineResolverSettled();
    const resolver = useTimelineResolverStore.getState().resolver;
    if (!resolver) return timelineRefusal(new TimelineNotReadyError());

    const boxes = await readPlacedShapesAt(ctx.db, plan.beat, resolver);
    const box = boxes.find((b) => b.recipe.id === shape);
    if (!box)
        return refuse(
            "not_found",
            tolgee.t("commands.refusals.notFound", { param: "shape" }),
            { param: "shape", ids: [shape] },
        );

    const carried = carriedOnto(plan, box);
    if (carried) {
        const memberIds = box.recipe.members.map((m) => m.marcherId);
        const basicLocked = withoutLockedMarchers(
            plan.target,
            memberIds.map((marcherId) => ({ marcherId })),
        ).locked;
        if (basicLocked.length > 0)
            return shapeMemberRefusal(
                timelineRefusal(basicLockedRefusal(basicLocked)),
            );
        const heldRefusal = await partlyHeldRefusal(ctx.db, memberIds, plan);
        if (heldRefusal) return heldRefusal;
    }

    const kind = agentKindOf(box);
    const count = box.recipe.members.length;
    if (ctx.dryRun)
        return succeed(
            tolgee.t(
                carried
                    ? "commands.ungroupShape.summaryCarriedDryRun"
                    : "commands.ungroupShape.summaryDryRun",
                { kind, count },
            ),
            {
                target,
                changed: carried
                    ? { ended_shapes: [box.recipe.id] }
                    : { removed_shapes: [box.recipe.id] },
                dryRun: true,
            },
        );

    if (carried) {
        try {
            await writePlacementIn(
                {
                    recipe: UNGROUPED_RECIPE,
                    members: box.recipe.members,
                    setAll: true,
                },
                {
                    database: ctx.db,
                    plan,
                    keepPlayhead: true,
                    quiet: true,
                    beforeWrite: () => {
                        if (showRevision() !== revision)
                            throw new ChangedSinceRead();
                    },
                },
            );
        } catch (error) {
            if (ctx.committed()) throw error;
            if (error instanceof ChangedSinceRead)
                return refuse(
                    "stale_revision",
                    tolgee.t("commands.refusals.changedWhilePlanning"),
                );
            return shapeMemberRefusal(timelineRefusal(error));
        }
        if (!ctx.committed())
            return succeed(tolgee.t("commands.results.unchanged"), {
                target,
                changed: { ended_shapes: [] },
            });
        await timelineResolverSettled();
    } else {
        const outcome = await writeStep(ctx, "ungroupShape", async (tx) => {
            await saveShapeRecipeInTransaction({
                tx,
                timelineId: box.recipe.timelineId,
                recipe: UNGROUPED_RECIPE,
                members: box.recipe.members,
                replaces: box.recipe.id,
            });
        });
        if ("refusal" in outcome) return outcome.refusal;
        invalidatePlacedBoxes();
    }

    return succeed(
        tolgee.t(
            carried
                ? "commands.ungroupShape.summaryCarried"
                : "commands.ungroupShape.summary",
            { kind, count },
        ),
        {
            target,
            changed: carried
                ? { ended_shapes: [box.recipe.id] }
                : { removed_shapes: [box.recipe.id] },
        },
    );
}

export const ungroupShapeCommand: CommandDefinition<UngroupShapeParams> = {
    id: "ungroupShape",
    actionId: "shapeUngroup",
    params,
    writes: true,
    forAgents: {
        name: "ungroup_shape",
        titleKey: "commands.ungroupShape.title",
        descriptionKey: "commands.ungroupShape.description",
        destructive: true,
        idempotent: false,
    },
    stepLabel: () => tolgee.t("commands.ungroupShape.step"),
    stepPage: ({ when }) => ("page" in when ? when.page : null),
    run: runUngroupShape,
};
