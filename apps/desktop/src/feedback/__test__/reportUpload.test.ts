import { describe, expect, it, vi } from "vitest";
import { uploadReport } from "../reportUpload";
import { sendFailure } from "../sendFailure";

/** What the drawer says when sending with no sign-in token */
async function failureWithoutToken(isSignedIn: boolean) {
    const fetch = vi.fn();
    const error = await uploadReport(
        {
            apiBase: "https://api.test/",
            getToken: async () => null,
            isSignedIn: async () => isSignedIn,
            fetch,
        },
        {},
        [],
    ).then(
        () => null,
        (e: Error & { status?: number }) => e,
    );
    expect(fetch).not.toHaveBeenCalled();
    return sendFailure(error?.status, error);
}

describe("uploadReport without a sign-in token", () => {
    it("says to check the connection when the person is still signed in", async () => {
        expect(await failureWithoutToken(true)).toEqual({
            key: "feedback.error.failed",
        });
    });

    it("says signed out when the sign-in has ended", async () => {
        expect(await failureWithoutToken(false)).toEqual({
            key: "feedback.error.signedOut",
        });
    });
});
