/* eslint-disable no-console */
/**
 * Auth module entry point.
 * Initializes authentication and registers IPC handlers.
 */

import { ipcMain, BrowserWindow, type IpcMainInvokeEvent } from "electron";
import {
    AUTH_IPC_CHANNELS,
    isSignInEnabled,
} from "../../../src/global/auth/constants";
import {
    registerProtocolHandler,
    setupProtocolListeners,
    handleSecondInstanceUrl,
    parseCallbackUrl,
} from "./protocol-handler";
import {
    authorizationUrl,
    createPendingFlow,
    openInBrowser,
    exchangeCodeForTokens,
    refreshAccessToken,
    revokeRefreshToken,
} from "./oauth-flow";
import {
    beginSession,
    SESSION_EXPIRED,
    storePendingFlow,
    clearPendingFlow,
    getPendingFlow,
    clearTokens,
    getStoredTokens,
    getAuthState,
    restoreStoredTokens,
    getValidAccessToken,
    setTokenRefreshCallback,
    setSignedOutCallback,
    setTokensDiscardedCallback,
} from "./token-manager";
import type {
    AuthState,
    AuthError,
    AuthTokens,
    LoginResult,
    PendingAuthFlow,
} from "./types";

/** Reference to main window for IPC notifications */
let mainWindow: BrowserWindow | null = null;

/**
 * Sends auth state change notification to renderer.
 */
function notifyAuthStateChanged(state: AuthState): void {
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(AUTH_IPC_CHANNELS.STATE_CHANGED, state);
    }
}

/**
 * Sends auth error notification to renderer.
 */
function notifyAuthError(error: AuthError): void {
    if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(AUTH_IPC_CHANNELS.ERROR, error);
    }
}

/** Ends the wait for a sign-in at its expiry; see `waitForSignIn`. */
let signInTimer: NodeJS.Timeout | null = null;

/** Forgets the sign-in being waited for: its link no longer signs in. */
function endSignInWait(): void {
    if (signInTimer) clearTimeout(signInTimer);
    signInTimer = null;
    clearPendingFlow();
}

/**
 * Waits for the browser to come back with this sign-in, until it expires.
 * Main tells the renderer when it gives up: nothing else ends the wait.
 */
function waitForSignIn(flow: PendingAuthFlow): void {
    if (signInTimer) clearTimeout(signInTimer);
    signInTimer = setTimeout(
        () => {
            signInTimer = null;
            if (getPendingFlow()?.state === flow.state) clearPendingFlow();
            console.warn("[Auth] Gave up waiting for the browser sign-in");
            notifyAuthError({
                code: "SIGN_IN_TIMED_OUT",
                message: "The sign-in in your browser didn't finish in time.",
            });
        },
        Math.max(0, flow.expiresAt - Date.now()),
    );
}

/** A flow reopened by a second Sign in needs at least this long left. */
const MIN_FLOW_TIME_LEFT_MS = 60 * 1000;

/**
 * The sign-in to send the browser to: the one already waiting, so every tab
 * the user opened completes the same sign-in, or a new one near its expiry.
 * Stored before the browser opens: an already signed-in browser comes back
 * at once.
 */
function signInToOpen(): PendingAuthFlow {
    const waiting = getPendingFlow();
    if (waiting && waiting.expiresAt - Date.now() > MIN_FLOW_TIME_LEFT_MS)
        return waiting;
    const flow = createPendingFlow();
    storePendingFlow(flow);
    return flow;
}

/**
 * Handles the OAuth callback URL after user authenticates.
 */
