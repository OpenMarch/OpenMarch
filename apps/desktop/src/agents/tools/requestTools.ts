import { z } from "zod";
import tolgee from "@/global/singletons/Tolgee";
import { refuse } from "@/commands/runCommand";
import { getIsPlaying } from "@/stores/IsPlayingStore";
import { isPreviewMode } from "@/stores/PreviewModeStore";
import {
    cancelAgentRequest,
    MAX_REQUEST_WAIT_MS,
    waitForAgentRequest,
    type RequestRecheckFailure,
} from "../agentRequestStore";
import { agentRefusal } from "../agentResults";
import { agentText } from "../agentText";
import {
    checkAgentParams,
    jsonSchemaOf,
    listingOf,
    showSchema,
    toolRefusalSchema,
    type AgentToolSpec,
} from "../agentTool";
import { openShow } from "../openShow";
import { WAIT_FOR_REQUEST_TOOL } from "../protocol";

/**
 * Request-lifecycle tools for person-confirm agent requests (ADR 0022, 2026-12-11 amendment,
 * decision 11):
 * - `wait_for_request`: waits up to ~30 s outside main's serial call queue and returns the
 *   outcome (`done` with its result, `declined`, `cancelled`, `failed`, or `waiting_for_person`).
 * - `cancel_request`: withdraws a pending request and closes its card.
 *
 * Also exports shared helpers used by all `requiresPerson` tools.
 */

/**
 * Builds the output schema of a `requiresPerson` tool: either `status: "waiting_for_person"`
 * with a `request_id`, or `status: "done"` with immediate data when no confirmation was needed
 * (for example already in the requested mode or zero unused assets), or the shared refusal.
 */
export function personRequestResultSchema<
    ImmediateShape extends z.ZodRawShape = Record<string, never>,
>(immediateFields?: ImmediateShape) {
    const waiting = z
        .object({
            ok: z.literal(true),
            status: z.literal("waiting_for_person"),
            request_id: z.string(),
            summary: z.string(),
            show: showSchema.optional(),
        })
        .strict();
    const done = z
        .object({
            ok: z.literal(true),
            status: z.literal("done"),
            summary: z.string(),
            show: showSchema.optional(),
            ...(immediateFields ?? {}),
        })
        .strict();
    return z.union([waiting, done, toolRefusalSchema]);
}

/**
 * Shared post-click re-check for show-scoped person requests: ensures the same show is still open,
 * and optionally that playback is stopped and Preview mode is off.
 */
export function recheckShowRequest(
    expectedShowId: string,
    {
        disallowPlaying = true,
        disallowPreview = false,
    }: {
        readonly disallowPlaying?: boolean;
        readonly disallowPreview?: boolean;
    } = {},
): RequestRecheckFailure | null {
    const current = openShow();
    if (!current) {
        return {
            refusal: agentRefusal(
                refuse("no_show_open", tolgee.t("agents.refusals.noShowOpen")),
            ),
            personMessage: tolgee.t("agents.request.blocked.noShowOpen"),
        };
    }
    if (current.id !== expectedShowId) {
        return {
            refusal: agentRefusal(
                refuse("show_changed", tolgee.t("agents.refusals.showChanged")),
            ),
            personMessage: tolgee.t("agents.request.blocked.showChanged"),
        };
    }
    if (disallowPlaying && getIsPlaying()) {
        return {
            refusal: agentRefusal(
                refuse("playing", tolgee.t("commands.refusals.playing")),
            ),
            personMessage: tolgee.t("agents.revert.blocked.playing"),
        };
    }
    if (disallowPreview && isPreviewMode()) {
        return {
            refusal: agentRefusal(
                refuse(
                    "read_only_view",
                    tolgee.t("commands.refusals.readOnlyView"),
                ),
            ),
            personMessage: tolgee.t("agents.request.blocked.preview"),
        };
    }
    return null;
}

// ---------------------------------------------------------------------------------------------
// wait_for_request

const waitForRequestParams = z
    .object({
        request_id: z
            .string()
            .min(1)
            .describe(
                "The request_id returned by a tool with status waiting_for_person.",
            ),
        timeout_ms: z
            .number()
            .int()
            .min(0)
            .max(MAX_REQUEST_WAIT_MS)
            .optional()
            .describe(
                "Maximum milliseconds to wait before returning waiting_for_person (0 to 30000; default 30000).",
            ),
    })
    .strict();

const waitForRequestOutput = z.discriminatedUnion("ok", [
    z
        .object({
            ok: z.literal(true),
            summary: z.string(),
            show: showSchema.optional(),
            request_id: z.string(),
            status: z.enum([
                "done",
                "declined",
                "cancelled",
                "failed",
                "waiting_for_person",
            ]),
            result: z.record(z.string(), z.unknown()).optional(),
        })
        .strict(),
    toolRefusalSchema,
]);

