import { z } from "zod";
import tolgee from "@/global/singletons/Tolgee";
import { checkParams } from "@/commands/runCommand";
import { agentRefusalSchema, type AgentRefusal } from "@/commands/result";
import { agentIdOverride, decodeAgentIds } from "./agentIds";
import { agentRefusal, idRefusal } from "./agentResults";
import { agentText } from "./agentText";
import type { AgentImage, AgentJsonSchema, AgentToolListing } from "./protocol";
import type { OpenShow } from "./openShow";

/**
 * An agent tool as the renderer runs it (ADR 0022 §3): a registry command flagged for agents, or
 * one of the three kinds outside the registry (the read tools, `render_page_preview` and
 * `undo_my_last_change`). The dispatcher (`runAgentCall`) makes the checks every tool shares; the
 * tool makes its own.
 */

export interface AgentToolContext {
    /** The agent's name as the app shows it */
    readonly agent: string;
    /**
     * Who is asking, as main knows it (`AgentCall.requester`), never the name the agent reports:
     * request limits go by this (fork #1654)
     */
    readonly requester: string;
    readonly signal: AbortSignal;
    /** The open show; null only for a tool that works with none (`worksWithoutShow`) */
    readonly show: OpenShow | null;
}

/** A tool's JSON result, before the dispatcher adds the show */
export type AgentToolResult = { readonly ok: boolean } & Record<
    string,
    unknown
>;

export interface AgentToolOutput {
    readonly result: AgentToolResult;
    readonly image?: AgentImage;
    /** A write's revision right after it committed (`runCommand`), for `show.revision` */
    readonly revision?: number;
}

export interface AgentToolSpec {
    readonly listing: AgentToolListing;
    /** Its output schema, the same one listed: every result is checked against it */
    readonly output: z.ZodType;
    /** Takes the open show's id as `show`, checked before anything else (writes and undo) */
    readonly takesShow: boolean;
    /** Runs with no show open (`create_show`, #1505) */
    readonly worksWithoutShow?: boolean;
    /**
     * Asks the person before anything happens (council plan 2026-12-11: mobile upload, removing
     * unused assets, Basic and Expert, opening and closing shows). Its result is
     * `status: "waiting_for_person"` with a `request_id`; it never waits inside the call queue.
     */
    readonly requiresPerson?: boolean;
    /** Runs the tool; `args` without `show`. Never throws on purpose: a throw is `internal_error` */
    readonly run: (
        args: Record<string, unknown>,
        ctx: AgentToolContext,
    ) => Promise<AgentToolOutput>;
}

const SCHEMA_TARGET = { target: "draft-2020-12" } as const;

/** The open show as a result carries it */
export const showSchema = z
    .object({
        id: z.string(),
        name: z.string(),
        revision: z.number().int().optional(),
    })
    .strict();

/** A refusal from a tool outside the registry: the commands' refusal, as agents get it */
export const toolRefusalSchema = agentRefusalSchema;

/**
 * The output schema of a read tool: `ok: true` with a one-sentence `summary`, the show, and the
 * tool's own data fields; or the shared refusal.
 */
export function readResultSchema<Shape extends z.ZodRawShape>(data: Shape) {
    return z.discriminatedUnion("ok", [
        z
            .object({
                ok: z.literal(true),
                summary: z.string(),
                show: showSchema,
                ...data,
            })
            .strict(),
        toolRefusalSchema,
    ]);
}

/** A zod schema as a tool lists it: JSON Schema 2020-12 with an object at its root */
export function jsonSchemaOf(
    schema: z.ZodType,
    io: "input" | "output",
): AgentJsonSchema {
    const json = z.toJSONSchema(schema, {
        ...SCHEMA_TARGET,
        io,
        // Ids as agents give them: `m_41`, `pg_31`
        override: agentIdOverride,
    }) as AgentJsonSchema;
    return json.type === "object" ? json : { type: "object", ...json };
}

/** The listing of a tool outside the registry: title and description in the app's language */
export function listingOf({
    name,
    titleKey,
    descriptionKey,
    input,
    output,
    readOnly,
    destructive = false,
    idempotent,
}: {
    name: string;
    titleKey: string;
    descriptionKey: string;
    input: AgentJsonSchema;
    output: z.ZodType;
    readOnly: boolean;
    destructive?: boolean;
    idempotent: boolean;
}): AgentToolListing {
    return {
        name,
        title: tolgee.t(titleKey),
        // For the agent's model: English; the title is shown to the person
        description: agentText(descriptionKey),
        inputSchema: input,
        outputSchema: jsonSchemaOf(output, "output"),
        annotations: {
            readOnlyHint: readOnly,
            destructiveHint: !readOnly && destructive,
            idempotentHint: idempotent,
            openWorldHint: false,
        },
    };
}

/** A refusal's JSON */
export type ToolRefusal = AgentRefusal;

/**
 * An agent's `args` for a tool outside the registry: ids decoded from their prefixed strings
 * (`agentIds.ts`), then checked against `schema`; or the refusal, as the agent gets it
 */
export function checkAgentParams<P>(
    schema: z.ZodType<P>,
    args: unknown,
): { data: P } | { refusal: AgentRefusal } {
    const decoded = decodeAgentIds(schema, args);
    if ("error" in decoded)
        return {
            refusal: idRefusal(
                decoded.error.path,
                decoded.error.kind,
                agentText("commands.refusals.invalidParams", {
                    param: decoded.error.path,
                }),
            ),
        };
    const parsed = checkParams(schema, decoded.value);
    return "refusal" in parsed
        ? { refusal: agentRefusal(parsed.refusal, schema) }
        : parsed;
}
