/**
 * The Feet rows of the lower body's postures (`core/marchers/postures.ts`)
 * and of the changes between them, built at the bake from the standing clip
 * so they need no clips of their own: the hips go where the posture puts
 * them, the body above rides them and tips with them, and each leg bends to
 * put its foot where the posture has it (two bones, the knee over the toes).
 */
import * as THREE from "three";
import {
    footPoints,
    leanTurn,
    poseOf,
    STAND,
    type BodyPose,
} from "@/view3d/core/marchers/postures";
import { twoBone } from "@/view3d/core/marchers/twoBone";
import {
    aimHinged,
    at,
    clipFromStanding,
    hingeOf,
    setWorld,
    turnWorld,
} from "./legRig";

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);

/** `standing`, a still clip, as the row named `name`, on a copy of the rig: the body as `poseAt` has it at each place in it, 0 to 1. */
export function postureClip(
    standing: THREE.AnimationClip,
    rig: THREE.Object3D,
    name: string,
    poseAt: (place: number) => BodyPose,
): THREE.AnimationClip {
    const rest = poseOf(STAND);
    return clipFromStanding(
        standing,
        rig,
        name,
        true,
        (place, { legs, pelvis, move }) => {
            const pose = poseAt(place);
            move(new THREE.Vector3(...pose.hips));
            const { axis, angle } = leanTurn(pose.lean);
            turnWorld(
                pelvis,
                new THREE.Quaternion().setFromAxisAngle(
                    new THREE.Vector3(...axis),
                    angle,
                ),
            );
            for (const l of legs) {
                const side = l.side === 1 ? "left" : "right";
                const foot = pose[side];
                const ankle = new THREE.Vector3(
                    ...footPoints(foot, side).ankle,
                );
                const hip = at(l.thigh.matrixWorld);
                const { knee } = twoBone(
                    hip.toArray(),
                    ankle.toArray(),
                    // the way the toes point
                    [
                        hip.x + Math.sin(foot.yaw),
                        hip.y,
                        hip.z + Math.cos(foot.yaw),
                    ],
                    l.stand.thigh,
                    l.stand.shin,
                );
                // the whole leg turns out from the hip, the knee over the toes
                const hinge = hingeOf(hip, ankle, foot.yaw);
                const s = l.stand;
                const was = hingeOf(s.hip, s.ankle, rest[side].yaw);
                aimHinged(l.thigh, new THREE.Vector3(...knee), hinge, {
                    turn: s.thighTurn,
                    axis: s.knee.clone().sub(s.hip).normalize(),
                    hinge: was,
                });
                aimHinged(l.shin, ankle, hinge, {
                    turn: s.shinTurn,
                    axis: s.ankle.clone().sub(s.knee).normalize(),
                    hinge: was,
                });
                const turned = new THREE.Quaternion().setFromAxisAngle(
                    Y,
                    foot.yaw - rest[side].yaw,
                );
                // up on the ball of the foot, about the line across its toes
                const across = X.clone().applyAxisAngle(Y, foot.yaw);
                const out = leanTurn(foot.tilt);
                const tipped = (angle: number) =>
                    new THREE.Quaternion()
                        .setFromAxisAngle(
                            new THREE.Vector3(...out.axis),
                            out.angle,
                        )
                        .multiply(
                            new THREE.Quaternion().setFromAxisAngle(
                                across,
                                angle,
                            ),
                        )
                        .multiply(turned);
                setWorld(l.foot, tipped(foot.heel).multiply(l.stand.foot));
                // flat on the ground, or pointed on from the foot
                setWorld(
                    l.toe,
                    tipped(foot.heel * foot.point).multiply(l.stand.toe),
                );
            }
        },
    );
}
