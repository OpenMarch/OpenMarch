import { afterEach, describe, expect, it, vi } from "vitest";
import { signInErrorKey } from "../signInErrors";

const goOffline = () =>
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);

describe("signInErrorKey", () => {
    afterEach(() => vi.restoreAllMocks());

    it("says you're offline after Sign in was pressed without a connection", () => {
        expect(signInErrorKey("OFFLINE")).toBe("auth.errors.offline");
    });

    it("says you're offline when sign-in couldn't load without a connection", () => {
        goOffline();
        expect(signInErrorKey("AUTH_UNAVAILABLE")).toBe("auth.errors.offline");
    });

    it("says to check the connection when sign-in couldn't load but one seems there", () => {
        expect(signInErrorKey("AUTH_UNAVAILABLE")).toBe(
            "auth.errors.unavailable",
        );
    });

    it("says you're offline when the connection dropped before the sign-in finished", () => {
        goOffline();
        expect(signInErrorKey("TOKEN_EXCHANGE_FAILED")).toBe(
            "auth.errors.offline",
        );
    });
});
