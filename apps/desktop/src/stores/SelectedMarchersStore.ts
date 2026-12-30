import { create } from "zustand";
import type Marcher from "@/global/classes/Marcher";

/**
 * The marchers (and props) selected in the open show. A store rather than React state, so code
 * outside React (commands, agents) can read and set the selection (fork #376).
 *
 * A write takes effect at once: reading it back returns exactly what was written.
 * `SelectedMarchersProvider` then prunes it after React renders: hidden marchers leave on the next
 * render, deleted or unknown ones only when the marcher list next changes. A write can still be
 * lost to an effect that filters the selection its render saw and writes it back
 * (`useTimelineDimming`), if it lands between that render and the effect.
 */
interface SelectedMarchersState {
    readonly selectedMarchers: Marcher[];
    readonly setSelectedMarchers: (marchers: Marcher[]) => void;
}

export const useSelectedMarchersStore = create<SelectedMarchersState>(
    (set) => ({
        selectedMarchers: [],
        // The same array again changes nothing and re-renders no one, as React state did
        setSelectedMarchers: (selectedMarchers) =>
            set((state) =>
                state.selectedMarchers === selectedMarchers
                    ? state
                    : { selectedMarchers },
            ),
    }),
);

/** The current selection, outside React. */
export const getSelectedMarchers = (): Marcher[] =>
    useSelectedMarchersStore.getState().selectedMarchers;

/** Replaces the selection, outside React. */
export const setSelectedMarchers = (marchers: Marcher[]): void =>
    useSelectedMarchersStore.getState().setSelectedMarchers(marchers);
