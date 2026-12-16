/**
 * Director Mode in the 3D View (fork #1519). Preview's Director Mode button turns it on (the editor
 * sends it, `view3d:director`); while it is on, the 3D View cuts between its own cameras as the
 * timeline's Cameras lane says, locked to show time. The camera at show time t is the camera of
 * the last cut at or before t (`cutAt`), so playing and scrubbing agree. `CameraRig.tsx` reads
 * {@link laneCutAt} every drawn frame and puts the view on that camera at once, following a
 * performer as the camera does when chosen. A cut whose camera the venue no longer has plays
 * {@link wideShotPose}.
 *
 * - **Looking through**: a camera clicked in Preview while paused (`look`) shows that camera until
 *   the playhead moves or the show plays. Nothing is written.
 * - **Free view**: the viewer still wins. Choosing a camera, saving the view, or any drag, scroll
 *   or pick lets go of the cameras (`free`), and the view stays where it was. The 3D View then
 *   offers Back to cameras ({@link backToCameras}, also the D key) and Update to this view. The
 *   lane's own camera changes don't count ({@link whileLaneCuts}).
 */
import { create } from "zustand";
import {
    cameraAt,
    cutAt,
    UNRESOLVED_CAMERA_SHOT,
    type CameraPose,
    type CinemaContext,
    type CinemaShot,
} from "@openmarch/core";
import { cameraLaneAvailable } from "@/cameraLane/available";
import {
    transitionAt,
    type TimedCut,
    type TransitionNow,
} from "@/cameraLane/cameraLaneModel";
import { useCameraStore } from "../camera/cameraStore";
import { useView3dSyncStore } from "@/view3d/sync/view3dSyncStore";
import { cutTransitionOf, type CutTransition } from "@/db-functions/cameraCuts";
import { previewT, type TransitionPreview } from "@/cameraLane/previewLoop";

export interface DirectorState {
    /** Whether the cameras have the view: Director Mode is on, not free, with a camera to show. */
    directing: boolean;
    /** Director Mode, as Preview sets it. */
    mode: boolean;
    /** Director Mode is on and the viewer took the view (Free view). */
    free: boolean;
    /** The camera Preview looks through while paused, or null. */
    look: string | null;
    /** The lane's cuts in show time, in order. */
    cuts: readonly TimedCut[];
    /** The transition pointed at in Preview's cut menu, and when its loop started (ms) */
    preview: (TransitionPreview & { startedAt: number }) | null;
    /**
     * Off: the viewer took the view (Free view while Director Mode is on). On: back to the
     * cameras. Turning it on leaves no camera selected and ends pick-a-seat.
     */
    setDirecting(on: boolean): void;
    setCuts(cuts: readonly TimedCut[]): void;
    /** Preview's Director Mode, and the camera it looks through. */
    setMode(on: boolean, look?: string | null): void;
}

/** Whether the cameras have the view, for this state. */
const following = (s: {
    mode: boolean;
    free: boolean;
    look: string | null;
    cuts: readonly TimedCut[];
}) => s.mode && !s.free && (s.look !== null || s.cuts.length > 0);

/** Leaves the view's own camera choices, as the cameras take it. */
function handOverView() {
    const camera = useCameraStore.getState();
    if (camera.activeCameraId !== null) camera._setActive(null);
    if (camera.pickMode) camera.setPickMode(false);
}

export const useDirectorStore = create<DirectorState>()((set, get) => ({
    directing: false,
    mode: false,
    free: false,
    look: null,
    cuts: [],
    preview: null,
    setDirecting: (on) => {
        const state = get();
        if (!on) {
            // The viewer took the view from the cameras: Free view keeps what it looked through,
            // which Back to cameras returns to and the editor still shows
            if (state.mode && state.directing)
                set({ free: true, directing: false });
            else if (state.directing) set({ directing: false });
            return;
        }
        if (!state.mode) return;
        const next = { ...state, free: false };
        if (!following(next)) return;
        if (!state.directing) handOverView();
        set({ free: false, directing: true });
    },
    setCuts: (cuts) => {
        const state = get();
        const directing = following({ ...state, cuts });
        if (directing && !state.directing) handOverView();
        set({ cuts, directing });
    },
    setMode: (on, look = null) => {
        const state = get();
        const lookChanged = look !== state.look;
        if (on === state.mode && !lookChanged) return;
        // Turning the mode on, or a new camera to look through, takes the view back from Free view
        const next = { mode: on, look: on ? look : null, free: false };
        const directing = following({ ...state, ...next });
        if (directing && !state.directing) handOverView();
        // Leaving Director Mode keeps the view on the camera the cameras showed, named as chosen
        const shown =
            !on && state.directing
                ? (state.look ??
                  laneCameraAt(useView3dSyncStore.getState().showMs()))
                : null;
        set({ ...next, directing });
        if (shown !== null) useCameraStore.getState()._setActive(shown);
    },
}));

