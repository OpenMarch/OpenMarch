/**
 * What Director Mode's camera list and the cameras on the field share (fork #1519): the venue's
 * cameras, which is on air, which is looked through, and what a click does.
 *
 * - Paused, a click looks through the camera in the 3D View (or stops looking, clicked again).
 *   Nothing is written. **Cut here** adds the cut at the playhead.
 * - Playing, a click cuts to the camera on the count playing now, like a live TV switcher.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslate } from "@tolgee/react";
import { useIsPlaying } from "@/context/IsPlayingContext";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import { useDatabaseReady } from "@/hooks/useDatabaseReady";
import {
    cameraCutsQueryOptions,
    editCameraCutsMutationOptions,
} from "@/hooks/queries/useCameraCuts";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { playheadCueBeat } from "@/cues/useCueCommands";
import type Beat from "@/global/classes/Beat";
import type { CountGrid } from "@/timeline/countGrid";
import { beatsThrough } from "@/timeline/endlessTimeline";
import { getLivePlaybackPosition } from "@/components/timeline/audio/AudioPlayer";
import {
    cameraOnAir,
    cutsPerCamera,
    type TimedCut,
    liveCutBeat,
    timedCuts,
} from "./cameraLaneModel";
import { useVenueCameraNames, type LaneCamera } from "./useVenueCameraNames";
import { useDirectorModeStore } from "./directorModeStore";

export interface DirectorCameras {
    /** The venue's cameras, or null while they load */
    readonly cameras: readonly LaneCamera[] | null;
    /** The camera the lane has on air now (at the playhead, or playing) */
    readonly onAir: string | null;
    /** The camera looked through while paused */
    readonly look: string | null;
    readonly isPlaying: boolean;
    /** How many cuts show each camera */
    readonly cutCounts: ReadonlyMap<string, number>;
    /** Why Cut here can't add a cut now, for any camera, or null */
    readonly cutHereReason: string | null;
    /** Why Cut here can't add a cut to this camera now (it may be on air already), or null */
    readonly cutReason: (cameraId: string) => string | null;
    /** A click on a camera: look through it (paused) or cut to it (playing) */
    readonly pick: (cameraId: string) => void;
    /** Adds a cut to the camera at the playhead (paused) or the count playing */
    readonly cutTo: (cameraId: string) => void;
    /** The lane's cuts in show time */
    readonly timed: readonly TimedCut[];
}

/**
 * Where a click while playing cuts: the nearest count, unless that is the next count and a cut
 * is already there; then the count playing, so a live cut never changes the next cut's camera.
 * Nor on the count where playing stops (`stopBeat`), which never plays: the count playing again.
 * Playing goes on past the stored counts, so this counts on with it (`beatsThrough`): there it is
 * an endless beat, which the cut's write stores.
 */
function liveCut(
    stored: readonly Beat[],
    grid: CountGrid,
    cuts: readonly { beatId: number }[],
    stopBeat: number | null,
): Beat | null {
    const seconds = getLivePlaybackPosition();
    // The count playing and the one after it
    const beats = beatsThrough(
        grid,
        stored,
        Math.floor(grid.beatAtTime(seconds)) + 2,
    );
    const nearest = liveCutBeat(beats, seconds);
    if (
        !nearest ||
        (nearest.index !== stopBeat &&
            !cuts.some((cut) => cut.beatId === nearest.id))
    )
        return nearest;
    if (nearest.timestamp <= seconds) return nearest;
    const playing = [...beats].reverse().find((b) => b.timestamp <= seconds);
    return playing && beats.indexOf(playing) > 0 ? playing : nearest;
}

