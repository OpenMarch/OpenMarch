/** What the report drawer says when sending fails (fork #801) */
import { isOffline } from "@/utilities/isOffline";
import { NOT_SIGNED_IN, SIGN_IN_UNCONFIRMED } from "./reportUpload";

export interface SendFailure {
    readonly key: string;
    /** What went wrong, as the server or upload said it, for the unexpected cases */
    readonly detail?: string;
}

/** What to tell people when sending failed, by the API's status */
export function sendFailure(
    status: number | undefined,
    error: unknown,
): SendFailure {
    if (status === 409) return { key: "feedback.error.showChanged" };
    if (status === 429) return { key: "feedback.error.tooMany" };
    const message = error instanceof Error ? error.message : undefined;
    // No answer, or no sign-in token to send: offline explains both. A 401
    // the server sent keeps its reason
    const noToken = status === 401 && message === NOT_SIGNED_IN;
    if ((status === undefined || noToken) && isOffline())
        return { key: "feedback.error.offline" };
    // The app's own messages add nothing; the server's reason does
    const own = [NOT_SIGNED_IN, SIGN_IN_UNCONFIRMED];
    const detail = message && !own.includes(message) ? message : undefined;
    return {
        key:
            status === 401
                ? "feedback.error.signedOut"
                : // The server answered, so it isn't the connection
                  status !== undefined
                  ? "feedback.error.refused"
                  : "feedback.error.failed",
        ...(detail ? { detail } : {}),
    };
}
