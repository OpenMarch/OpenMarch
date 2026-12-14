import { create } from "zustand";
import tolgee from "@/global/singletons/Tolgee";
import type { AgentRefusal } from "@/commands/result";
import { refuse } from "@/commands/runCommand";
import { agentRefusal } from "./agentResults";
import type { AgentToolResult } from "./agentTool";

/**
 * In-memory store for person-confirm agent requests (ADR 0022, 2026-12-11 amendment, decision 11):
 * - A `requiresPerson` tool creates one pending request here and returns immediately with
 *   `status: "waiting_for_person"` and `request_id`, never holding the call queue.
 * - `AgentRequestCard` on `AgentIndicator` lets the person approve or decline with a trusted click
 *   after a 400 ms guard against a click already under way.
 * - After a trusted Approve, `recheck` verifies the request still applies before `execute` runs.
 * - Declining starts a short cooldown for whoever asked, so an agent can't spam prompts. It goes by
 *   the requester main names (its connection), not the name the agent reports (fork #1654), and a
 *   global cap on new cards a minute holds however an agent reconnects.
 * - A request that expires leaves a short note in the title-bar pill (`expired`).
 * - Requests are forgotten when the show closes (`clearAgentRequests` in `openShow.ts`).
 */

/** Guard window after the request card appears or the window regains focus: clicks earlier than this are ignored. */
export const CLICK_GUARD_MS = 400;

/** Cooldown after the person declines a request before the same requester can open another. */
export const DECLINE_COOLDOWN_MS = 30_000;

/** At most this many request cards in `REQUEST_RATE_WINDOW_MS`, from every agent together. */
export const MAX_REQUESTS_PER_WINDOW = 5;
export const REQUEST_RATE_WINDOW_MS = 60_000;

/** How long the pill says a request expired. */
export const EXPIRED_NOTE_MS = 5_000;

/** How long a pending request stays open before it expires and is withdrawn (ADR 0022 prompt window). */
export const REQUEST_EXPIRY_MS = 120_000;

/** Maximum time `wait_for_request` waits in one call before returning `waiting_for_person`. */
export const MAX_REQUEST_WAIT_MS = 30_000;

const MAX_SETTLED_REQUESTS = 50;

export type AgentRequestStatus =
    | "waiting_for_person"
    | "running"
    | "done"
    | "declined"
    | "cancelled"
    | "failed";

export interface RequestRecheckFailure {
    /** Coded refusal sent back to the agent. */
    readonly refusal: AgentRefusal;
    /** Person-facing localized explanation shown when a click can't run. */
    readonly personMessage: string;
}

export interface AgentPersonRequestInput {
    readonly tool: string;
    /** Sanitized agent display name (e.g. "Claude Desktop" or "An agent"). */
    readonly agent: string;
    /** Who asked, as main knows it (`AgentToolContext.requester`): the decline cooldown goes by this. */
    readonly requester: string;
    /** Tolgee key for the card's primary sentence describing what the agent asks for. */
    readonly titleKey: string;
    readonly titleParams?: Readonly<Record<string, string | number>>;
    /** Optional Tolgee key for secondary explanation/warning (e.g. "This cannot be undone."). */
    readonly detailKey?: string;
    readonly detailParams?: Readonly<Record<string, string | number>>;
    /** Optional structured plain-text items (never agent prose) rendered under the title. */
    readonly detailItems?: readonly string[];
    /** Tolgee key for the action-named Approve button (e.g. "Remove", "Open Export"). */
    readonly confirmLabelKey: string;
    readonly confirmLabelParams?: Readonly<Record<string, string | number>>;
    /** Red button styling for irreversible or high-impact confirmations. */
    readonly destructive?: boolean;
    /**
     * Runs after the person's trusted click to confirm the request still applies (same show open,
     * not playing, update still downloaded, etc.). Return null when safe to execute.
     */
    readonly recheck: () =>
        | Promise<RequestRecheckFailure | null>
        | RequestRecheckFailure
        | null;
    /** Runs once `recheck` passes. Never runs before a trusted click past the 400 ms guard. */
    readonly execute: () => Promise<AgentToolResult> | AgentToolResult;
}

export interface AgentPersonRequest {
    readonly id: string;
    readonly tool: string;
    readonly agent: string;
    readonly createdAt: number;
    /** First timestamp the request card rendered on screen (used with `createdAt` for 400 ms guard). */
    readonly shownAt: number | null;
    readonly status: AgentRequestStatus;
    readonly titleKey: string;
    readonly titleParams?: Readonly<Record<string, string | number>>;
    readonly detailKey?: string;
    readonly detailParams?: Readonly<Record<string, string | number>>;
    readonly detailItems?: readonly string[];
    readonly confirmLabelKey: string;
    readonly confirmLabelParams?: Readonly<Record<string, string | number>>;
    readonly destructive?: boolean;
    readonly outcome?: AgentToolResult;
}

