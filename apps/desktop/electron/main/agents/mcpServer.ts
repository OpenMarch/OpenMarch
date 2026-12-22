import {
    CLIENT_INFO_META_KEY,
    ProtocolError,
    ProtocolErrorCode,
    Server,
    type CallToolResult,
    type ListToolsResult,
    type McpServerFactory,
    type ServerContext,
} from "@modelcontextprotocol/server";
import { randomUUID } from "node:crypto";
import { cleanAgentName } from "../../../src/agents/agentName";
import {
    isUnqueuedAgentTool,
    WAIT_FOR_REQUEST_TOOL,
    type AgentCallResult,
} from "../../../src/agents/protocol";
import { CallQueue, QueueRefusal } from "./callQueue";
import { BridgeRefusal, type RendererBridge } from "./rendererBridge";

/**
 * The MCP server the routes serve (ADR 0022 §1, §4, §6): tools only, through the SDK's low-level
 * request handlers. `tools/list` is the renderer's list; `tools/call` queues the call and hands it
 * to the renderer, which checks and runs it. Main only adds the refusals it alone can give:
 * `busy`, `cancelled` and `app_closed`, and `internal_error` for anything unexpected. No thrown
 * message reaches a client.
 */

/** The refusal codes main gives; the rest come from the renderer */
export type MainRefusalCode =
    | "busy"
    | "cancelled"
    | "app_closed"
    | "internal_error";

/** What a call is doing, for the app's "agent at work" indicator */
export interface AgentActivity {
    readonly client: string | null;
    readonly tool: string;
    readonly phase: "start" | "end";
}

export const MAX_CONCURRENT_WAITS_PER_CLIENT = 4;
/** Cap on concurrent `wait_for_request` calls from every client together, so new connections don't add up */
export const MAX_CONCURRENT_WAITS_TOTAL = 16;

/**
 * Who is asking, as main knows it, for limits an agent shouldn't get around by changing the name it
 * reports (fork #1654): each socket connection gets its own key. A URL-route request carries no
 * connection or session (stateless, ADR 0022 §4.2) and every URL client holds the same token, so
 * the URL route is one requester: one client's decline cooldown and wait cap are all of theirs.
 */
export const URL_ROUTE_REQUESTER = "url";

export interface AgentServerDeps {
    readonly bridge: RendererBridge;
    readonly queue: CallQueue;
    readonly version: string;
    /** One plain sentence for each refusal main gives, in the app's language */
    readonly reason: (code: MainRefusalCode) => string;
    readonly onActivity?: (activity: AgentActivity) => void;
    /** How long `tools/list` waits for the editor window the first time, in ms */
    readonly listWaitMs?: number;
    /** Cap on concurrent unqueued `wait_for_request` calls per requester (connection, or the URL route) */
    readonly maxConcurrentWaitsPerClient?: number;
    /** Cap on concurrent unqueued `wait_for_request` calls from every requester together */
    readonly maxConcurrentWaitsTotal?: number;
    /** For errors a client never sees; the default logs them */
    readonly onError?: (error: unknown) => void;
}

const SERVER_NAME = "openmarch";

/** The client's name: the one it reports, else (on the URL route) its `User-Agent`, cleaned */
function clientNameOf(
    server: Server,
    ctx: ServerContext,
    requestInfo: Request | undefined,
): string | null {
    // Deprecated, but backfilled per request on both eras
    const reported = server.getClientVersion();
    const envelope = ctx.mcpReq.envelope as
        | Record<string, { name?: unknown; title?: unknown } | undefined>
        | undefined;
    const fromEnvelope = envelope?.[CLIENT_INFO_META_KEY];
    return (
        cleanAgentName(reported?.title) ??
        cleanAgentName(reported?.name) ??
        cleanAgentName(fromEnvelope?.title) ??
        cleanAgentName(fromEnvelope?.name) ??
        cleanAgentName(requestInfo?.headers.get("user-agent"))
    );
}

/** A refusal main gives, as a tool result */
function refusalResult(
    code: MainRefusalCode,
    reason: string,
): AgentCallResult["result"] {
    return { ok: false, code, reason };
}

/**
 * The tool result for `result` (ADR 0022 §6): `structuredContent`, the same JSON as text, and a PNG
 * beside it when there is one; a refusal sets `isError`.
 */
