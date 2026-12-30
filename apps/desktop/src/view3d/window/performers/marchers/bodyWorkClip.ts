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
import type { ChannelRow } from "@/view3d/render/bakeLayout";
import type { FeetPlay } from "@/view3d/render/channelState";

/** Samples in the row, one a bake sample: a count's (`SAMPLES_PER_COUNT`) and its end. */
const KEYS = 31;

const SIDES = ["L", "R"] as const;
/** How far the knees open outward as they go forward. */
const KNEE_OUT = 0.12;
/** How far the hips settle back as they drop, a share of the drop. */
const HIPS_BACK = 0.12;

const at = (m: THREE.Matrix4) => new THREE.Vector3().setFromMatrixPosition(m);

/** Turns `bone` by world rotation `by`, its parents staying as they are. */
function turnWorld(bone: THREE.Object3D, by: THREE.Quaternion): void {
    const parent = bone.parent!.getWorldQuaternion(new THREE.Quaternion());
    const world = bone.getWorldQuaternion(new THREE.Quaternion());
    bone.quaternion.copy(parent.invert().multiply(by).multiply(world));
    bone.updateMatrixWorld(true);
}

/** Aims `bone` so its child `child` is toward `target` (world), with no twist of its own. */
function aim(
    bone: THREE.Object3D,
    child: THREE.Object3D,
    target: THREE.Vector3,
) {
    const o = at(bone.matrixWorld);
    const now = at(child.matrixWorld).sub(o).normalize();
    const want = target.clone().sub(o).normalize();
    turnWorld(bone, new THREE.Quaternion().setFromUnitVectors(now, want));
}

/** Where the knee goes between hip `h` and ankle `a`, bending toward `pole`. */
function kneeAt(
    h: THREE.Vector3,
    a: THREE.Vector3,
    thigh: number,
    shin: number,
    pole: THREE.Vector3,
): THREE.Vector3 {
    const line = a.clone().sub(h);
    const d = Math.min(line.length(), (thigh + shin) * 0.99999);
    line.normalize();
    const along = (thigh * thigh - shin * shin + d * d) / (2 * d);
    const off = Math.sqrt(Math.max(thigh * thigh - along * along, 0));
    const out = pole.clone().addScaledVector(line, -pole.dot(line)).normalize();
    return h.clone().addScaledVector(line, along).addScaledVector(out, off);
}

/** `standing`, a still clip, as the body work row named `name`, on a copy of the rig `scene`. */
export function bodyWorkClip(
    standing: THREE.AnimationClip,
    rig: THREE.Object3D,
    name: string,
    kind: BodyWorkClip = BODY_WORK_CLIP,
): THREE.AnimationClip {
    const bone = (n: string) => {
        const b = rig.getObjectByName(n);
        if (!b) throw new Error(`3D View: no bone ${n} for the body work`);
        return b;
    };
    const root = bone("root");
    const legs = SIDES.map((s) => ({
        thigh: bone(`DEF-thigh${s}`),
        shin: bone(`DEF-shin${s}`),
        foot: bone(`DEF-foot${s}`),
        toe: bone(`DEF-toe${s}`),
        side: s === "L" ? 1 : -1,
    }));
    const mixer = new THREE.AnimationMixer(rig);
    mixer.clipAction(standing).play();
    mixer.update(0);
    rig.updateMatrixWorld(true);

    const turning = legs.flatMap((l) => [l.thigh, l.shin, l.foot, l.toe]);
    const rest = turning.map((b) => b.quaternion.clone());
    const rootRest = at(root.matrixWorld);
    const stand = legs.map((l) => {
        const [hip, knee, ankle, ball] = [l.thigh, l.shin, l.foot, l.toe].map(
            (b) => at(b.matrixWorld),
        );
        return {
            ankle,
            ball,
            thigh: hip.distanceTo(knee),
            shin: knee.distanceTo(ankle),
            foot: l.foot.getWorldQuaternion(new THREE.Quaternion()),
            toe: l.toe.getWorldQuaternion(new THREE.Quaternion()),
        };
    });
    /** Turns bone `b` to world rotation `q`. */
    const setWorld = (b: THREE.Object3D, q: THREE.Quaternion) => {
        b.quaternion.copy(
            b
                .parent!.getWorldQuaternion(new THREE.Quaternion())
                .invert()
                .multiply(q),
        );
        b.updateMatrixWorld(true);
    };

    const times = Array.from(
        { length: KEYS },
        (_, i) => (i / (KEYS - 1)) * standing.duration,
    );
    const turns = turning.map(() => new Float32Array(KEYS * 4));
    const roots = new Float32Array(KEYS * 3);
    const tip = new THREE.Quaternion();
    const X = new THREE.Vector3(1, 0, 0);
    for (let k = 0; k < KEYS; k++) {
        const give = (k / (KEYS - 1)) * 2 - 1;
        turning.forEach((b, i) => b.quaternion.copy(rest[i]));
        // the knees bend by about the give, so the hips drop by its square
        const sways = kind === SWAY_CLIP;
        const down = sways ? SWAY_DROP : give > 0 ? PLIE_DROP : 0;
        const drop = down * give * give;
        const rise = !sways && give < 0 ? HEEL_RISE * give * give : 0;
        // up on the balls of the feet: each foot tips about its ball, and the body goes with the ankles
        const ankles = stand.map((s) => {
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
                a.clone().sub(stand[i].ankle),
                1 / legs.length,
            ),
        );
        root.position.copy(
            root.parent!.worldToLocal(rootRest.clone().add(move)),
        );
        root.updateMatrixWorld(true);
        legs.forEach((l, i) => {
            const s = stand[i];
            if (give !== 0) {
                const knee = kneeAt(
                    at(l.thigh.matrixWorld),
                    ankles[i],
                    s.thigh,
                    s.shin,
                    new THREE.Vector3(KNEE_OUT * l.side, 0, 1),
                );
                aim(l.thigh, l.shin, knee);
                aim(l.shin, l.foot, ankles[i]);
            }
            // the foot flat where it stands, or tipped about its ball; the toes flat either way
            setWorld(
                l.foot,
                rise === 0 ? s.foot : tipOf(s, ankles[i]).multiply(s.foot),
            );
            setWorld(l.toe, s.toe);
        });
        turning.forEach((b, i) => b.quaternion.toArray(turns[i], k * 4));
        root.position.toArray(roots, k * 3);
    }
    mixer.stopAllAction();
    mixer.uncacheRoot(rig);

    const replaced = new Set([
        "root.position",
        ...turning.map((b) => `${b.name}.quaternion`),
    ]);
    return new THREE.AnimationClip(name, standing.duration, [
        ...standing.tracks.filter((t) => !replaced.has(t.name)),
        new THREE.VectorKeyframeTrack(
            "root.position",
            times,
            Array.from(roots),
        ),
        ...turning.map(
            (b, i) =>
                new THREE.QuaternionKeyframeTrack(
                    `${b.name}.quaternion`,
                    times,
                    Array.from(turns[i]),
                ),
        ),
    ]);
}

/** What the Feet play at give `give` of body work row `row`: that place in it, held. */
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
