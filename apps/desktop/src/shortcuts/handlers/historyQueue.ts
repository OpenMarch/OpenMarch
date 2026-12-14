import {
    type HistoryIssue,
    issueHistoryAction,
} from "@/stores/HistoryFocusStore";

export type HistoryDirection = "undo" | "redo";

/**
 * Undoes or redoes once; resolves whether anything was undone or redone. `issued` is what the user
 * had when the press was queued, so a page or marchers they choose while it waits win over where
 * it goes (fork #1547).
 */
export type HistoryPerformer = (
    direction: HistoryDirection,
    issued?: HistoryIssue,
) => Promise<boolean>;

let performer: HistoryPerformer | null = null;
let tail: Promise<unknown> = Promise.resolve();
/** Steps queued and not yet finished */
let pending = 0;

/** Installs what queued undo/redo presses run; returns the uninstall. */
export function setHistoryPerformer(next: HistoryPerformer): () => void {
    performer = next;
    return () => {
        if (performer === next) performer = null;
    };
}

/**
 * Undo or redo, after any earlier presses have finished. Fast presses queue
 * up instead of being dropped (each runs when the previous one is done, so
 * each sees the stack the previous one left), and each resolves whether it
 * actually undid or redid something.
 */
export function queueHistoryAction(
    direction: HistoryDirection,
): Promise<boolean> {
    const issued = issueHistoryAction();
    return queueHistoryStep((perform) => perform(direction, issued), false);
}

/**
 * Runs `step` in the same queue as undo/redo presses, so nothing undoes or
 * redoes between what it checks and what it does. `perform` undoes or redoes
 * once, directly (queueing from inside a step would wait for itself).
 * Resolves `fallback` if the step throws.
 */
export function queueHistoryStep<T>(
    step: (perform: HistoryPerformer) => Promise<T>,
    fallback: T,
): Promise<T> {
    pending++;
    const run = tail
        .then(() =>
            step(async (direction, issued) =>
                performer ? await performer(direction, issued) : false,
            ),
        )
        .finally(() => {
            pending--;
        });
    tail = run.catch(() => undefined);
    return run.catch(() => fallback);
}

/** Whether a step queued earlier hasn't finished, so one queued now waits for it */
export const historyStepsPending = (): boolean => pending > 0;
