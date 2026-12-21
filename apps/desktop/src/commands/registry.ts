import { z } from "zod";
import tolgee from "@/global/singletons/Tolgee";
import { getActionDefinition } from "@/shortcuts/definitions";
import { configureFieldCommand } from "./configureField";
import {
    addPagesCommand,
    editPagesCommand,
    movePageFlagCommand,
    splitPageCommand,
} from "./pages";
import { deletePagesCommand } from "./pageDeletes";
import {
    deleteMovesCommand,
    mergeMoveCommand,
    renameMoveCommand,
    retimeMoveCommand,
    splitMarchersOutCommand,
    splitMoveCommand,
} from "./moveEdits";
import { setTempoCommand } from "./setTempo";
import { setTimeSignatureCommand } from "./setTimeSignature";
import { deleteCountsCommand, insertCountsCommand } from "./countEdits";
import {
    editMeasureCommand,
    setAudioOffsetCommand,
    setHeldCountsCommand,
} from "./musicEdits";
import { editPropsCommand } from "./editProps";
import {
    addPitEquipmentCommand,
    addPropsCommand,
    applyPitPresetCommand,
    removePropsCommand,
} from "./props";
import { addMarchersCommand, removeMarchersCommand } from "./marchers";
import { editMarchersCommand } from "./editMarchers";
import { editTagsCommand, tagMarchersCommand } from "./tags";
import {
    arrangePerformersCommand,
    movePerformersCommand,
    placePerformersCommand,
} from "./arrange";
import { clearPositionsCommand, copyPositionsCommand } from "./neighborPages";
import {
    defineAsShownCommand,
    setHoldCommand,
    setHoldEndCommand,
    setHoldStyleCommand,
    splitHoldCommand,
    unsetKeyframesCommand,
} from "./holds";
import { agentIdOverride } from "@/agents/agentIds";
import { agentText } from "@/agents/agentText";
import { agentCommandResultSchema } from "./result";
import { swapMarchersCommand } from "./swapMarchers";
import { CUE_COMMANDS } from "./cues";
import { placeShapeCommand } from "./placeShape";
import { editShapeCommand } from "./editShape";
import { ungroupShapeCommand } from "./ungroupShape";
import { removePathCommand, setPathCommand } from "./paths";
import { setFollowCommand } from "./follow";
import { setMarcherOrderCommand } from "./marcherOrder";
import { setVenueCommand } from "./setVenue";
import type { AnyCommand } from "./types";

/**
 * Every command (fork #1503). A command flagged `forAgents` is an agent tool (ADR 0022 §3); a
 * command is flagged only once it has typed parameters, returns a result, runs headless and has
 * tests. The registry's actions that run one name it in the command (`actionId`).
 */
export const COMMANDS: readonly AnyCommand[] = [
    swapMarchersCommand,
    configureFieldCommand,
    addPagesCommand,
    splitPageCommand,
    deletePagesCommand,
    splitMoveCommand,
    mergeMoveCommand,
    setTempoCommand,
    setTimeSignatureCommand,
    insertCountsCommand,
    deleteCountsCommand,
    editMeasureCommand,
    setHeldCountsCommand,
    setAudioOffsetCommand,
    arrangePerformersCommand,
    movePerformersCommand,
    placePerformersCommand,
    clearPositionsCommand,
    copyPositionsCommand,
    ...CUE_COMMANDS,
    setHoldCommand,
    setHoldStyleCommand,
    setHoldEndCommand,
    splitHoldCommand,
    defineAsShownCommand,
    unsetKeyframesCommand,
    editPropsCommand,
    addPropsCommand,
    addPitEquipmentCommand,
    applyPitPresetCommand,
    removePropsCommand,
    addMarchersCommand,
    removeMarchersCommand,
    editMarchersCommand,
    tagMarchersCommand,
    editTagsCommand,
    placeShapeCommand,
    editShapeCommand,
    ungroupShapeCommand,
    setPathCommand,
    removePathCommand,
    setFollowCommand,
    setMarcherOrderCommand,
    editPagesCommand,
    movePageFlagCommand,
    splitMarchersOutCommand,
    retimeMoveCommand,
    renameMoveCommand,
    deleteMovesCommand,
    setVenueCommand,
];

/** The commands agents may call: only those flagged `forAgents` */
export function agentCommands(): AnyCommand[] {
    return COMMANDS.filter((command) => command.forAgents !== undefined);
}

/** A JSON Schema, as `z.toJSONSchema` writes it */
export type JsonSchema = Record<string, unknown>;