async function handleAuthCallback(url: string): Promise<void> {
    const waiting = getPendingFlow();
    if (!waiting) {
        // Cancelled, timed out, or never asked for: any web page can open an
        // openmarch:// link, so there's nothing to tell the user.
        console.warn("[Auth] Ignored a sign-in callback nobody is waiting for");
        return;
    }

    const callback = parseCallbackUrl(url);

    // Only a link carrying this sign-in's state counts (it guards against
    // CSRF): any other is ignored, and the wait goes on.
    if (callback?.state !== waiting.state) {
        console.warn("[Auth] Ignored a callback for another sign-in");
        return;
    }

    if (!callback.code) {
        // Clerk sent the user back without a code (they declined, say).
        endSignInWait();
        notifyAuthError({
            code: "INVALID_CALLBACK",
            message: "Invalid authentication callback received.",
        });
        return;
    }

    const { code } = callback;
    const pendingFlow = waiting;

    // One use only: a repeated callback link can't start a second exchange.
    endSignInWait();

    // Notify loading state
    notifyAuthStateChanged({
        isAuthenticated: false,
        isLoading: true,
        user: null,
        error: null,
    });

    try {
        // Exchange authorization code for tokens
        const tokens = await exchangeCodeForTokens(
            code,
            pendingFlow.codeVerifier,
        );

        // Store tokens securely
        beginSession(tokens);

        // Notify success
        notifyAuthStateChanged(getAuthState());

        console.log("[Auth] Authentication successful");
    } catch (error) {
        console.error("[Auth] Token exchange failed:", error);

        // Ends the "checking" state sent above (still signed out), then
        // says why.
        notifyAuthStateChanged(getAuthState());
        notifyAuthError({
            code: "TOKEN_EXCHANGE_FAILED",
            message: "Failed to complete authentication. Please try again.",
            details: error instanceof Error ? error.message : error,
        });
    }
}

/**
 * Token refresh callback for automatic token refresh.
 * A refresh keeps the same user, so the renderer isn't told: a state change
 * makes it reload every signed-in query.
 */
async function handleTokenRefresh(tokens: AuthTokens): Promise<AuthTokens> {
    return refreshAccessToken(tokens.refreshToken);
}

/**
 * Clerk rejected the refresh token, so the session is over.
 */
function handleSignedOut(): void {
    notifyAuthStateChanged({
        isAuthenticated: false,
        isLoading: false,
        user: null,
        error: SESSION_EXPIRED,
    });
}

/**
 * Starts a sign-in (or reopens the waiting one) in the system browser.
 * Succeeds once main is waiting, even if the browser didn't open: the
 * renderer offers the returned link to open by hand.
 */
async function startSignIn(): Promise<LoginResult> {
    console.log("[Auth] Login requested");

    if (!isSignInEnabled) {
        return {
            success: false,
            error: {
                code: "SIGN_IN_DISABLED",
                message: "Sign-in is not configured.",
            },
        };
    }

    let flow: PendingAuthFlow;
    let authUrl: string;
    try {
        flow = signInToOpen();
        authUrl = authorizationUrl(flow);
    } catch (error) {
        console.error("[Auth] Failed to initiate OAuth flow:", error);

        return {
            success: false,
            error: {
                code: "OAUTH_INIT_FAILED",
                message: "Failed to start authentication.",
            },
        };
    }
    waitForSignIn(flow);
    try {
        await openInBrowser(authUrl);
    } catch (error) {
        // Still waiting: the user can open the link by hand.
        console.error("[Auth] Couldn't open the browser:", error);
    }
    return { success: true, authUrl };
}

/** How long the state check waits on a token refresh before answering. */
const STATE_REFRESH_WAIT_MS = 5000;

/**
 * Only the editor window signs in or gets the token; any other page
 * (Settings, the 3D View, anything loaded by mistake) gets `refused`.
 */
function editorOnly<T>(
    getWindow: () => BrowserWindow | null,
    refused: T,
    handler: () => Promise<T>,
) {
    return (event: IpcMainInvokeEvent): Promise<T> => {
        const editor = getWindow();
        if (
            editor &&
            !editor.isDestroyed() &&
            event.sender === editor.webContents
        )
            return handler();
        console.warn("[Auth] Ignored a request from outside the editor");
        return Promise.resolve(refused);
    };
}

const NOT_EDITOR = {
    success: false,
    error: {
        code: "NOT_EDITOR",
        message: "Only the editor window can sign in.",
    },
};

/**
 * Initializes the auth module before app is ready.
 * Must be called before app.whenReady() for protocol registration.
 */
export function initAuthBeforeReady(): void {
    registerProtocolHandler();
}

/**
 * Sets up auth after the app is ready.
 * Registers IPC handlers and protocol listeners.
 * @param getWindow - Function to get the main BrowserWindow
 */
