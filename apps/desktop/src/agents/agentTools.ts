import { agentCommands, agentToolOf } from "@/commands/registry";
import { agentCommandResultSchema } from "@/commands/result";
import { refuse, runCommand } from "@/commands/runCommand";
import type { AnyCommand } from "@/commands/types";
import type { AgentToolSpec } from "./agentTool";
import { agentText } from "./agentText";
import { decodeAgentIds } from "./agentIds";
import { agentRefusal, agentResult, idRefusal } from "./agentResults";
import { appRequestTools } from "./tools/appRequestTools";
import { contextTools } from "./tools/contextTools";
import { runChecksTool } from "./tools/checkTools";
import { listCuesTool } from "./tools/cueTools";
import { exportTools } from "./tools/exportTools";
import {
    applyPitPresetTool,
    removeMarchersTool,
    removePropsTool,
} from "./tools/marcherRequestTools";
import { getMotionTool } from "./tools/motionTools";
import {
    deleteMovesTool,
    deletePagesTool,
    listMovesTool,
} from "./tools/moveTools";
import { getMusicTool } from "./tools/musicTools";
import { listShapesTool } from "./tools/shapeTools";
import { pagePreviewTool } from "./tools/pagePreview";
import { readTools } from "./tools/readTools";
import { requestLifecycleTools } from "./tools/requestTools";
import { sessionTools } from "./tools/sessionTools";
import { settingsTools } from "./tools/settingsTools";
import { configureShowSettingsTool } from "./tools/showSettingsTools";
import { undoTool } from "./tools/undoTool";
import { get3dSetupTool } from "./tools/view3dTools";

/**
 * Every tool agents see (ADR 0022 §3), the same for the whole run of the app whatever the mode, the
 * open show or the caller: the read tools, the context and history tools, the page preview, the
 * registry's commands flagged for agents, and `undo_my_last_change`. There is no generic "run
 * commands", script, SQL or action-by-name tool.
 */

/**
 * The first parameter an agent must give (`ForAgents.required`) that it left out. The person's
 * surfaces may leave it out; an agent may not, so its schema lists it and this enforces it.
 */
function missingRequired(
    command: AnyCommand,
    args: unknown,
): string | undefined {
    const given =
        typeof args === "object" && args !== null
            ? (args as Record<string, unknown>)
            : {};
    return command.forAgents?.required?.find(
        (name) => given[name] === undefined || given[name] === null,
    );
}

/**
 * A registry command as an agent tool: it runs through `runCommand` on the agent surface, its ids
 * decoded from the agent's prefixed strings on the way in and encoded on the way out
 */
function commandTool(command: AnyCommand): AgentToolSpec | undefined {
    const listing = agentToolOf(command);
    if (!listing) return undefined;
    return {
        listing,
        output: agentCommandResultSchema,
        takesShow: command.writes,
        ...(command.forAgents?.requiresPerson ? { requiresPerson: true } : {}),
        run: async (args, { agent, signal }) => {
            const decoded = decodeAgentIds(command.params, args);
            if ("error" in decoded)
                return {
                    result: idRefusal(
                        decoded.error.path,
                        decoded.error.kind,
                        agentText("commands.refusals.invalidParams", {
                            param: decoded.error.path,
                        }),
                    ),
                };
            const missing = missingRequired(command, decoded.value);
            if (missing)
                return {
                    result: agentRefusal(
                        refuse(
                            "invalid_params",
                            agentText("commands.refusals.invalidParams", {
                                param: missing,
                            }),
                            { param: missing },
                        ),
                        command.params,
                    ),
                };
            const outcome = await runCommand(command, decoded.value, {
                surface: "agent",
                signal,
                agent,
            });
            return {
                result: agentResult(outcome.result, command.params),
                ...(outcome.revision === undefined
                    ? {}
                    : { revision: outcome.revision }),
            };
        },
    };
}

export function allAgentTools(): AgentToolSpec[] {
    return [
        ...readTools(),
        getMusicTool(),
        getMotionTool(),
        listCuesTool(),
        listShapesTool(),
        listMovesTool(),
        runChecksTool(),
        get3dSetupTool(),
        ...contextTools(),
        ...settingsTools(),
        configureShowSettingsTool(),
        ...sessionTools(),
        ...requestLifecycleTools(),
        ...appRequestTools(),
        removeMarchersTool(),
        removePropsTool(),
        applyPitPresetTool(),
        deleteMovesTool(),
        deletePagesTool(),
        ...exportTools(),
        pagePreviewTool(),
        ...agentCommands()
            .map(commandTool)
            .filter((tool): tool is AgentToolSpec => tool !== undefined),
        undoTool(),
    ];
}
