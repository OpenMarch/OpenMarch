/**
 * What main and the editor window say to each other about agent calls (ADR 0022 §4.3), in ADR
 * 0003's style: main sends a call on `agents:call` and may cancel it on `agents:cancel`; the
 * renderer answers on `agents:result`, and on `agents:ready` once it has loaded and can take calls.
 * Main accepts these only from the editor window, and the renderer runs only the tools it listed.
 *
 * Plain types and names only: main, the preload and the renderer all import this file.
 */

export const AGENTS_CALL_CHANNEL = "agents:call";
export const AGENTS_CANCEL_CHANNEL = "agents:cancel";
export const AGENTS_RESULT_CHANNEL = "agents:result";
/** Renderer to main: the window has loaded and lists its tools; calls may come */
export const AGENTS_READY_CHANNEL = "agents:ready";

/**
 * Tools that run outside the main process's serial call queue (ADR 0022, 2026-12-11 amendment,
 * decision 11): `wait_for_request` waits up to ~30 s for the person to answer a request card, so
 * queueing it would block every other agent call.
 */
export const WAIT_FOR_REQUEST_TOOL = "wait_for_request";

export function isUnqueuedAgentTool(name: string): boolean {
    return name === WAIT_FOR_REQUEST_TOOL;
}

/** A JSON Schema object, as the tool list advertises it */
export type AgentJsonSchema = Record<string, unknown>;

/** One tool as MCP lists it (`tools/list`) */
export interface AgentToolListing {
    readonly name: string;
    readonly title: string;
    readonly description: string;
    readonly inputSchema: AgentJsonSchema;
    readonly outputSchema: AgentJsonSchema;
    readonly annotations: {
        readonly readOnlyHint: boolean;
        readonly destructiveHint: boolean;
        readonly idempotentHint: boolean;
        readonly openWorldHint: false;
    };
}

/** Main to renderer: run `tool` with `args` for the agent named `client` */
export interface AgentCall {
    readonly callId: string;
    readonly tool: string;
    readonly args: unknown;
    /** The client's name as it reported it, cleaned (`cleanAgentName`); null when it sent none */
    readonly client: string | null;
    /**
     * Who is asking, as main knows it rather than as the agent names itself (fork #1654): one key
     * per socket connection, one for the whole URL route. Request limits (the decline cooldown)
     * go by this. Null or missing when main has none.
     */
    readonly requester?: string | null;
}

/** Main to renderer: stop call `callId` if it hasn't committed */
export interface AgentCancel {
    readonly callId: string;
}

/** A PNG beside a result (`render_page_preview`), base64 */
export interface AgentImage {
    readonly data: string;
    readonly mimeType: "image/png";
}

/**
 * Renderer to main: call `callId`'s result. `result` is the tool's JSON result (ADR 0022 §6), already
 * checked as JSON-safe and against its output schema; `ok: false` is a refusal.
 */
export interface AgentCallResult {
    readonly callId: string;
    readonly result: { readonly ok: boolean } & Record<string, unknown>;
    readonly image?: AgentImage;
}

/** Renderer to main, on load */
export interface AgentsReady {
    readonly tools: readonly AgentToolListing[];
}
