import { captureException, flush } from "@sentry/electron/main";

/**
 * Reports that the app couldn't load, for `start.ts`, which can't import Sentry itself without
 * loading part of the app before the lock. Sends nothing unless the app got as far as starting
 * Sentry, which asks for consent.
 */
export async function reportFailedLoad(error: unknown): Promise<void> {
    captureException(error);
    await flush(2000);
}
