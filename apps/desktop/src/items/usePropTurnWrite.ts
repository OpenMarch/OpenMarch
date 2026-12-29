import { useCallback, useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
    allCuesQueryOptions,
    editCuesMutationOptions,
} from "@/hooks/queries/useCues";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import {
    displayedBeat,
    useTimelineSelectionStore,
} from "@/stores/TimelineSelectionStore";
import { cueClockAtBeat } from "@/cues/fieldFacing";
import { equipmentSetIsEmpty } from "@/cues/equipment";
import { useTravelHeadings } from "@/cues/useTravelHeadings";
import {
    countsOfBeats,
    facingOfRotation,
    handTurnDegrees,
    planPropTurn,
    turnTransition,
    type PropTurnBeat,
} from "./propTurns";

/**
 * Where a prop turned at the playhead lands and how long its turn takes (ADR 0015, 2026-12-05
 * amendment): the Facing cue goes on the playhead's beat, and its turn takes the start flag →
 * playhead window, so the prop turns while it moves. Null where the playhead has no count to put
 * a cue on (past the stored beats).
 *
 * @param beats the show's spec beats in order, beat 0 included
 * @param playhead the beat the field shows
 * @param startFlag the window's first beat, or null with no window (home)
 */
export function propTurnTarget(
    beats: readonly PropTurnBeat[],
    playhead: number,
    startFlag: number | null,
): { beatId: number; transition: number | null } | null {
    const index = Math.max(1, Math.floor(playhead + 1e-9));
    const beat = beats[index];
    if (!beat || !(beat.duration > 0)) return null;
    const counts = countsOfBeats(beats);
    const playheadCount = counts.get(beat.id);
    if (playheadCount === undefined) return null;
    const startCount =
        startFlag === null ? null : cueClockAtBeat(beats, counts, startFlag);
    return {
        beatId: beat.id,
        transition: turnTransition(startCount, playheadCount),
    };
}

/**
 * Turns a prop (by its marcher id) to an Outline rotation at the playhead: a Facing Angle cue
 * (`planPropTurn`) whose turn takes the start flag → playhead window (`propTurnTarget`). One undo
 * step. Resolves false when there's nowhere to put it.
 */
export function usePropTurnWrite(): (
    marcherId: number,
    rotation: number,
) => Promise<boolean> {
    const queryClient = useQueryClient();
    const { data: cues } = useQuery(allCuesQueryOptions());
    const beats = useTimingObjects()?.beats;
    const { mutateAsync } = useMutation(editCuesMutationOptions(queryClient));
    const travelHeadings = useTravelHeadings(beats, cues);
    const latest = useRef({ cues, beats, travelHeadings, mutateAsync });
    useEffect(() => {
        latest.current = { cues, beats, travelHeadings, mutateAsync };
    });
    return useCallback(async (marcherId, rotation) => {
        const { cues, beats, travelHeadings, mutateAsync } = latest.current;
        if (!beats) return false;
        const state = useTimelineSelectionStore.getState();
        const playhead = displayedBeat(state);
        const target = propTurnTarget(
            beats,
            playhead,
            state.selection.kind === "range" ? state.selection.start : null,
        );
        if (!target) return false;
        const plan = planPropTurn({
            cues: cues ?? [],
            marcherId,
            beatId: target.beatId,
            degrees: handTurnDegrees({
                beats,
                cues: cues ?? [],
                travelHeadings,
                marcherId,
                playhead,
                ...target,
                degrees: facingOfRotation(rotation),
            }),
            transition: target.transition,
            label: null,
        });
        if (equipmentSetIsEmpty(plan)) return true;
        try {
            await mutateAsync(plan);
            return true;
        } catch {
            // The mutation has shown why
            return false;
        }
    }, []);
}
