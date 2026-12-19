import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { SignInWaiting } from "../SignInWaiting";

const auth = vi.hoisted(() => ({
    cancelSignIn: () => {},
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
});
