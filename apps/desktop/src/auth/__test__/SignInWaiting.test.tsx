import {
    act,
    fireEvent,
    render,
    screen,
    waitFor,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { SignInWaiting } from "../SignInWaiting";

const auth = vi.hoisted(() => ({
    cancelSignIn: () => {},
    setPhase: (_phase: "signed-out" | "waiting" | "checking") => {},
}));

vi.mock("@/auth/useAuth", () => ({
    useAuth: () => ({
        login: vi.fn(),
        cancelSignIn: () => auth.cancelSignIn(),
        signInUrl: "https://example.test/sign-in",
    }),
}));

// Stands in for Mobile export and the report drawer: Sign in swaps the
// panel's content for the waiting view, Cancel swaps it back
function Panel() {
    const [waiting, setWaiting] = useState(false);
    auth.cancelSignIn = () => setWaiting(false);
    return (
        <div>
            {waiting ? (
                <SignInWaiting />
            ) : (
                <>
                    <button>Set up account</button>
                    <button data-sign-in onClick={() => setWaiting(true)}>
                        Sign in
                    </button>
                </>
            )}
        </div>
    );
}

type Phase = "signed-out" | "waiting" | "checking";

// Two panels on one sign-in, like Mobile export beside the report drawer.
// "checking" stands in for "Checking sign-in" while the code is exchanged.
function TwoPanels() {
    const [phase, setPhase] = useState<Phase>("signed-out");
    auth.cancelSignIn = () => setPhase("signed-out");
    auth.setPhase = setPhase;
    const panel = (name: string) => (
        <div>
            {phase === "waiting" ? (
                <SignInWaiting />
            ) : phase === "checking" ? (
                <p>Checking sign-in</p>
            ) : (
                <button data-sign-in onClick={() => setPhase("waiting")}>
                    {`Sign in (${name})`}
                </button>
            )}
        </div>
    );
    return (
        <>
            {panel("mobile")}
            {panel("report")}
        </>
    );
}

describe("SignInWaiting", () => {
    it("takes focus when it replaces Sign in, and gives it back on Cancel", async () => {
        render(<Panel />);
        const signIn = screen.getByRole("button", { name: "Sign in" });
        signIn.focus();
        fireEvent.click(signIn);

        const heading = screen.getByRole("heading", { level: 1 });
        expect(heading).toHaveFocus();

        const cancel = screen.getByRole("button", { name: "Cancel" });
        cancel.focus();
        fireEvent.click(cancel);

        await waitFor(() =>
            expect(
                screen.getByRole("button", { name: "Sign in" }),
            ).toHaveFocus(),
        );
    });

    it("leaves focus alone when something else already has it", async () => {
        render(<Panel />);
        fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
        fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
        const other = screen.getByRole("button", { name: "Set up account" });
        other.focus();
        await new Promise((resolve) => requestAnimationFrame(resolve));
        expect(other).toHaveFocus();
    });

    it("isn't a live region (focus moves to its heading instead)", () => {
        render(<Panel />);
        fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
        expect(screen.queryByRole("status")).toBeNull();
    });

    it("moves focus only in the panel whose Sign in was pressed", async () => {
        render(<TwoPanels />);
        const second = screen.getByRole("button", { name: "Sign in (report)" });
        second.focus();
        fireEvent.click(second);

        const [, reportHeading] = screen.getAllByRole("heading", { level: 1 });
        expect(reportHeading).toHaveFocus();

        const cancels = screen.getAllByRole("button", { name: "Cancel" });
        cancels[1].focus();
        fireEvent.click(cancels[1]);
        await waitFor(() =>
            expect(
                screen.getByRole("button", { name: "Sign in (report)" }),
            ).toHaveFocus(),
        );
    });

    it("gives focus back once Sign in returns after checking", async () => {
        render(<TwoPanels />);
        const signIn = screen.getByRole("button", { name: "Sign in (mobile)" });
        signIn.focus();
        fireEvent.click(signIn);
        expect(screen.getAllByRole("heading", { level: 1 })[0]).toHaveFocus();

        // The browser hands back: checking, then the exchange fails
        act(() => auth.setPhase("checking"));
        await new Promise((resolve) => requestAnimationFrame(resolve));
        act(() => auth.setPhase("signed-out"));

        await waitFor(() =>
            expect(
                screen.getByRole("button", { name: "Sign in (mobile)" }),
            ).toHaveFocus(),
        );
    });
});
