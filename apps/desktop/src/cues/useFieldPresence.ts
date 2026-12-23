import { useEffect, useMemo } from "react";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import type { FieldMarchers } from "@/field/three/fieldMarchers";
import type { FieldDimming } from "@/field/three/fieldDimming";
import { useShowCues, type EditorCues } from "./useShowCues";
import { useCueTabOpen } from "@/stores/ToolbarTabStore";
import { offFieldAt, type OffFieldAt } from "./offField";

/**
 * Who's on the 2D field at each beat drawn, from the show's Visible cues (fork #1245): a marcher
 * or prop that's off isn't drawn or hit, as in the 3D View, unless Show on field › Hidden is on or
 * it's selected; then it's drawn faint and can be pressed. `show` is the field's one compile
 * (`useShowCues`). A show with no Visible cue puts nobody off, at no cost per frame.
 */
export function useFieldPresence(
    marchers: FieldMarchers,
    dimming: FieldDimming,
    show: EditorCues | null,
): void {
    const beats = useTimingObjects()?.beats;
    const setting = useUiSettingsStore(
        (s) => s.uiSettings.showHiddenOnField === true,
    );
    // The Visible tab open shows who's hidden, so they can be picked and brought back
    const showHidden = useCueTabOpen("visible") || setting;
    useEffect(() => {
        const offAt = show && beats ? offFieldAt(show, beats) : null;
        marchers.setPresence(offAt && { showHidden, offAt });
    }, [marchers, show, beats, showHidden]);
    // Draw the off-but-shown ones faint, in every layer that reads the dimming
    useEffect(() => {
        const push = () => dimming.setFaint(marchers.faintIds);
        push();
        return marchers.subscribe(push);
    }, [marchers, dimming]);
    useEffect(() => () => marchers.setPresence(null), [marchers]);
}

/** Show on field › Hidden on or off (its switch and the palette's action). */
export function toggleHiddenOnField(): void {
    const { uiSettings, setUiSettings } = useUiSettingsStore.getState();
    setUiSettings({
        ...uiSettings,
        showHiddenOnField: uiSettings.showHiddenOnField !== true,
    });
}

/**
 * Who's off the field at a resolver beat in the open show (`offFieldAt`), for the exports: null
 * when the show has no Visible cue, undefined while its cues load (an export waits for them).
 */
export function useOffFieldAt(): OffFieldAt | null | undefined {
    const show = useShowCues();
    const beats = useTimingObjects()?.beats;
    return useMemo(
        () => (show && beats ? offFieldAt(show, beats) : undefined),
        [show, beats],
    );
}
