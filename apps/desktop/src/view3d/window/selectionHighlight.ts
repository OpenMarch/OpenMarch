/**
 * Whether the 3D View points out the selected marchers while the show is
 * paused, with a diamond over their head and an outline round their body.
 * On by default. Off, they keep only the ring at their feet and the view
 * skips drawing the rest.
 *
 * A viewing choice for this computer, like the paused pose
 * (`pausedPose.ts`), so it lives in local storage.
 */

export const HIGHLIGHT_SELECTED_STORAGE_KEY = "view3d.highlightSelected";

/** The saved choice, or on when there is none or storage is unavailable. */
export function loadHighlightSelected(storage?: Storage): boolean {
    try {
        return (
            (storage ?? window.localStorage).getItem(
                HIGHLIGHT_SELECTED_STORAGE_KEY,
            ) !== "0"
        );
    } catch {
        return true;
    }
}

export function saveHighlightSelected(on: boolean, storage?: Storage) {
    try {
        (storage ?? window.localStorage).setItem(
            HIGHLIGHT_SELECTED_STORAGE_KEY,
            on ? "1" : "0",
        );
    } catch {
        // Private or blocked storage: the choice lasts for this session only.
    }
}