function formatWaitOutcome(
    requestId: string,
    waited: Extract<
        Awaited<ReturnType<typeof waitForAgentRequest>>,
        { found: true; aborted?: false }
    >,
) {
    switch (waited.status) {
        case "waiting_for_person":
            return {
                ok: true,
                request_id: requestId,
                status: "waiting_for_person",
                summary: tolgee.t("agents.tools.waitForRequest.summaryWaiting"),
            };
        case "done":
            return {
                ok: true,
                request_id: requestId,
                status: "done",
                summary:
                    typeof waited.outcome?.summary === "string"
                        ? waited.outcome.summary
                        : tolgee.t("agents.tools.waitForRequest.summaryDone"),
                ...(waited.outcome ? { result: waited.outcome } : {}),
            };
        case "declined":
            return {
                ok: true,
                request_id: requestId,
                status: "declined",
                summary: tolgee.t(
                    "agents.tools.waitForRequest.summaryDeclined",
                ),
            };
        case "cancelled":
            return {
                ok: true,
                request_id: requestId,
                status: "cancelled",
                summary: tolgee.t(
                    "agents.tools.waitForRequest.summaryCancelled",
                ),
            };
        case "failed":
            return {
                ok: true,
                request_id: requestId,
                status: "failed",
                summary:
                    typeof waited.outcome?.reason === "string"
                        ? waited.outcome.reason
                        : tolgee.t("agents.tools.waitForRequest.summaryFailed"),
                ...(waited.outcome ? { result: waited.outcome } : {}),
            };
    }
}

async function runWaitForRequest(
    args: Record<string, unknown>,
    signal: AbortSignal,
) {
    const parsed = checkAgentParams(waitForRequestParams, args);
    if ("refusal" in parsed) return { result: parsed.refusal };
    const { request_id, timeout_ms } = parsed.data;
    const waited = await waitForAgentRequest(request_id, {
        timeoutMs: timeout_ms ?? MAX_REQUEST_WAIT_MS,
        signal,
    });
    if (!waited.found) {
        return {
            result: agentRefusal(
                refuse(
                    "not_found",
                    agentText("agents.refusals.unknownRequest"),
                    {
                        param: "request_id",
                        expected: "a request_id returned in this session",
                    },
                ),
            ),
        };
    }
    if (waited.aborted) {
        return {
            result: refuse(
                "cancelled",
                tolgee.t("commands.refusals.cancelled"),
            ),
        };
    }
    return { result: formatWaitOutcome(request_id, waited) };
}

function waitForRequestTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: WAIT_FOR_REQUEST_TOOL,
            titleKey: "agents.tools.waitForRequest.title",
            descriptionKey: "agents.tools.waitForRequest.description",
            input: jsonSchemaOf(waitForRequestParams, "input"),
            output: waitForRequestOutput,
            readOnly: true,
            idempotent: true,
        }),
        output: waitForRequestOutput,
        takesShow: false,
        worksWithoutShow: true,
        run: (args, { signal }) => runWaitForRequest(args, signal),
    };
}

// ---------------------------------------------------------------------------------------------
// cancel_request

const cancelRequestParams = z
    .object({
        request_id: z
            .string()
            .min(1)
            .describe("The request_id of the pending request to withdraw."),
    })
    .strict();

const cancelRequestOutput = z.discriminatedUnion("ok", [
    z
        .object({
            ok: z.literal(true),
            summary: z.string(),
            show: showSchema.optional(),
            request_id: z.string(),
            status: z.enum([
                "waiting_for_person",
                "running",
                "done",
                "declined",
                "cancelled",
                "failed",
            ]),
            cancelled: z.boolean(),
        })
        .strict(),
    toolRefusalSchema,
]);

function cancelRequestTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "cancel_request",
            titleKey: "agents.tools.cancelRequest.title",
            descriptionKey: "agents.tools.cancelRequest.description",
            input: jsonSchemaOf(cancelRequestParams, "input"),
            output: cancelRequestOutput,
            readOnly: false,
            destructive: false,
            idempotent: true,
        }),
        output: cancelRequestOutput,
        takesShow: false,
        worksWithoutShow: true,
        run: async (args) => {
            const parsed = checkAgentParams(cancelRequestParams, args);
            if ("refusal" in parsed) return { result: parsed.refusal };
            const { request_id } = parsed.data;
            const outcome = cancelAgentRequest(request_id);
            if (!outcome.found) {
                return {
                    result: agentRefusal(
                        refuse(
                            "not_found",
                            agentText("agents.refusals.unknownRequest"),
                            {
                                param: "request_id",
                                expected:
                                    "a request_id returned in this session",
                            },
                        ),
                    ),
                };
            }
            if (outcome.running) {
                return {
                    result: refuse(
                        "busy",
                        tolgee.t("agents.refusals.requestAlreadyRunning"),
                    ),
                };
            }
            return {
                result: {
                    ok: true,
                    request_id,
                    status: outcome.status,
                    cancelled: outcome.cancelled,
                    summary: outcome.cancelled
                        ? tolgee.t("agents.tools.cancelRequest.summary")
                        : tolgee.t(
                              "agents.tools.cancelRequest.summaryAlreadySettled",
                          ),
                },
            };
        },
    };
}

/** The request-lifecycle tools (`wait_for_request`, `cancel_request`). */
export function requestLifecycleTools(): AgentToolSpec[] {
    return [waitForRequestTool(), cancelRequestTool()];
}