/** The camera the lane has on air now: at the playhead, or while playing, the frame's. */
function useOnAir(
    timed: readonly TimedCut[],
    isPlaying: boolean,
    beats: readonly { timestamp: number }[] | undefined,
    playheadBeat: number,
): string | null {
    const timedRef = useRef(timed);
    timedRef.current = timed;
    // While the show plays, the camera on air follows it; a frame's check sets state only on a change
    const [liveOnAir, setLiveOnAir] = useState<string | null>(null);
    useEffect(() => {
        if (!isPlaying) return;
        let frame = 0;
        const tick = () => {
            setLiveOnAir(
                cameraOnAir(timedRef.current, getLivePlaybackPosition() * 1000),
            );
            frame = requestAnimationFrame(tick);
        };
        tick();
        return () => cancelAnimationFrame(frame);
    }, [isPlaying]);
    const restingMs = beats?.length
        ? (beats[
              Math.min(beats.length - 1, Math.max(0, Math.round(playheadBeat)))
          ]?.timestamp ?? 0) * 1000
        : 0;
    return isPlaying ? liveOnAir : cameraOnAir(timed, restingMs);
}

export function useDirectorCameras(): DirectorCameras {
    const { t } = useTranslate();
    const queryClient = useQueryClient();
    const { mutate: edit } = useMutation(
        editCameraCutsMutationOptions(queryClient),
    );
    const venue = useVenueCameraNames(true);
    const ready = useDatabaseReady();
    const { data: cuts } = useQuery({
        ...cameraCutsQueryOptions(),
        enabled: ready,
    });
    const timing = useTimingObjects();
    const beats = timing?.beats;
    const isPlaying = useIsPlaying()?.isPlaying ?? false;
    const playheadBeat = useTimelineSelectionStore((s) => s.playheadBeat);
    const look = useDirectorModeStore((s) => s.look);

    const timed = useMemo(
        () => timedCuts(cuts ?? [], beats ?? []),
        [cuts, beats],
    );
    const onAir = useOnAir(timed, isPlaying, beats, playheadBeat);
    const cutCounts = useMemo(() => cutsPerCamera(cuts ?? []), [cuts]);
    const atPlayhead = beats ? playheadCueBeat(beats, playheadBeat) : null;
    const cutHereReason =
        !isPlaying && !atPlayhead ? t("cameraLane.reason.noCount") : null;
    const cutReason = (cameraId: string) => {
        if (cutHereReason) return cutHereReason;
        if (isPlaying || !atPlayhead) return null;
        const there = cuts?.find((cut) => cut.beatId === atPlayhead.id);
        if (!(there ? there.cameraId === cameraId : onAir === cameraId))
            return null;
        const name =
            venue.cameras?.find((camera) => camera.id === cameraId)?.name ??
            t("cameraLane.missingCamera");
        return t("cameraLane.reason.onAirHere", { camera: name });
    };

    const cutTo = (cameraId: string) => {
        if (!beats) return;
        const timeline = useTimelineSelectionStore.getState();
        const at = isPlaying
            ? liveCut(beats, timing.countGrid, cuts ?? [], timeline.showEndBeat)
            : playheadCueBeat(beats, timeline.playheadBeat);
        if (!at) return;
        const there = cuts?.find((cut) => cut.beatId === at.id);
        // Already showing it: nothing to cut
        if (there ? there.cameraId === cameraId : onAir === cameraId) return;
        edit(
            { kind: "add", beatId: at.id, cameraId },
            {
                // The cut puts the camera on air: the look-through ends once it's written
                onSuccess: () => {
                    if (useDirectorModeStore.getState().look === cameraId)
                        useDirectorModeStore.getState().setLook(null);
                },
            },
        );
    };

    const pick = (cameraId: string) => {
        if (isPlaying) {
            cutTo(cameraId);
            return;
        }
        const store = useDirectorModeStore.getState();
        store.setLook(store.look === cameraId ? null : cameraId);
    };

    return {
        timed,
        cameras: venue.cameras,
        onAir,
        look: isPlaying ? null : look,
        isPlaying,
        cutCounts,
        cutHereReason,
        cutReason,
        pick,
        cutTo,
    };
}

/**
 * Ends a look-through when the playhead moves or the show plays: the 3D View goes back to the
 * lane's camera there.
 */
export function useLookEndsOnMove() {
    const isPlaying = useIsPlaying()?.isPlaying ?? false;
    const playheadBeat = useTimelineSelectionStore((s) => s.playheadBeat);
    useEffect(() => {
        useDirectorModeStore.getState().setLook(null);
    }, [isPlaying, playheadBeat]);
}
