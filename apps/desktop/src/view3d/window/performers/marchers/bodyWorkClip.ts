// cspell:words plié
/**
 * The Feet rows guard body work plays (`core/guard/bodyWork.ts`), standing
 * tall at each row's middle. The give goes from high on the balls of the feet
 * down into a plié; the sway from the weight on the right foot to the weight
 * on the left. Built at the bake from the standing clip, so it needs no clip of
 * its own: the hips move, the upper body rides them upright, and each leg
 * bends to keep its foot where it stands (two bones, the knee over the toe).
 */
import * as THREE from "three";
import {
    BODY_WORK_CLIP,
    givePlace,
    HEEL_RISE,
    PLIE_DROP,
    SWAY_CLIP,
    SWAY_DROP,
    SWAY_SHIFT,
    type BodyWorkClip,
} from "@/view3d/core/guard/bodyWork";
import { twoBone } from "@/view3d/core/marchers/twoBone";
import type { ChannelRow } from "@/view3d/render/bakeLayout";
import type { FeetPlay } from "@/view3d/render/channelState";
import { aim, at, clipFromStanding, setWorld } from "./legRig";

/** How far the knees open outward as they go forward. */
const KNEE_OUT = 0.12;
/** How far the hips settle back as they drop, a share of the drop. */
const HIPS_BACK = 0.12;

const X = new THREE.Vector3(1, 0, 0);

/** `standing`, a still clip, as the body work row named `name`, on a copy of the rig `scene`. */
export function bodyWorkClip(
    standing: THREE.AnimationClip,
    rig: THREE.Object3D,
    name: string,
    kind: BodyWorkClip = BODY_WORK_CLIP,
): THREE.AnimationClip {
    const tip = new THREE.Quaternion();
    return clipFromStanding(standing, rig, name, false, (place, body) => {
        const give = place * 2 - 1;
        const { legs } = body;
        // the knees bend by about the give, so the hips drop by its square
        const sways = kind === SWAY_CLIP;
        const down = sways ? SWAY_DROP : give > 0 ? PLIE_DROP : 0;
        const drop = down * give * give;
        const rise = !sways && give < 0 ? HEEL_RISE * give * give : 0;
        // up on the balls of the feet: each foot tips about its ball, and the body goes with the ankles
        const ankles = legs.map(({ stand: s }) => {
            if (rise === 0) return s.ankle;
            const reach = s.ankle.clone().sub(s.ball);
            const long = Math.hypot(reach.y, reach.z);
            const now = Math.atan2(reach.y, -reach.z);
            const angle = Math.asin(Math.min((reach.y + rise) / long, 1)) - now;
            tip.setFromAxisAngle(X, angle);
            return reach.applyQuaternion(tip).add(s.ball);
        });
        const move = new THREE.Vector3(
            sways ? SWAY_SHIFT * give : 0,
            -drop,
            -HIPS_BACK * drop,
        );
        ankles.forEach((a, i) =>
            move.addScaledVector(
                a.clone().sub(legs[i].stand.ankle),
                1 / legs.length,
            ),
        );
        body.move(move);
        legs.forEach((l, i) => {
            const s = l.stand;
            if (give !== 0) {
                const hip = at(l.thigh.matrixWorld);
                const { knee } = twoBone(
                    hip.toArray(),
                    ankles[i].toArray(),
                    // forward, over the toe
                    [hip.x + KNEE_OUT * l.side, hip.y, hip.z + 1],
                    s.thigh,
                    s.shin,
                );
                aim(l.thigh, l.shin, new THREE.Vector3(...knee));
                aim(l.shin, l.foot, ankles[i]);
            }
            // the foot flat where it stands, or tipped about its ball; the toes flat either way
            setWorld(
                l.foot,
                rise === 0 ? s.foot : tipOf(s, ankles[i]).multiply(s.foot),
            );
            setWorld(l.toe, s.toe);
        });
    });
}

/** What the Feet play at `give`, -1 to 1, of leg row `row` (body work's or a posture's): that place in it, held. */
export const bodyWorkPlay = (
    row: ChannelRow,
    give: number,
): FeetPlay & { row: ChannelRow } => ({
    row,
    row2: null,
    weight: 0,
    phase: givePlace(give) * row.counts,
    rate: 0,
    legYaw: 0,
});

/** The world turn that takes a foot from where it stands to its ankle at `ankle`, about its ball. */
function tipOf(
    s: { ankle: THREE.Vector3; ball: THREE.Vector3 },
    ankle: THREE.Vector3,
): THREE.Quaternion {
    return new THREE.Quaternion().setFromUnitVectors(
        s.ankle.clone().sub(s.ball).normalize(),
        ankle.clone().sub(s.ball).normalize(),
    );
}