export interface FailedRequestNotice {
    readonly agent: string;
    readonly message: string;
}

/** A request that expired without an answer, noted briefly in the title-bar pill. */
export interface ExpiredRequestNote {
    readonly id: string;
    readonly agent: string;
}

export type CreateRequestResult =
    | { readonly ok: true; readonly id: string }
    | { readonly ok: false; readonly refusal: AgentRefusal };

export type ClickActionResult =
    | {
          readonly acted: false;
          readonly ignored: "untrusted" | "too_early" | "not_pending";
      }
    | { readonly acted: true; readonly status: "done" | "declined" | "failed" };

export type CancelRequestResult =
    | { readonly found: false }
    | { readonly found: true; readonly running: true }
    | {
          readonly found: true;
          readonly running?: false;
          readonly cancelled: boolean;
          readonly status: AgentRequestStatus;
      };

export type WaitRequestResult =
    | { readonly found: false }
    | { readonly found: true; readonly aborted: true }
    | {
          readonly found: true;
          readonly aborted?: false;
          readonly status:
              | "waiting_for_person"
              | "done"
              | "declined"
              | "cancelled"
              | "failed";
          readonly outcome?: AgentToolResult;
      };

interface InternalRequestRecord {
    public: AgentPersonRequest;
    readonly requester: string;
    readonly recheck: AgentPersonRequestInput["recheck"];
    readonly execute: AgentPersonRequestInput["execute"];
    expiryTimer: ReturnType<typeof setTimeout> | null;
}

type SettledStatus = "done" | "declined" | "cancelled" | "failed";

type Waiter = (settled: {
    readonly status: SettledStatus;
    readonly outcome?: AgentToolResult;
}) => void;