/** An agent tool as MCP lists it (`tools/list`), for #1504's server */
export interface AgentTool {
    readonly name: string;
    readonly title: string;
    readonly description: string;
    readonly inputSchema: JsonSchema;
    readonly outputSchema: JsonSchema;
    readonly annotations: {
        readonly readOnlyHint: boolean;
        readonly destructiveHint: boolean;
        readonly idempotentHint: boolean;
        readonly openWorldHint: false;
    };
}

const SCHEMA_TARGET = { target: "draft-2020-12" } as const;

/**
 * The `show` parameter every write tool takes (ADR 0022 §4 "Which show"): the id of the show the
 * agent last read. The renderer checks it before anything else runs.
 */
export const SHOW_PARAM = "show";
export const SHOW_PARAM_SCHEMA = {
    type: "string",
    description: "The open show's id, `show.id` from any result.",
} as const;

/**
 * The optional `expect_revision` parameter every write tool takes (fork #1600): the show's
 * revision when the agent read what this change depends on. The renderer refuses the call with
 * `stale_revision` when the show has changed since.
 */
export const REVISION_PARAM = "expect_revision";
export const REVISION_PARAM_SCHEMA = {
    type: "integer",
    description:
        "Optional. `show.revision` from the read this change depends on; refused with stale_revision if the show changed since.",
} as const;

/** `schema` (an object's JSON Schema) with the required `show` and optional `expect_revision` */
export function withShowParam(schema: JsonSchema): JsonSchema {
    const properties = (schema.properties ?? {}) as Record<string, unknown>;
    const required = Array.isArray(schema.required)
        ? (schema.required as string[])
        : [];
    return {
        ...schema,
        properties: {
            [SHOW_PARAM]: SHOW_PARAM_SCHEMA,
            [REVISION_PARAM]: REVISION_PARAM_SCHEMA,
            ...properties,
        },
        required: [SHOW_PARAM, ...required.filter((r) => r !== SHOW_PARAM)],
    };
}

/**
 * The output schema every command shares: one object, `ok` telling success from refusal (ADR
 * 0022 §6). MCP wants `type: "object"` at the root, which a union doesn't say by itself.
 */
export function commandOutputSchema(): JsonSchema {
    return {
        type: "object",
        ...z.toJSONSchema(agentCommandResultSchema, SCHEMA_TARGET),
    };
}

/**
 * `command`'s agent tool: its name, its title in the app's language, its description in English
 * (saying when it is Expert-only), the JSON Schema 2020-12 of its parameters and its result, and the behavior hints
 * from the registry, never set by hand (ADR 0022, Implementation notes > Tools and results).
 * Undefined for a command that isn't flagged.
 */
export function agentToolOf(command: AnyCommand): AgentTool | undefined {
    const forAgents = command.forAgents;
    if (!forAgents) return undefined;
    const expertOnly =
        command.expertOnly === true ||
        (command.actionId !== undefined &&
            getActionDefinition(command.actionId).expertOnly === true);
    // The description is for the agent's model: English (`agentText`); the title is shown to the
    // person in their agent app, in their language
    const description = agentText(forAgents.descriptionKey);
    return {
        name: forAgents.name,
        title: tolgee.t(forAgents.titleKey),
        description: expertOnly
            ? `${description} ${agentText("commands.agents.expertOnlyNote")}`
            : description,
        inputSchema: inputSchemaOf(command),
        outputSchema: commandOutputSchema(),
        annotations: {
            readOnlyHint: !command.writes,
            destructiveHint: command.writes && forAgents.destructive,
            idempotentHint: forAgents.idempotent,
            openWorldHint: false,
        },
    };
}

/** A command's parameters as an agent tool takes them: a write also takes `show` */
function inputSchemaOf(command: AnyCommand): JsonSchema {
    const schema = z.toJSONSchema(command.params, {
        ...SCHEMA_TARGET,
        io: "input",
        // Ids as agents give them: `m_41`, `pg_31` (agents/agentIds.ts)
        override: agentIdOverride,
    }) as JsonSchema;
    // Parameters the person's surfaces may leave out but an agent must give (`when`)
    const agentRequired = command.forAgents?.required ?? [];
    if (agentRequired.length > 0) {
        const required = Array.isArray(schema.required)
            ? (schema.required as string[])
            : [];
        schema.required = [
            ...required,
            ...agentRequired.filter((name) => !required.includes(name)),
        ];
    }
    return command.writes ? withShowParam(schema) : schema;
}

/** Every agent tool, in registry order */
export function agentTools(): AgentTool[] {
    return agentCommands()
        .map(agentToolOf)
        .filter((tool): tool is AgentTool => tool !== undefined);
}
