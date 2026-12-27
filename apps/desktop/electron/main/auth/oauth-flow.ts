/* eslint-disable no-console */
/**
 * OAuth PKCE flow implementation for Clerk authentication.
 * Handles authorization URL generation, token exchange, and token refresh.
 */

import { shell } from "electron";
import { randomBytes, createHash } from "node:crypto";
import type {
    PendingAuthFlow,
    ClerkOAuthConfig,
    TokenExchangeRequest,
    TokenRefreshRequest,
    ClerkTokenResponse,
    AuthTokens,
} from "./types";
import {
    AUTH_FLOW_TIMEOUT_MS,
    OAUTH_TOKEN_REQUEST_TIMEOUT_MS,
    OAUTH_SCOPES,
    CLERK_CONFIG,
    getClerkAuthorizationEndpoint,
    getClerkTokenEndpoint,
    getClerkRevocationEndpoint,
    getRedirectUri,
} from "../../../src/global/auth/constants";
import { TokenRefreshRejectedError, isRefreshRejected } from "./errors";

/**
 * Gets the Clerk OAuth configuration.
 * @throws If Clerk is not configured (CLERK_CONFIG is null).
 */
function getClerkConfig(): ClerkOAuthConfig {
    if (!CLERK_CONFIG) {
        throw new Error(
            "Clerk OAuth is not configured. Set VITE_CLERK_AUTHORIZATION_DOMAIN and VITE_CLERK_CLIENT_ID to enable sign-in.",
        );
    }
    return {
        clientId: CLERK_CONFIG.CLIENT_ID,
        authorizationEndpoint: getClerkAuthorizationEndpoint(),
        tokenEndpoint: getClerkTokenEndpoint(),
        revocationEndpoint: getClerkRevocationEndpoint(),
        redirectUri: getRedirectUri(),
        scopes: OAUTH_SCOPES,
    };
}

/**
 * Generates a cryptographically secure random string.
 * Returns base64url-encoded string (URL-safe, no padding).
 */
function generateRandomString(length: number): string {
    const bytes = randomBytes(length);
    return bytes.toString("base64url");
}

/**
 * Generates SHA256 hash of the code verifier for PKCE challenge.
 * Returns base64url-encoded hash (URL-safe, no padding).
 */
function generateCodeChallenge(codeVerifier: string): string {
    const hash = createHash("sha256").update(codeVerifier).digest();
    return hash.toString("base64url");
}

async function fetchWithTimeout(
    url: string,
    init: RequestInit,
    timeoutMs: number,
): Promise<Response> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
        return await fetch(url, { ...init, signal: controller.signal });
    } catch (error) {
        if (error instanceof Error && error.name === "AbortError") {
            throw new Error("Token request timed out");
        }
        throw error;
    } finally {
        clearTimeout(timeoutId);
    }
}

/**
 * Starts a new OAuth PKCE sign-in: fresh PKCE values and state, valid for
 * AUTH_FLOW_TIMEOUT_MS. Opens nothing; see `authorizationUrl`.
 */
export function createPendingFlow(now = Date.now()): PendingAuthFlow {
    return {
        // 32 bytes = 256 bits of entropy for code verifier
        codeVerifier: generateRandomString(32),
        // 16 bytes = 128 bits of entropy for state
        state: generateRandomString(16),
        initiatedAt: now,
        expiresAt: now + AUTH_FLOW_TIMEOUT_MS,
    };
}

/**
 * The Clerk sign-in page for a pending flow. The same flow always gives the
 * same link, so opening it again (or by hand) completes the same sign-in.
 */
export function authorizationUrl(flow: PendingAuthFlow): string {
    const config = getClerkConfig();
    const authUrl = new URL(config.authorizationEndpoint);
    authUrl.searchParams.set("client_id", config.clientId);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("redirect_uri", config.redirectUri);
    authUrl.searchParams.set("scope", config.scopes.join(" "));
    authUrl.searchParams.set("state", flow.state);
    authUrl.searchParams.set(
        "code_challenge",
        generateCodeChallenge(flow.codeVerifier),
    );
    authUrl.searchParams.set("code_challenge_method", "S256");
    return authUrl.toString();
}

/** Opens a sign-in page in the system browser. */
export async function openInBrowser(url: string): Promise<void> {
    console.log("[Auth] Opening browser for OAuth authorization -", url);
    await shell.openExternal(url);
}

