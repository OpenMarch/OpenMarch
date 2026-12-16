import tolgee from "@/global/singletons/Tolgee";
import { CHECK_FAILED, isJsonSafe } from "@/commands/result";
import { refuse } from "@/commands/runCommand";
import { cleanAgentName, isReservedAgentName } from "./agentName";
import type { AgentToolResult, AgentToolSpec } from "./agentTool";
import { openShow, type OpenShow } from "./openShow";
import type { AgentCall, AgentCallResult } from "./protocol";
import { REVISION_PARAM, SHOW_PARAM } from "@/commands/registry";
import { showRevision } from "./showRevision";

/**
 * Runs one agent call in the editor (ADR 0022 §4.4, §6). The checks every tool shares, in the
 * ADR's order: a show is open (`no_show_open`); the call names the show that is open
 * (`show_changed`); when it names the revision it read, that the show hasn't changed since
 * (`stale_revision`); then the tool's own (mode, whether it is available now, its parameters, its
 * write). Every result carries the open show: its id and name on a success, its name only on a
 * refusal. Every result is checked as JSON-safe and against the tool's output schema before it
 * leaves; no thrown message ever does.
 */

/** The agent's name as the app shows it: what its client reported, or "An agent" */
export function agentDisplayName(client: string | null): string {
    const cleaned = cleanAgentName(client);
    if (
        cleaned === null ||
        isReservedAgentName(cleaned, [tolgee.t("agents.you")])
    )
        return tolgee.t("agents.anAgent");
    return cleaned;
}

/** The requester when main sent none: every such call shares one, so its limits hold for all */
export const UNKNOWN_REQUESTER = "unknown";

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * `result` with the open show: the id and revision (fork #1600) only on a success (ADR 0022 §6);
 * `revision` when given, else the revision now
 */
function withShow(
    result: AgentToolResult,
    show: OpenShow | null,
    revision: number = showRevision(),
): AgentToolResult {
    if (!show) return result;
    // A refusal carries no revision: a stale write must read again, not retry with a number
    // copied from its refusal
    return result.ok
        ? { ...result, show: { id: show.id, name: show.name, revision } }
        : { ...result, show: { name: show.name } };
}

/** A result that may leave: JSON-safe and matching the tool's output schema */
function checked(
    tool: AgentToolSpec,
    result: AgentToolResult,
    show: OpenShow | null,
): AgentToolResult {
    if (isJsonSafe(result) && tool.output.safeParse(result).success)
        return result;
    console.error(
        `Agent tool ${tool.listing.name} returned a result that isn't JSON-safe or doesn't match its schema`,
    );
    // A failed check never hides a write: a step means it committed
    if (result.ok && typeof result.step === "string")
        return withShow(
            {
                ok: true,
                summary: tolgee.t("commands.results.applied"),
                step: result.step,
                warnings: [
                    {
                        code: CHECK_FAILED,
                        message: tolgee.t("commands.warnings.checkFailed"),
                    },
                ],
            },
            show,
        );
    return withShow(
        refuse("internal_error", tolgee.t("commands.refusals.internalError")),
        show,
    );
}

/** The refusal before a tool runs, if any; else the arguments the tool gets (without `show`) */
function sharedChecks(
    tool: AgentToolSpec,
    args: unknown,
    show: OpenShow | null,
): { refusal: AgentToolResult } | { args: Record<string, unknown> } {
    if (!show && !tool.worksWithoutShow)
        return {
            refusal: refuse(
                "no_show_open",
                tolgee.t("agents.refusals.noShowOpen"),
            ),
        };
    if (!isRecord(args))
        return {
            refusal: refuse(
                "invalid_params",
                tolgee.t("commands.refusals.invalidParamsAll"),
            ),
        };
    const { [SHOW_PARAM]: named, [REVISION_PARAM]: expected, ...rest } = args;
    if (tool.takesShow && show) {
        if (typeof named !== "string")
            return {
                refusal: refuse(
                    "invalid_params",
                    tolgee.t("commands.refusals.invalidParams", {
                        param: SHOW_PARAM,
                    }),
                    { param: SHOW_PARAM },
                ),
            };
        if (named !== show.id)
            return {
                refusal: refuse(
                    "show_changed",
                    tolgee.t("agents.refusals.showChanged"),
                ),
            };
        if (expected !== undefined) {
            if (typeof expected !== "number" || !Number.isInteger(expected))
                return {
                    refusal: refuse(
                        "invalid_params",
                        tolgee.t("commands.refusals.invalidParams", {
                            param: REVISION_PARAM,
                        }),
                        { param: REVISION_PARAM },
                    ),
                };
            if (expected !== showRevision())
                return {
                    refusal: refuse(
                        "stale_revision",
                        tolgee.t("agents.refusals.staleRevision"),
                    ),
                };
        }
    }
    return { args: tool.takesShow ? rest : args };
}

export async function runAgentCall(
    call: AgentCall,
    tools: ReadonlyMap<string, AgentToolSpec>,
    signal: AbortSignal,
): Promise<AgentCallResult> {
    const show = openShow();
    const tool = tools.get(call.tool);
    if (!tool)
        // Main lists only these tools; anything else is a bug, not the agent's fault
        return {
            callId: call.callId,
            result: withShow(
                refuse(
                    "internal_error",
                    tolgee.t("commands.refusals.internalError"),
                ),
                show,
            ),
        };
    const shared = sharedChecks(tool, call.args, show);
    if ("refusal" in shared)
        return {
            callId: call.callId,
            result: checked(tool, withShow(shared.refusal, show), show),
        };
    // A read's revision is taken before it reads: an edit landing mid-read makes it stale, never
    // fresh. A write's is taken as it commits (`runCommand`), so it includes the write itself and
    // nothing that lands after it
    const before = showRevision();
    try {
        const output = await tool.run(shared.args, {
            agent: agentDisplayName(call.client),
            requester: call.requester ?? UNKNOWN_REQUESTER,
            signal,
            show,
        });
        return {
            callId: call.callId,
            result: checked(
                tool,
                withShow(
                    output.result,
                    show,
                    tool.listing.annotations.readOnlyHint
                        ? before
                        : (output.revision ?? showRevision()),
                ),
                show,
            ),
            ...(output.image ? { image: output.image } : {}),
        };
    } catch (error) {
        // Logged for the developer, never sent: it can hold SQL, file paths or show data
        console.error(`Agent tool ${call.tool} failed`, error);
        return {
            callId: call.callId,
            result: withShow(
                refuse(
                    "internal_error",
                    tolgee.t("commands.refusals.internalError"),
                ),
                show,
            ),
        };
    }
}