export function initAuthAfterReady(
    getWindow: () => BrowserWindow | null,
): void {
    mainWindow = getWindow();

    // Set up token refresh callback
    setTokenRefreshCallback(handleTokenRefresh);
    setSignedOutCallback(handleSignedOut);
    setTokensDiscardedCallback(
        (tokens) => void revokeRefreshToken(tokens.refreshToken),
    );

    // Set up protocol listeners for OAuth callbacks
    setupProtocolListeners(getWindow, handleAuthCallback);

    // Start reading the saved sign-in now; the handlers below wait for it.
    void restoreStoredTokens();

    // Register IPC handlers (editor window only, see `editorOnly`).
    const fromEditor = <T>(refused: T, handler: () => Promise<T>) =>
        editorOnly(getWindow, refused, handler);

    /**
     * Login handler - initiates OAuth flow.
     * Opens the system browser to Clerk's authorization endpoint.
     */
    ipcMain.handle(
        AUTH_IPC_CHANNELS.LOGIN,
        fromEditor<LoginResult>(NOT_EDITOR, startSignIn),
    );

    /**
     * Cancel handler - stops waiting for the browser. A sign-in finished
     * there afterwards is ignored.
     */
    ipcMain.handle(
        AUTH_IPC_CHANNELS.CANCEL_LOGIN,
        fromEditor({ success: false }, async () => {
            console.log("[Auth] Sign-in cancelled");
            endSignInWait();
            return { success: true };
        }),
    );

    /**
     * Logout handler - clears tokens and session, and revokes the refresh
     * token at Clerk.
     */
    ipcMain.handle(
        AUTH_IPC_CHANNELS.LOGOUT,
        fromEditor<{ success: boolean }>(NOT_EDITOR, async () => {
            console.log("[Auth] Logout requested");

            await restoreStoredTokens();
            const refreshToken = getStoredTokens()?.refreshToken;
            endSignInWait();
            clearTokens();
            // Signed out here at once; Clerk hears about it in the background
            // (offline, the token just runs out at Clerk instead).
            if (refreshToken) void revokeRefreshToken(refreshToken);

            notifyAuthStateChanged({
                isAuthenticated: false,
                isLoading: false,
                user: null,
                error: null,
            });

            return { success: true };
        }),
    );

    /**
     * Get current auth state handler.
     */
    ipcMain.handle(
        AUTH_IPC_CHANNELS.GET_STATE,
        fromEditor<AuthState>(
            {
                isAuthenticated: false,
                isLoading: false,
                user: null,
                error: null,
            },
            async () => {
                // Refresh first if the token is due, so a session Clerk has ended
                // shows as signed out rather than failing on the first upload. A
                // slow network doesn't hold the answer up: a later rejection still
                // reaches the renderer as a state change.
                // Reading the saved tokens isn't the slow part, so it isn't raced.
                await restoreStoredTokens();
                let timer: NodeJS.Timeout | undefined;
                await Promise.race([
                    getValidAccessToken(),
                    new Promise((resolve) => {
                        timer = setTimeout(resolve, STATE_REFRESH_WAIT_MS);
                    }),
                ]);
                clearTimeout(timer);
                return getAuthState();
            },
        ),
    );

    /**
     * Get valid access token handler.
     * Returns a valid (potentially refreshed) access token for API calls.
     */
    ipcMain.handle(
        AUTH_IPC_CHANNELS.GET_ACCESS_TOKEN,
        fromEditor<{ token: string | null }>({ token: null }, async () => {
            const token = await getValidAccessToken();
            return { token };
        }),
    );

    console.log("[Auth] Auth module initialized");
}

/**
 * Handles second-instance event for Windows/Linux OAuth callbacks.
 * Should be called from the second-instance handler in main/index.ts.
 * @param commandLine - Command line arguments
 * @param getWindow - Function to get main window
 * @returns true if this was an auth callback, false otherwise
 */
export function handleAuthSecondInstance(
    commandLine: string[],
    getWindow: () => BrowserWindow | null,
): boolean {
    return handleSecondInstanceUrl(commandLine, getWindow);
}

// Re-export types for convenience
export type { AuthState, AuthError, AuthUser } from "./types";
