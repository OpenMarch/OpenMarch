import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { AuthError, AuthState } from "../../../electron/main/auth/types";
import { useAuthStore } from "../AuthStore";
import { isEditorApiQuery, useAuth, useAuthEvents } from "../useAuth";

const build = vi.hoisted(() => ({ isWebBuild: false }));
vi.mock("@/utilities/webBuild", () => ({
    get isWebBuild() {
        return build.isWebBuild;
    },
}));

const SIGNED_IN: AuthState = {
    isAuthenticated: true,
    isLoading: false,
    user: {
        id: "user_1",
        email: null,
        firstName: null,
        lastName: null,
        imageUrl: null,
    },
    error: null,
};

describe("useAuth", () => {
    it("drops editor API answers from the old sign-in when it changes", async () => {
        let fireStateChanged: (state: AuthState) => void = () => {};
        vi.stubGlobal("electron", {
            auth: {
                getState: async () => ({
                    ...SIGNED_IN,
                    isAuthenticated: false,
                    user: null,
                }),
                onStateChanged: (callback: (state: AuthState) => void) => {
                    fireStateChanged = callback;
                    return () => {};
                },
                onError: () => () => {},
            },
        });
        const queryClient = new QueryClient();
        const productionKey = ["/api/editor/v1/productions", 7];
        const otherKey = ["pages"];
        // A 401 fetched under the old sign-in, and something unrelated.
        await queryClient
            .fetchQuery({
                queryKey: productionKey,
                queryFn: () => Promise.reject(new Error("401")),
                retry: false,
            })
            .catch(() => {});
        queryClient.setQueryData(otherKey, ["page 1"]);
        const wrapper = ({ children }: { children: ReactNode }) => (
            <QueryClientProvider client={queryClient}>
                {children}
            </QueryClientProvider>
        );
        renderHook(
            () => {
                useAuthEvents();
                return useAuth();
            },
            { wrapper },
        );
        expect(queryClient.getQueryState(productionKey)?.error).toBeTruthy();

        act(() => fireStateChanged(SIGNED_IN));

        await waitFor(() =>
            expect(queryClient.getQueryState(productionKey)?.error).toBeNull(),
        );
        expect(queryClient.getQueryData(otherKey)).toEqual(["page 1"]);
        vi.unstubAllGlobals();
    });

    it("matches only the editor API's queries", () => {
        expect(
            isEditorApiQuery({ queryKey: ["/api/editor/v1/ensembles", 1] }),
        ).toBe(true);
        expect(isEditorApiQuery({ queryKey: ["needs-auth", "x"] })).toBe(false);
        expect(isEditorApiQuery({ queryKey: [42] })).toBe(false);
    });

    describe("while signing in in the browser", () => {
        let fireStateChanged: (state: AuthState) => void = () => {};
        let fireError: (error: AuthError) => void = () => {};
        let finishLogin: (result: unknown) => void = () => {};
        const cancelLogin = vi.fn(async () => ({ success: true }));

        beforeEach(() => {
            useAuthStore.getState().reset();
            cancelLogin.mockClear();
            vi.stubGlobal("electron", {
                auth: {
                    getState: async () => ({
                        ...SIGNED_IN,
                        isAuthenticated: false,
                        user: null,
                    }),
                    login: vi.fn(
                        () =>
                            new Promise((resolve) => {
                                finishLogin = resolve;
                            }),
                    ),
                    cancelLogin,
                    onStateChanged: (callback: (state: AuthState) => void) => {
                        fireStateChanged = callback;
                        return () => {};
                    },
                    onError: (callback: (error: AuthError) => void) => {
                        fireError = callback;
                        return () => {};
                    },
                },
            });
            vi.spyOn(console, "error").mockImplementation(() => {});
        });

        afterEach(() => {
            build.isWebBuild = false;
            vi.unstubAllGlobals();
            vi.restoreAllMocks();
        });

        async function renderAuth() {
            const queryClient = new QueryClient();
            const wrapper = ({ children }: { children: ReactNode }) => (
                <QueryClientProvider client={queryClient}>
                    {children}
                </QueryClientProvider>
            );
            const { result } = renderHook(
                () => {
                    useAuthEvents();
                    return useAuth();
                },
                { wrapper },
            );
            // The first state check lands before anything is clicked.
            await waitFor(() => expect(result.current.isLoading).toBe(false));
            return result;
        }

        async function startSignIn() {
            const result = await renderAuth();
            act(() => result.current.login());
            await waitFor(() => expect(result.current.isSigningIn).toBe(true));
            await act(async () =>
                finishLogin({ success: true, authUrl: "https://sign.in/x" }),
            );
            await waitFor(() =>
                expect(result.current.signInUrl).toBe("https://sign.in/x"),
            );
            return result;
        }

        it("waits, with the link, until the browser comes back", async () => {
            const result = await startSignIn();

            act(() => fireStateChanged(SIGNED_IN));

            expect(result.current.isSigningIn).toBe(false);
            expect(result.current.signInUrl).toBeNull();
            expect(result.current.isAuthenticated).toBe(true);
        });

        it("stops waiting and shows why when main gives up", async () => {
            const result = await startSignIn();

            act(() =>
                fireError({ code: "SIGN_IN_TIMED_OUT", message: "too slow" }),
            );

            expect(result.current.isSigningIn).toBe(false);
            expect(result.current.signInError?.code).toBe("SIGN_IN_TIMED_OUT");
        });

        it("keeps why for the Sign in panel that opens next", async () => {
            await startSignIn();
            act(() =>
                fireError({ code: "SIGN_IN_TIMED_OUT", message: "too slow" }),
            );

            // The panel swapped in for the wait syncs the saved state on mount.
            const panel = await renderAuth();

            expect(panel.current.signInError?.code).toBe("SIGN_IN_TIMED_OUT");
        });

        it("doesn't go back to checking when the code exchange fails", async () => {
            await startSignIn();
            const signedOut = {
                ...SIGNED_IN,
                isAuthenticated: false,
                user: null,
            };
            // What main sends: checking, the state it ended in, then why.
            act(() => fireStateChanged({ ...signedOut, isLoading: true }));
            act(() => fireStateChanged(signedOut));
            act(() =>
                fireError({ code: "TOKEN_EXCHANGE_FAILED", message: "no" }),
            );

            // The Sign in panel mounts again and syncs the saved state.
            const panel = await renderAuth();

            expect(panel.current.isLoading).toBe(false);
            expect(panel.current.signInError?.code).toBe(
                "TOKEN_EXCHANGE_FAILED",
            );
        });

        it("forgets why once a new sign-in starts", async () => {
            const result = await startSignIn();
            act(() =>
                fireError({ code: "SIGN_IN_TIMED_OUT", message: "too slow" }),
            );

            act(() => result.current.login());

            await waitFor(() => expect(result.current.isSigningIn).toBe(true));
            expect(result.current.signInError).toBeNull();
        });

        it("says you're offline on the web without opening a sign-in page", async () => {
            build.isWebBuild = true;
            const result = await renderAuth();
            const onLine = vi
                .spyOn(navigator, "onLine", "get")
                .mockReturnValue(false);

            act(() => result.current.login());

            await waitFor(() =>
                expect(result.current.signInError?.code).toBe("OFFLINE"),
            );
            expect(result.current.isSigningIn).toBe(false);
            expect(window.electron.auth.login).not.toHaveBeenCalled();

            // Back online, the same button signs in
            onLine.mockReturnValue(true);
            act(() => result.current.login());
            await waitFor(() => expect(result.current.isSigningIn).toBe(true));
            expect(window.electron.auth.login).toHaveBeenCalledOnce();
            expect(result.current.signInError).toBeNull();
            onLine.mockRestore();
        });

        it("signs in on the desktop even if the system says it's offline", async () => {
            vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);

            const result = await startSignIn();

            expect(window.electron.auth.login).toHaveBeenCalledOnce();
            expect(result.current.signInError).toBeNull();
        });

        it("keeps a sign-in under way when opened again offline", async () => {
            build.isWebBuild = true;
            const result = await startSignIn();
            vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);

            act(() => result.current.login());
            await waitFor(() =>
                expect(window.electron.auth.login).toHaveBeenCalledTimes(2),
            );

            expect(result.current.isSigningIn).toBe(true);
            expect(result.current.signInError).toBeNull();
        });

        it("keeps that sign-in couldn't load, to say check the connection", async () => {
            const result = await renderAuth();
            act(() => result.current.login());
            await waitFor(() => expect(result.current.isSigningIn).toBe(true));
            await act(async () =>
                finishLogin({
                    success: false,
                    error: { code: "AUTH_UNAVAILABLE", message: "no load" },
                }),
            );

            await waitFor(() =>
                expect(result.current.signInError?.code).toBe(
                    "AUTH_UNAVAILABLE",
                ),
            );
        });

        it("tells main on Cancel", async () => {
            const result = await startSignIn();

            act(() => result.current.cancelSignIn());

            expect(result.current.isSigningIn).toBe(false);
            expect(cancelLogin).toHaveBeenCalledOnce();
        });

        it("stays cancelled when the browser opens after Cancel", async () => {
            const result = await renderAuth();
            act(() => result.current.login());
            await waitFor(() => expect(result.current.isSigningIn).toBe(true));

            act(() => result.current.cancelSignIn());
            await act(async () =>
                finishLogin({ success: true, authUrl: "https://sign.in/x" }),
            );

            expect(result.current.isSigningIn).toBe(false);
            expect(result.current.signInUrl).toBeNull();
        });

        it("shows no error from a sign-in cancelled before it failed", async () => {
            const result = await renderAuth();
            act(() => result.current.login());
            await waitFor(() => expect(result.current.isSigningIn).toBe(true));

            act(() => result.current.cancelSignIn());
            await act(async () =>
                finishLogin({
                    success: false,
                    error: { code: "OAUTH_INIT_FAILED", message: "nope" },
                }),
            );

            expect(result.current.signInError).toBeNull();
            expect(result.current.error).toBeNull();
        });

        it("keeps the new sign-in's link when a cancelled one answers late", async () => {
            const result = await renderAuth();
            act(() => result.current.login());
            await waitFor(() => expect(result.current.isSigningIn).toBe(true));
            const finishOld = finishLogin;
            act(() => result.current.cancelSignIn());

            act(() => result.current.login());
            await waitFor(() => expect(result.current.isSigningIn).toBe(true));
            await act(async () =>
                finishLogin({ success: true, authUrl: "https://sign.in/new" }),
            );
            await act(async () =>
                finishOld({ success: true, authUrl: "https://sign.in/old" }),
            );

            expect(result.current.isSigningIn).toBe(true);
            expect(result.current.signInUrl).toBe("https://sign.in/new");
        });

        it("stops waiting when the sign-in can't start", async () => {
            const result = await renderAuth();
            act(() => result.current.login());
            await waitFor(() => expect(result.current.isSigningIn).toBe(true));
            await act(async () =>
                finishLogin({
                    success: false,
                    error: { code: "OAUTH_INIT_FAILED", message: "nope" },
                }),
            );

            await waitFor(() =>
                expect(result.current.signInError?.code).toBe("LOGIN_FAILED"),
            );
            expect(result.current.isSigningIn).toBe(false);
        });
    });
});
