import tolgee from "@/global/singletons/Tolgee";
import { refuse } from "@/commands/runCommand";
import { allAgentTools } from "./agentTools";
import type { AgentToolSpec } from "./agentTool";
import { clearAgentRequests } from "./agentRequestStore";
import { runAgentCall } from "./runAgentCall";
import type { AgentCall, AgentCancel } from "./protocol";

/**
 * The editor window's side of the agent IPC (ADR 0022 §4.3, Implementation notes > Calls): takes
 * calls from main, runs only the tools it listed, and sends each result back. A cancel from main
 * (the client hung up) aborts the call's signal: a call that hasn't committed stops and leaves
 * nothing applied. The window registers again each time it loads, then tells main it is ready.
 */
export function startAgentBridge(): () => void {
    const api = window.electron?.agents;
    if (!api) return () => undefined;
    const tools: ReadonlyMap<string, AgentToolSpec> = new Map(
        allAgentTools().map((tool) => [tool.listing.name, tool]),
    );
    const running = new Map<string, AbortController>();

    const stopCalls = api.onCall((call: AgentCall) => {
        const controller = new AbortController();
        running.set(call.callId, controller);
        void runAgentCall(call, tools, controller.signal)
            .catch((error: unknown) => {
                // runAgentCall answers every call itself; this is the last backstop
                console.error("An agent call failed", error);
                return {
                    callId: call.callId,
                    result: refuse(
                        "internal_error",
                        tolgee.t("commands.refusals.internalError"),
                    ),
                };
            })
            .then((answer) => api.sendResult(answer))
            .finally(() => running.delete(call.callId));
    });
    const stopCancels = api.onCancel(({ callId }: AgentCancel) =>
        running.get(callId)?.abort(),
    );
    const stopStatus = api.onStatus?.((status) => {
        if (!status.enabled) clearAgentRequests();
    });
    api.ready({ tools: [...tools.values()].map((tool) => tool.listing) });
    return () => {
        stopCalls();
        stopCancels();
        stopStatus?.();
        for (const controller of running.values()) controller.abort();
    };
}
