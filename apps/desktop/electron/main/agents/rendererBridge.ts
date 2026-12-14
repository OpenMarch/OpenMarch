import { randomUUID } from "node:crypto";
import {
    AGENTS_CALL_CHANNEL,
    AGENTS_CANCEL_CHANNEL,
    type AgentCall,
    type AgentCallResult,
    type AgentCancel,
    type AgentToolListing,
    type AgentsReady,
} from "../../../src/agents/protocol";

/**
 * Main's side of the agent IPC (ADR 0022 §4.3): sends a call to the editor window and waits for
 * its result. Main is only the transport: the tools, their checks and their results live in the
 * renderer. Results are accepted only from the editor window. When the window reloads or closes,
 * the calls in flight end with `app_closed`, and so does every call until it has loaded again.
 */

/** Where calls go: the editor window's web contents, as far as the bridge needs them */
export interface BridgeTarget {
    readonly id: number;
    send(channel: string, payload: unknown): void;
}

/** Why a call got no result from the renderer */
export class BridgeRefusal extends Error {
    constructor(readonly code: "app_closed" | "cancelled" | "internal_error") {
        super(code);
        this.name = "BridgeRefusal";
    }
}

interface Pending {
    readonly resolve: (result: AgentCallResult) => void;
    readonly reject: (refusal: BridgeRefusal) => void;
}

const MAX_RESULT_BYTES = 16 * 1024 * 1024;

/**
 * Backstops, so one call the renderer never answers can't hold the queue forever: a read gets
 * `internal_error` after `readTimeoutMs`, and any call stops waiting `cancelGraceMs` after its
 * client hung up (nobody is left to tell; a write that commits later is shown in the app like any
 * other step). A write still running for its client has no limit: it may be waiting for the person.
 */
export interface BridgeTimeouts {
    readonly readTimeoutMs?: number;
    readonly cancelGraceMs?: number;
}

export class RendererBridge {
    private target: BridgeTarget | null = null;
    private ready = false;
    private tools: readonly AgentToolListing[] = [];
    private readonly pending = new Map<string, Pending>();
    private readonly readyWaiters = new Set<() => void>();

    constructor(private readonly timeouts: BridgeTimeouts = {}) {}

    /** The editor window's contents: calls go there once it says it is ready */
    attach(target: BridgeTarget): void {
        if (this.target?.id !== target.id) this.closed();
        this.target = target;
    }

    /**
     * The window is reloading, navigating or gone: calls in flight end with `app_closed`, and new
     * ones do until it is ready again.
     */
    closed(): void {
        this.ready = false;
        for (const [callId, pending] of [...this.pending]) {
            this.pending.delete(callId);
            pending.reject(new BridgeRefusal("app_closed"));
        }
    }

    /** The editor window, `senderId`, has loaded and listed its tools */
    onReady(senderId: number, payload: unknown): void {
        if (!this.target || senderId !== this.target.id) return;
        const tools = (payload as Partial<AgentsReady> | null)?.tools;
        if (!Array.isArray(tools)) return;
        // The list is the same for the whole run of the app (ADR 0022 §3); the first is kept
        if (this.tools.length === 0) this.tools = tools as AgentToolListing[];
        this.ready = true;
        for (const waiter of [...this.readyWaiters]) waiter();
    }

    /** A result from `senderId`; anything not from the editor window, or not a known call, is dropped */
    onResult(senderId: number, payload: unknown): void {
        if (!this.target || senderId !== this.target.id) return;
        const result = payload as Partial<AgentCallResult> | null;
        if (
            typeof result?.callId !== "string" ||
            typeof result.result !== "object" ||
            result.result === null ||
            typeof result.result.ok !== "boolean"
        )
            return;
        const pending = this.pending.get(result.callId);
        if (!pending) return;
        this.pending.delete(result.callId);
        if (JSON.stringify(result).length > MAX_RESULT_BYTES) {
            pending.reject(new BridgeRefusal("internal_error"));
            return;
        }
        pending.resolve(result as AgentCallResult);
    }

    get isReady(): boolean {
        return this.ready;
    }

    /** The tools the renderer listed; empty until it has loaded once */
    get toolList(): readonly AgentToolListing[] {
        return this.tools;
    }

    tool(name: string): AgentToolListing | undefined {
        return this.tools.find((tool) => tool.name === name);
    }

    /** Waits up to `timeoutMs` for the renderer to be ready; true if it is */
    async whenReady(timeoutMs: number): Promise<boolean> {
        if (this.ready) return true;
        return new Promise<boolean>((resolve) => {
            const done = (ready: boolean) => {
                clearTimeout(timer);
                this.readyWaiters.delete(onReady);
                resolve(ready);
            };
            const onReady = () => done(true);
            const timer = setTimeout(() => done(false), timeoutMs);
            this.readyWaiters.add(onReady);
        });
    }

    /**
     * Runs `tool` in the renderer and resolves with its result. When `signal` aborts, the renderer
     * is told to stop; the call still waits for its answer (a write that had already committed is
     * `ok: true`), so the next call can't start while this one runs. Throws `BridgeRefusal` when
     * the window isn't ready or goes away.
     */
    call(
        tool: string,
        args: unknown,
        client: string | null,
        signal?: AbortSignal,
        {
            readOnly = false,
            requester = null,
        }: {
            readOnly?: boolean;
            /** Who is asking, as main knows it (`URL_ROUTE_REQUESTER` or a socket connection's key) */
            requester?: string | null;
        } = {},
    ): Promise<AgentCallResult> {
        const target = this.target;
        if (!target || !this.ready)
            return Promise.reject(new BridgeRefusal("app_closed"));
        const callId = randomUUID();
        const { readTimeoutMs = 120_000, cancelGraceMs = 10_000 } =
            this.timeouts;
        return new Promise<AgentCallResult>((resolve, reject) => {
            const timers: ReturnType<typeof setTimeout>[] = [];
            const giveUp = (code: "cancelled" | "internal_error") => {
                const pending = this.pending.get(callId);
                if (!pending) return;
                this.pending.delete(callId);
                pending.reject(new BridgeRefusal(code));
            };
            const onAbort = () => {
                if (!this.pending.has(callId)) return;
                target.send(AGENTS_CANCEL_CHANNEL, {
                    callId,
                } satisfies AgentCancel);
                timers.push(
                    setTimeout(() => giveUp("cancelled"), cancelGraceMs),
                );
            };
            if (readOnly)
                timers.push(
                    setTimeout(() => giveUp("internal_error"), readTimeoutMs),
                );
            const settle = () => {
                signal?.removeEventListener("abort", onAbort);
                for (const timer of timers) clearTimeout(timer);
            };
            this.pending.set(callId, {
                resolve: (result) => {
                    settle();
                    resolve(result);
                },
                reject: (refusal) => {
                    settle();
                    reject(refusal);
                },
            });
            signal?.addEventListener("abort", onAbort, { once: true });
            try {
                target.send(AGENTS_CALL_CHANNEL, {
                    callId,
                    tool,
                    args,
                    client,
                    requester,
                } satisfies AgentCall);
            } catch {
                this.pending.delete(callId);
                settle();
                reject(new BridgeRefusal("app_closed"));
                return;
            }
            if (signal?.aborted) onAbort();
        });
    }
}
