import { z } from "zod";
import tolgee from "@/global/singletons/Tolgee";
import { queryClient } from "@/global/queryClient";
import { refuse } from "@/commands/runCommand";
import { withShowParam } from "@/commands/registry";
import { locateStep, stepInGroup } from "@/db-functions/historySteps";
import { runAgentUndo } from "@/hooks/queries/useHistory";
import { getIsPlaying } from "@/stores/IsPlayingStore";
import { isPreviewMode } from "@/stores/PreviewModeStore";
import {
    checkAgentParams,
    jsonSchemaOf,
    listingOf,
    showSchema,
    toolRefusalSchema,
    type AgentToolSpec,
} from "../agentTool";

/**
 * `undo_my_last_change` (ADR 0022 §5): an agent undoes its own newest step, named by the `step`
 * id its write returned, only while that step is the newest still applied. Refused, first match
 * wins: `unknown_step`, `already_undone`, `not_newest_step`. There is no agent redo.
 */

const params = z
    .object({
        step: z
            .string()
            .min(1)
            .max(200)
            .describe("The `step` id from the result of your write to undo."),
    })
    .strict();

const output = z.discriminatedUnion("ok", [
    z
        .object({
            ok: z.literal(true),
            summary: z.string(),
            show: showSchema,
            /** What the undone step was called */
            undone: z.string().nullable(),
        })
        .strict(),
    toolRefusalSchema,
]);

const REFUSAL_KEYS = {
    unknown_step: "agents.refusals.unknownStep",
    already_undone: "agents.refusals.alreadyUndone",
    not_newest_step: "agents.refusals.notNewestStep",
} as const;

export function undoTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "undo_my_last_change",
            titleKey: "agents.tools.undo.title",
            descriptionKey: "agents.tools.undo.description",
            input: withShowParam(jsonSchemaOf(params, "input")),
            output,
            readOnly: false,
            destructive: true,
            idempotent: false,
        }),
        output,
        takesShow: true,
        run: async (args, { signal }) => {
            // An undo writes: like any agent write, not while playing or in Preview
            if (isPreviewMode())
                return {
                    result: refuse(
                        "read_only_view",
                        tolgee.t("commands.refusals.readOnlyView"),
                    ),
                };
            if (getIsPlaying())
                return {
                    result: refuse(
                        "playing",
                        tolgee.t("commands.refusals.playing"),
                    ),
                };
            const parsed = checkAgentParams(params, args);
            if ("refusal" in parsed) return { result: parsed.refusal };
            if (signal.aborted)
                return {
                    result: refuse(
                        "cancelled",
                        tolgee.t("commands.refusals.cancelled"),
                    ),
                };
            const location = locateStep(parsed.data.step);
            const label =
                location.where === "unknown"
                    ? null
                    : (stepInGroup(location.where, location.group)?.label ??
                      null);
            const undone = await runAgentUndo(parsed.data.step, queryClient);
            if (!undone.ok)
                return {
                    result: refuse(
                        undone.code,
                        tolgee.t(REFUSAL_KEYS[undone.code]),
                    ),
                };
            if (undone.response.failure)
                return {
                    result: refuse(
                        "internal_error",
                        tolgee.t("commands.refusals.internalError"),
                    ),
                };
            return {
                result: {
                    ok: true,
                    summary: tolgee.t("agents.tools.undo.summary"),
                    undone: label,
                },
            };
        },
    };
}
