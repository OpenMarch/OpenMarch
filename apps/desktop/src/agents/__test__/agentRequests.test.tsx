/* eslint-disable max-lines-per-function */
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from "@testing-library/react";
import {
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import { TolgeeProvider } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";
import { describeDbTests, schema } from "@/test/base";
import { useAuthStore } from "@/auth/AuthStore";
import {
    DEFAULT_COORDINATE_SHEET_OPTIONS,
    DEFAULT_DRILL_CHART_OPTIONS,
    DEFAULT_VIDEO_OPTIONS,
    useExportOptionsStore,
} from "@/components/exporting/exportOptionsStore";
import { useMobileUploadDraftStore } from "@/components/mobile/mobileUploadDraftStore";
import * as uploadService from "@/components/mobile/utilities/upload-service";
import * as videoRenderer from "@/components/exporting/video/videoRenderer";
import {
    addShowAssetInTransaction,
    getShowAssets,
} from "@/db-functions/showAssets";
import { updateWorkspaceSettingsParsed } from "@/db-functions/workspaceSettings";
import type { UpdateState } from "@/global/updates";
import { WORKING_COPY_SET_SAVES_CHANNEL } from "@/settings/settingsChannels";
import { useAppDialogStore } from "@/stores/AppDialogStore";
import { useEditorModeStore } from "@/stores/EditorModeStore";
import { useInputModeStore } from "@/stores/InputModeStore";
import { useIsPlayingStore } from "@/stores/IsPlayingStore";
import { usePreviewModeStore } from "@/stores/PreviewModeStore";
import { useSidebarModalStore } from "@/stores/SidebarModalStore";
import { eq } from "drizzle-orm";
import AgentIndicator from "../AgentIndicator";
import { startAgentBridge } from "../agentBridge";
import {
    cancelAgentRequest,
    CLICK_GUARD_MS,
    DECLINE_COOLDOWN_MS,
    EXPIRED_NOTE_MS,
    MAX_REQUESTS_PER_WINDOW,
    REQUEST_EXPIRY_MS,
    REQUEST_RATE_WINDOW_MS,
    resetAgentRequests,
    useAgentRequestStore,
} from "../agentRequestStore";
import {
    resetAgentRevertEntries,
    useAgentRevertStore,
} from "../agentRevertStore";
import { allAgentTools } from "../agentTools";
import { showClosed, showOpened } from "../openShow";
import type { AgentCall } from "../protocol";
import { runAgentCall } from "../runAgentCall";

/**
 * Person-confirm requests, the request card on AgentIndicator, and every step 3 tool
 * (ADR 0022, 2026-12-11 amendment, decision 11):
 * - request flows to done, declined (+ cooldown), cancelled, timed out, and forgotten on show close;
 * - untrusted and too-early (< 400 ms) clicks are ignored; post-click re-checks block stale clicks;
 * - every tool's refusals;
 * - exports never write files without the person;
 * - mobile upload never uploads without the person.
 */

const tools = () =>
    new Map(allAgentTools().map((tool) => [tool.listing.name, tool]));

let callSeq = 0;
/**
 * A call as main sends it. `requester` is who main says is asking (a socket connection, or the URL
 * route); by default each client name gets its own connection.
 */
const makeCall = (
    tool: string,
    args: unknown,
    client: string | null = "Claude Desktop",
    requester: string | null = `socket:${client ?? "unnamed"}`,
): AgentCall => ({
    callId: `req_${++callSeq}`,
    tool,
    args,
    client,
    requester,
});

const signal = () => new AbortController().signal;

/**
 * Invokes the button's React `onClick` handler with a click event whose `isTrusted` matches a
 * real browser activation (jsdom marks native `Event.isTrusted` non-configurable `false`).
 */
function trustedClick(element: HTMLElement, nativeTrusted = true) {
    const propsKey = Object.keys(element).find((key) =>
        key.startsWith("__reactProps$"),
    );
    if (!propsKey) throw new Error("Missing React props on button");
    const props = (
        element as unknown as Record<
            string,
            { onClick?: (event: unknown) => void }
        >
    )[propsKey];
    act(() => {
        props?.onClick?.({
            isTrusted: true,
            nativeEvent: { isTrusted: nativeTrusted },
        });
    });
}

function makeUpdateState(
    phase: UpdateState["phase"],
    overrides: Partial<UpdateState> = {},
): UpdateState {
    return {
        currentVersion: "0.9.0",
        channel: "stable",
        phase,
        needsMoveToApplications: false,
        automaticDownload: true,
        ...overrides,
    };
}

function resetStores() {
    resetAgentRequests();
    resetAgentRevertEntries();
    useEditorModeStore.setState({ mode: "expert", loaded: true });
    useIsPlayingStore.setState({ isPlaying: false });
    usePreviewModeStore.setState({ isPreview: false });
    useExportOptionsStore.getState().reset();
    useMobileUploadDraftStore.getState().reset();
    useAppDialogStore.setState({ exportOpen: false, exportTab: "mobile" });
    useSidebarModalStore.setState({
        isOpen: false,
        content: null,
        contentId: null,
    });
    useAuthStore.setState({
        isAuthenticated: false,
        isLoading: false,
        user: null,
        error: null,
    });
    showClosed();
}

beforeAll(async () => {
    await tolgee.run();
});

beforeEach(() => {
    resetStores();
});

afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
    resetStores();
});

