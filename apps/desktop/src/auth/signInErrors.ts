/**
 * What went wrong with signing in, as a translation key, for panels that
 * only need the general reason (the report drawer). Null if nothing.
 */
export function signInErrorKey(code: string | undefined) {
    if (!code) return null;
    if (code === "SIGN_IN_TIMED_OUT") return "auth.errors.timedOut";
    if (code === "TOKEN_EXPIRED") return "auth.errors.sessionExpired";
    if (code === "AUTH_UNAVAILABLE") return "auth.errors.unavailable";
    return "auth.errors.failed";
}
