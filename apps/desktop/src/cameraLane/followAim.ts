/**
 * Where a camera that follows a performer stands and looks on the 2D field (fork #1519): the same
 * math the 3D View uses (`followMath.ts`), from the performer's spot and facing at a beat. The 2D
 * field has no animated head, so the point of view starts from a guessed eye height.
 */
import { pixelsToWorld, type FieldProperties } from "@openmarch/core";
import type { Vector3Tuple } from "three";
import {
    povLookOf,
    povPose,
    thirdPersonPose,
    type PerformerPose,
} from "@/view3d/window/camera/followMath";
import { facingVector } from "@/cues/fieldFacing";
import type { CameraSeat } from "@/view3d/core/types";

/** A performer's height for the 2D field's follow cameras, in meters. */
const PERFORMER_HEIGHT_M = 1.75;

export type CameraFollow = NonNullable<CameraSeat["follow"]>;

export interface FollowAim {
    readonly position: Vector3Tuple;
    readonly target: Vector3Tuple;
}

/**
 * `follow`'s camera, standing by its performer at field point `at` (field pixels) facing
 * `facingDeg` (the field's facing degrees, `facingVector`; null faces the front).
 */
export function followAim(
    follow: CameraFollow,
    at: readonly [number, number],
    facingDeg: number | null,
    fieldProperties: FieldProperties,
): FollowAim {
    const ground = pixelsToWorld(fieldProperties, { x: at[0], y: at[1] });
    const [fx, fy] = facingVector(facingDeg ?? 0);
    const ahead = pixelsToWorld(fieldProperties, {
        x: at[0] + fx,
        y: at[1] + fy,
    });
    const pose: PerformerPose = {
        x: ground.x,
        y: 0,
        z: ground.z,
        heading: Math.atan2(ahead.x - ground.x, ahead.z - ground.z),
        height: PERFORMER_HEIGHT_M,
        eye: [0, 0, 0],
        hasEye: false,
    };
    return follow.mode === "pov"
        ? povPose(pose, povLookOf(follow))
        : thirdPersonPose(pose, follow);
}