/** A new random request id: 128 bits, URL-safe, `rq_` prefix. */
export function newRequestId(): string {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return `rq_${btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
}

const records = new Map<string, InternalRequestRecord>();
const waiters = new Map<string, Set<Waiter>>();
let settledOrder: string[] = [];
/** Decline cooldown deadlines by requester (`AgentToolContext.requester -> epoch ms`). */
const cooldownUntilByRequester = new Map<string, number>();
/** When each recent request card was opened, for `MAX_REQUESTS_PER_WINDOW`. */
let recentRequestTimes: number[] = [];
/** Most recent timestamp the editor window gained focus / visibility, for the 400 ms click guard. */
let lastFocusAt = 0;

function clearRecordTimer(record: InternalRequestRecord): void {
    if (record.expiryTimer !== null) {
        clearTimeout(record.expiryTimer);
        record.expiryTimer = null;
    }
}

function notifyWaiters(
    id: string,
    status: SettledStatus,
    outcome?: AgentToolResult,
): void {
    const list = waiters.get(id);
    if (!list) return;
    waiters.delete(id);
    for (const fn of [...list]) fn({ status, outcome });
}

function trackSettled(id: string): void {
    settledOrder = settledOrder.filter((item) => item !== id);
    settledOrder.push(id);
    while (settledOrder.length > MAX_SETTLED_REQUESTS) {
        const oldest = settledOrder.shift();
        if (oldest && oldest !== useAgentRequestStore.getState().active?.id) {
            const oldRecord = records.get(oldest);
            if (oldRecord) clearRecordTimer(oldRecord);
            records.delete(oldest);
            waiters.delete(oldest);
        }
    }
}

function expirePendingRecord(id: string): void {
    const record = records.get(id);
    if (!record || record.public.status !== "waiting_for_person") return;
    clearRecordTimer(record);
    record.public = { ...record.public, status: "cancelled" };
    trackSettled(id);
    useAgentRequestStore.setState((state) =>
        state.active?.id === id
            ? {
                  active: null,
                  tucked: false,
                  expired: { id, agent: record.public.agent },
              }
            : {},
    );
    notifyWaiters(id, "cancelled");
}

function expireStaleRequests(now: number): void {
    for (const [id, record] of [...records.entries()]) {
        if (
            record.public.status === "waiting_for_person" &&
            now - record.public.createdAt >= REQUEST_EXPIRY_MS
        ) {
            expirePendingRecord(id);
        }
    }
}

interface AgentRequestStoreState {
    /** The currently pending or running request shown on the request card, or null. */
    readonly active: AgentPersonRequest | null;
    /** Whether the floating card is tucked into the title-bar pill without declining. */
    readonly tucked: boolean;
    /** Brief notice when a person's click could not run because the re-check failed. */
    readonly lastNotice: FailedRequestNotice | null;
    /** The request shown that last expired, while the pill notes it (`EXPIRED_NOTE_MS`). */
    readonly expired: ExpiredRequestNote | null;
    dismissNotice: () => void;
    dismissExpired: (id: string) => void;
    tuck: () => void;
    untuck: () => void;
    markShown: (id: string, now?: number) => void;
    markWindowFocused: (now?: number) => void;
    approve: (
        id: string,
        options: { readonly trusted: boolean; readonly now?: number },
    ) => Promise<ClickActionResult>;
    decline: (
        id: string,
        options: { readonly trusted: boolean; readonly now?: number },
    ) => ClickActionResult;
}

async function executeApprovedRequest(
    id: string,
    record: InternalRequestRecord,
    set: (
        updater: (
            state: AgentRequestStoreState,
        ) => Partial<AgentRequestStoreState>,
    ) => void,
): Promise<ClickActionResult> {
    let blocked: RequestRecheckFailure | null = null;
    try {
        blocked = await record.recheck();
    } catch (error) {
        console.error(
            `Agent request ${record.public.tool} re-check failed`,
            error,
        );
        blocked = {
            refusal: agentRefusal(
                refuse(
                    "internal_error",
                    tolgee.t("commands.refusals.internalError"),
                ),
            ),
            personMessage: tolgee.t("agents.request.failedGeneric"),
        };
    }

    if (blocked) {
        const stillTracked = records.get(id) === record;
        record.public = {
            ...record.public,
            status: "failed",
            outcome: blocked.refusal,
        };
        if (stillTracked) trackSettled(id);
        set((state) => ({
            active: state.active?.id === id ? null : state.active,
            tucked: state.active?.id === id ? false : state.tucked,
            lastNotice: {
                agent: record.public.agent,
                message: blocked.personMessage,
            },
        }));
        notifyWaiters(id, "failed", blocked.refusal);
        return { acted: true, status: "failed" };
    }

    let outcome: AgentToolResult;
    try {
        outcome = await record.execute();
    } catch (error) {
        console.error(
            `Agent request ${record.public.tool} execution failed`,
            error,
        );
        outcome = refuse(
            "internal_error",
            tolgee.t("commands.refusals.internalError"),
        );
    }

    const status: "done" | "failed" = outcome.ok ? "done" : "failed";
    const stillTracked = records.get(id) === record;
    record.public = { ...record.public, status, outcome };
    if (stillTracked) trackSettled(id);
    set((state) => ({
        active: state.active?.id === id ? null : state.active,
        tucked: state.active?.id === id ? false : state.tucked,
        lastNotice:
            status === "failed"
                ? {
                      agent: record.public.agent,
                      message: tolgee.t("agents.request.failedGeneric"),
                  }
                : null,
    }));
    notifyWaiters(id, status, outcome);
    return { acted: true, status };
}

function checkTrustedClickGuard(
    id: string,
    trusted: boolean,
    now: number,
):
    | { readonly ok: true; readonly record: InternalRequestRecord }
    | { readonly ok: false; readonly result: ClickActionResult } {
    if (!trusted)
        return { ok: false, result: { acted: false, ignored: "untrusted" } };
    expireStaleRequests(now);
    const record = records.get(id);
    if (!record || record.public.status !== "waiting_for_person") {
        return { ok: false, result: { acted: false, ignored: "not_pending" } };
    }
    const guardStart = Math.max(
        record.public.createdAt,
        record.public.shownAt ?? record.public.createdAt,
        lastFocusAt,
    );
    if (now - guardStart < CLICK_GUARD_MS) {
        return { ok: false, result: { acted: false, ignored: "too_early" } };
    }
    return { ok: true, record };
}

export const useAgentRequestStore = create<AgentRequestStoreState>(
    (set, get) => ({
        active: null,
        tucked: false,
        lastNotice: null,
        expired: null,

        dismissNotice: () => set({ lastNotice: null }),

        dismissExpired: (id) =>
            set((state) => (state.expired?.id === id ? { expired: null } : {})),

        tuck: () =>
            set((state) =>
                state.active && state.active.status === "waiting_for_person"
                    ? { tucked: true }
                    : {},
            ),

        untuck: () => set({ tucked: false }),

        markShown: (id, now = Date.now()) => {
            const record = records.get(id);
            if (!record || record.public.status !== "waiting_for_person")
                return;
            const nextShownAt = Math.max(record.public.shownAt ?? 0, now);
            if (record.public.shownAt === nextShownAt) return;
            record.public = { ...record.public, shownAt: nextShownAt };
            if (get().active?.id === id) {
                set({ active: record.public });
            }
        },

        markWindowFocused: (now = Date.now()) => {
            lastFocusAt = Math.max(lastFocusAt, now);
        },

        approve: async (id, { trusted, now = Date.now() }) => {
            const guard = checkTrustedClickGuard(id, trusted, now);
            if (!guard.ok) return guard.result;
            clearRecordTimer(guard.record);
            guard.record.public = { ...guard.record.public, status: "running" };
            set({
                active: guard.record.public,
                tucked: false,
                lastNotice: null,
            });
            return await executeApprovedRequest(id, guard.record, set);
        },

        decline: (id, { trusted, now = Date.now() }) => {
            const guard = checkTrustedClickGuard(id, trusted, now);
            if (!guard.ok) return guard.result;
            clearRecordTimer(guard.record);
            guard.record.public = {
                ...guard.record.public,
                status: "declined",
            };
            cooldownUntilByRequester.set(
                guard.record.requester,
                now + DECLINE_COOLDOWN_MS,
            );
            trackSettled(id);
            set((state) => ({
                active: state.active?.id === id ? null : state.active,
                tucked: state.active?.id === id ? false : state.tucked,
                lastNotice: null,
            }));
            notifyWaiters(id, "declined");
            return { acted: true, status: "declined" };
        },
    }),
);

/** Records that the editor window regained focus or became visible (restarts the 400 ms click guard). */
export function markAgentRequestWindowFocused(now = Date.now()): void {
    useAgentRequestStore.getState().markWindowFocused(now);
}

/**
 * Checks whether `requester` can open a new person request right now: its decline cooldown, the
 * single-pending limit, and the global cap on new cards a minute.
 */
export function checkCanCreateAgentRequest(
    requester: string,
    now = Date.now(),
): AgentRefusal | null {
    expireStaleRequests(now);
    const cooldownUntil = cooldownUntilByRequester.get(requester) ?? 0;
    if (now < cooldownUntil) {
        return agentRefusal(
            refuse("declined", tolgee.t("agents.refusals.requestCooldown")),
        );
    }
    if (cooldownUntil > 0) cooldownUntilByRequester.delete(requester);
    if (useAgentRequestStore.getState().active !== null) {
        return agentRefusal(
            refuse("busy", tolgee.t("agents.refusals.requestBusy")),
        );
    }
    recentRequestTimes = recentRequestTimes.filter(
        (at) => now - at < REQUEST_RATE_WINDOW_MS && at <= now,
    );
    if (recentRequestTimes.length >= MAX_REQUESTS_PER_WINDOW) {
        return agentRefusal(
            refuse("busy", tolgee.t("agents.refusals.requestRateLimit")),
        );
    }
    return null;
}

/** Creates a pending person request and displays it on the request card. */
export function createAgentRequest(
    input: AgentPersonRequestInput,
    now = Date.now(),
): CreateRequestResult {
    const refusal = checkCanCreateAgentRequest(input.requester, now);
    if (refusal) return { ok: false, refusal };
    recentRequestTimes.push(now);

    const id = newRequestId();
    const request: AgentPersonRequest = {
        id,
        tool: input.tool,
        agent: input.agent,
        createdAt: now,
        shownAt: null,
        status: "waiting_for_person",
        titleKey: input.titleKey,
        titleParams: input.titleParams,
        detailKey: input.detailKey,
        detailParams: input.detailParams,
        detailItems: input.detailItems,
        confirmLabelKey: input.confirmLabelKey,
        confirmLabelParams: input.confirmLabelParams,
        destructive: input.destructive,
    };
    const expiryTimer = setTimeout(
        () => expirePendingRecord(id),
        REQUEST_EXPIRY_MS,
    );
    records.set(id, {
        public: request,
        requester: input.requester,
        recheck: input.recheck,
        execute: input.execute,
        expiryTimer,
    });
    useAgentRequestStore.setState({
        active: request,
        tucked: false,
        lastNotice: null,
        expired: null,
    });
    return { ok: true, id };
}

/** Withdraws a pending request and wakes any waiting `wait_for_request` calls. */
export function cancelAgentRequest(
    id: string,
    now = Date.now(),
): CancelRequestResult {
    expireStaleRequests(now);
    const record = records.get(id);
    if (!record) return { found: false };
    const status = record.public.status;
    if (status === "running") return { found: true, running: true };
    if (status !== "waiting_for_person") {
        return { found: true, cancelled: false, status };
    }
    clearRecordTimer(record);
    record.public = { ...record.public, status: "cancelled" };
    trackSettled(id);
    useAgentRequestStore.setState((state) => ({
        active: state.active?.id === id ? null : state.active,
        tucked: state.active?.id === id ? false : state.tucked,
    }));
    notifyWaiters(id, "cancelled");
    return { found: true, cancelled: true, status: "cancelled" };
}

/**
 * Waits up to `timeoutMs` (capped at `MAX_REQUEST_WAIT_MS`) for request `id` to settle.
 * Returns immediately if already settled, `waiting_for_person` on timeout, or `aborted: true`
 * if `signal` aborts (leaving the pending request intact).
 */
export function waitForAgentRequest(
    id: string,
    {
        timeoutMs = MAX_REQUEST_WAIT_MS,
        signal,
        now = Date.now(),
    }: {
        readonly timeoutMs?: number;
        readonly signal?: AbortSignal;
        readonly now?: number;
    } = {},
): Promise<WaitRequestResult> {
    expireStaleRequests(now);
    const record = records.get(id);
    if (!record) return Promise.resolve({ found: false });

    const { status, outcome } = record.public;
    if (status !== "waiting_for_person" && status !== "running") {
        return Promise.resolve({ found: true, status, outcome });
    }
    if (signal?.aborted) {
        return Promise.resolve({ found: true, aborted: true });
    }

    const boundedMs = Math.min(MAX_REQUEST_WAIT_MS, Math.max(0, timeoutMs));
    return new Promise<WaitRequestResult>((resolve) => {
        let settled = false;
        const finish = (result: WaitRequestResult) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            signal?.removeEventListener("abort", onAbort);
            const setForId = waiters.get(id);
            if (setForId) {
                setForId.delete(onSettle);
                if (setForId.size === 0) waiters.delete(id);
            }
            resolve(result);
        };
        const onSettle: Waiter = ({ status: next, outcome: nextOutcome }) =>
            finish({ found: true, status: next, outcome: nextOutcome });
        const onAbort = () => finish({ found: true, aborted: true });
        const timer = setTimeout(
            () => finish({ found: true, status: "waiting_for_person" }),
            boundedMs,
        );

        let setForId = waiters.get(id);
        if (!setForId) {
            setForId = new Set();
            waiters.set(id, setForId);
        }
        setForId.add(onSettle);
        signal?.addEventListener("abort", onAbort, { once: true });
    });
}

/**
 * Withdraws pending requests and forgets settled ones when the show closes/switches or AI agents
 * are turned off (ADR 0022 decision 11). Requests already `running` keep their record and waiters
 * so their real outcome (`done` or `failed`) is still reported when execution finishes.
 */
export function clearAgentRequests(): void {
    for (const [id, record] of [...records.entries()]) {
        if (record.public.status === "running") {
            continue;
        }
        clearRecordTimer(record);
        if (record.public.status === "waiting_for_person") {
            record.public = { ...record.public, status: "cancelled" };
            notifyWaiters(id, "cancelled");
        }
        records.delete(id);
        waiters.delete(id);
    }
    settledOrder = settledOrder.filter((id) => records.has(id));
    useAgentRequestStore.setState({
        active: null,
        tucked: false,
        lastNotice: null,
        expired: null,
    });
}

/** Full reset for tests, including decline cooldown timers, focus guard timestamp, and running records. */
export function resetAgentRequests(): void {
    for (const [id, record] of [...records.entries()]) {
        clearRecordTimer(record);
        if (
            record.public.status === "waiting_for_person" ||
            record.public.status === "running"
        ) {
            notifyWaiters(id, "cancelled");
        }
    }
    records.clear();
    waiters.clear();
    settledOrder = [];
    cooldownUntilByRequester.clear();
    recentRequestTimes = [];
    lastFocusAt = 0;
    useAgentRequestStore.setState({
        active: null,
        tucked: false,
        lastNotice: null,
        expired: null,
    });
}

/** Reads remaining decline cooldown in ms for `requester` (for diagnostics/tests). */
export function agentRequestCooldownRemainingMs(
    requester: string,
    now = Date.now(),
): number {
    return Math.max(0, (cooldownUntilByRequester.get(requester) ?? 0) - now);
}
