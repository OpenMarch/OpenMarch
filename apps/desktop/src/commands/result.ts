import { z } from "zod";
import { ID_KINDS } from "@/agents/agentIds";

/**
 * What a command returns (ADR 0022 §6): one object, `ok` telling success from refusal, plain JSON
 * only. Keys, the palette and agents all get it; an agent gets nothing else.
 */

/**
 * Why a command was refused. Stable snake_case: agents act on it, so renaming one breaks their
 * prompts. The ADR's list (Implementation notes > Tools and results) plus the codes these commands
 * add: `edit_refused` (the timeline or the field won't take the edit where it is asked),
 * `not_ready` (the show is still loading) and `locked` (a locked item was named).
 */
export const REFUSAL_CODES = [
    "no_show_open",
    "show_changed",
    "stale_revision",
    "context_changed",
    "unknown_context",
    "expert_only",
    "read_only_view",
    "playing",
    "invalid_params",
    "not_found",
    "unknown_step",
    "already_undone",
    "not_newest_step",
    "busy",
    "cancelled",
    "declined",
    "path_not_allowed",
    "file_too_large",
    "unsupported_file",
    "app_closed",
    "connection_lost",
    "internal_error",
    "edit_refused",
    "not_ready",
    "locked",
] as const;

export type RefusalCode = (typeof REFUSAL_CODES)[number];

/** The warning a write gets when something after its commit failed (ADR 0022 §4.7) */
export const CHECK_FAILED = "check_failed";

/**
 * The pages a step created, in show order, with the names people call them by: a page's id is not
 * its number (`pg_4` may be page 7), so an agent reads the name here
 */
function newPagesSchema<Id extends z.ZodType>(id: Id) {
    return z.array(
        z.object({ id, name: z.string(), counts: z.number() }).strict(),
    );
}

/**
 * The marchers a step created, in creation order, with their drill number and section: a
 * marcher's id is not its drill number (`m_41` may be T1), so an agent reads them here
 */
function newMarchersSchema<Id extends z.ZodType>(id: Id) {
    return z.array(
        z
            .object({
                id,
                drill_number: z.string(),
                section: z.string(),
            })
            .strict(),
    );
}

/**
 * The props or front ensemble equipment a step created, in creation order, with their drill
 * number, optional name, kind, and model id so agents don't need an extra `list_props` call.
 */
function newPropsSchema<Id extends z.ZodType>(id: Id) {
    return z.array(
        z
            .object({
                id,
                drill_number: z.string(),
                name: z.string().nullable(),
                kind: z.enum(["prop", "equipment"]),
                model: z.string().nullable(),
            })
            .strict(),
    );
}

/**
 * The result schemas, for an id type: integers inside the app (`commandResultSchema`), prefixed
 * strings for agents (`agentCommandResultSchema`, `agents/agentIds.ts`).
 */