/**
 * Exchanges the authorization code for tokens.
 * @param code - Authorization code from callback
 * @param codeVerifier - PKCE code verifier from pending flow
 * @returns Parsed tokens
 */
export async function exchangeCodeForTokens(
    code: string,
    codeVerifier: string,
): Promise<AuthTokens> {
    const config = getClerkConfig();

    const requestBody: TokenExchangeRequest = {
        client_id: config.clientId,
        code,
        code_verifier: codeVerifier,
        grant_type: "authorization_code",
        redirect_uri: config.redirectUri,
    };

    console.log("[Auth] Exchanging authorization code for tokens...");

    const response = await fetchWithTimeout(
        config.tokenEndpoint,
        {
            method: "POST",
            headers: {
                "Content-Type": "application/x-www-form-urlencoded",
            },
            body: new URLSearchParams(
                requestBody as unknown as Record<string, string>,
            ),
        },
        OAUTH_TOKEN_REQUEST_TIMEOUT_MS,
    );

    if (!response.ok) {
        const errorText = await response.text();
        console.error(
            "[Auth] Token exchange failed:",
            response.status,
            errorText,
        );
        throw new Error(`Token exchange failed: ${response.status}`);
    }

    const data: ClerkTokenResponse = await response.json();

    return {
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        idToken: data.id_token,
        expiresAt: Date.now() + data.expires_in * 1000,
        tokenType: data.token_type,
    };
}

/**
 * Refreshes the access token using the refresh token.
 * @param refreshToken - Current refresh token
 * @returns New tokens
 */
export async function refreshAccessToken(
    refreshToken: string,
): Promise<AuthTokens> {
    const config = getClerkConfig();

    const requestBody: TokenRefreshRequest = {
        client_id: config.clientId,
        grant_type: "refresh_token",
        refresh_token: refreshToken,
    };

    console.log("[Auth] Refreshing access token...");

    const response = await fetchWithTimeout(
        config.tokenEndpoint,
        {
            method: "POST",
            headers: {
                "Content-Type": "application/x-www-form-urlencoded",
            },
            body: new URLSearchParams(
                requestBody as unknown as Record<string, string>,
            ),
        },
        OAUTH_TOKEN_REQUEST_TIMEOUT_MS,
    );

    if (!response.ok) {
        const errorText = await response.text();
        console.error(
            "[Auth] Token refresh failed:",
            response.status,
            errorText,
        );
        // invalid_grant (refresh token revoked or expired) or a rejected
        // client: signing in again is the only way back.
        if (isRefreshRejected(response.status, errorText))
            throw new TokenRefreshRejectedError(response.status);
        throw new Error(`Token refresh failed: ${response.status}`);
    }

    const data: ClerkTokenResponse = await response.json();

    return {
        accessToken: data.access_token,
        // Some providers don't rotate refresh tokens, keep the old one if not provided
        refreshToken: data.refresh_token || refreshToken,
        idToken: data.id_token,
        expiresAt: Date.now() + data.expires_in * 1000,
        tokenType: data.token_type,
    };
}

/**
 * Tells Clerk to revoke the refresh token, so a copy of it (from a backup of
 * the app's storage, say) can't keep getting new tokens after sign-out.
 * The desktop app is a public client, so the request carries only its
 * client ID. Best effort: offline, the token stays valid at Clerk until it
 * expires, and sign-out on this computer goes ahead either way.
 * Quitting the app straight after sign-out can drop the request too.
 */
export async function revokeRefreshToken(refreshToken: string): Promise<void> {
    try {
        const config = getClerkConfig();
        const response = await fetchWithTimeout(
            config.revocationEndpoint,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/x-www-form-urlencoded",
                },
                body: new URLSearchParams({
                    client_id: config.clientId,
                    token: refreshToken,
                    token_type_hint: "refresh_token",
                }),
            },
            OAUTH_TOKEN_REQUEST_TIMEOUT_MS,
        );
        if (!response.ok) {
            console.warn(
                "[Auth] Clerk didn't revoke the refresh token:",
                response.status,
                await response.text(),
            );
        }
    } catch (error) {
        console.warn("[Auth] Couldn't revoke the refresh token:", error);
    }
}
