import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowserWindow } from "electron";
import type { PendingAuthFlow } from "../types";
import {
    AUTH_FLOW_TIMEOUT_MS,
    AUTH_IPC_CHANNELS,
} from "../../../../src/global/auth/constants";
import { initAuthAfterReady } from "../index";
import { getPendingFlow, storePendingFlow } from "../token-manager";

const {
    handlers,
    storeData,
    sent,
    openInBrowser,
    parseCallbackUrl,
    exchangeCodeForTokens,
    setupProtocolListeners,
} = vi.hoisted(() => ({
    handlers: new Map<string, (event: unknown) => Promise<unknown>>(),
    storeData: new Map<string, unknown>(),
    sent: [] as { channel: string; payload: unknown }[],
    openInBrowser: vi.fn(),
    parseCallbackUrl: vi.fn(),
    exchangeCodeForTokens: vi.fn(),
    setupProtocolListeners: vi.fn(),
}));

// Hoisted above the imports by vitest.
vi.mock("electron-store", () => ({
    default: class {
        get(key: string) {
            return storeData.get(key);
        }
        set(key: string, value: unknown) {
            storeData.set(key, value);
        }
        delete(key: string) {
            storeData.delete(key);
        }
    },
}));
vi.mock("electron", () => ({
    ipcMain: {
        handle: (
            channel: string,
            handler: (event: unknown) => Promise<unknown>,
        ) => handlers.set(channel, handler),
    },
    BrowserWindow: class {},
    safeStorage: {
        isAsyncEncryptionAvailable: async () => true,
        encryptStringAsync: async (value: string) =>
            Buffer.from(value, "utf-8"),
        decryptStringAsync: async (buffer: Buffer) => ({
            result: buffer.toString("utf-8"),
            shouldReEncrypt: false,
        }),
    },
}));
vi.mock("../../../../src/global/auth/constants", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    isSignInEnabled: true,
}));
vi.mock("../protocol-handler", () => ({
    registerProtocolHandler: vi.fn(),
    setupProtocolListeners,
    handleSecondInstanceUrl: vi.fn(),
    parseCallbackUrl,
}));
vi.mock("../oauth-flow", () => {
    let next = 0;
    return {
        createPendingFlow: (now = Date.now()): PendingAuthFlow => {
            next += 1;
            return {
                codeVerifier: `verifier-${next}`,
                state: `state-${next}`,
                initiatedAt: now,
                expiresAt: now + 5 * 60 * 1000,
            };
        },
        authorizationUrl: (flow: PendingAuthFlow) =>
            `https://clerk.example.test/authorize?state=${flow.state}`,
        openInBrowser,
        exchangeCodeForTokens,
        refreshAccessToken: vi.fn(),
        revokeRefreshToken: vi.fn(),
    };
});

const fakeWindow = {
    isDestroyed: () => false,
    webContents: {
        send: (channel: string, payload: unknown) =>
            sent.push({ channel, payload }),
    },
} as unknown as BrowserWindow;

/** What Electron hands a handler for a call from the editor window. */
const FROM_EDITOR = { sender: fakeWindow.webContents };

type LoginResult = { success: boolean; authUrl?: string };

function login() {
    return handlers.get(AUTH_IPC_CHANNELS.LOGIN)!(
        FROM_EDITOR,
    ) as Promise<LoginResult>;
}

function cancel() {
    return handlers.get(AUTH_IPC_CHANNELS.CANCEL_LOGIN)!(FROM_EDITOR);
}

/** The callback main hands the protocol listeners. */
function callback(url: string) {
    const handle = setupProtocolListeners.mock.calls.at(-1)![1] as (
        url: string,
    ) => Promise<void>;
    return handle(url);
}

function errors() {
    return sent
        .filter((message) => message.channel === AUTH_IPC_CHANNELS.ERROR)
        .map((message) => (message.payload as { code: string }).code);
}

