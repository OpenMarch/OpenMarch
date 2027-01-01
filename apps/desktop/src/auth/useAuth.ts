/**
 * React Query hook for authentication state management.
 * Integrates with the Zustand store and main process IPC.
 */

import { useEffect, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "@/auth/AuthStore";
import { isSignInEnabled } from "@/global/auth/constants";
import type { AuthState } from "../../electron/main/auth/types";
import { toast } from "sonner";
import tolgee from "@/global/singletons/Tolgee";
import { isOffline } from "@/utilities/isOffline";
import { isWebBuild } from "@/utilities/webBuild";

const KEY_BASE = "auth";
export const NEEDS_AUTH_BASE_QUERY_KEY = "needs-auth" as const;

/** The editor API's generated queries are keyed by their path. */
export function isEditorApiQuery(query: { queryKey: readonly unknown[] }) {
    const [first] = query.queryKey;
    return typeof first === "string" && first.startsWith("/api/editor/");
}

/**
 * Counts sign-ins started and cancelled, across every `useAuth`: the answer
 * to an older one (cancelled, or started over) changes nothing.
 */
let signInAttempt = 0;

/**
 * Query key factory for auth queries.
 */
export const authKeys = {
    state: () => [KEY_BASE, "state"] as const,
};

/**
 * Query options for fetching auth state.
 */
const authStateQueryOptions = () => ({
    queryKey: authKeys.state(),
    queryFn: async (): Promise<AuthState> => {
        return await window.electron.auth.getState();
    },
    // Auth state is managed via IPC events, not polling
    staleTime: Infinity,
    refetchOnWindowFocus: false,
});

/**
 * Keeps the auth store in step with the main process: every state change
 * and error main sends. Mount it once per window that signs in
 * (`AuthEvents` in App), not per panel, so a sign-in that finishes while its
 * panel is closed still lands. It asks nothing itself: the web build loads
 * ClerkJS only once a panel asks about sign-in.
 */
export function useAuthEvents() {
    const queryClient = useQueryClient();
    const { setAuthState, setLoading, setError, endSignIn } = useAuthStore();

    // Listen for auth state changes from main process
    useEffect(() => {
        const auth = window.electron?.auth;
        if (!auth) return;
        const unsubscribeStateChanged = auth.onStateChanged((state) => {
            setAuthState(state);
            // The browser came back (or the user signed out): done waiting.
            endSignIn();
            // Also update React Query cache
            queryClient.setQueryData(authKeys.state(), state);

            // Invalidate all queries that require auth
            void queryClient.invalidateQueries({
                queryKey: [NEEDS_AUTH_BASE_QUERY_KEY],
            });
            // And drop every editor API answer, errors included: one
            // fetched under the old sign-in (a 401, say) mustn't outlive
            // it. Open panels fetch again under the new one.
            void queryClient.resetQueries({ predicate: isEditorApiQuery });
        });

        const unsubscribeError = auth.onError((error) => {
            setError(error);
            setLoading(false);
            endSignIn(error);
            console.error("[Auth] Error:", error.code, error.message);
        });

        return () => {
            unsubscribeStateChanged();
            unsubscribeError();
        };
    }, [queryClient, setAuthState, setError, setLoading, endSignIn]);
}

/** Mounts `useAuthEvents` once, for the editor window. */
export function AuthEvents() {
    useAuthEvents();
    return null;
}

/**
 * Hook for managing authentication state.
 * Provides login/logout actions and reactive auth state. The store is kept
 * up to date by `AuthEvents`, mounted once in App.
 *
 * @example
 * ```tsx
 * function MyComponent() {
 *     const { isAuthenticated, user, login, logout, isLoading } = useAuth();
 *
 *     if (isLoading) return <div>Loading...</div>;
 *
 *     if (!isAuthenticated) {
 *         return <button onClick={login}>Sign In</button>;
 *     }
 *
 *     return (
 *         <div>
 *             <p>Welcome, {user?.firstName}!</p>
 *             <button onClick={logout}>Sign Out</button>
 *         </div>
 *     );
 * }
 * ```
 */
// eslint-disable-next-line max-lines-per-function
export function useAuth() {
    const queryClient = useQueryClient();
    const { setAuthState, setError, startSignIn, endSignIn } = useAuthStore();

    // Get reactive state from Zustand
    const authState = useAuthStore((state) => ({
        isAuthenticated: state.isAuthenticated,
        isLoading: state.isLoading,
        user: state.user,
        error: state.error,
        isSigningIn: state.isSigningIn,
        signInUrl: state.signInUrl,
        signInError: state.signInError,
    }));

    // Initial fetch of auth state (kept current by AuthEvents' updates)
    const {
        data,
        isLoading: queryLoading,
        isError,
        error: queryError,
    } = useQuery(authStateQueryOptions());

    // Sync query data to Zustand store
    useEffect(() => {
        if (data) {
            setAuthState(data);
        } else if (isError) {
            setAuthState({
                isAuthenticated: false,
                isLoading: false,
                user: null,
                error: {
                    code: "AUTH_STATE_FETCH_FAILED",
                    message:
                        queryError instanceof Error
                            ? queryError.message
                            : "Failed to load authentication state.",
                },
            });
        }
    }, [data, isError, queryError, setAuthState]);

    // Login mutation
    const loginMutation = useMutation({
        mutationFn: async () => {
            const attempt = ++signInAttempt;
            setError(null);
            // In the browser the sign-in page couldn't load, so don't open it.
            // The desktop tries anyway: `onLine` can be wrongly false (VPNs,
            // virtual adapters). A sign-in under way is never ended for this.
            if (
                isWebBuild &&
                isOffline() &&
                !useAuthStore.getState().isSigningIn
            ) {
                endSignIn({ code: "OFFLINE", message: "Offline" });
                return;
            }
            startSignIn();
            let failure: string | null = null;
            let failureCode = "LOGIN_FAILED";
            let authUrl: string | null = null;
            try {
                const result = await window.electron.auth.login();
                if (!result.success && result.error) {
                    failure = result.error.message;
                    // Told apart: the message says to check the connection
                    if (result.error.code === "AUTH_UNAVAILABLE")
                        failureCode = result.error.code;
                }
                authUrl = result.authUrl ?? null;
            } catch (error) {
                failure =
                    error instanceof Error ? error.message : "Login failed";
            }
            // Cancelled (or started over) meanwhile: not this one's to end.
            if (attempt !== signInAttempt) return;
            if (failure !== null) {
                const loginError = { code: failureCode, message: failure };
                endSignIn(loginError);
                setError(loginError);
            } else if (useAuthStore.getState().isSigningIn) {
                // Still waiting (nothing has come back yet): offer the link.
                startSignIn(authUrl);
            }
        },
    });

    // Logout mutation
    const logoutMutation = useMutation({
        mutationFn: async () => {
            const result = await window.electron.auth.logout();
            if (!result.success)
                throw new Error(result.error?.message ?? "Sign out failed");
            return result;
        },
        onError: (error) => {
            // Still signed in, so the signed-out panel's message can't show it.
            toast.error(tolgee.t("auth.signOutFailed"));
            setError({
                code: "LOGOUT_FAILED",
                message:
                    error instanceof Error ? error.message : "Sign out failed",
            });
        },
        onSuccess: () => {
            const newState: AuthState = {
                isAuthenticated: false,
                isLoading: false,
                user: null,
                error: null,
            };
            setAuthState(newState);
            queryClient.setQueryData(authKeys.state(), newState);
        },
    });

    // Stops waiting for the browser; a sign-in finished there is ignored
    const cancelSignIn = useCallback(() => {
        signInAttempt++;
        endSignIn();
        void window.electron.auth.cancelLogin();
    }, [endSignIn]);

    // Destructure stable mutate functions
    const { mutate: loginMutate } = loginMutation;
    const { mutate: logoutMutate } = logoutMutation;

    // Convenience methods
    const login = useCallback(() => {
        loginMutate();
    }, [loginMutate]);

    const logout = useCallback(() => {
        logoutMutate();
    }, [logoutMutate]);

    const getAccessToken = useCallback(async (): Promise<string | null> => {
        const result = await window.electron.auth.getAccessToken();
        return result.token;
    }, []);

    return {
        // State
        isAuthenticated: authState.isAuthenticated,
        // Use Zustand-driven loading for IPC updates; include initial query load.
        isLoading: authState.isLoading || queryLoading,
        user: authState.user,
        error: authState.error,
        isSignInEnabled,
        /** Waiting for the user to finish signing in in their browser */
        isSigningIn: authState.isSigningIn,
        /** The sign-in page the browser was sent to (desktop app only) */
        signInUrl: authState.signInUrl,
        /** Why the last sign-in ended without signing in */
        signInError: authState.signInError,

        // Actions
        login,
        logout,
        cancelSignIn,
        getAccessToken,

        // Mutation states for UI feedback
        isLoggingIn: loginMutation.isPending,
        isLoggingOut: logoutMutation.isPending,
    };
}

/**
 * Hook to get just the access token for API calls.
 * Use this when you only need the token, not the full auth state.
 *
 * @example
 * ```tsx
 * function ApiComponent() {
 *     const { getAccessToken } = useAccessToken();
 *
 *     const fetchData = async () => {
 *         const token = await getAccessToken();
 *         if (!token) {
 *             // Handle not authenticated
 *             return;
 *         }
 *
 *         const response = await fetch('/api/data', {
 *             headers: { Authorization: `Bearer ${token}` }
 *         });
 *         // ...
 *     };
 * }
 * ```
 */
export function useAccessToken() {
    const getAccessToken = useCallback(async (): Promise<string | null> => {
        const result = await window.electron.auth.getAccessToken();
        return result.token;
    }, []);

    return { getAccessToken };
}
