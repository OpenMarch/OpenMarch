import { ReactNode, useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { allMarcherRowsQueryOptions } from "@/hooks/queries/useMarchers";
import { useMarcherAppearanceSteps } from "@/hooks/useMarcherAppearanceSteps";
import {
    appearanceChangeBeats,
    changeIndexAtBeat,
    hiddenMarcherIdsAtBeat,
} from "@/services/appearance/appearanceSteps";
import {
    displayedBeat,
    useTimelineSelectionStore,
} from "@/stores/TimelineSelectionStore";
import {
    getSelectedMarchers,
    useSelectedMarchersStore,
} from "@/stores/SelectedMarchersStore";

/**
 * Keeps the selection store (`SelectedMarchersStore`) in step with the open show: refreshes the
 * selected rows when the marchers change, drops deleted and hidden marchers, and clears the
 * selection when the show closes (this unmounts).
 */
export function SelectedMarchersProvider({
    children,
}: {
    children: ReactNode;
}) {
    // Items too: a prop selected on the field stays selected
    const { data: marchers } = useQuery(allMarcherRowsQueryOptions());
    const { selectedMarchers, setSelectedMarchers } = useSelectedMarchers();
    // A show that closes (this unmounts) takes its selection with it
    useEffect(() => () => setSelectedMarchers([]), [setSelectedMarchers]);
    // Hidden marchers can't be selected: the appearance steps sampled at the beat the paused
    // field shows, as the field draws them (UI-9)
    const appearanceSteps = useMarcherAppearanceSteps(true);
    const changeBeats = useMemo(
        () => (appearanceSteps ? appearanceChangeBeats(appearanceSteps) : []),
        [appearanceSteps],
    );
    // Re-render only when the displayed beat crosses an appearance change, not on every beat
    const changeIndex = useTimelineSelectionStore((s) =>
        changeIndexAtBeat(changeBeats, displayedBeat(s)),
    );

    // When the marcher list changes, swap each selected marcher for its new row, keeping the
    // selection's order. A deleted marcher has none, so it leaves the selection.
    useEffect(() => {
        if (!marchers) return;
        const byId = new Map(marchers.map((m) => [m.id, m]));
        setSelectedMarchers(
            getSelectedMarchers().flatMap(({ id }) => byId.get(id) ?? []),
        );
    }, [marchers, setSelectedMarchers]);

    // Ensure that hidden marchers cannot be selected
    useEffect(() => {
        if (!appearanceSteps) return;
        // At the beat the field shows now, not the one this render saw: an undo's page jump
        // selects the page and its marchers in one update, and the timeline page bridge (a child,
        // so its effects run before this one) moves the playhead to that page in this same commit.
        // The render's beat is still the page left, which would drop marchers hidden only there
        // (fork #1552). `changeIndex` re-runs this when the beat crosses an appearance change.
        const hiddenMarcherIds = hiddenMarcherIdsAtBeat(
            appearanceSteps,
            displayedBeat(useTimelineSelectionStore.getState()),
        );
        // Filter the store's selection, not this render's: the effect above may have just
        // refreshed it, and writing the render's rows back would undo that. `selectedMarchers`
        // is a dependency so this runs again when the selection changes
        const current = getSelectedMarchers();
        const shown = current.filter(
            (marcher) => !hiddenMarcherIds.has(marcher.id),
        );
        if (shown.length !== current.length) setSelectedMarchers(shown);
    }, [appearanceSteps, changeIndex, selectedMarchers, setSelectedMarchers]);

    return children;
}

/** The selection and its setter, from `SelectedMarchersStore`. */
export function useSelectedMarchers() {
    return useSelectedMarchersStore();
}
