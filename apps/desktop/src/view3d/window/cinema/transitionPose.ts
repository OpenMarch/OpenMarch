/**
 * Where a camera is right now, for a transition between two cuts (fork #1524): a camera from the
 * venue's list as the 3D View aims it (`seatAim`), a camera that follows a performer from where
 * they stand now (`followMath.ts`), and a cut whose camera is missing as the wide shot.
 */
import type { Vector3Tuple } from "three";
import type { CinemaContext } from "@openmarch/core";
import type { CameraSeat } from "@/view3d/core/types";
import { SEAT_FOV_DEG, seatAim } from "../camera/rigMath";
import {
    povLookOf,
    povPose,
    thirdPersonPose,
    type PerformerPose,
} from "../camera/followMath";
import { performerPoseInto } from "../camera/performerTrack";
import { shortestTurnDeg } from "../camera/rigController";
import { wideShotPose } from "./directorStore";

export interface TransitionPose {
    readonly position: Vector3Tuple;
    readonly target: Vector3Tuple;
    readonly fovDeg: number;
    /** The picture's roll, degrees clockwise as seen from behind (`RigController.rollDeg`) */
    readonly rollDeg: number;
}

const performer: PerformerPose = {
    x: 0,
    y: 0,
    z: 0,
    heading: 0,
    height: 1.75,
    eye: [0, 0, 0],
    hasEye: false,
};

/** Camera `cameraId` of `cameras` at show time `ms`, or null when it can't be placed now. */
export function transitionPose(
    cameraId: string | null,
    cameras: readonly CameraSeat[],
    ms: number,
    ctx: CinemaContext | null,
): TransitionPose | null {
    const seat = cameras.find((camera) => camera.id === cameraId);
    if (!seat) {
        if (!ctx) return null;
        const wide = wideShotPose(ms, ctx);
        return {
            position: wide.position,
            target: wide.target,
            fovDeg: wide.fovDeg,
            rollDeg: 0,
        };
    }
    const fovDeg = seat.fovDeg ?? SEAT_FOV_DEG;
    if (seat.follow) {
        if (!performerPoseInto(seat.follow.marcherId, performer)) return null;
        const aim =
            seat.follow.mode === "pov"
                ? povPose(performer, povLookOf(seat.follow))
                : thirdPersonPose(performer, seat.follow);
        return { ...aim, fovDeg, rollDeg: 0 };
    }
    return { ...seatAim(seat), fovDeg, rollDeg: seat.rollDeg ?? 0 };
}

/** `t` of the way (0 to 1) from one pose to another. */
export function blendPoses(
    from: TransitionPose,
    to: TransitionPose,
    t: number,
): TransitionPose {
    const mix = (a: Vector3Tuple, b: Vector3Tuple): Vector3Tuple => [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
    ];
    return {
        position: mix(from.position, to.position),
        target: mix(from.target, to.target),
        fovDeg: from.fovDeg + (to.fovDeg - from.fovDeg) * t,
        rollDeg: from.rollDeg + shortestTurnDeg(from.rollDeg, to.rollDeg) * t,
    };
}
