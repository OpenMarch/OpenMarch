import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowserWindow } from "electron";
import type { AuthTokens } from "../types";
import { AUTH_IPC_CHANNELS } from "../../../../src/global/auth/constants";
import { initAuthAfterReady } from "../index";
import { getStoredTokens, storeTokens } from "../token-manager";

const { handlers, revokeRefreshToken, storeData } = vi.hoisted(() => ({
    handlers: new Map<string, (event: unknown) => Promise<unknown>>(),
    revokeRefreshToken: vi.fn(),
    storeData: new Map<string, unknown>(),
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
vi.mock("../protocol-handler", () => ({
    registerProtocolHandler: vi.fn(),
    setupProtocolListeners: vi.fn(),
    handleSecondInstanceUrl: vi.fn(),
    parseCallbackUrl: vi.fn(),
}));
vi.mock("../oauth-flow", () => ({
    authorizationUrl: vi.fn(),
    createPendingFlow: vi.fn(),
    openInBrowser: vi.fn(),
    exchangeCodeForTokens: vi.fn(),
    refreshAccessToken: vi.fn(),
    revokeRefreshToken,
}));

const TOKENS: AuthTokens = {
    accessToken: "access-1",
    refreshToken: "refresh-1",
    idToken: "header.payload.sig",
    expiresAt: Date.now() + 60 * 60 * 1000,
    tokenType: "bearer",
};

const editor = {
    isDestroyed: () => false,
    webContents: { send: () => {} },
} as unknown as BrowserWindow;

function logout() {
    return handlers.get(AUTH_IPC_CHANNELS.LOGOUT)!({
        sender: editor.webContents,
    });
}

describe("the sign-out handler", () => {
    beforeEach(() => {
        storeData.clear();
        handlers.clear();
        revokeRefreshToken.mockReset();
        vi.spyOn(console, "log").mockImplementation(() => {});
        initAuthAfterReady(() => editor);
    });

    it("revokes the refresh token it held and clears the tokens", async () => {
        revokeRefreshToken.mockResolvedValue(undefined);
        storeTokens(TOKENS);

        await expect(logout()).resolves.toEqual({ success: true });

        expect(revokeRefreshToken).toHaveBeenCalledExactlyOnceWith("refresh-1");
        expect(getStoredTokens()).toBeNull();
    });

    it("has nothing to revoke when signed out", async () => {
        await expect(logout()).resolves.toEqual({ success: true });

        expect(revokeRefreshToken).not.toHaveBeenCalled();
    });

    it("doesn't wait for Clerk", async () => {
        revokeRefreshToken.mockReturnValue(new Promise(() => {}));
        storeTokens(TOKENS);

        await expect(logout()).resolves.toEqual({ success: true });

        expect(getStoredTokens()).toBeNull();
    });
});
