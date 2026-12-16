/**
 * The loop a transition preview plays on (fork #1524): pointing at a choice in a cut's Transition
 * menu plays that transition into the cut, again and again, in the 3D View and on Preview's field.
 * Both windows time it from when the preview started, so they keep step.
 */
import type { CutTransition } from "@/db-functions/cameraCuts";

/** How long each loop holds on the outgoing camera, and then on the incoming one (ms). */
export const PREVIEW_HOLD_MS = 700;
/** The shortest a previewed transition plays (ms): a cut switches halfway through it. */
const PREVIEW_MIN_MS = 600;

/** A transition previewed into a cut. */
export interface TransitionPreview {
    readonly cutId: number;
    readonly transition: CutTransition;
    /** How long the transition takes in the show, in ms (0 for a cut) */
    readonly durationMs: number;
}

/** How far through the transition the preview is (0 to 1), `elapsedMs` after it started. */
export function previewT(elapsedMs: number, durationMs: number): number {
    const span = Math.max(durationMs, PREVIEW_MIN_MS);
    const into = elapsedMs % (PREVIEW_HOLD_MS * 2 + span);
    return Math.min(1, Math.max(0, (into - PREVIEW_HOLD_MS) / span));
}