function resultSchemasWith<Id extends z.ZodType>(id: Id) {
    /** Ids by kind, e.g. `{ marchers: [41, 42] }` */
    const idLists = z.record(z.string(), z.array(id));

    const warning = z
        .object({
            /** Stable snake_case */
            code: z.string().regex(/^[a-z][a-z0-9_]*$/),
            /** One plain sentence in the app's language */
            message: z.string(),
            ids: z.array(id).optional(),
        })
        .strict();

    const success = z
        .object({
            ok: z.literal(true),
            /** One plain sentence in the app's language. Never text the person wrote (names, notes) */
            summary: z.string(),
            /**
             * `waiting_for_person`: the call asked the person (a request card) and nothing has
             * happened yet; `request_id` names the request. Left out when the call is done.
             */
            status: z.enum(["done", "waiting_for_person"]).optional(),
            request_id: z.string().optional(),
            /**
             * Where the edit acted (council plan 2026-12-11): the page, or the beats; a cue's
             * moment as a beat and the count in its page
             */
            target: z
                .object({
                    page: id.nullable().optional(),
                    pages: z.array(id).optional(),
                    start_beat: z.number().optional(),
                    end_beat: z.number().optional(),
                    beat: z.number().optional(),
                    count: z.number().optional(),
                })
                .strict()
                .optional(),
            /** The ids the step created or changed, by kind */
            changed: idLists.optional(),
            new_pages: newPagesSchema(id).optional(),
            new_marchers: newMarchersSchema(id).optional(),
            new_props: newPropsSchema(id).optional(),
            /** The marchers a step edited, with their drill number and section after it */
            edited_marchers: newMarchersSchema(id).optional(),
            /**
             * A shape edit's shape as it stands after the step, in list_shapes' parameter names
             * (fork #1667), so the agent sees where ends landed without listing again
             */
            shape_params: z.record(z.string(), z.unknown()).optional(),
            warnings: z.array(warning).optional(),
            /** True when nothing was written: the result is what the command would do (`dryRun`) */
            dryRun: z.literal(true).optional(),
            /** The undo step's id (#1502 issues it); only an agent's write gets one */
            step: z.string().optional(),
            /**
             * What the step changed, by table of the show file: rows added, changed and removed
             * (fork #1600). Only an agent's write gets one, beside its `step`.
             */
            report: z
                .record(
                    z.string(),
                    z
                        .object({
                            added: z.number().int(),
                            changed: z.number().int(),
                            removed: z.number().int(),
                        })
                        .strict(),
                )
                .optional(),
            /** The open show (ADR 0022 §4 "Which show"); agents' results carry it */
            show: z
                .object({
                    id: z.string(),
                    name: z.string(),
                    /** The show's revision (fork #1600): pass it as `expect_revision` */
                    revision: z.number().int().optional(),
                })
                .strict()
                .optional(),
        })
        .strict();

    const refusal = z
        .object({
            ok: z.literal(false),
            code: z.enum(REFUSAL_CODES),
            /** One plain sentence in the app's language, saying what would make the call work */
            reason: z.string(),
            /** The parameter at fault, its full path ("when.page", "marchers.1") */
            param: z.string().optional(),
            /** What that parameter takes ("a page id like pg_31") */
            expected: z.string().optional(),
            /** The ids at fault (`not_found`, `locked`) or the ones a refusal names */
            ids: z.array(id).optional(),
            /** The state the call was refused against, e.g. the person's new context */
            current: z.record(z.string(), z.unknown()).optional(),
            /**
             * The open show, by name only: a refusal never carries its id (ADR 0022 §6), nor its
             * revision (fork #1600), so the agent reads again rather than retrying blind
             */
            show: z.object({ name: z.string() }).strict().optional(),
        })
        .strict();

    return {
        warning,
        success,
        refusal,
        result: z.discriminatedUnion("ok", [success, refusal]),
    };
}

const inApp = resultSchemasWith(z.number().int());
const forAgents = resultSchemasWith(z.string());

export const commandWarningSchema = inApp.warning;
export type CommandWarning = z.infer<typeof commandWarningSchema>;
export const commandSuccessSchema = inApp.success;
/**
 * In-app refusal: may carry `idsKind` when its `ids` are a different kind than `param` (e.g.,
 * marcher ids on a `param: "shape"` refusal). `agentRefusal` uses it to encode `ids` and strips it
 * before the agent sees the refusal.
 */
export const commandRefusalSchema = inApp.refusal
    .extend({
        idsKind: z.enum(ID_KINDS).optional(),
    })
    .strict();
/** The output schema of every command: an object at the root (MCP needs one) */
export const commandResultSchema = z.discriminatedUnion("ok", [
    commandSuccessSchema,
    commandRefusalSchema,
]);

/** A command's result as an agent gets it: the same, with prefixed string ids (`agentIds.ts`) */
export const agentCommandResultSchema = forAgents.result;
export const agentRefusalSchema = forAgents.refusal;
export type AgentCommandResult = z.infer<typeof agentCommandResultSchema>;
export type AgentRefusal = z.infer<typeof agentRefusalSchema>;

export type CommandSuccess = z.infer<typeof commandSuccessSchema>;
export type CommandRefusal = z.infer<typeof commandRefusalSchema>;
export type CommandResult = CommandSuccess | CommandRefusal;

/**
 * Whether `value` survives JSON unchanged: plain objects and arrays of strings, finite numbers,
 * booleans and `null`. A `Set` or `Map` would become `{}`, a `Date` a string, `undefined` would
 * vanish and `NaN` become `null`, so each is refused rather than sent changed.
 */
export function isJsonSafe(value: unknown, seen = new Set<object>()): boolean {
    if (value === null) return true;
    switch (typeof value) {
        case "string":
        case "boolean":
            return true;
        case "number":
            return Number.isFinite(value);
        case "object":
            break;
        default:
            return false;
    }
    const object = value as object;
    // A cycle can't be written as JSON
    if (seen.has(object)) return false;
    seen.add(object);
    try {
        if (Array.isArray(object))
            return object.every((item) => isJsonSafe(item, seen));
        const proto = Object.getPrototypeOf(object) as unknown;
        if (proto !== Object.prototype && proto !== null) return false;
        if (Object.getOwnPropertySymbols(object).length > 0) return false;
        return Object.values(object).every((item) => isJsonSafe(item, seen));
    } finally {
        seen.delete(object);
    }
}

/** Whether `result` may leave the renderer: JSON-safe and matching the result schema */
export function isValidResult(result: unknown): result is CommandResult {
    return isJsonSafe(result) && commandResultSchema.safeParse(result).success;
}