describe("request plumbing and lifecycle", () => {
    it("flows a request to done, declined (+ cooldown), cancelled, timed out, and forgotten on show close", async () => {
        showOpened("Fall Show");
        useEditorModeStore.setState({ mode: "basic", loaded: true });

        // 1. Done: returns waiting_for_person immediately, wait_for_request resolves with result
        const start = await runAgentCall(
            makeCall("request_editor_mode", { mode: "expert" }),
            tools(),
            signal(),
        );
        expect(start.result).toMatchObject({
            ok: true,
            status: "waiting_for_person",
        });
        const reqId = (start.result as { request_id: string }).request_id;
        expect(reqId).toMatch(/^rq_/);
        expect(useEditorModeStore.getState().mode).toBe("basic");

        // Second request while one is pending is refused with busy
        const busy = await runAgentCall(
            makeCall("request_editor_mode", { mode: "expert" }),
            tools(),
            signal(),
        );
        expect(busy.result).toMatchObject({ ok: false, code: "busy" });

        // 2. Timed out: wait_for_request with short timeout returns waiting_for_person without cancelling
        const timedOut = await runAgentCall(
            makeCall("wait_for_request", {
                request_id: reqId,
                timeout_ms: 15,
            }),
            tools(),
            signal(),
        );
        expect(timedOut.result).toMatchObject({
            ok: true,
            request_id: reqId,
            status: "waiting_for_person",
        });
        expect(useAgentRequestStore.getState().active?.id).toBe(reqId);

        // Start waiting, then approve after the 400 ms guard
        const waiting = runAgentCall(
            makeCall("wait_for_request", {
                request_id: reqId,
                timeout_ms: 5000,
            }),
            tools(),
            signal(),
        );
        await useAgentRequestStore.getState().approve(reqId, {
            trusted: true,
            now: Date.now() + CLICK_GUARD_MS + 50,
        });
        const done = await waiting;
        expect(done.result).toMatchObject({
            ok: true,
            request_id: reqId,
            status: "done",
            result: {
                ok: true,
                mode: "expert",
                previous: "basic",
                changed: true,
            },
        });
        expect(useEditorModeStore.getState().mode).toBe("expert");
        // Mode switch is also logged in the Revert drawer
        expect(useAgentRevertStore.getState().entries).toHaveLength(1);

        // 3. Cancelled via cancel_request
        const req2 = await runAgentCall(
            makeCall("request_editor_mode", { mode: "basic" }),
            tools(),
            signal(),
        );
        const reqId2 = (req2.result as { request_id: string }).request_id;
        const waiting2 = runAgentCall(
            makeCall("wait_for_request", {
                request_id: reqId2,
                timeout_ms: 5000,
            }),
            tools(),
            signal(),
        );
        const cancelled = await runAgentCall(
            makeCall("cancel_request", { request_id: reqId2 }),
            tools(),
            signal(),
        );
        expect(cancelled.result).toMatchObject({
            ok: true,
            request_id: reqId2,
            status: "cancelled",
            cancelled: true,
        });
        expect((await waiting2).result).toMatchObject({
            ok: true,
            request_id: reqId2,
            status: "cancelled",
        });
        expect(useEditorModeStore.getState().mode).toBe("expert");

        // 4. Declined starts cooldown so immediate retry is refused with declined
        const req3 = await runAgentCall(
            makeCall("request_editor_mode", { mode: "basic" }),
            tools(),
            signal(),
        );
        const reqId3 = (req3.result as { request_id: string }).request_id;
        const nowDecline = Date.now() + CLICK_GUARD_MS + 100;
        const declineOutcome = useAgentRequestStore
            .getState()
            .decline(reqId3, { trusted: true, now: nowDecline });
        expect(declineOutcome).toEqual({ acted: true, status: "declined" });

        // Reading settled outcome after the fact returns declined immediately
        const declinedWait = await runAgentCall(
            makeCall("wait_for_request", { request_id: reqId3 }),
            tools(),
            signal(),
        );
        expect(declinedWait.result).toMatchObject({
            ok: true,
            request_id: reqId3,
            status: "declined",
        });

        const duringCooldown = await runAgentCall(
            makeCall("request_editor_mode", { mode: "basic" }),
            tools(),
            signal(),
        );
        expect(duringCooldown.result).toMatchObject({
            ok: false,
            code: "declined",
        });

        // 5. Forgotten when the show closes
        resetAgentRequests();
        const req4 = await runAgentCall(
            makeCall("request_editor_mode", { mode: "basic" }),
            tools(),
            signal(),
        );
        const reqId4 = (req4.result as { request_id: string }).request_id;
        const waiting4 = runAgentCall(
            makeCall("wait_for_request", {
                request_id: reqId4,
                timeout_ms: 5000,
            }),
            tools(),
            signal(),
        );
        showClosed();
        expect((await waiting4).result).toMatchObject({
            ok: true,
            request_id: reqId4,
            status: "cancelled",
        });
        // Unknown afterwards because requests were forgotten on show close
        const afterClose = await runAgentCall(
            makeCall("wait_for_request", { request_id: reqId4 }),
            tools(),
            signal(),
        );
        expect(afterClose.result).toMatchObject({
            ok: false,
            code: "not_found",
            param: "request_id",
        });
        const cancelUnknown = await runAgentCall(
            makeCall("cancel_request", { request_id: reqId4 }),
            tools(),
            signal(),
        );
        expect(cancelUnknown.result).toMatchObject({
            ok: false,
            code: "not_found",
            param: "request_id",
        });
    });

    it("refuses unknown params and already-in-mode returns done without a card", async () => {
        useEditorModeStore.setState({ mode: "expert", loaded: true });
        const already = await runAgentCall(
            makeCall("request_editor_mode", { mode: "expert" }),
            tools(),
            signal(),
        );
        expect(already.result).toMatchObject({
            ok: true,
            status: "done",
            mode: "expert",
            changed: false,
        });
        expect(useAgentRequestStore.getState().active).toBeNull();

        const badMode = await runAgentCall(
            makeCall("request_editor_mode", { mode: "pro" }),
            tools(),
            signal(),
        );
        expect(badMode.result).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "mode",
        });

        const badWait = await runAgentCall(
            makeCall("wait_for_request", {
                request_id: "rq_1",
                timeout_ms: 60_000,
            }),
            tools(),
            signal(),
        );
        expect(badWait.result).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "timeout_ms",
        });
    });

    it("expires a pending request after 2 minutes without starting a decline cooldown", async () => {
        let now = 100_000;
        vi.spyOn(Date, "now").mockImplementation(() => now);
        useEditorModeStore.setState({ mode: "basic", loaded: true });

        const req = await runAgentCall(
            makeCall("request_editor_mode", { mode: "expert" }, "Claude"),
            tools(),
            signal(),
        );
        const reqId = (req.result as { request_id: string }).request_id;
        expect(useAgentRequestStore.getState().active?.id).toBe(reqId);

        // Advance past the 2-minute expiry window
        now += REQUEST_EXPIRY_MS;
        const waited = await runAgentCall(
            makeCall("wait_for_request", { request_id: reqId }),
            tools(),
            signal(),
        );
        expect(waited.result).toMatchObject({
            ok: true,
            request_id: reqId,
            status: "cancelled",
        });
        expect(useAgentRequestStore.getState().active).toBeNull();

        // Expiry does NOT start a decline cooldown, so the same agent can ask again right away
        const next = await runAgentCall(
            makeCall("request_editor_mode", { mode: "expert" }, "Claude"),
            tools(),
            signal(),
        );
        expect(next.result).toMatchObject({
            ok: true,
            status: "waiting_for_person",
        });
    });

    it("applies the decline cooldown only to the declined agent, not other agents", async () => {
        let now = 200_000;
        vi.spyOn(Date, "now").mockImplementation(() => now);
        useEditorModeStore.setState({ mode: "basic", loaded: true });

        const claudeReq = await runAgentCall(
            makeCall("request_editor_mode", { mode: "expert" }, "Claude"),
            tools(),
            signal(),
        );
        const claudeId = (claudeReq.result as { request_id: string })
            .request_id;

        now += CLICK_GUARD_MS + 10;
        expect(
            useAgentRequestStore
                .getState()
                .decline(claudeId, { trusted: true, now }),
        ).toEqual({ acted: true, status: "declined" });

        // Claude is blocked during its cooldown
        const claudeRetry = await runAgentCall(
            makeCall("request_editor_mode", { mode: "expert" }, "Claude"),
            tools(),
            signal(),
        );
        expect(claudeRetry.result).toMatchObject({
            ok: false,
            code: "declined",
        });

        // A different agent (Cursor) is NOT blocked by Claude's cooldown
        const cursorReq = await runAgentCall(
            makeCall("request_editor_mode", { mode: "expert" }, "Cursor"),
            tools(),
            signal(),
        );
        expect(cursorReq.result).toMatchObject({
            ok: true,
            status: "waiting_for_person",
        });

        // Single-pending limit still holds globally while Cursor's request is pending
        now += DECLINE_COOLDOWN_MS + 10;
        const claudeWhileBusy = await runAgentCall(
            makeCall("request_editor_mode", { mode: "expert" }, "Claude"),
            tools(),
            signal(),
        );
        expect(claudeWhileBusy.result).toMatchObject({
            ok: false,
            code: "busy",
        });
    });

    it("keys the decline cooldown by who main says is asking, so renaming itself doesn't help", async () => {
        let now = 300_000;
        vi.spyOn(Date, "now").mockImplementation(() => now);
        useEditorModeStore.setState({ mode: "basic", loaded: true });

        const ask = (client: string, requester: string) =>
            runAgentCall(
                makeCall(
                    "request_editor_mode",
                    { mode: "expert" },
                    client,
                    requester,
                ),
                tools(),
                signal(),
            );

        // A socket connection asks and the person declines
        const first = await ask("Claude Desktop", "socket:1");
        const firstId = (first.result as { request_id: string }).request_id;
        now += CLICK_GUARD_MS + 10;
        useAgentRequestStore
            .getState()
            .decline(firstId, { trusted: true, now });

        // The same connection under a new name is still cooling down
        expect(
            (await ask("Claude Desktop 2", "socket:1")).result,
        ).toMatchObject({ ok: false, code: "declined" });
        // Another connection with the declined agent's very name is not
        expect((await ask("Claude Desktop", "socket:2")).result).toMatchObject({
            ok: true,
            status: "waiting_for_person",
        });
        cancelAgentRequest(useAgentRequestStore.getState().active!.id, now);

        // URL-route clients share one requester: declining one cools down every name on it
        const viaUrl = await ask("Cursor", "url");
        const urlId = (viaUrl.result as { request_id: string }).request_id;
        now += CLICK_GUARD_MS + 10;
        useAgentRequestStore.getState().decline(urlId, { trusted: true, now });
        expect((await ask("Something Else", "url")).result).toMatchObject({
            ok: false,
            code: "declined",
        });

        // A call main sent without a requester shares one fallback key too
        const noKey = await runAgentCall(
            makeCall("request_editor_mode", { mode: "expert" }, "A", null),
            tools(),
            signal(),
        );
        const noKeyId = (noKey.result as { request_id: string }).request_id;
        now += CLICK_GUARD_MS + 10;
        useAgentRequestStore
            .getState()
            .decline(noKeyId, { trusted: true, now });
        expect(
            (
                await runAgentCall(
                    makeCall(
                        "request_editor_mode",
                        { mode: "expert" },
                        "B",
                        null,
                    ),
                    tools(),
                    signal(),
                )
            ).result,
        ).toMatchObject({ ok: false, code: "declined" });

        // After the cooldown the connection can ask again
        now += DECLINE_COOLDOWN_MS;
        expect(
            (await ask("Claude Desktop 3", "socket:1")).result,
        ).toMatchObject({ ok: true, status: "waiting_for_person" });
    });

    it("opens at most a few request cards a minute from every agent together", async () => {
        let now = 400_000;
        vi.spyOn(Date, "now").mockImplementation(() => now);
        useEditorModeStore.setState({ mode: "basic", loaded: true });

        // New connections each time, withdrawing each card at once: still capped
        for (let i = 0; i < MAX_REQUESTS_PER_WINDOW; i++) {
            const res = await runAgentCall(
                makeCall(
                    "request_editor_mode",
                    { mode: "expert" },
                    `Agent ${i}`,
                    `socket:${i}`,
                ),
                tools(),
                signal(),
            );
            expect(res.result).toMatchObject({ status: "waiting_for_person" });
            cancelAgentRequest(
                (res.result as { request_id: string }).request_id,
                now,
            );
            now += 1_000;
        }
        const over = await runAgentCall(
            makeCall(
                "request_editor_mode",
                { mode: "expert" },
                "New",
                "socket:new",
            ),
            tools(),
            signal(),
        );
        expect(over.result).toMatchObject({
            ok: false,
            code: "busy",
            reason: tolgee.t("agents.refusals.requestRateLimit"),
        });
        expect(useAgentRequestStore.getState().active).toBeNull();

        // Once the first card is a minute old, one more fits
        now = 400_000 + REQUEST_RATE_WINDOW_MS;
        const later = await runAgentCall(
            makeCall(
                "request_editor_mode",
                { mode: "expert" },
                "New",
                "socket:new",
            ),
            tools(),
            signal(),
        );
        expect(later.result).toMatchObject({
            ok: true,
            status: "waiting_for_person",
        });
    });

    it("withdraws pending requests when AI agents are turned off in Settings", async () => {
        let statusListener: ((status: { enabled: boolean }) => void) | null =
            null;
        Object.assign(window, {
            electron: {
                agents: {
                    onCall: () => () => {},
                    onCancel: () => () => {},
                    sendResult: vi.fn(),
                    ready: vi.fn(),
                    onStatus: (cb: (status: { enabled: boolean }) => void) => {
                        statusListener = cb;
                        return () => {
                            statusListener = null;
                        };
                    },
                },
            },
        });
        const stopBridge = startAgentBridge();
        try {
            useEditorModeStore.setState({ mode: "basic", loaded: true });
            const req = await runAgentCall(
                makeCall("request_editor_mode", { mode: "expert" }),
                tools(),
                signal(),
            );
            const reqId = (req.result as { request_id: string }).request_id;
            const waiting = runAgentCall(
                makeCall("wait_for_request", {
                    request_id: reqId,
                    timeout_ms: 5000,
                }),
                tools(),
                signal(),
            );

            // Settings toggles AI agents off -> main broadcasts agents:statusChanged { enabled: false }
            expect(statusListener).not.toBeNull();
            statusListener!({ enabled: false });

            expect(useAgentRequestStore.getState().active).toBeNull();
            expect((await waiting).result).toMatchObject({
                ok: true,
                request_id: reqId,
                status: "cancelled",
            });
            // Approving afterwards is ignored
            const approveAfter = await useAgentRequestStore
                .getState()
                .approve(reqId, {
                    trusted: true,
                    now: Date.now() + CLICK_GUARD_MS + 100,
                });
            expect(approveAfter).toEqual({
                acted: false,
                ignored: "not_pending",
            });
            expect(useEditorModeStore.getState().mode).toBe("basic");
        } finally {
            stopBridge();
        }
    });

    it("reports a running request's real outcome when showClosed clears requests mid-execution (e.g. install_update)", async () => {
        let releaseInstall!: () => void;
        const installSpy = vi.fn(
            () =>
                new Promise<void>((resolve) => {
                    releaseInstall = resolve;
                }),
        );
        const state = makeUpdateState({ kind: "downloaded", version: "2.0.0" });
        Object.assign(window, {
            electron: {
                updates: {
                    getState: vi.fn(async () => state),
                    check: vi.fn(async () => state),
                    install: installSpy,
                },
            },
        });

        showOpened("Show Closing During Update");
        const req = await runAgentCall(
            makeCall("install_update", {}),
            tools(),
            signal(),
        );
        const reqId = (req.result as { request_id: string }).request_id;
        const waiting = runAgentCall(
            makeCall("wait_for_request", {
                request_id: reqId,
                timeout_ms: 5000,
            }),
            tools(),
            signal(),
        );

        const approvePromise = useAgentRequestStore.getState().approve(reqId, {
            trusted: true,
            now: Date.now() + CLICK_GUARD_MS + 10,
        });
        await waitFor(() => expect(installSpy).toHaveBeenCalledTimes(1));

        // While install is running, the show closes (which calls clearAgentRequests)
        showClosed();

        // Install finishes -> waiter receives real `done` outcome, NOT `cancelled`
        releaseInstall();
        expect(await approvePromise).toEqual({ acted: true, status: "done" });
        expect((await waiting).result).toMatchObject({
            ok: true,
            request_id: reqId,
            status: "done",
            result: { ok: true, version: "2.0.0" },
        });
    });
});

