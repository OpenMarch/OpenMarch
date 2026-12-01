import { useMemo } from "react";
import { facingAt } from "@openmarch/core";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import { isPerformer } from "@/global/classes/Marcher";
import { cueClockAtBeat, writeFacingDirections } from "./fieldFacing";
import type { EditorCues } from "./useShowCues";

/**
 * Which way each performer faces at a beat, for the 2D field's facing carets (fork #1316) and its
 * performer figures (fork #1371).
 */
export interface FieldFacing {
    /**
     * Each of `ids`' facing direction at spec beat `beat` (fractional while playing), x, y per id
     * in field units, 0, 0 for one with no caret. Worked out once per `ids` and beat: the carets,
     * figures and labels layers share it each frame. Read it before the next call; don't keep it.
     */
    directions(ids: readonly number[], beat: number): Float32Array;
    /**
     * Which way `id` faces at `beat`, in unwrapped degrees, or null for a prop or equipment, which
     * never face. A hidden performer's caret isn't drawn either; the field test API reads null.
     */
    degreesAt(id: number, beat: number): number | null;
}

/**
 * Which way performers face on the 2D field while `on`, or null while nothing draws it. The
 * field's facing carets (the display bar's Show facing) and its performer figures, which turn
 * with it (fork #1371), share this one source, so they never disagree. Every performer gets one:
 * before their first Facing cue a performer faces their section's default (the front; side 2 for
 * bass drums). Props and equipment don't face. `show` is the field's one compile
 * (`useShowCues`), which the equipment icons read too.
 */
export function useFieldFacing(
    show: EditorCues | null,
    on: boolean,
): FieldFacing | null {
    const beats = useTimingObjects()?.beats;
    return useMemo(() => {
        if (!show || !beats || !on) return null;
        const performers = new Set(
            show.marchers.filter(isPerformer).map((m) => m.id),
        );
        const include = (id: number) => performers.has(id);
        const clockAt = (beat: number) =>
            cueClockAtBeat(beats, show.countOfBeat, beat);
        let last = {
            ids: null as readonly number[] | null,
            beat: NaN,
            out: new Float32Array(0),
        };
        return {
            directions(ids, beat) {
                if (ids === last.ids && beat === last.beat) return last.out;
                const out =
                    last.out.length === ids.length * 2
                        ? last.out
                        : new Float32Array(ids.length * 2);
                writeFacingDirections({
                    compiled: show.compiled,
                    ids,
                    clock: clockAt(beat),
                    include,
                    out,
                });
                last = { ids, beat, out };
                return out;
            },
            degreesAt(id, beat) {
                if (!include(id)) return null;
                return facingAt(show.compiled, id, clockAt(beat));
            },
        };
    }, [show, beats, on]);
}

/** Show facing on or off (the display bar's button and the palette's action). */
export function toggleFacingArrows(): void {
    const { uiSettings, setUiSettings } = useUiSettingsStore.getState();
    setUiSettings({ ...uiSettings, facingArrows: !uiSettings.facingArrows });
}
