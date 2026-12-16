import { z } from "zod";
import tolgee from "@/global/singletons/Tolgee";
import {
    clearMarcherOrderInTransaction,
    setMarcherOrderInTransaction,
} from "@/db-functions/marcherOrder";
import { rememberedOrderAt } from "@/db-functions/rememberedOrder";
import {
    orderToClearAt,
    reversedOrderAt,
} from "@/pathways/marcherOrderCommands";
import type { XY } from "@/pathways/orderSweep";
import { editingPositionAt } from "@/timeline/timelineIsolationPlan";
import { refuse, succeed } from "./runCommand";
import { whenSchema } from "./when";
import { writeStep } from "./writeStep";
import {
    performerIds,
    performersRefusal,
    resolvePathWhen,
    settledResolver,
} from "./paths";
import type { CommandResult } from "./result";
import type { CommandContext, CommandDefinition } from "./types";

/**
 * **A line's order** for agents (fork #1600, pathways step 4g): the person's Set order, Reverse
 * order and Clear order on the toolbar's Paths tab. Each writes an order mark said about one beat,
 * the same mark the person's action writes (`setMarcherOrderInTransaction`,
 * `clearMarcherOrderInTransaction`), as one undo step. Where the person's is said about the
 * playhead, an agent's is said about the end of the page its `when` names, where the marchers
 * stand in the line. Reverse and Clear ask the same questions as the person's (`reversedOrderAt`,
 * `orderToClearAt`), so they keep, turn round or clear the same order.
 */

const ACTIONS = ["set", "reverse", "clear"] as const;

const params = z
    .object({
        action: z
            .enum(ACTIONS)
            .describe(
                "`set`: the line's order becomes `performers` as listed, the leader first. `reverse`: the order they have now (set, or else guessed from where they stand) turned round, so the last leads. `clear`: forget the order set for them, so it is guessed from where they stand again.",
            ),
        performers: performerIds(
            2,
            "The marchers of the line, by id like m_41, two or more. For `set`, in order from the leader to the last.",
        ),
        when: whenSchema.describe(
            "Where: a page (by id), or the person's time selection as you read it with get_context (its `context` token). The order is said about the end of that page, where the marchers stand in the line, and holds until a later shape takes them.",
        ),
    })
    .strict();

export type SetMarcherOrderParams = z.infer<typeof params>;

const STEP_NAME = {
    set: "setMarcherOrder",
    reverse: "reverseMarcherOrder",
    clear: "clearMarcherOrder",
} as const;

// eslint-disable-next-line max-lines-per-function
async function runSetMarcherOrder(
    { action, performers: ids, when }: SetMarcherOrderParams,
    ctx: CommandContext,
): Promise<CommandResult> {
    // The beat the order is said about: where the person's playhead stands on that page, its end
    // (Home's is 0; with nothing selected there's no page, refused as the other path tools refuse)
    const where = await resolvePathWhen(when, ctx);
    if ("refusal" in where) return where.refusal;
    const { beat, target } = where;
    const named = await performersRefusal(ids, ctx);
    if (named) return named;
    const settled = await settledResolver();
    if ("refusal" in settled) return settled.refusal;
    const sorted = [...ids].sort((a, b) => a - b);
    // Where each stands there, as the person's order actions read it
    const at = new Map<number, XY>();
    for (const id of sorted) {
        try {
            const [x, y] = editingPositionAt(settled.resolver, id, beat);
            at.set(id, { x, y });
        } catch {
            // Not in the show at this beat
        }
    }
    const unchanged = (key: string) =>
        succeed(tolgee.t(key), {
            target,
            changed: { marchers: [] },
            ...(ctx.dryRun ? { dryRun: true } : {}),
        });

    // What each action keeps, asked as the person's action asks it
    let order: number[] | null = null;
    if (action === "set") {
        order = [...ids];
        const remembered = await rememberedOrderAt(ctx.db, sorted, beat);
        if (
            remembered &&
            remembered.length === order.length &&
            remembered.every((id, i) => id === order![i])
        )
            return unchanged("commands.setMarcherOrder.unchanged");
    } else if (action === "reverse") {
        order = await reversedOrderAt(ctx.db, sorted, beat, at);
        if (!order)
            return refuse(
                "edit_refused",
                tolgee.t("commands.setMarcherOrder.noneToReverse"),
                { param: "performers" },
            );
    } else if (!(await orderToClearAt(ctx.db, sorted, beat)))
        return unchanged("commands.setMarcherOrder.noneToClear");

    const changed = order ?? sorted;
    if (ctx.dryRun)
        return succeed(
            tolgee.t("commands.setMarcherOrder.summaryDryRun", { action }),
            { target, changed: { marchers: changed }, dryRun: true },
        );
    const written = await writeStep(
        ctx,
        STEP_NAME[action],
        async (tx) => {
            if (order)
                await setMarcherOrderInTransaction(tx, { beat, order, at });
            else
                await clearMarcherOrderInTransaction(tx, {
                    beat,
                    marcherIds: sorted,
                });
            return null;
        },
        { marcherParam: "performers" },
    );
    if ("refusal" in written) return written.refusal;
    return succeed(tolgee.t("commands.setMarcherOrder.summary", { action }), {
        target,
        changed: { marchers: changed },
    });
}

export const setMarcherOrderCommand: CommandDefinition<SetMarcherOrderParams> =
    {
        id: "setLineOrder",
        params,
        writes: true,
        forAgents: {
            name: "set_marcher_order",
            titleKey: "commands.setMarcherOrder.title",
            descriptionKey: "commands.setMarcherOrder.description",
            destructive: true,
            // Reverse twice turns the line back
            idempotent: false,
        },
        stepLabel: ({ action }) =>
            tolgee.t("commands.setMarcherOrder.step", { action }),
        stepPage: ({ when }) => ("page" in when ? when.page : null),
        run: runSetMarcherOrder,
    };