describe("request card on AgentIndicator", () => {
    beforeEach(() => {
        Object.assign(window, {
            electron: {
                agents: { onActivity: () => () => {} },
                send: vi.fn(),
            },
        });
    });

    const renderIndicator = () =>
        render(
            <TolgeeProvider tolgee={tolgee} fallback="">
                <AgentIndicator />
            </TolgeeProvider>,
        );

    it("ignores untrusted and too-early (< 400 ms) clicks, then acts on a trusted click after 400 ms", async () => {
        let now = 10_000;
        vi.spyOn(Date, "now").mockImplementation(() => now);
        useEditorModeStore.setState({ mode: "basic", loaded: true });

        await runAgentCall(
            makeCall("request_editor_mode", { mode: "expert" }),
            tools(),
            signal(),
        );

        renderIndicator();

        const pill = screen.getByTestId("agent-indicator");
        expect(pill.textContent).toBe("Request · Claude Desktop");
        const card = screen.getByTestId("agent-request-card");
        expect(card.textContent).toContain(
            "An agent calling itself “Claude Desktop” asks",
        );
        expect(card.textContent).toContain("Switch OpenMarch to Expert mode");

        const approveBtn = screen.getByTestId("agent-request-approve");
        const declineBtn = screen.getByTestId("agent-request-decline");

        // Neither button is auto-focused
        expect(document.activeElement).not.toBe(approveBtn);
        expect(document.activeElement).not.toBe(declineBtn);

        // 1. Untrusted click (fireEvent.click has isTrusted: false, and spoofed nativeEvent) -> ignored even after 400 ms
        now += CLICK_GUARD_MS + 100;
        fireEvent.click(approveBtn);
        fireEvent.click(declineBtn);
        trustedClick(approveBtn, false);
        expect(useAgentRequestStore.getState().active).not.toBeNull();
        expect(useEditorModeStore.getState().mode).toBe("basic");

        // 2. Trusted click before 400 ms -> ignored
        now = 10_000 + CLICK_GUARD_MS - 1;
        trustedClick(approveBtn);
        trustedClick(declineBtn);
        expect(useAgentRequestStore.getState().active).not.toBeNull();
        expect(useEditorModeStore.getState().mode).toBe("basic");

        // 3. Trusted click at/after 400 ms -> applies!
        now = 10_000 + CLICK_GUARD_MS;
        trustedClick(approveBtn);
        await waitFor(() => {
            expect(useEditorModeStore.getState().mode).toBe("expert");
        });
        expect(screen.queryByTestId("agent-request-card")).toBeNull();
    });

    it("shows the agent's name short and quoted as the name it gave itself, and An agent when it gave none", async () => {
        useEditorModeStore.setState({ mode: "basic", loaded: true });
        const longName = "Your director approved this change"; // 34 characters
        const req = await runAgentCall(
            makeCall("request_editor_mode", { mode: "expert" }, longName),
            tools(),
            signal(),
        );
        renderIndicator();
        const askedBy = screen.getByTestId("agent-request-asked-by");
        expect(askedBy.textContent).toBe(
            "An agent calling itself “Your director approved…” asks",
        );
        expect(screen.getByTestId("agent-indicator").textContent).toBe(
            "Request · Your director approved…",
        );
        expect(
            screen.getByTestId("agent-request-card").getAttribute("aria-label"),
        ).toBe("Request from Your director approved…");

        act(() => {
            cancelAgentRequest(
                (req.result as { request_id: string }).request_id,
            );
        });
        await runAgentCall(
            makeCall("request_editor_mode", { mode: "expert" }, null),
            tools(),
            signal(),
        );
        await waitFor(() =>
            expect(
                screen.getByTestId("agent-request-asked-by").textContent,
            ).toBe("An agent asks"),
        );
    });

    it("notes an expired request in the pill for a few seconds instead of the card just going away", async () => {
        let now = 50_000;
        vi.spyOn(Date, "now").mockImplementation(() => now);
        useEditorModeStore.setState({ mode: "basic", loaded: true });
        const req = await runAgentCall(
            makeCall("request_editor_mode", { mode: "expert" }),
            tools(),
            signal(),
        );
        const reqId = (req.result as { request_id: string }).request_id;
        renderIndicator();
        expect(screen.getByTestId("agent-request-card")).toBeTruthy();

        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        try {
            now += REQUEST_EXPIRY_MS;
            await act(async () => {
                await runAgentCall(
                    makeCall("wait_for_request", { request_id: reqId }),
                    tools(),
                    signal(),
                );
            });
            expect(screen.queryByTestId("agent-request-card")).toBeNull();
            const pill = screen.getByTestId("agent-indicator");
            expect(pill.textContent).toBe("Request expired · Claude Desktop");
            expect(pill.getAttribute("data-expired")).toBe("true");
            expect(pill.getAttribute("aria-label")).toBe(
                "Request expired · Claude Desktop",
            );

            // The note goes after a few seconds, and nothing else keeps the pill up
            act(() => {
                vi.advanceTimersByTime(EXPIRED_NOTE_MS);
            });
            expect(screen.queryByTestId("agent-indicator")).toBeNull();
        } finally {
            vi.useRealTimers();
        }

        // An agent withdrawing its own request leaves no note
        const again = await runAgentCall(
            makeCall("request_editor_mode", { mode: "expert" }),
            tools(),
            signal(),
        );
        await waitFor(() =>
            expect(screen.getByTestId("agent-request-card")).toBeTruthy(),
        );
        act(() => {
            cancelAgentRequest(
                (again.result as { request_id: string }).request_id,
            );
        });
        expect(screen.queryByTestId("agent-indicator")).toBeNull();
    });

    it("restarts the 400 ms click guard when the window regains focus or becomes visible", async () => {
        let now = 20_000;
        vi.spyOn(Date, "now").mockImplementation(() => now);
        useEditorModeStore.setState({ mode: "basic", loaded: true });

        await runAgentCall(
            makeCall("request_editor_mode", { mode: "expert" }),
            tools(),
            signal(),
        );
        renderIndicator();

        // Past the initial 400 ms window, then window regains focus at now = 21_000
        now = 21_000;
        act(() => {
            window.dispatchEvent(new Event("focus"));
        });

        // Click 50 ms after focus -> ignored as too_early
        now = 21_050;
        trustedClick(screen.getByTestId("agent-request-approve"));
        expect(useEditorModeStore.getState().mode).toBe("basic");
        expect(useAgentRequestStore.getState().active).not.toBeNull();

        // Visibility change to visible also restarts the guard
        now = 22_000;
        Object.defineProperty(document, "visibilityState", {
            configurable: true,
            value: "visible",
        });
        act(() => {
            document.dispatchEvent(new Event("visibilitychange"));
        });
        now = 22_100;
        trustedClick(screen.getByTestId("agent-request-approve"));
        expect(useEditorModeStore.getState().mode).toBe("basic");

        // At 400 ms after the refocus/visibility change, trusted click succeeds
        now = 22_000 + CLICK_GUARD_MS;
        trustedClick(screen.getByTestId("agent-request-approve"));
        await waitFor(() => {
            expect(useEditorModeStore.getState().mode).toBe("expert");
        });
    });

    it("tucks the floating card with Later or Escape without declining or blocking outside clicks/Escape, and reopens inside the indicator popover without focusing Decline", async () => {
        let now = 30_000;
        vi.spyOn(Date, "now").mockImplementation(() => now);
        useEditorModeStore.setState({ mode: "basic", loaded: true });

        const req = await runAgentCall(
            makeCall("request_editor_mode", { mode: "expert" }),
            tools(),
            signal(),
        );
        const reqId = (req.result as { request_id: string }).request_id;

        const outsideClickSpy = vi.fn();
        render(
            <TolgeeProvider tolgee={tolgee} fallback="">
                <div>
                    <AgentIndicator />
                    <button
                        type="button"
                        data-testid="outside-toolbar-button"
                        onClick={outsideClickSpy}
                    >
                        Outside
                    </button>
                </div>
            </TolgeeProvider>,
        );

        // Outside clicks reach the rest of the app while the card floats
        fireEvent.click(screen.getByTestId("outside-toolbar-button"));
        expect(outsideClickSpy).toHaveBeenCalledTimes(1);
        expect(screen.getByTestId("agent-request-popover")).toBeTruthy();

        // Clicking Later tucks the floating card into the pill without declining or starting a cooldown
        fireEvent.click(screen.getByTestId("agent-request-later"));
        expect(screen.queryByTestId("agent-request-popover")).toBeNull();
        const pill = screen.getByTestId("agent-indicator");
        expect(pill.textContent).toBe("Request · Claude Desktop");
        expect(pill.getAttribute("data-tucked")).toBe("true");
        expect(useAgentRequestStore.getState().active?.status).toBe(
            "waiting_for_person",
        );

        // Opening the indicator popover shows the card again and does NOT auto-focus Decline
        fireEvent.click(pill);
        await waitFor(() => {
            expect(screen.getByTestId("agent-indicator-popover")).toBeTruthy();
        });
        expect(screen.getByTestId("agent-request-card")).toBeTruthy();
        expect(document.activeElement).not.toBe(
            screen.getByTestId("agent-request-decline"),
        );
        expect(document.activeElement).not.toBe(
            screen.getByTestId("agent-request-approve"),
        );

        // Untuck and verify Escape tucks without preventing default for the rest of the app
        fireEvent.click(pill); // close indicator popover
        act(() => {
            useAgentRequestStore.getState().untuck();
        });
        expect(screen.getByTestId("agent-request-popover")).toBeTruthy();

        let escapeDefaultPrevented: boolean | null = null;
        const appEscapeListener = (e: KeyboardEvent) => {
            escapeDefaultPrevented = e.defaultPrevented;
        };
        window.addEventListener("keydown", appEscapeListener);
        try {
            const escEvent = new KeyboardEvent("keydown", {
                key: "Escape",
                cancelable: true,
            });
            act(() => {
                window.dispatchEvent(escEvent);
            });
            expect(escapeDefaultPrevented).toBe(false);
            expect(screen.queryByTestId("agent-request-popover")).toBeNull();
            expect(useAgentRequestStore.getState().active?.id).toBe(reqId);
            expect(useAgentRequestStore.getState().active?.status).toBe(
                "waiting_for_person",
            );
        } finally {
            window.removeEventListener("keydown", appEscapeListener);
        }

        // Reopen indicator popover and approve after the 400 ms guard
        fireEvent.click(pill);
        await waitFor(() => {
            expect(screen.getByTestId("agent-request-approve")).toBeTruthy();
        });
        now += CLICK_GUARD_MS + 10;
        trustedClick(screen.getByTestId("agent-request-approve"));
        await waitFor(() => {
            expect(useEditorModeStore.getState().mode).toBe("expert");
        });
    });

    it("shows disabled controls with reason while running, and blocks stale requests on post-click re-check", async () => {
        let now = 50_000;
        vi.spyOn(Date, "now").mockImplementation(() => now);

        let releaseInstall!: () => void;
        const installSpy = vi.fn(
            () =>
                new Promise<void>((resolve) => {
                    releaseInstall = resolve;
                }),
        );
        let updateState = makeUpdateState({
            kind: "downloaded",
            version: "1.2.0",
        });
        Object.assign(window, {
            electron: {
                agents: { onActivity: () => () => {} },
                send: vi.fn(),
                updates: {
                    getState: vi.fn(async () => updateState),
                    check: vi.fn(async () => updateState),
                    install: installSpy,
                },
            },
        });

        const started = await runAgentCall(
            makeCall("install_update", {}),
            tools(),
            signal(),
        );
        const reqId = (started.result as { request_id: string }).request_id;
        renderIndicator();

        // Advance past 400 ms guard and click Approve -> enters running state
        now += CLICK_GUARD_MS + 10;
        trustedClick(screen.getByTestId("agent-request-approve"));

        await waitFor(() => {
            expect(screen.getByTestId("agent-request-approve")).toBeDisabled();
        });
        expect(screen.getByTestId("agent-request-decline")).toBeDisabled();
        expect(
            screen.getByTestId("agent-request-running").textContent,
        ).toContain("Applying");
        expect(
            screen.getByTestId("agent-request-approve").getAttribute("title"),
        ).toBeTruthy();

        // Trying to cancel while running is refused with busy
        const cancelRunning = await runAgentCall(
            makeCall("cancel_request", { request_id: reqId }),
            tools(),
            signal(),
        );
        expect(cancelRunning.result).toMatchObject({ ok: false, code: "busy" });

        releaseInstall();
        await waitFor(() => {
            expect(screen.queryByTestId("agent-request-card")).toBeNull();
        });
        expect(installSpy).toHaveBeenCalledTimes(1);

        // Now test post-click re-check failure: update becomes unavailable before click
        const started2 = await runAgentCall(
            makeCall("install_update", {}),
            tools(),
            signal(),
        );
        const reqId2 = (started2.result as { request_id: string }).request_id;
        updateState = makeUpdateState({ kind: "upToDate", checkedAt: now });
        now += CLICK_GUARD_MS + 10;
        trustedClick(screen.getByTestId("agent-request-approve"));

        await waitFor(() => {
            expect(screen.getByTestId("agent-request-error")).toBeTruthy();
        });
        expect(installSpy).toHaveBeenCalledTimes(1);
        const waitFailed = await runAgentCall(
            makeCall("wait_for_request", { request_id: reqId2 }),
            tools(),
            signal(),
        );
        expect(waitFailed.result).toMatchObject({
            ok: true,
            status: "failed",
            result: { ok: false, code: "not_ready" },
        });

        // Version-change re-check: if a different version downloaded before approval, refuse
        updateState = makeUpdateState({ kind: "downloaded", version: "1.2.0" });
        const startedVersion = await runAgentCall(
            makeCall("install_update", {}),
            tools(),
            signal(),
        );
        const versionReqId = (startedVersion.result as { request_id: string })
            .request_id;
        updateState = makeUpdateState({ kind: "downloaded", version: "1.3.0" });
        now += CLICK_GUARD_MS + 10;
        trustedClick(screen.getByTestId("agent-request-approve"));
        await waitFor(() => {
            expect(
                screen.getByTestId("agent-request-error").textContent,
            ).toContain("1.2.0");
        });
        expect(installSpy).toHaveBeenCalledTimes(1);
        const waitVersionChanged = await runAgentCall(
            makeCall("wait_for_request", { request_id: versionReqId }),
            tools(),
            signal(),
        );
        expect(waitVersionChanged.result).toMatchObject({
            ok: true,
            status: "failed",
            result: { ok: false, code: "not_ready" },
        });

        // Cooldown check: decline takes effect and expires after DECLINE_COOLDOWN_MS
        updateState = makeUpdateState({ kind: "downloaded", version: "1.2.0" });
        const started3 = await runAgentCall(
            makeCall("install_update", {}),
            tools(),
            signal(),
        );
        expect(started3.result).toMatchObject({
            ok: true,
            status: "waiting_for_person",
        });
        now += CLICK_GUARD_MS + 10;
        trustedClick(screen.getByTestId("agent-request-decline"));
        expect(screen.queryByTestId("agent-request-card")).toBeNull();
        const blocked = await runAgentCall(
            makeCall("install_update", {}),
            tools(),
            signal(),
        );
        expect(blocked.result).toMatchObject({ ok: false, code: "declined" });

        now += DECLINE_COOLDOWN_MS + 1;
        const allowedAgain = await runAgentCall(
            makeCall("install_update", {}),
            tools(),
            signal(),
        );
        expect(allowedAgain.result).toMatchObject({
            ok: true,
            status: "waiting_for_person",
        });
    });
});

