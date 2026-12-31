import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TolgeeProvider } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";
import { EditorApiError } from "@/api/editor-client";
import { MobileExportModalContents } from "../MobileExportModal";

const auth = vi.hoisted(() => ({
    isAuthenticated: true,
    isLoading: false,
    isSigningIn: false,
    error: null as { code: string } | null,
    signInError: null as { code: string } | null,
}));
const production = vi.hoisted(() => ({
    data: undefined,
    error: null as Error | null,
    isFetched: true,
    isFetching: false,
    refetch: vi.fn(),
}));

vi.mock("@/auth/useAuth", () => ({ useAuth: () => auth }));
vi.mock("../queries/useProductions", () => ({
    currentProductionQueryOptions: () => ({ queryKey: ["production"] }),
    useCurrentProduction: () => production,
    useOtmProductionId: () => 7,
}));
vi.mock("../MobileExportView", () => ({ default: () => null }));
vi.mock("../EnsembleList", () => ({ default: () => null }));
vi.mock("@/global/auth/constants", () => ({
    isSignInEnabled: true,
    getClerkSignUpUrl: () => "https://sign.up",
}));

const renderPanel = () =>
    render(
        <QueryClientProvider client={new QueryClient()}>
            <TolgeeProvider tolgee={tolgee} fallback="">
                <MobileExportModalContents />
            </TolgeeProvider>
        </QueryClientProvider>,
    );

const goOffline = () =>
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);

beforeAll(async () => {
    await tolgee.run();
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    auth.isAuthenticated = true;
    auth.signInError = null;
    production.error = null;
});

describe("Mobile export without a connection", () => {
    it("says you're offline where the show's production can't be reached", () => {
        goOffline();
        production.error = new EditorApiError("Network Error");

        renderPanel();

        expect(
            screen.getByText(
                "You're offline. Connect to the internet, then try again.",
            ),
        ).toBeInTheDocument();
        expect(screen.queryByText(/couldn't reach/)).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
    });

    it("says you're offline after Sign in was pressed without a connection", () => {
        goOffline();
        auth.isAuthenticated = false;
        auth.signInError = { code: "OFFLINE" };

        renderPanel();

        expect(screen.getByRole("alert")).toHaveTextContent(
            "You're offline. Connect to the internet to sign in, then try again.",
        );
    });

    it.each([
        ["TOKEN_EXPIRED", "Sign in again to keep uploading."],
        ["AUTH_UNAVAILABLE", "Sign-in couldn't load."],
        ["LOGIN_FAILED", "Signing in didn't work."],
    ])("says what went wrong with signing in (%s)", (code, text) => {
        auth.isAuthenticated = false;
        auth.signInError = { code };

        renderPanel();

        expect(screen.getByRole("alert")).toHaveTextContent(text);
    });
});