describe("signing in through the browser", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        storeData.clear();
        handlers.clear();
        sent.length = 0;
        openInBrowser.mockReset().mockResolvedValue(undefined);
        parseCallbackUrl.mockReset();
        exchangeCodeForTokens.mockReset();
        vi.spyOn(console, "log").mockImplementation(() => {});
        vi.spyOn(console, "warn").mockImplementation(() => {});
        vi.spyOn(console, "error").mockImplementation(() => {});
        initAuthAfterReady(() => fakeWindow);
    });

    afterEach(async () => {
        await cancel();
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it("stores the sign-in before the browser opens and returns its link", async () => {
        openInBrowser.mockImplementation(async () => {
            expect(getPendingFlow()?.state).toBe("state-1");
        });

        const result = await login();

        expect(result).toEqual({
            success: true,
            authUrl: expect.stringContaining("state="),
        });
        expect(openInBrowser).toHaveBeenCalledExactlyOnceWith(result.authUrl);
    });

    it("sends a second Sign in to the same sign-in", async () => {
        const first = await login();
        const second = await login();

        expect(second.authUrl).toBe(first.authUrl);
        expect(openInBrowser).toHaveBeenCalledTimes(2);
    });

    it("starts a new sign-in when the waiting one is about to expire", async () => {
        const first = await login();
        vi.advanceTimersByTime(AUTH_FLOW_TIMEOUT_MS - 30 * 1000);

        const second = await login();

        expect(second.authUrl).not.toBe(first.authUrl);
    });

    it("keeps waiting when the browser won't open, so the link can be copied", async () => {
        openInBrowser.mockRejectedValue(new Error("no browser"));

        const result = await login();

        expect(result.success).toBe(true);
        expect(result.authUrl).toBeTruthy();
        expect(getPendingFlow()).not.toBeNull();
    });

    it("tells the renderer when it gives up waiting", async () => {
        await login();

        vi.advanceTimersByTime(AUTH_FLOW_TIMEOUT_MS - 1000);
        expect(errors()).toEqual([]);
        vi.advanceTimersByTime(1000);

        expect(errors()).toEqual(["SIGN_IN_TIMED_OUT"]);
        expect(getPendingFlow()).toBeNull();
    });

    it("stops waiting on Cancel, without an error and without a later timeout", async () => {
        await login();

        await cancel();
        vi.advanceTimersByTime(AUTH_FLOW_TIMEOUT_MS);

        expect(getPendingFlow()).toBeNull();
        expect(errors()).toEqual([]);
    });

    it("ignores a callback after Cancel", async () => {
        await login();
        await cancel();
        parseCallbackUrl.mockReturnValue({ code: "c", state: "state-1" });

        await callback("openmarch://auth/callback?code=c&state=state-1");

        expect(exchangeCodeForTokens).not.toHaveBeenCalled();
        expect(errors()).toEqual([]);
    });

    it("ignores a callback from another sign-in and keeps waiting", async () => {
        await login();
        parseCallbackUrl.mockReturnValue({ code: "c", state: "stale" });

        await callback("openmarch://auth/callback?code=c&state=stale");

        expect(exchangeCodeForTokens).not.toHaveBeenCalled();
        expect(errors()).toEqual([]);
        expect(getPendingFlow()).not.toBeNull();
    });

    it("reports a declined sign-in and stops waiting", async () => {
        await login();
        parseCallbackUrl.mockReturnValue({
            code: null,
            state: getPendingFlow()!.state,
        });

        await callback(
            "openmarch://auth/callback?error=access_denied&state=state-1",
        );

        expect(errors()).toEqual(["INVALID_CALLBACK"]);
        expect(getPendingFlow()).toBeNull();
        vi.advanceTimersByTime(AUTH_FLOW_TIMEOUT_MS);
        expect(errors()).toEqual(["INVALID_CALLBACK"]);
    });

    it("ignores an error link that isn't for this sign-in", async () => {
        await login();

        for (const result of [null, { code: null, state: "stale" }]) {
            parseCallbackUrl.mockReturnValue(result);
            await callback("openmarch://auth/callback?error=access_denied");
        }

        expect(errors()).toEqual([]);
        expect(getPendingFlow()).not.toBeNull();
    });

    it("ends the check and says why when the code exchange fails", async () => {
        await login();
        parseCallbackUrl.mockReturnValue({
            code: "c",
            state: getPendingFlow()!.state,
        });
        exchangeCodeForTokens.mockRejectedValue(new Error("Clerk said no"));

        await callback("openmarch://auth/callback?code=c&state=state-1");

        expect(
            sent.map(({ channel, payload }) =>
                channel === AUTH_IPC_CHANNELS.ERROR
                    ? (payload as { code: string }).code
                    : (payload as { isLoading: boolean }).isLoading,
            ),
        ).toEqual([true, false, "TOKEN_EXCHANGE_FAILED"]);
    });

    it("exchanges the code once for the sign-in it was waiting for", async () => {
        const { state } = (await login(), getPendingFlow()!);
        parseCallbackUrl.mockReturnValue({ code: "c", state });
        exchangeCodeForTokens.mockReturnValue(new Promise(() => {}));

        void callback(`openmarch://auth/callback?code=c&state=${state}`);
        void callback(`openmarch://auth/callback?code=c&state=${state}`);
        await vi.advanceTimersByTimeAsync(0);

        expect(exchangeCodeForTokens).toHaveBeenCalledExactlyOnceWith(
            "c",
            "verifier-" + state.split("-")[1],
        );
        vi.advanceTimersByTime(AUTH_FLOW_TIMEOUT_MS);
        expect(errors()).toEqual([]);
    });

    it("forgets a stored sign-in from an earlier run on sign-out", async () => {
        storePendingFlow({
            codeVerifier: "v",
            state: "old",
            initiatedAt: Date.now(),
            expiresAt: Date.now() + 60 * 1000,
        });

        await handlers.get(AUTH_IPC_CHANNELS.LOGOUT)!(FROM_EDITOR);

        expect(getPendingFlow()).toBeNull();
    });

    it("answers only the editor window", async () => {
        const fromElsewhere = { sender: { send: () => {} } };

        await expect(
            handlers.get(AUTH_IPC_CHANNELS.LOGIN)!(fromElsewhere),
        ).resolves.toMatchObject({ success: false });
        await expect(
            handlers.get(AUTH_IPC_CHANNELS.GET_ACCESS_TOKEN)!(fromElsewhere),
        ).resolves.toEqual({ token: null });

        expect(openInBrowser).not.toHaveBeenCalled();
        expect(getPendingFlow()).toBeNull();
    });
});