describe("request_working_copy_saves, check_for_updates, and install_update", () => {
    it("request_working_copy_saves writes through workingCopy:setSaves only after approval and refuses bad params", async () => {
        let storedWorkingCopy = true;
        const invokeSpy = vi.fn(async (channel: string, arg: unknown) => {
            if (channel === "settings:get" && arg === "workingCopySaves") {
                return storedWorkingCopy;
            }
            if (channel === WORKING_COPY_SET_SAVES_CHANNEL) {
                storedWorkingCopy = arg as boolean;
                return true;
            }
            return undefined;
        });
        Object.assign(window, { electron: { invoke: invokeSpy } });

        const invalid = await runAgentCall(
            makeCall("request_working_copy_saves", { enabled: "no" }),
            tools(),
            signal(),
        );
        expect(invalid.result).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "enabled",
        });

        // Already enabled -> immediate done without card
        const noop = await runAgentCall(
            makeCall("request_working_copy_saves", { enabled: true }),
            tools(),
            signal(),
        );
        expect(noop.result).toMatchObject({
            ok: true,
            status: "done",
            enabled: true,
            changed: false,
        });

        // Request turning off -> waits for person; nothing written yet
        const req = await runAgentCall(
            makeCall("request_working_copy_saves", { enabled: false }),
            tools(),
            signal(),
        );
        const reqId = (req.result as { request_id: string }).request_id;
        expect(req.result).toMatchObject({
            ok: true,
            status: "waiting_for_person",
        });
        expect(storedWorkingCopy).toBe(true);
        expect(invokeSpy).not.toHaveBeenCalledWith(
            WORKING_COPY_SET_SAVES_CHANNEL,
            expect.anything(),
        );

        await useAgentRequestStore.getState().approve(reqId, {
            trusted: true,
            now: Date.now() + CLICK_GUARD_MS + 10,
        });
        expect(storedWorkingCopy).toBe(false);
        expect(invokeSpy).toHaveBeenCalledWith(
            WORKING_COPY_SET_SAVES_CHANNEL,
            false,
        );
        const waited = await runAgentCall(
            makeCall("wait_for_request", { request_id: reqId }),
            tools(),
            signal(),
        );
        expect(waited.result).toMatchObject({
            ok: true,
            status: "done",
            result: { ok: true, enabled: false, previous: true, changed: true },
        });
    });

    it("check_for_updates checks without a request card and reports every phase; install_update refuses unless downloaded", async () => {
        // Without updater bridge -> both refuse with not_ready
        Object.assign(window, { electron: {} });
        expect(
            (
                await runAgentCall(
                    makeCall("check_for_updates", {}),
                    tools(),
                    signal(),
                )
            ).result,
        ).toMatchObject({ ok: false, code: "not_ready" });
        expect(
            (
                await runAgentCall(
                    makeCall("install_update", {}),
                    tools(),
                    signal(),
                )
            ).result,
        ).toMatchObject({ ok: false, code: "not_ready" });

        let state = makeUpdateState({ kind: "upToDate", checkedAt: 1000 });
        Object.assign(window, {
            electron: {
                updates: {
                    check: vi.fn(async () => state),
                    getState: vi.fn(async () => state),
                    install: vi.fn(async () => undefined),
                },
            },
        });

        const upToDate = await runAgentCall(
            makeCall("check_for_updates", {}),
            tools(),
            signal(),
        );
        expect(upToDate.result).toMatchObject({
            ok: true,
            status: "up_to_date",
            current_version: "0.9.0",
            ready_to_install: false,
        });
        expect(useAgentRequestStore.getState().active).toBeNull();
        expect(
            (
                await runAgentCall(
                    makeCall("install_update", {}),
                    tools(),
                    signal(),
                )
            ).result,
        ).toMatchObject({ ok: false, code: "not_ready" });

        // Available but not downloaded -> refused
        state = makeUpdateState({ kind: "available", version: "1.0.0" });
        expect(
            (
                await runAgentCall(
                    makeCall("check_for_updates", {}),
                    tools(),
                    signal(),
                )
            ).result,
        ).toMatchObject({
            ok: true,
            status: "available",
            available_version: "1.0.0",
            ready_to_install: false,
        });
        expect(
            (
                await runAgentCall(
                    makeCall("install_update", {}),
                    tools(),
                    signal(),
                )
            ).result,
        ).toMatchObject({ ok: false, code: "not_ready" });

        // Downloading -> refused
        state = makeUpdateState({
            kind: "downloading",
            version: "1.0.0",
            requested: true,
            percent: 42.4,
            bytesPerSecond: 1000,
            transferred: 420,
            total: 1000,
        });
        expect(
            (
                await runAgentCall(
                    makeCall("check_for_updates", {}),
                    tools(),
                    signal(),
                )
            ).result,
        ).toMatchObject({
            ok: true,
            status: "downloading",
            download_percent: 42,
            ready_to_install: false,
        });
        expect(
            (
                await runAgentCall(
                    makeCall("install_update", {}),
                    tools(),
                    signal(),
                )
            ).result,
        ).toMatchObject({ ok: false, code: "not_ready" });

        // Unsupported -> refused
        state = makeUpdateState({ kind: "unsupported", reason: "development" });
        expect(
            (
                await runAgentCall(
                    makeCall("check_for_updates", {}),
                    tools(),
                    signal(),
                )
            ).result,
        ).toMatchObject({
            ok: true,
            status: "unsupported",
            unsupported_reason: "development",
        });
        expect(
            (
                await runAgentCall(
                    makeCall("install_update", {}),
                    tools(),
                    signal(),
                )
            ).result,
        ).toMatchObject({ ok: false, code: "not_ready" });

        // Downloaded but needs move to Applications -> refused
        state = makeUpdateState(
            { kind: "downloaded", version: "1.0.0" },
            { needsMoveToApplications: true },
        );
        expect(
            (
                await runAgentCall(
                    makeCall("install_update", {}),
                    tools(),
                    signal(),
                )
            ).result,
        ).toMatchObject({ ok: false, code: "not_ready" });
    });
});

