import { useCallback, useEffect, useState } from "react";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";

/** How long the zoom rests before it's saved: it changes every frame of a pinch */
const SAVE_AFTER_MS = 400;

/** The zoom that isn't saved yet */
let unsaved: number | null = null;

const save = () => {
    if (unsaved === null) return;
    useUiSettingsStore.getState().setTimelinePixelsPerBeat(unsaved);
    unsaved = null;
};

/**
 * The timeline's zoom, and whether it's fitted to the show (UI-12), as saved for the next timeline
 * and the next show.
 */
export function useSavedTimelineZoom() {
    const [pixelsPerBeat, setPixelsPerBeat] = useState(
        () =>
            // The timeline this one takes the place of (Preview, Compact) may not have saved its own
            unsaved ??
            useUiSettingsStore.getState().uiSettings.timelinePixelsPerBeat,
    );
    const zoomFitted = useUiSettingsStore(
        (s) => s.uiSettings.timelineZoomFitted,
    );
    useEffect(() => {
        unsaved = pixelsPerBeat;
        const timeout = setTimeout(save, SAVE_AFTER_MS);
        return () => clearTimeout(timeout);
    }, [pixelsPerBeat]);
    useEffect(() => {
        // Left before the zoom has rested
        window.addEventListener("pagehide", save);
        return () => {
            window.removeEventListener("pagehide", save);
            save();
        };
    }, []);
    const onZoomFittedChange = useCallback(
        (fitted: boolean) => {
            const store = useUiSettingsStore.getState();
            // The zoom with it, at once: "not fitted" beside the zoom of another show would open
            // the timeline at that one, should the person leave it before this zoom has rested
            store.setTimelinePixelsPerBeat(pixelsPerBeat);
            store.setTimelineZoomFitted(fitted);
        },
        [pixelsPerBeat],
    );
    return {
        pixelsPerBeat,
        onPixelsPerBeatChange: setPixelsPerBeat,
        zoomFitted,
        onZoomFittedChange,
    };
}
