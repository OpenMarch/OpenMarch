import { useEffect } from "react";
import { useSelectedMarchers } from "@/context/SelectedMarchersContext";
import {
    getSelectedMarchers,
    setSelectedMarchers,
} from "@/stores/SelectedMarchersStore";
import {
    isMarcherDimmed,
    type TimelineSelectionState,
    useTimelineSelectionStore,
} from "@/stores/TimelineSelectionStore";

/** The window while isolated, else `null`, so moving the window outside isolation isn't a change */
const selectionWhileIsolated = (s: TimelineSelectionState) =>
    s.isolation === null ? null : s.selection;

/**
 * Takes the marchers isolation dims out of the marcher selection (UI-9: selecting a stored
 * timeline deselects any selected marcher that isn't in it, so a selection never mixes dimmed and
 * undimmed marchers). Nothing is dimmed outside isolation.
 */
export function deselectDimmedMarchers(): void {
    const state = useTimelineSelectionStore.getState();
    if (state.isolation === null) return;
    const selected = getSelectedMarchers();
    const kept = selected.filter((m) => !isMarcherDimmed(state, m.id));
    if (kept.length !== selected.length) setSelectedMarchers(kept);
}

/**
 * Keeps dimmed marchers out of the marcher selection (`deselectDimmedMarchers`) whenever either
 * changes. Covers every way of selecting, such as the sidebar and select all, not only the canvas.
 */
export function useDeselectDimmedMarchers(enabled: boolean): void {
    const selectedMarchers = useSelectedMarchers()?.selectedMarchers;
    const selection = useTimelineSelectionStore(selectionWhileIsolated);
    const storedTimelines = useTimelineSelectionStore((s) => s.storedTimelines);
    const isolation = useTimelineSelectionStore((s) => s.isolation);
    useEffect(() => {
        if (enabled) deselectDimmedMarchers();
    }, [enabled, selection, storedTimelines, isolation, selectedMarchers]);
}