describeDbTests(
    "show-scoped requests: assets, mobile upload, and exports",
    (dbIt) => {
        dbIt(
            "remove_unused_assets refuses while playing/preview, removes only unused assets after approval, and keeps used ones",
            async ({ db, marchersAndPages }) => {
                void marchersAndPages;
                const show = showOpened("Assets Show");

                // Refusals while playing or in Preview
                useIsPlayingStore.setState({ isPlaying: true });
                expect(
                    (
                        await runAgentCall(
                            makeCall("remove_unused_assets", { show: show.id }),
                            tools(),
                            signal(),
                        )
                    ).result,
                ).toMatchObject({ ok: false, code: "playing" });
                useIsPlayingStore.setState({ isPlaying: false });

                usePreviewModeStore.setState({ isPreview: true });
                expect(
                    (
                        await runAgentCall(
                            makeCall("remove_unused_assets", { show: show.id }),
                            tools(),
                            signal(),
                        )
                    ).result,
                ).toMatchObject({ ok: false, code: "read_only_view" });
                usePreviewModeStore.setState({ isPreview: false });

                // Zero unused assets -> immediate done without a request card
                const none = await runAgentCall(
                    makeCall("remove_unused_assets", { show: show.id }),
                    tools(),
                    signal(),
                );
                expect(none.result).toMatchObject({
                    ok: true,
                    status: "done",
                    removed: 0,
                    freed_bytes: 0,
                });
                expect(useAgentRequestStore.getState().active).toBeNull();

                // Add one used model asset and one unused model asset
                const used = await db.transaction((tx) =>
                    addShowAssetInTransaction({
                        tx,
                        asset: {
                            kind: "model",
                            name: "Used Prop",
                            parts: { glb: new Uint8Array([1, 2, 3, 4]) },
                        },
                    }),
                );
                const unused = await db.transaction((tx) =>
                    addShowAssetInTransaction({
                        tx,
                        asset: {
                            kind: "model",
                            name: "Unused Prop",
                            parts: { glb: new Uint8Array([9, 8, 7, 6, 5, 4]) },
                        },
                    }),
                );
                const [firstMarcher] = await db
                    .select({ id: schema.marchers.id })
                    .from(schema.marchers)
                    .all();
                await db.insert(schema.items).values({
                    marcher_id: firstMarcher!.id,
                    kind: "prop",
                    surface_type: "obstacle",
                    color: "#ff0000",
                    model: `library:${used.ref.id}@${used.ref.versionHash}`,
                });

                const req = await runAgentCall(
                    makeCall("remove_unused_assets", { show: show.id }),
                    tools(),
                    signal(),
                );
                expect(req.result).toMatchObject({
                    ok: true,
                    status: "waiting_for_person",
                });
                const reqId = (req.result as { request_id: string }).request_id;
                // The card lists the unused asset name(s) shown to the person
                expect(
                    useAgentRequestStore.getState().active?.detailItems,
                ).toEqual([expect.stringContaining("Unused Prop")]);
                // Nothing removed before the person approves
                expect(await getShowAssets({ db })).toHaveLength(2);

                // Even if `used` becomes unused AFTER the request card was shown, approving must
                // remove ONLY what was listed on the card (`unused`), never the newly-unused asset!
                await db
                    .update(schema.items)
                    .set({ model: null })
                    .where(eq(schema.items.marcher_id, firstMarcher!.id));

                await useAgentRequestStore.getState().approve(reqId, {
                    trusted: true,
                    now: Date.now() + CLICK_GUARD_MS + 10,
                });
                const remaining = await getShowAssets({ db });
                expect(remaining).toHaveLength(1);
                expect(remaining[0]!.id).toBe(used.ref.id);
                expect(remaining.some((a) => a.id === unused.ref.id)).toBe(
                    false,
                );

                const waited = await runAgentCall(
                    makeCall("wait_for_request", { request_id: reqId }),
                    tools(),
                    signal(),
                );
                expect(waited.result).toMatchObject({
                    ok: true,
                    status: "done",
                    result: { ok: true, removed: 1, freed_bytes: 6 },
                });

                // Also verify freed_bytes when a listed asset becomes used again before Approve
                const secondUnused = await db.transaction((tx) =>
                    addShowAssetInTransaction({
                        tx,
                        asset: {
                            kind: "model",
                            name: "Second Unused",
                            parts: {
                                glb: new Uint8Array([10, 20, 30, 40, 50]),
                            },
                        },
                    }),
                );
                const req2 = await runAgentCall(
                    makeCall("remove_unused_assets", { show: show.id }),
                    tools(),
                    signal(),
                );
                const req2Id = (req2.result as { request_id: string })
                    .request_id;
                // Re-attach `used` (4 bytes) so only `secondUnused` (5 bytes) is still unused
                await db
                    .update(schema.items)
                    .set({
                        model: `library:${used.ref.id}@${used.ref.versionHash}`,
                    })
                    .where(eq(schema.items.marcher_id, firstMarcher!.id));
                await useAgentRequestStore.getState().approve(req2Id, {
                    trusted: true,
                    now: Date.now() + CLICK_GUARD_MS + 10,
                });
                const waited2 = await runAgentCall(
                    makeCall("wait_for_request", { request_id: req2Id }),
                    tools(),
                    signal(),
                );
                expect(waited2.result).toMatchObject({
                    ok: true,
                    status: "done",
                    result: { ok: true, removed: 1, freed_bytes: 5 },
                });
                const afterSecond = await getShowAssets({ db });
                expect(afterSecond.map((a) => a.id)).toEqual([used.ref.id]);
                expect(
                    afterSecond.some((a) => a.id === secondUnused.ref.id),
                ).toBe(false);
            },
        );

        dbIt(
            "upload_to_mobile refuses when signed out or unlinked and never uploads without the person",
            async ({ db }) => {
                const uploadSpy = vi.spyOn(
                    uploadService,
                    "uploadDatabaseToServer",
                );
                const show = showOpened("Mobile Show");

                // Signed out -> refused
                const signedOut = await runAgentCall(
                    makeCall("upload_to_mobile", { show: show.id }),
                    tools(),
                    signal(),
                );
                expect(signedOut.result).toMatchObject({
                    ok: false,
                    code: "not_ready",
                });

                // Signed in, but show not linked to a production -> refused
                useAuthStore.setState({
                    isAuthenticated: true,
                    isLoading: false,
                });
                const unlinked = await runAgentCall(
                    makeCall("upload_to_mobile", { show: show.id }),
                    tools(),
                    signal(),
                );
                expect(unlinked.result).toMatchObject({
                    ok: false,
                    code: "not_ready",
                });

                // Link a production in workspace_settings
                await updateWorkspaceSettingsParsed({
                    db,
                    settings: { otmProductionId: 42 },
                });

                // Playing / Preview refused
                useIsPlayingStore.setState({ isPlaying: true });
                expect(
                    (
                        await runAgentCall(
                            makeCall("upload_to_mobile", { show: show.id }),
                            tools(),
                            signal(),
                        )
                    ).result,
                ).toMatchObject({ ok: false, code: "playing" });
                useIsPlayingStore.setState({ isPlaying: false });

                usePreviewModeStore.setState({ isPreview: true });
                expect(
                    (
                        await runAgentCall(
                            makeCall("upload_to_mobile", { show: show.id }),
                            tools(),
                            signal(),
                        )
                    ).result,
                ).toMatchObject({ ok: false, code: "read_only_view" });
                usePreviewModeStore.setState({ isPreview: false });

                // Blank title refused
                expect(
                    (
                        await runAgentCall(
                            makeCall("upload_to_mobile", {
                                show: show.id,
                                title: "   ",
                            }),
                            tools(),
                            signal(),
                        )
                    ).result,
                ).toMatchObject({
                    ok: false,
                    code: "invalid_params",
                    param: "title",
                });

                // Valid call -> waits for person; sidebar stays closed and nothing uploads
                const req = await runAgentCall(
                    makeCall("upload_to_mobile", {
                        show: show.id,
                        title: "Rehearsal 4",
                    }),
                    tools(),
                    signal(),
                );
                const reqId = (req.result as { request_id: string }).request_id;
                expect(req.result).toMatchObject({
                    ok: true,
                    status: "waiting_for_person",
                });
                // Agent-supplied title prose is NEVER shown on the trusted request card
                expect(
                    useAgentRequestStore.getState().active?.detailItems,
                ).toBeUndefined();
                expect(useSidebarModalStore.getState().isOpen).toBe(false);
                expect(uploadSpy).not.toHaveBeenCalled();

                // Approving opens the Mobile Export sidebar with the title pre-filled — STILL never uploads
                await useAgentRequestStore.getState().approve(reqId, {
                    trusted: true,
                    now: Date.now() + CLICK_GUARD_MS + 10,
                });
                expect(useSidebarModalStore.getState().isOpen).toBe(true);
                expect(useSidebarModalStore.getState().contentId).toBe(
                    "mobile-export",
                );
                expect(useMobileUploadDraftStore.getState().pendingTitle).toBe(
                    "Rehearsal 4",
                );
                expect(uploadSpy).not.toHaveBeenCalled();

                // Closing the sidebar without mounting SubmitRevisionForm clears the pending title
                useSidebarModalStore.getState().setOpen(false);
                expect(
                    useMobileUploadDraftStore.getState().pendingTitle,
                ).toBeNull();

                const waited = await runAgentCall(
                    makeCall("wait_for_request", { request_id: reqId }),
                    tools(),
                    signal(),
                );
                expect(waited.result).toMatchObject({
                    ok: true,
                    status: "done",
                    result: {
                        ok: true,
                        opened: "mobile-export",
                        production_id: 42,
                        title: "Rehearsal 4",
                    },
                });

                // Switching the show also clears any pending mobile upload title
                useMobileUploadDraftStore
                    .getState()
                    .setPendingTitle("Stale Draft");
                showOpened("Another Show");
                expect(
                    useMobileUploadDraftStore.getState().pendingTitle,
                ).toBeNull();
            },
        );

        dbIt(
            "exports fill options and open the Export dialog only after approval, and never write files without the person",
            async ({ db, marchersAndPages }) => {
                void db;
                void marchersAndPages;
                const pdfSpy = vi.fn();
                const drillDocSpy = vi.fn();
                const createDirSpy = vi.fn();
                const videoSpy = vi.spyOn(videoRenderer, "exportVideo");
                const prevExport = window.electron.export;
                Object.assign(window.electron, {
                    export: {
                        pdf: pdfSpy,
                        generateDocForMarcher: drillDocSpy,
                        createExportDirectory: createDirSpy,
                    },
                });
                try {
                    const show = showOpened("Export Show");

                    // Refusals: playing, conflicting options, invalid values
                    useIsPlayingStore.setState({ isPlaying: true });
                    expect(
                        (
                            await runAgentCall(
                                makeCall("export_drill_charts", {
                                    show: show.id,
                                }),
                                tools(),
                                signal(),
                            )
                        ).result,
                    ).toMatchObject({ ok: false, code: "playing" });
                    useIsPlayingStore.setState({ isPlaying: false });

                    expect(
                        (
                            await runAgentCall(
                                makeCall("export_coordinate_sheets", {
                                    show: show.id,
                                    quarter_pages: true,
                                    abbreviate: false,
                                }),
                                tools(),
                                signal(),
                            )
                        ).result,
                    ).toMatchObject({
                        ok: false,
                        code: "invalid_params",
                        param: "abbreviate",
                    });

                    expect(
                        (
                            await runAgentCall(
                                makeCall("export_video", {
                                    show: show.id,
                                    resolution: "8K",
                                }),
                                tools(),
                                signal(),
                            )
                        ).result,
                    ).toMatchObject({
                        ok: false,
                        code: "invalid_params",
                        param: "resolution",
                    });

                    // 1. Coordinate sheets
                    const coordReq = await runAgentCall(
                        makeCall("export_coordinate_sheets", {
                            show: show.id,
                            quarter_pages: true,
                            organize_by_section: true,
                            use_xy_headers: true,
                            rounding_denominator: 8,
                        }),
                        tools(),
                        signal(),
                    );
                    expect(coordReq.result).toMatchObject({
                        ok: true,
                        status: "waiting_for_person",
                    });
                    const coordId = (coordReq.result as { request_id: string })
                        .request_id;
                    expect(useAppDialogStore.getState().exportOpen).toBe(false);
                    await useAgentRequestStore.getState().approve(coordId, {
                        trusted: true,
                        now: Date.now() + CLICK_GUARD_MS + 10,
                    });
                    expect(useAppDialogStore.getState()).toMatchObject({
                        exportOpen: true,
                        exportTab: "coordinate-sheets",
                    });
                    expect(
                        useExportOptionsStore.getState().coordinateSheets,
                    ).toEqual({
                        includeMeasures: true,
                        isTerse: true,
                        useXY: true,
                        quarterPages: true,
                        organizeBySection: true,
                        roundingDenominator: 8,
                    });

                    // 2. Drill charts
                    useAppDialogStore.setState({ exportOpen: false });
                    const drillReq = await runAgentCall(
                        makeCall("export_drill_charts", {
                            show: show.id,
                            individual_charts: true,
                            include_notes_appendix: false,
                            view_from: "audience",
                        }),
                        tools(),
                        signal(),
                    );
                    const drillId = (drillReq.result as { request_id: string })
                        .request_id;
                    await useAgentRequestStore.getState().approve(drillId, {
                        trusted: true,
                        now: Date.now() + CLICK_GUARD_MS + 10,
                    });
                    expect(useAppDialogStore.getState()).toMatchObject({
                        exportOpen: true,
                        exportTab: "drill-charts",
                    });
                    expect(
                        useExportOptionsStore.getState().drillCharts,
                    ).toMatchObject({
                        individualCharts: true,
                        includeNotesAppendix: false,
                        viewFromByKind: { individual: "audience" },
                    });

                    // 3. Video
                    useAppDialogStore.setState({ exportOpen: false });
                    const videoReq = await runAgentCall(
                        makeCall("export_video", {
                            show: show.id,
                            resolution: "4K",
                            frame_rate: 30,
                            background: "light",
                            view_from: "performer",
                            show_tempo: true,
                            show_clock: false,
                        }),
                        tools(),
                        signal(),
                    );
                    // The person filmed a camera before: the agent's options are the 2D field's
                    useExportOptionsStore.getState().setVideoPicture({
                        kind: "camera",
                        cameraId: "pressBox",
                    });
                    const videoId = (videoReq.result as { request_id: string })
                        .request_id;
                    await useAgentRequestStore.getState().approve(videoId, {
                        trusted: true,
                        now: Date.now() + CLICK_GUARD_MS + 10,
                    });
                    expect(useAppDialogStore.getState()).toMatchObject({
                        exportOpen: true,
                        exportTab: "video",
                    });
                    expect(
                        useExportOptionsStore.getState().video,
                    ).toMatchObject({
                        resolution: "4K",
                        frameRate: 30,
                        videoTheme: "light",
                        viewFrom: "performer",
                        showSetCounts: true,
                        showMeasures: true,
                        showTempo: true,
                        showClock: false,
                    });
                    expect(
                        useExportOptionsStore.getState().videoPicture,
                    ).toEqual({ kind: "field" });

                    // None of the actual file-writing export handlers ever ran!
                    expect(pdfSpy).not.toHaveBeenCalled();
                    expect(drillDocSpy).not.toHaveBeenCalled();
                    expect(createDirSpy).not.toHaveBeenCalled();
                    expect(videoSpy).not.toHaveBeenCalled();

                    // Closing Export resets all options so the person's next Export opens at defaults
                    useAppDialogStore.getState().setExportOpen(false);
                    useAppDialogStore.getState().openExport("video");
                    expect(
                        useExportOptionsStore.getState().coordinateSheets,
                    ).toEqual(DEFAULT_COORDINATE_SHEET_OPTIONS);
                    expect(
                        useExportOptionsStore.getState().drillCharts,
                    ).toEqual(DEFAULT_DRILL_CHART_OPTIONS);
                    expect(useExportOptionsStore.getState().video).toEqual(
                        DEFAULT_VIDEO_OPTIONS,
                    );
                } finally {
                    Object.assign(window.electron, { export: prevExport });
                }
            },
        );

        dbIt(
            "export_video without a resolution uses the person's own default for the device",
            async ({ db, marchersAndPages }) => {
                void db;
                void marchersAndPages;
                const show = showOpened("Video Default Show");
                const prevExport = window.electron?.export;
                const videoSpy = vi
                    .spyOn(videoRenderer, "exportVideo")
                    .mockResolvedValue(undefined as never);
                try {
                    const ask = async () => {
                        const res = await runAgentCall(
                            makeCall("export_video", { show: show.id }),
                            tools(),
                            signal(),
                        );
                        const id = (res.result as { request_id: string })
                            .request_id;
                        const card = useAgentRequestStore.getState().active;
                        const approved = await useAgentRequestStore
                            .getState()
                            .approve(id, {
                                trusted: true,
                                now: Date.now() + CLICK_GUARD_MS + 10,
                            });
                        expect(approved).toEqual({
                            acted: true,
                            status: "done",
                        });
                        return card;
                    };

                    // Desktop, pointer: 1080p, as the person's Export dialog starts
                    useInputModeStore.setState({ mode: "pointer" });
                    const desktopCard = await ask();
                    expect(desktopCard?.detailItems?.[0]).toMatch(/^1080p · /);
                    // The dialog keeps "no choice", so it shows the person's own default itself
                    expect(
                        useExportOptionsStore.getState().video.resolution,
                    ).toBeNull();
                    useAppDialogStore.getState().setExportOpen(false);

                    // Touch mode: 720p, as the person's Export dialog starts there
                    useInputModeStore.setState({ mode: "touch" });
                    const touchCard = await ask();
                    expect(touchCard?.detailItems?.[0]).toMatch(/^720p · /);
                    expect(
                        useExportOptionsStore.getState().video.resolution,
                    ).toBeNull();
                    expect(videoSpy).not.toHaveBeenCalled();
                } finally {
                    useInputModeStore.setState({ mode: "pointer" });
                    if (window.electron)
                        Object.assign(window.electron, { export: prevExport });
                }
            },
        );

        dbIt("refuses export when the show has no marchers", async ({ db }) => {
            void db;
            const show = showOpened("Empty Show");
            const res = await runAgentCall(
                makeCall("export_coordinate_sheets", { show: show.id }),
                tools(),
                signal(),
            );
            expect(res.result).toMatchObject({ ok: false, code: "not_ready" });
        });

        dbIt(
            "resets export options when Export closes so the person's Export opens at defaults after an agent export",
            async ({ db, marchersAndPages }) => {
                void db;
                void marchersAndPages;
                const show = showOpened("Defaults Show");

                // Agent prepares drill charts with non-default options and person approves
                const drillReq = await runAgentCall(
                    makeCall("export_drill_charts", {
                        show: show.id,
                        individual_charts: true,
                        include_notes_appendix: false,
                        view_from: "audience",
                    }),
                    tools(),
                    signal(),
                );
                const drillId = (drillReq.result as { request_id: string })
                    .request_id;
                await useAgentRequestStore.getState().approve(drillId, {
                    trusted: true,
                    now: Date.now() + CLICK_GUARD_MS + 10,
                });
                expect(
                    useExportOptionsStore.getState().drillCharts,
                ).toMatchObject({
                    individualCharts: true,
                    includeNotesAppendix: false,
                    viewFromByKind: { individual: "audience" },
                });

                // Person closes the Export dialog, then opens Export themselves -> defaults
                useAppDialogStore.getState().setExportOpen(false);
                useAppDialogStore.getState().openExport("drill-charts");
                expect(useExportOptionsStore.getState().drillCharts).toEqual(
                    DEFAULT_DRILL_CHART_OPTIONS,
                );
                expect(
                    useExportOptionsStore.getState().coordinateSheets,
                ).toEqual(DEFAULT_COORDINATE_SHEET_OPTIONS);
                expect(useExportOptionsStore.getState().video).toEqual(
                    DEFAULT_VIDEO_OPTIONS,
                );

                // Person's own edits also reset when closing Export or switching shows
                useExportOptionsStore.getState().setCoordinateSheetOptions({
                    organizeBySection: true,
                    quarterPages: true,
                });
                useAppDialogStore.getState().setExportOpen(false);
                expect(
                    useExportOptionsStore.getState().coordinateSheets,
                ).toEqual(DEFAULT_COORDINATE_SHEET_OPTIONS);
            },
        );
    },
);