export function toCallToolResult(
    result: AgentCallResult["result"],
    image?: AgentCallResult["image"],
): CallToolResult {
    return {
        structuredContent: result,
        content: [
            { type: "text", text: JSON.stringify(result) },
            ...(image
                ? [
                      {
                          type: "image" as const,
                          data: image.data,
                          mimeType: image.mimeType,
                      },
                  ]
                : []),
        ],
        isError: !result.ok,
    };
}

/**
 * What every OpenMarch tool shares, said once for the agent's model instead of in each tool
 * (council plan 2026-12-11). English: it is read by a model, not shown to the person.
 */
export const SERVER_INSTRUCTIONS = [
    "OpenMarch designs marching band drill: performers (marchers and props) on a field, pages (sets of positions) over musical counts, and a timeline with a start flag and a playhead.",
    "Ids carry their kind: m_41 is a marcher or prop, pg_31 a page, cu_12 a cue. Read ids from the tools; never build them from names or numbers.",
    'People call pages by name ("3", "3A"), and a page id is not its name or number: pg_3 may be page 7. Read names with ids from get_show_summary, or from `new_pages` in the result of a tool that adds pages.',
    'Distances are in the field\'s steps: get_show_summary gives field.step_size_inches, 22.5 in (8-to-5) on most fields. Drill spacing said as "N-to-5" is a step N of which cover 5 yards, so it is 8 ÷ N of those steps: a 4-to-5 interval is spacing_steps 2, 6-to-5 is 1⅓, 16-to-5 is ½. With another step size it is 180 ÷ N ÷ step_size_inches steps.',
    "Start with get_show_summary. Pass its show.id as `show` to every change; if another show is open, the change is refused with show_changed.",
    "Every result carries show.revision. Pass the revision you read as `expect_revision` on a change that depends on what you read; if the show changed since, it is refused with stale_revision and nothing changes: read again, then retry.",
    "Tools never act on the person's selection by themselves. Call get_context to read what they selected and their time selection; pass its ids, or its `context` token as `when`, which is refused with context_changed if they changed it since.",
    "Each change is one undo step. Its result says what changed (`changed`, `report`) and gives its `step` id: describe_step reads it back, undo_my_last_change takes it back while it is the newest change.",
    'Tools that need the person\'s confirmation return `status: "waiting_for_person"` and a `request_id` at once. Call `wait_for_request` with that `request_id` to wait for their answer (up to ~30 s; call it again if still waiting), or `cancel_request` to withdraw it.',
    "A refusal changes nothing. Its `code` says why, `param` names the parameter by its full path, and `expected` says what it takes.",
].join("\n"); // i18n-ignore: read by the agent's model, not shown to the person

