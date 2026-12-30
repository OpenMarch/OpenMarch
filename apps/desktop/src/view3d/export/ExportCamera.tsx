// cspell:words hfov
/**
 * The camera of a 3D video export (fork #1522): what the 3D View's `CameraRig` does for the
 * Director cameras lane, as a pure function of show time, with no input, easing or wall clock.
 * Each frame puts the camera on the lane's cut at that time (or one camera throughout), and plays
 * its transition: a smooth move blends the two poses, a crossfade draws the incoming camera over
 * the outgoing one (`TransitionDraw`), a dip goes through black. Before the first cut the first
 * cut's camera shows; a cut whose camera is missing shows the wide shot.
 */
import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Vector3, type PerspectiveCamera } from "three";
import { cutAt } from "@openmarch/core";
import { transitionAt, type TimedCut } from "@/cameraLane/cameraLaneModel";
import { cameraLens } from "@/view3d/core/cameraList";
import type { CameraSeat } from "@/view3d/core/types";
import { useView3dSyncStore } from "@/view3d/sync/view3dSyncStore";
import { useView3dSceneStore } from "../window/sceneStore";
import { useCameraStore } from "../window/camera/cameraStore";
import { useFollowStore } from "../window/camera/followStore";
import { followTarget, type PerformerPose } from "../window/camera/followMath";
import { performerPoseInto } from "../window/camera/performerTrack";
import { seatLens } from "../window/camera/seatLens";
import { easeInOutCubic } from "../window/camera/rigMath";
import {
    clearCrowdAround,
    crowdSpot,
    fadeCrowdIn,
    keepCrowdClear,
    sitOptions,
} from "../window/camera/CameraRig";
import {
    blendPoses,
    transitionPose,
    type TransitionPose,
} from "../window/cinema/transitionPose";
import { setPictureTransition } from "../window/cinema/pictureTransition";
import { useCinemaContext } from "../window/cinema/subjectPoints";

/** What the export films: the lane's cuts, or one camera throughout. */
export type ExportShot =
    | { readonly kind: "cuts"; readonly cuts: readonly TimedCut[] }
    | { readonly kind: "camera"; readonly cameraId: string };

