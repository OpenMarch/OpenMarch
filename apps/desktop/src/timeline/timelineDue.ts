import { create } from "zustand";

/** A length that comes this soon after the field is worth waiting for: no change of scale to see */
const AFTER_FIELD_MS = 250;
/** Should the field never be drawn: how long after the counts the timeline is due without it */
export const LONGEST_LENGTH_WAIT_MS = 3000;

/**
 * What the open show's timeline waits for. Opening another show reloads the window, so both only
 * ever turn true, and no later timeline (Preview, Tempo) waits again.
 */
export const useTimelineDueStore = create<{
    /** The field is drawn: the timeline is next. Drawing it first would only hold the field up */
    readonly fieldDrawn: boolean;
    /** The timeline has to be drawn now, its music's length known or not */
    readonly due: boolean;
}>(() => ({ fieldDrawn: false, due: false }));

export const setTimelineDue = (): void =>
    useTimelineDueStore.setState({ fieldDrawn: true, due: true });

/** The field draws a frame with the show on it */
export function noteFieldDrawn(): void {
    if (useTimelineDueStore.getState().fieldDrawn) return;
    // Not while it draws: this renders the timeline
    setTimeout(() => useTimelineDueStore.setState({ fieldDrawn: true }));
    setTimeout(setTimelineDue, AFTER_FIELD_MS);
}