let laneCutting = 0;

/**
 * Runs `cut`, the lane putting the view on a camera: the camera store and the follow see it as the
 * viewer's choice would be, but it doesn't take the view from the cameras, and a follow starts at
 * once.
 */
export function whileLaneCuts(cut: () => void): void {
    laneCutting++;
    try {
        cut();
    } finally {
        laneCutting--;
    }
}

/** True while the lane is putting the view on a camera ({@link whileLaneCuts}). */
export const isLaneCutting = (): boolean => laneCutting > 0;

// Choosing a camera (the menu, keys 1–9) or saving the view as one takes the
// view from the cameras.
useCameraStore.subscribe((state, prev) => {
    if (!useDirectorStore.getState().directing || isLaneCutting()) return;
    const chose = state._request !== null && state._request !== prev._request;
    const marked =
        state.activeCameraId !== null &&
        state.activeCameraId !== prev.activeCameraId;
    if (chose || marked) useDirectorStore.getState().setDirecting(false);
});

// Preview's Director Mode, as the editor sends it
useView3dSyncStore.subscribe((state, prev) => {
    if (state.director === prev.director) return;
    const on = state.director.on && directorAvailable();
    useDirectorStore.getState().setMode(on, state.director.look);
    const sent = on ? (state.director.preview ?? null) : null;
    const was = useDirectorStore.getState().preview;
    if (
        sent?.cutId !== was?.cutId ||
        sent?.transition !== was?.transition ||
        sent?.durationMs !== was?.durationMs
    )
        useDirectorStore.setState({
            preview: sent && {
                cutId: sent.cutId,
                transition: cutTransitionOf(sent.transition),
                durationMs: sent.durationMs,
                startedAt: performance.now(),
            },
        });
});

/** A transition previewed into a cut, or a cut previewed as a cut: where it is in its loop. */
export interface PreviewNow {
    readonly transition: CutTransition;
    readonly from: TimedCut;
    readonly to: TimedCut;
    readonly t: number;
}

/**
 * The transition Preview's cut menu is pointing at, played on a loop (`previewLoop.ts`), at
 * `nowMs` (performance time); null while there is none, or the cameras don't have the view. The
 * lane's first cut has no camera to come from, so it has none.
 */
export function previewTransitionAt(nowMs: number): PreviewNow | null {
    const { directing, cuts, preview } = useDirectorStore.getState();
    if (!directing || !preview) return null;
    const i = cuts.findIndex((cut) => cut.cutId === preview.cutId);
    if (i <= 0) return null;
    return {
        transition: preview.transition,
        from: cuts[i - 1]!,
        to: { ...cuts[i]!, transition: preview.transition },
        t: previewT(nowMs - preview.startedAt, preview.durationMs),
    };
}

/** Whether Director Mode is offered: where the camera lane is (dev and lab builds). */
export const directorAvailable = cameraLaneAvailable;

/** Back to cameras from Free view (the D key, and the 3D View's banner). */
export function backToCameras(): void {
    if (!directorAvailable()) return;
    useDirectorStore.getState().setDirecting(true);
}

/** A looked-through camera's stand-in cut. */
const LOOK_CUT_ID = -1;

/** The cut the cameras show at show time `ms`, or null while they don't have the view. */
export function laneCutAt(ms: number): TimedCut | null {
    const { directing, cuts, look } = useDirectorStore.getState();
    if (!directing) return null;
    if (look !== null)
        return { cutId: LOOK_CUT_ID, startMs: ms, cameraId: look };
    return cutAt(ms, cuts);
}

/** The transition the cameras play at show time `ms`, or null (none, or not following the lane). */
export function laneTransitionAt(ms: number): TransitionNow | null {
    const { directing, cuts, look } = useDirectorStore.getState();
    if (!directing || look !== null) return null;
    return transitionAt(cuts, ms);
}

/** The camera the lane has on air at show time `ms` (whatever the view shows), or null. */
export function laneCameraAt(ms: number): string | null {
    return cutAt(ms, useDirectorStore.getState().cuts)?.cameraId ?? null;
}

const WIDE_SHOT: CinemaShot = {
    id: "missing-camera",
    startMs: 0,
    ...UNRESOLVED_CAMERA_SHOT,
    move: "hold",
    transition: "cut",
};

/**
 * What a cut on a missing camera shows at show time `ms`: the whole band, wide, from the press box
 * (ADR 0021 D-8). It follows the band as it moves.
 */
export function wideShotPose(ms: number, ctx: CinemaContext): CameraPose {
    return cameraAt(ms, [WIDE_SHOT], ctx).pose;
}
