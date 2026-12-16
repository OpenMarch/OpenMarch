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
import { useSelectedMarchersStore } from "@/stores/SelectedMarchersStore";

const setsAreEqual = (set1: Set<number>, set2: Set<number>) => {
    return (
        set1.size === set2.size &&
        Array.from(set1).every((value) => set2.has(value))
    );
};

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

    // Update the selected marcher if the marchers list changes. This refreshes the information of the selected marcher
    useEffect(() => {
        if (selectedMarchers && marchers) {
            const newSelectedMarchers = selectedMarchers.filter((marcher) =>
                marchers.some((m) => m.id === marcher.id),
            );

            setSelectedMarchers(newSelectedMarchers);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [marchers]);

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
        const currentSelectedMarcherIds = new Set(
            selectedMarchers.map((marcher) => marcher.id),
        );
        const newSelectedMarchers = selectedMarchers.filter(
            (marcher) => !hiddenMarcherIds.has(marcher.id),
        );
        const newSelectedMarcherIds = new Set(
            newSelectedMarchers.map((marcher) => marcher.id),
        );
        if (!setsAreEqual(currentSelectedMarcherIds, newSelectedMarcherIds)) {
            setSelectedMarchers(Array.from(newSelectedMarchers));
        }
    }, [appearanceSteps, changeIndex, selectedMarchers, setSelectedMarchers]);

    return children;
}

/** The selection and its setter, from `SelectedMarchersStore`. */
export function useSelectedMarchers() {
    return useSelectedMarchersStore();
}
