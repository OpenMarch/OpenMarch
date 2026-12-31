/**
 * What the Feet rows built at the bake from the standing clip share
 * (`bodyWorkClip.ts`, `postureClip.ts`): the legs of a copy of the rig as the
 * clip stands them, turning a bone in world space, and the clip the posed
 * samples make.
 */
import * as THREE from "three";

/** Samples in such a row, one a bake sample: a count's (`SAMPLES_PER_COUNT`) and its end. */
const KEYS = 31;

const SIDES = ["L", "R"] as const;

export const at = (m: THREE.Matrix4) =>
    new THREE.Vector3().setFromMatrixPosition(m);

/** Turns `bone` by world rotation `by`, its parents staying as they are. */
export function turnWorld(bone: THREE.Object3D, by: THREE.Quaternion): void {
    const parent = bone.parent!.getWorldQuaternion(new THREE.Quaternion());
    const world = bone.getWorldQuaternion(new THREE.Quaternion());
    bone.quaternion.copy(parent.invert().multiply(by).multiply(world));
    bone.updateMatrixWorld(true);
}

/** Turns `bone` to world rotation `q`. */
export function setWorld(bone: THREE.Object3D, q: THREE.Quaternion): void {
    bone.quaternion.copy(
        bone
            .parent!.getWorldQuaternion(new THREE.Quaternion())
            .invert()
            .multiply(q),
    );
    bone.updateMatrixWorld(true);
}

/** Aims `bone` so its child `child` is toward `target` (world), with no twist of its own. */
export function aim(
    bone: THREE.Object3D,
    child: THREE.Object3D,
    target: THREE.Vector3,
): void {
    const o = at(bone.matrixWorld);
    const now = at(child.matrixWorld).sub(o).normalize();
    const want = target.clone().sub(o).normalize();
    turnWorld(bone, new THREE.Quaternion().setFromUnitVectors(now, want));
}

/** The turn of a bone along `axis` (unit) that hinges about `hinge`, as a frame. */
const frame = (axis: THREE.Vector3, hinge: THREE.Vector3) => {
    const across = hinge.clone().addScaledVector(axis, -hinge.dot(axis));
    across.normalize();
    return new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(
            across,
            axis,
            new THREE.Vector3().crossVectors(across, axis),
        ),
    );
};

/** The way a leg from `hip` to `ankle` hinges at the knee when it bends toward `yaw`, radians from straight ahead. */
export const hingeOf = (
    hip: THREE.Vector3,
    ankle: THREE.Vector3,
    yaw: number,
): THREE.Vector3 =>
    new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw))
        .cross(ankle.clone().sub(hip))
        .normalize();

/** Aims `bone` at `target` as `aim` does, and rolls it so the knee faces its way: from `rest`, how it stands, to hinge about `hinge`. */
export function aimHinged(
    bone: THREE.Object3D,
    target: THREE.Vector3,
    hinge: THREE.Vector3,
    rest: { turn: THREE.Quaternion; axis: THREE.Vector3; hinge: THREE.Vector3 },
): void {
    const axis = target.clone().sub(at(bone.matrixWorld)).normalize();
    setWorld(
        bone,
        frame(axis, hinge)
            .multiply(frame(rest.axis, rest.hinge).invert())
            .multiply(rest.turn),
    );
}

/** One leg's bones, and how the standing clip has them. */
export interface RigLeg {
    thigh: THREE.Object3D;
    shin: THREE.Object3D;
    foot: THREE.Object3D;
    toe: THREE.Object3D;
    /** 1 on the performer's left (+X), -1 on their right. */
    side: 1 | -1;
    stand: {
        hip: THREE.Vector3;
        knee: THREE.Vector3;
        ankle: THREE.Vector3;
        ball: THREE.Vector3;
        /** Bone lengths. */
        thigh: number;
        shin: number;
        /** World rotations. */
        thighTurn: THREE.Quaternion;
        shinTurn: THREE.Quaternion;
        foot: THREE.Quaternion;
        toe: THREE.Quaternion;
    };
}

/**
 * The clip named `name` that `pose` makes on `rig`, a copy of the bodies'
 * rig: called for each place in it, 0 to 1, with the rig standing as
 * `standing`, a still clip, has it. `pose` moves the root and turns the legs
 * and the pelvis (`DEF-spine`) where `tips` says it does; everything else
 * keeps the standing clip's tracks.
 */
export function clipFromStanding(
    standing: THREE.AnimationClip,
    rig: THREE.Object3D,
    name: string,
    tips: boolean,
    pose: (
        place: number,
        rig: {
            legs: readonly RigLeg[];
            pelvis: THREE.Object3D;
            /** Moves the whole body `by`, meters, from where it stands. */
            move(by: THREE.Vector3): void;
        },
    ) => void,
): THREE.AnimationClip {
    const bone = (n: string) => {
        const b = rig.getObjectByName(n);
        if (!b) throw new Error(`3D View: no bone ${n} for the body work`);
        return b;
    };
    const mixer = new THREE.AnimationMixer(rig);
    mixer.clipAction(standing).play();
    mixer.update(0);
    rig.updateMatrixWorld(true);

    const root = bone("root");
    const pelvis = bone("DEF-spine");
    const legs = SIDES.map((s): RigLeg => {
        const bones = {
            thigh: bone(`DEF-thigh${s}`),
            shin: bone(`DEF-shin${s}`),
            foot: bone(`DEF-foot${s}`),
            toe: bone(`DEF-toe${s}`),
        };
        const [hip, knee, ankle, ball] = [
            bones.thigh,
            bones.shin,
            bones.foot,
            bones.toe,
        ].map((b) => at(b.matrixWorld));
        return {
            ...bones,
            side: s === "L" ? 1 : -1,
            stand: {
                hip,
                knee,
                ankle,
                ball,
                thigh: hip.distanceTo(knee),
                shin: knee.distanceTo(ankle),
                thighTurn: bones.thigh.getWorldQuaternion(
                    new THREE.Quaternion(),
                ),
                shinTurn: bones.shin.getWorldQuaternion(new THREE.Quaternion()),
                foot: bones.foot.getWorldQuaternion(new THREE.Quaternion()),
                toe: bones.toe.getWorldQuaternion(new THREE.Quaternion()),
            },
        };
    });
    const turning = legs.flatMap((l) => [l.thigh, l.shin, l.foot, l.toe]);
    if (tips) turning.unshift(pelvis);
    const rest = turning.map((b) => b.quaternion.clone());
    const rootRest = at(root.matrixWorld);
    const move = (by: THREE.Vector3) => {
        root.position.copy(root.parent!.worldToLocal(rootRest.clone().add(by)));
        root.updateMatrixWorld(true);
    };

    const times = Array.from(
        { length: KEYS },
        (_, i) => (i / (KEYS - 1)) * standing.duration,
    );
    const turns = turning.map(() => new Float32Array(KEYS * 4));
    const roots = new Float32Array(KEYS * 3);
    for (let k = 0; k < KEYS; k++) {
        turning.forEach((b, i) => b.quaternion.copy(rest[i]));
        pose(k / (KEYS - 1), { legs, pelvis, move });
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
