/**
 * Whether to ask before the open show is closed or replaced (Close, Open,
 * New): only when its latest changes aren't safely kept.
 */
import { WORKER_ERRORS, type FlushResult } from "../protocol";
import type { UnsavedChanges } from "./appUpdates";
import { workerErrorText } from "./workerErrors";
import tolgee from "../../src/global/singletons/Tolgee";

export type LeaveDecision =
    /** Nothing would be lost. */
    | { ask: false }
    /** A memory-only tab with changes since the last download. */
    | { ask: true; reason: "memory" }
    /** The latest changes couldn't be stored in the browser: why, or null if the browser didn't answer. */
    | { ask: true; reason: "unsaved"; error: string | null };

export function leaveDecision({
    storedInBrowser,
    changedInPage,
    flush,
}: {
    storedInBrowser: boolean;
    changedInPage: boolean;
    /** The worker's answer to storing the changes now; null if it failed outright. */
    flush: FlushResult | null;
}): LeaveDecision {
    if (!storedInBrowser || flush?.memoryOnly)
        return changedInPage ? { ask: true, reason: "memory" } : { ask: false };
    if (flush?.safe) return { ask: false };
    return {
        ask: true,
        reason: "unsaved",
        error: flush?.error ?? null,
    };
}

/** An edit takes up to a few seconds to save on a slow device */
const EDIT_SETTLES_WITHIN_MS = 5_000;
const TRY_AGAIN_AFTER_MS = 100;

/** Stores the show's latest changes, first letting an edit that's still being saved finish */
export async function flushOnceSettled(
    flush: () => Promise<FlushResult>,
): Promise<FlushResult> {
    const giveUpAt = Date.now() + EDIT_SETTLES_WITHIN_MS;
    for (;;) {
        const result = await flush();
        const saving = result.error === WORKER_ERRORS.midChange.messageKey;
        if (!saving || Date.now() >= giveUpAt) return result;
        await new Promise((resolve) => setTimeout(resolve, TRY_AGAIN_AFTER_MS));
    }
}

/** Whether the person already agreed to lose exactly these changes */
export const alreadyAgreed = (
    agreed: UnsavedChanges | undefined,
    flush: FlushResult | null,
) => agreed !== undefined && agreed.count === (flush?.changes ?? null);

export function leaveQuestion(decision: LeaveDecision): string | null {
    if (!decision.ask) return null;
    if (decision.reason === "memory") return tolgee.t("web.leave.memory");
    return decision.error === null
        ? tolgee.t("web.leave.noAnswer")
        : tolgee.t("web.leave.unsaved", {
              error: workerErrorText(decision.error),
          });
}