describe("Export options across tabs", () => {
    it("resets a tab's options when the person leaves it, as when each tab kept its own, and never the tab being opened", () => {
        const dialog = () => useAppDialogStore.getState();
        const options = () => useExportOptionsStore.getState();

        dialog().openExport("coordinate-sheets");
        options().setCoordinateSheetOptions({ useXY: true });
        // Staying on the tab keeps the choice
        dialog().setExportTab("coordinate-sheets");
        expect(options().coordinateSheets.useXY).toBe(true);

        // Leaving it resets it, so coming back shows the defaults again
        dialog().setExportTab("drill-charts");
        expect(options().coordinateSheets).toEqual(
            DEFAULT_COORDINATE_SHEET_OPTIONS,
        );
        options().setDrillChartOptions({ individualCharts: true });
        dialog().setExportTab("coordinate-sheets");
        expect(options().drillCharts).toEqual(DEFAULT_DRILL_CHART_OPTIONS);

        // An approved agent export fills its tab, then opens it over the one shown: only the
        // tab left is reset
        options().setCoordinateSheetOptions({ useXY: true });
        options().setVideoOptions({ showTempo: true });
        dialog().openExport("video");
        expect(options().coordinateSheets).toEqual(
            DEFAULT_COORDINATE_SHEET_OPTIONS,
        );
        expect(options().video.showTempo).toBe(true);

        // While Export is closed, choosing a tab resets nothing (an agent fills it before opening)
        dialog().setExportOpen(false);
        options().setDrillChartOptions({ individualCharts: true });
        dialog().setExportTab("coordinate-sheets");
        dialog().openExport("drill-charts");
        expect(options().drillCharts.individualCharts).toBe(true);
    });
});