/** A factory for one server instance per request (URL route) or per connection (socket route) */
export function createAgentServerFactory(
    deps: AgentServerDeps,
): McpServerFactory {
    const onError =
        deps.onError ??
        ((error: unknown) => console.error("Agents: a request failed", error));
    const maxConcurrentWaits =
        deps.maxConcurrentWaitsPerClient ?? MAX_CONCURRENT_WAITS_PER_CLIENT;
    const maxConcurrentWaitsTotal =
        deps.maxConcurrentWaitsTotal ?? MAX_CONCURRENT_WAITS_TOTAL;
    /** Active unqueued `wait_for_request` calls by requester, so one can't pile them up */
    const activeWaitsByRequester = new Map<string, number>();
    let activeWaitsTotal = 0;

    return (context) => {
        // The low-level server: tools are the renderer's, registered by hand (Implementation notes)
        const server = new Server(
            { name: SERVER_NAME, title: "OpenMarch", version: deps.version }, // i18n-ignore: product name
            { capabilities: { tools: {} }, instructions: SERVER_INSTRUCTIONS },
        );
        server.onerror = onError;

        // On persistent socket connections (`serveStdio`), `context.requestInfo` is unset and one
        // `Server` lives for the connection. Track any pending person requests it opens so closing
        // the connection withdraws them immediately.
        const isPersistentConnection = context.requestInfo === undefined;
        const requester = isPersistentConnection
            ? `socket:${randomUUID()}`
            : URL_ROUTE_REQUESTER;
        const pendingRequestIds = new Set<string>();
        let connectionClosed = false;
        const cancelPendingOnDisconnect = (requestId: string) => {
            void deps.bridge
                .call(
                    "cancel_request",
                    { request_id: requestId },
                    null,
                    undefined,
                    {
                        requester,
                    },
                )
                .catch(() => undefined);
        };
        server.onclose = () => {
            if (!isPersistentConnection) return;
            connectionClosed = true;
            for (const requestId of [...pendingRequestIds]) {
                pendingRequestIds.delete(requestId);
                cancelPendingOnDisconnect(requestId);
            }
        };

        server.setRequestHandler("tools/list", async () => {
            if (deps.bridge.toolList.length === 0)
                await deps.bridge.whenReady(deps.listWaitMs ?? 30_000);
            if (deps.bridge.toolList.length === 0)
                throw new ProtocolError(
                    ProtocolErrorCode.InternalError,
                    deps.reason("app_closed"),
                );
            // The renderer builds each schema with an object at its root (`jsonSchemaOf`)
            return {
                tools: [
                    ...deps.bridge.toolList,
                ] as unknown as ListToolsResult["tools"],
            };
        });

        server.setRequestHandler("tools/call", async (request, ctx) => {
            const name = request.params.name;
            const tool = deps.bridge.tool(name);
            // An unknown tool is a protocol fault, not a refusal (ADR 0022 §6)
            if (!tool)
                throw new ProtocolError(
                    ProtocolErrorCode.InvalidParams,
                    `Unknown tool: ${name.slice(0, 64)}`,
                );
            const client = clientNameOf(server, ctx, context.requestInfo);
            const signal = ctx.mcpReq.signal;
            let result: AgentCallResult["result"];
            let image: AgentCallResult["image"];
            try {
                const runCall = async () => {
                    deps.onActivity?.({ client, tool: name, phase: "start" });
                    try {
                        return await deps.bridge.call(
                            name,
                            request.params.arguments ?? {},
                            client,
                            signal,
                            {
                                readOnly: tool.annotations.readOnlyHint,
                                requester,
                            },
                        );
                    } finally {
                        deps.onActivity?.({ client, tool: name, phase: "end" });
                    }
                };
                const runUnqueued = async () => {
                    if (signal.aborted) throw new QueueRefusal("cancelled");
                    const count = activeWaitsByRequester.get(requester) ?? 0;
                    if (
                        count >= maxConcurrentWaits ||
                        activeWaitsTotal >= maxConcurrentWaitsTotal
                    ) {
                        throw new QueueRefusal("busy");
                    }
                    activeWaitsByRequester.set(requester, count + 1);
                    activeWaitsTotal += 1;
                    try {
                        return await deps.bridge.call(
                            name,
                            request.params.arguments ?? {},
                            client,
                            signal,
                            {
                                readOnly: tool.annotations.readOnlyHint,
                                requester,
                            },
                        );
                    } finally {
                        activeWaitsTotal -= 1;
                        const next =
                            (activeWaitsByRequester.get(requester) ?? 1) - 1;
                        if (next > 0)
                            activeWaitsByRequester.set(requester, next);
                        else activeWaitsByRequester.delete(requester);
                    }
                };
                // `wait_for_request` waits up to ~30 s for the person; running it outside the
                // queue keeps other agent calls moving while the person decides.
                const answer = isUnqueuedAgentTool(name)
                    ? await runUnqueued()
                    : await deps.queue.run(runCall, signal);
                result = answer.result;
                image = answer.image;
                if (isPersistentConnection && result.ok) {
                    const reqId =
                        typeof result.request_id === "string"
                            ? result.request_id
                            : null;
                    if (
                        reqId &&
                        result.status === "waiting_for_person" &&
                        name !== WAIT_FOR_REQUEST_TOOL
                    ) {
                        if (connectionClosed) {
                            cancelPendingOnDisconnect(reqId);
                        } else {
                            pendingRequestIds.add(reqId);
                        }
                    } else if (
                        reqId &&
                        (name === WAIT_FOR_REQUEST_TOOL ||
                            name === "cancel_request") &&
                        result.status !== "waiting_for_person"
                    ) {
                        pendingRequestIds.delete(reqId);
                    }
                }
            } catch (error) {
                const code: MainRefusalCode =
                    error instanceof QueueRefusal
                        ? error.code
                        : error instanceof BridgeRefusal
                          ? error.code
                          : "internal_error";
                if (code === "internal_error") onError(error);
                result = refusalResult(code, deps.reason(code));
            }
            return server.projectCallToolResult(
                toCallToolResult(result, image),
                tool.outputSchema,
            );
        });
        return server;
    };
}