/** Puts `camera` at `pose`: position, aim, field of view and roll. */
export function placeAtPose(camera: PerspectiveCamera, pose: TransitionPose) {
    camera.position.set(...pose.position);
    camera.up.set(0, 1, 0);
    camera.lookAt(...pose.target);
    if (pose.rollDeg !== 0) camera.rotateZ((-pose.rollDeg * Math.PI) / 180);
    if (camera.fov !== pose.fovDeg) {
        camera.fov = pose.fovDeg;
        camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
}

/** The cut the lane shows at `ms`: before the first cut, the first. */
function shownCut(cuts: readonly TimedCut[], ms: number): TimedCut | null {
    return cutAt(ms, cuts) ?? cuts[0] ?? null;
}

export default function ExportCamera({ shot }: { shot: ExportShot }) {
    const camera = useThree((s) => s.camera) as PerspectiveCamera;
    const size = useThree((s) => s.size);
    const ctx = useCinemaContext(size.width / Math.max(1, size.height));
    // The camera whose lens is on: changes once per cut, as the lane's does. With its settings:
    // the first frames draw before the venue's cameras are there
    const lensFor = useRef<{
        key: string | null;
        seat: CameraSeat | undefined;
    } | null>(null);
    // Where the camera looks this frame, for focusing on its look-at point
    const lookAt = useRef<readonly [number, number, number]>([0, 0, 0]);
    // The camera the crowd is cleared for, as `lensFor`
    const clearedFor = useRef<{
        key: string;
        seat: CameraSeat | undefined;
    } | null>(null);

    // Focus distance for depth of field, as `CameraRig` gives it live (`cameraStore.focus`)
    useEffect(() => {
        const store = useCameraStore.getState();
        const eye = new Vector3();
        const pose: PerformerPose = {
            x: 0,
            y: 0,
            z: 0,
            heading: 0,
            height: 0,
            eye: [0, 0, 0],
            hasEye: false,
        };
        store._setFocusSource(() => {
            const focus = useCameraStore.getState().focus;
            if (!focus) return null;
            const on = focus.on;
            if (on.kind === "distance") return on.meters;
            camera.getWorldPosition(eye);
            const point =
                on.kind === "performer" && performerPoseInto(on.marcherId, pose)
                    ? followTarget(pose)
                    : lookAt.current;
            return Math.max(
                0.1,
                Math.hypot(
                    point[0] - eye.x,
                    point[1] - eye.y,
                    point[2] - eye.z,
                ),
            );
        });
        return () => {
            store._setFocusSource(null);
            useFollowStore.getState()._setHidden(null);
        };
    }, [camera]);

    /**
     * Puts the lens and focus on `seat`'s as a cut does in the 3D View: at once, or blended in
     * over a smooth move (`snap` false). Out of a performer's eyes, their body is left out.
     */
    const lensOn = (
        seat: CameraSeat | undefined,
        key: string | null,
        snap = true,
    ) => {
        if (lensFor.current?.key === key && lensFor.current.seat === seat)
            return;
        lensFor.current = { key, seat };
        const store = useCameraStore.getState();
        const eye = !!seat && cameraLens(seat) === "eye";
        if (snap && eye !== store.eyeLens) seatLens.snap = true;
        store._setEyeLens(eye);
        if (seat) seatLens.hfovDeg = sitOptions(seat).widthDeg;
        store._setFocus(seat?.focus ?? null);
        useFollowStore
            .getState()
            ._setHidden(
                seat?.follow?.mode === "pov" ? seat.follow.marcherId : null,
            );
    };
    /** Clears the crowd for the camera that comes on, as its cut does in the 3D View. */
    const clearCrowdFor = (
        seat: CameraSeat | undefined,
        key: string,
        pose: TransitionPose,
    ) => {
        const was = clearedFor.current;
        if (was?.key === key && was.seat === seat) return;
        clearedFor.current = { key, seat };
        clearCrowdAround(crowdSpot(seat, pose));
    };
    const place = (pose: TransitionPose) => {
        lookAt.current = pose.target;
        placeAtPose(camera, pose);
    };

    // Before the scene's own frame work, so `kit.onFrame` (roof hiding) sees this frame's camera
    useFrame(() => {
        const ms = useView3dSyncStore.getState().showMs();
        const cameras = useView3dSceneStore.getState().cameras;
        const seatOf = (id: string | null) => cameras.find((c) => c.id === id);
        const poseOf = (id: string | null) =>
            transitionPose(id, cameras, ms, ctx);

        if (shot.kind === "camera") {
            setPictureTransition(null);
            const seat = seatOf(shot.cameraId);
            lensOn(seat, shot.cameraId);
            const pose = poseOf(shot.cameraId);
            if (!pose) return;
            clearCrowdFor(seat, shot.cameraId, pose);
            place(pose);
            return;
        }

        const transition = transitionAt(shot.cuts, ms);
        if (transition?.transition === "smooth") {
            const from = poseOf(transition.from.cameraId);
            const to = poseOf(transition.to.cameraId);
            if (from && to) {
                setPictureTransition(null);
                const incoming = seatOf(transition.to.cameraId);
                lensOn(incoming, `cut:${transition.to.cutId}`, false);
                keepCrowdClear(
                    transition.t < 0.5
                        ? crowdSpot(seatOf(transition.from.cameraId), from)
                        : crowdSpot(incoming, to),
                );
                // Cleared again when the move ends, as the cut is put on live
                clearedFor.current = null;
                place(blendPoses(from, to, easeInOutCubic(transition.t)));
                return;
            }
        }
        let onCut: TimedCut | null = null;
        if (transition?.transition === "dip") {
            const t = transition.t;
            onCut = t >= 0.5 ? transition.to : transition.from;
            setPictureTransition({
                kind: "dip",
                amount: 1 - Math.abs(2 * t - 1),
            });
        } else if (transition?.transition === "crossfade") {
            onCut = transition.from;
            const pose = poseOf(transition.to.cameraId);
            const incoming = seatOf(transition.to.cameraId);
            // A camera in the stands fades in from a clear seat, as it does live
            if (pose) fadeCrowdIn(incoming, pose);
            setPictureTransition(
                pose && {
                    kind: "crossfade",
                    amount: transition.t,
                    pose,
                    eyeWidthDeg:
                        incoming &&
                        cameraLens(incoming) === "eye" &&
                        useCameraStore.getState().eyeLensDrawable
                            ? sitOptions(incoming).widthDeg
                            : null,
                    focuses: !!incoming?.focus,
                },
            );
        } else setPictureTransition(null);

        const cut = onCut ?? shownCut(shot.cuts, ms);
        if (!cut) return;
        const seat = seatOf(cut.cameraId);
        const key = `cut:${cut.cutId}`;
        lensOn(seat, key);
        // A missing camera's cut is the wide shot (`transitionPose` gives it)
        const pose = poseOf(cut.cameraId);
        if (!pose) return;
        // A camera in the stands sees past the people around its seat, as it does when chosen
        clearCrowdFor(seat, key, pose);
        place(pose);
    }, -1);

    return null;
}
