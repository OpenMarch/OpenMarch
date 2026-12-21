import { z } from "zod";
import tolgee from "@/global/singletons/Tolgee";
import { queryClient } from "@/global/queryClient";
import { idSchema } from "@/agents/agentIds";
import { allItemsQueryOptions } from "@/hooks/queries/useItems";
import { getSelectedMarchers } from "@/stores/SelectedMarchersStore";
import { runPositionEdit, type PositionRecord } from "./positionEdit";
import { whenSchema } from "./when";
import type { CommandDefinition } from "./types";

const marcherId = idSchema("m");

const params = z
    .object({
        marchers: z
            .array(marcherId)
            .length(2)
            .refine(([a, b]) => a !== b, {
                message: "two different marchers",
            })
            .describe(
                "The two marchers (or props) to swap, by id like m_41. Each takes the other's position.",
            ),
        when: whenSchema
            .optional()
            .describe(
                "Where to swap them: a page (by id), or the person's time selection as you read it with get_context (its `context` token). On a page, they swap their positions at the end of that page.",
            ),
    })
    .strict();

export type SwapMarchersParams = z.infer<typeof params>;

/**
 * The selected marchers a swap acts on: the selection without the locked items, which stay where
 * they are (props epic, fork #1239), as `useUnlockedOnly` gives the handlers
 */
function unlockedSelection(): number[] {
    const items = queryClient.getQueryData(allItemsQueryOptions().queryKey);
    const locked = new Set(
        (items ?? []).filter((i) => i.locked).map((i) => i.marcher_id),
    );
    return getSelectedMarchers()
        .map((m) => m.id)
        .filter((id) => !locked.has(id));
}

/**
 * **Swap marchers** (fork #1503's reference selection edit): two marchers exchange positions where
 * the timeline's selection edits (UI-9 Editing: the selected move's end, or the homes), as one
 * undo step. The person's surfaces swap the two selected.
 *
 * For agents (fork #1600) it takes `when`: a page, or the person's time selection as the agent
 * read it (`get_context`'s token), so the person's own timeline never steers an agent's call (ADR
 * 0022 §3). The person's surfaces leave `when` out and swap where their timeline edits.
 */
export const swapMarchersCommand: CommandDefinition<SwapMarchersParams> = {
    id: "swapMarchers",
    actionId: "swapMarchers",
    params,
    writes: true,
    forAgents: {
        name: "swap_marchers",
        titleKey: "commands.swapMarchers.title",
        descriptionKey: "commands.swapMarchers.description",
        destructive: true,
        idempotent: false,
        required: ["when"],
    },
    fromSelection: () => ({ marchers: unlockedSelection() }),
    stepPage: ({ when }) => (when && "page" in when ? when.page : null),
    run: async ({ marchers, when }, ctx) =>
        runPositionEdit(
            {
                marchers,
                when,
                // Each takes the other's position
                compute: (records) => {
                    const [a, b] = records as [PositionRecord, PositionRecord];
                    return [
                        { marcher_id: a.marcher_id, x: b.x, y: b.y },
                        { marcher_id: b.marcher_id, x: a.x, y: a.y },
                    ];
                },
                // A swap trades places, so a placed shape's spot goes with it (#1699)
                trades: new Map([
                    [marchers[0], marchers[1]],
                    [marchers[1], marchers[0]],
                ]),
                param: "marchers",
                summary: {
                    done: tolgee.t("commands.swapMarchers.summary"),
                    dryRun: tolgee.t("commands.swapMarchers.summaryDryRun"),
                },
            },
            ctx,
        ),
};
