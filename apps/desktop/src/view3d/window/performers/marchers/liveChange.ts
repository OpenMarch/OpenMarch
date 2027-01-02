// cspell:ignore Interpolant interpolants
/**
 * Live changes: a change of move built when a show needs it, for the
 * changes no shipped clip covers (drum crab angles, size changes, moves of
 * a count or two, mark time). The planner asks for one instead of fading
 * (`PlanInput.liveChange`); this samples the two loops on the skeleton,
 * runs om-pose's one-count change on their joints (`core/marchers/
 * changeStep.ts`: the planted foot stays planted, the free foot steps the
 * new way) and turns the joints back into bone rotations as om-pose's
 * retarget does (legs by two-bone IK, feet by their heel, ankle and ball).
 * Each result is a clip like any other: its rows bake, and its manifest
 * entry carries its travel for the planner.
 *
 * The clip's ends are exactly the two loops' poses (the retarget's
 * difference there is eased out across the count), so it meets them
 * without a jump. Leg turns are baked in: a live change plays with no
 * runtime turn of its own beyond the rounding of its key.
 */
import * as THREE from "three";
import type { Manifest, ManifestClip } from "@/view3d/render/step-blend.js";
import { cloneRig, turnSkeleton } from "@/view3d/render/instanced-marchers.js";
import {
    changeHoldsUp,
    KNEES_MIN,
    KNEES_TIGHT,
    changeQuality,
    changeStep,
    type ChangeQuality,
    JOINT_INDEX as J,
    NJ,
    restOf,
    type Frames,
    type Pose,
    type Rest,
} from "@/view3d/core/marchers/changeStep";
import type {
    LiveChangeRequest,
    LiveChange,
} from "@/view3d/core/marchers/planner";

/** Samples per count, as om-pose's clips. */
const SPC = 30;
/** One count of clip time (s): clips are keyed on a 120 bpm clock. */
const COUNT_S = 0.5;
/**
 * How far toward the straight line a live change's body goes when all the
 * way doesn't hold up, tried in turn (1 is the line, 0 the two moves' own
 * lines round the corner).
 */
export const PART_WAY: readonly number[] = [0.75, 0.5, 0.25];
/** How far out to the loops' tracks a planted foot let go early is tried, in turn (`ChangeOptions.tracks`). */
export const RELEASE_TRACKS: readonly number[] = [0, 0.5, 1];

export const LIVE_YAW_STEP = (2.5 * Math.PI) / 180;

const name = (b: THREE.Object3D) => b.name.replace(/\./g, "");

/** v4's heel from its ankle at rest, in its axes (om-pose body.py V4: heel minus ankle). */
const HEEL_FROM_ANKLE = new THREE.Vector3(0, -0.057, -0.034);

interface Sampled {
    /** Per bone (skeleton order): local position and quaternion. */
    pos: THREE.Vector3[];
    rot: THREE.Quaternion[];
    /** World (skeleton space) quaternion per bone. */
    world: THREE.Quaternion[];
    joints: Pose;
}

/** The skeleton a live change is built on, and how its joints read. */
class LiveRig {
    readonly root: THREE.Object3D;
    readonly bones: THREE.Bone[];
    readonly byName: Record<string, THREE.Bone>;
    readonly index = new Map<THREE.Bone, number>();
    private readonly bindLocal: THREE.Quaternion[];
    private readonly bindPos: THREE.Vector3[];
    private readonly bindScale: THREE.Vector3[];
    /** The heel in each foot bone's frame. */
    private readonly heel: Record<"L" | "R", THREE.Vector3>;
    /** The ball joint's height when planted: om-pose's floor (y = 0) in skeleton space. */
    lift = 0;
    rest!: Rest;
    /** The bind tip of each toe's height: toes bend up to stay above it (om-pose `toe_on_floor`). */
    private toeFloor = 0;
    private readonly space = new THREE.Matrix4();

    constructor(scene: THREE.Object3D) {
        this.root = cloneRig(THREE, scene);
        const bones: THREE.Bone[] = [];
        this.root.traverse((o) => {
            if ((o as THREE.Bone).isBone) bones.push(o as THREE.Bone);
        });
        this.bones = bones;
        this.byName = Object.fromEntries(bones.map((b) => [name(b), b]));
        bones.forEach((b, i) => this.index.set(b, i));
        this.bindLocal = bones.map((b) => b.quaternion.clone());
        this.bindPos = bones.map((b) => b.position.clone());
        this.bindScale = bones.map((b) => b.scale.clone());
        this.root.updateMatrixWorld(true);
        const heel = (s: "L" | "R") => {
            const foot = this.byName[`DEF-foot${s}`];
            const at = this.world(foot);
            const p = new THREE.Vector3().setFromMatrixPosition(at);
            const side = s === "L" ? 1 : -1;
            const w = p.add(
                new THREE.Vector3(
                    HEEL_FROM_ANKLE.x * side,
                    HEEL_FROM_ANKLE.y,
                    HEEL_FROM_ANKLE.z,
                ),
            );
            return w.applyMatrix4(at.clone().invert());
        };
        this.heel = { L: heel("L"), R: heel("R") };
        const toe = this.byName["DEF-toeL"];
        const tip = new THREE.Vector3(
            0,
            this.boneLength("DEF-toeL"),
            0,
        ).applyMatrix4(this.world(toe));
        this.toeFloor = tip.y;
    }

    /** A bone's matrix in the skeleton's space (root's parent). */
    world(b: THREE.Object3D, out = new THREE.Matrix4()): THREE.Matrix4 {
        const parent = this.bones[0].parent;
        this.space
            .copy(parent ? parent.matrixWorld : this.space.identity())
            .invert();
        return out.multiplyMatrices(this.space, b.matrixWorld);
    }

    /** A bone's head from its parent's at bind: the parent's length. */
    bindLen(n: string): number {
        return this.bindPos[this.index.get(this.byName[n])!].length();
    }

    boneLength(n: string): number {
        const b = this.byName[n];
        const child = b.children.find((c) => (c as THREE.Bone).isBone);
        if (child)
            return this.bindPos[this.index.get(child as THREE.Bone)!].length();
        // a leaf (the toe): its bind length isn't stored; take the foot's ball-to-tip at rest
        return 0.05;
    }

    /** Pose the rig at clip time `t` (s), turned `yaw`, and read it. */
    sample(clip: THREE.AnimationClip, t: number, yaw: number): Sampled {
        // Every bone back to bind, scale too: the leg turn below scales the
        // spine, and a scale left from the last sample would change this one.
        this.bones.forEach((b, i) => {
            b.position.copy(this.bindPos[i]);
            b.quaternion.copy(this.bindLocal[i]);
            b.scale.copy(this.bindScale[i]);
            b.userData.turnSkeleton = null;
        });
        for (const tr of clip.tracks) {
            const dot = tr.name.lastIndexOf(".");
            const bone = this.byName[tr.name.slice(0, dot)];
            if (!bone) continue;
            const prop = tr.name.slice(dot + 1);
            const v = interpolant(tr).evaluate(
                Math.min(Math.max(t, 0), clip.duration),
            );
            if (prop === "quaternion")
                bone.quaternion.fromArray(v as unknown as number[]).normalize();
            else if (prop === "position")
                bone.position.fromArray(v as unknown as number[]);
        }
        this.root.updateMatrixWorld(true);
        // the runtime leg turn, as the shader does it
        turnSkeleton(THREE, this.byName, yaw);
        this.root.updateMatrixWorld(true);
        const m = new THREE.Matrix4();
        const world = this.bones.map((b) =>
            new THREE.Quaternion().setFromRotationMatrix(this.world(b, m)),
        );
        return {
            pos: this.bones.map((b) => b.position.clone()),
            rot: this.bones.map((b) => b.quaternion.clone()),
            world,
            joints: this.joints(),
        };
    }

    /** om-pose's joints from the posed rig, its floor at y = 0. */
    joints(): Pose {
        const p = new Float64Array(NJ * 3);
        const m = new THREE.Matrix4();
        const v = new THREE.Vector3();
        const put = (j: number, x: THREE.Vector3) => {
            p[j * 3] = x.x;
            p[j * 3 + 1] = x.y - this.lift;
            p[j * 3 + 2] = x.z;
        };
        const head = (n: string) =>
            v.setFromMatrixPosition(this.world(this.byName[n], m)).clone();
        for (const [s, side] of [
            ["L", "l"],
            ["R", "r"],
        ] as const) {
            put(J[`${side}_hip`], head(`DEF-thigh${s}`));
            put(J[`${side}_knee`], head(`DEF-shin${s}`));
            put(J[`${side}_ankle`], head(`DEF-foot${s}`));
            put(J[`${side}_toe`], head(`DEF-toe${s}`));
            put(
                J[`${side}_heel`],
                this.heel[s]
                    .clone()
                    .applyMatrix4(this.world(this.byName[`DEF-foot${s}`], m)),
            );
        }
        const l = new THREE.Vector3(
            p[J.l_hip * 3],
            p[J.l_hip * 3 + 1],
            p[J.l_hip * 3 + 2],
        );
        const r = new THREE.Vector3(
            p[J.r_hip * 3],
            p[J.r_hip * 3 + 1],
            p[J.r_hip * 3 + 2],
        );
        const mid = l.add(r).multiplyScalar(0.5);
        p[J.pelvis * 3] = mid.x;
        p[J.pelvis * 3 + 1] = mid.y;
        p[J.pelvis * 3 + 2] = mid.z;
        // the upper body's joints only ride with the hips' height in a change: the column above the pelvis
        for (const [j, n] of [
            [J.spine, "DEF-spine002"],
            [J.neck, "DEF-spine004"],
            [J.head, "DEF-spine006"],
            [J.l_shoulder, "DEF-upper_armL"],
            [J.r_shoulder, "DEF-upper_armR"],
            [J.l_elbow, "DEF-forearmL"],
            [J.r_elbow, "DEF-forearmR"],
            [J.l_wrist, "DEF-handL"],
            [J.r_wrist, "DEF-handR"],
        ] as const)
            put(j, head(n));
        return p;
    }

    /** Calibrates the floor and rest on a loop. */
    calibrate(loop: THREE.AnimationClip): void {
        let low = Infinity;
        for (let i = 0; i < 2 * SPC; i++) {
            this.lift = 0;
            const s = this.sample(loop, (i / SPC) * COUNT_S, 0);
            low = Math.min(
                low,
                s.joints[J.l_toe * 3 + 1],
                s.joints[J.r_toe * 3 + 1],
            );
        }
        this.lift = low;
        this.bones.forEach((b, i) => {
            b.position.copy(this.bindPos[i]);
            b.quaternion.copy(this.bindLocal[i]);
        });
        this.root.updateMatrixWorld(true);
        this.rest = restOf(this.joints());
    }

    /**
     * Bone rotations for a change's joints: the upper body blended from the
     * two loops (`ends`), the pelvis led by the hip line, the legs by IK.
     */
    retarget(
        joints: Pose,
        a: Sampled,
        b: Sampled,
        w: number,
    ): { pos: THREE.Vector3[]; rot: THREE.Quaternion[] } {
        const nb = this.bones.length;
        const worldRot: THREE.Quaternion[] = new Array(nb);
        const worldPos: THREE.Vector3[] = new Array(nb);
        const pos = a.pos.map((p, i) => p.clone().lerp(b.pos[i], w));
        const rot: THREE.Quaternion[] = new Array(nb);
        const J3 = (j: number) =>
            new THREE.Vector3(
                joints[j * 3],
                joints[j * 3 + 1] + this.lift,
                joints[j * 3 + 2],
            );
        const legs = /^DEF-(thigh|shin|foot|toe)[LR]$/;
        for (let i = 0; i < nb; i++) {
            const bone = this.bones[i];
            const parent =
                bone.parent && this.index.has(bone.parent as THREE.Bone)
                    ? this.index.get(bone.parent as THREE.Bone)!
                    : -1;
            const pRot =
                parent >= 0 ? worldRot[parent] : new THREE.Quaternion();
            const pPos = parent >= 0 ? worldPos[parent] : new THREE.Vector3();
            const n = name(bone);
            const at = pos[i].clone().applyQuaternion(pRot).add(pPos);
            let q: THREE.Quaternion;
            if (!legs.test(n)) {
                q = a.world[i].clone().slerp(b.world[i], w);
                if (n === "DEF-spine") {
                    // the hips' line leads its yaw, and its thigh heads land on the change's hips
                    const tl = this.bones.indexOf(this.byName["DEF-thighL"]);
                    const tr = this.bones.indexOf(this.byName["DEF-thighR"]);
                    const line = pos[tl]
                        .clone()
                        .sub(pos[tr])
                        .applyQuaternion(q);
                    const want = J3(J.l_hip).sub(J3(J.r_hip));
                    const d =
                        Math.atan2(-want.z, want.x) -
                        Math.atan2(-line.z, line.x);
                    q.premultiply(
                        new THREE.Quaternion().setFromAxisAngle(
                            new THREE.Vector3(0, 1, 0),
                            d,
                        ),
                    );
                    const mid = pos[tl]
                        .clone()
                        .add(pos[tr])
                        .multiplyScalar(0.5)
                        .applyQuaternion(q);
                    at.copy(J3(J.pelvis).sub(mid));
                    // the pelvis's local position from its parent
                    pos[i] = at
                        .clone()
                        .sub(pPos)
                        .applyQuaternion(pRot.clone().invert());
                }
            } else {
                const s = n.endsWith("L") ? "l" : "r";
                const S = n.endsWith("L") ? "L" : "R";
                const carried = pRot.clone().multiply(this.bindLocal[i]);
                const kind = n.slice(4, -1);
                if (kind === "thigh") {
                    const knee = twoBone(
                        at,
                        J3(J[`${s}_ankle`]),
                        J3(J[`${s}_knee`]),
                        this.bindLen(`DEF-shin${S}`),
                        this.bindLen(`DEF-foot${S}`),
                    );
                    q = swing(carried, knee.sub(at));
                } else if (kind === "shin") {
                    q = swing(carried, J3(J[`${s}_ankle`]).sub(at));
                } else if (kind === "foot") {
                    const cur = footFrame(
                        J3(J[`${s}_heel`]),
                        J3(J[`${s}_ankle`]),
                        J3(J[`${s}_toe`]),
                    );
                    const restP = this.rest.pose;
                    const R3 = (j: number) =>
                        new THREE.Vector3(
                            restP[j * 3],
                            restP[j * 3 + 1] + this.lift,
                            restP[j * 3 + 2],
                        );
                    const rst = footFrame(
                        R3(J[`${s}_heel`]),
                        R3(J[`${s}_ankle`]),
                        R3(J[`${s}_toe`]),
                    );
                    q = cur.multiply(rst.invert()).multiply(this.restWorld(i));
                } else {
                    q = this.toeOnFloor(carried, at, i);
                }
            }
            worldRot[i] = q;
            worldPos[i] = at;
            rot[i] = (
                parent >= 0
                    ? worldRot[parent].clone().invert()
                    : new THREE.Quaternion()
            ).multiply(q);
        }
        return { pos, rot };
    }

    private restWorldCache: THREE.Quaternion[] | null = null;
    /** A bone's bind world rotation. */
    private restWorld(i: number): THREE.Quaternion {
        if (!this.restWorldCache) {
            this.bones.forEach((b, k) => {
                b.position.copy(this.bindPos[k]);
                b.quaternion.copy(this.bindLocal[k]);
            });
            this.root.updateMatrixWorld(true);
            const m = new THREE.Matrix4();
            this.restWorldCache = this.bones.map((b) =>
                new THREE.Quaternion().setFromRotationMatrix(this.world(b, m)),
            );
        }
        return this.restWorldCache[i].clone();
    }

    /** The toe carried, bent up about its own x axis until its tip is no lower than at rest. */
    private toeOnFloor(
        q: THREE.Quaternion,
        at: THREE.Vector3,
        i: number,
    ): THREE.Quaternion {
        const len = this.boneLength(name(this.bones[i]));
        const tip = (r: THREE.Quaternion) =>
            new THREE.Vector3(0, len, 0).applyQuaternion(r).add(at).y;
        if (tip(q) >= this.toeFloor) return q;
        const axis = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
        const bend = (t: number) =>
            new THREE.Quaternion().setFromAxisAngle(axis, t).multiply(q);
        const sg = tip(bend(0.1)) > tip(q) ? 1 : -1;
        let lo = 0;
        let hi = (80 * Math.PI) / 180;
        for (let k = 0; k < 30; k++) {
            const mid = (lo + hi) / 2;
            if (tip(bend(sg * mid)) < this.toeFloor) lo = mid;
            else hi = mid;
        }
        return bend(sg * hi);
    }
}

const interpolants = new WeakMap<THREE.KeyframeTrack, THREE.Interpolant>();
function interpolant(t: THREE.KeyframeTrack): THREE.Interpolant {
    let i = interpolants.get(t);
    if (i === undefined) {
        i = (
            t as THREE.KeyframeTrack & {
                createInterpolant(): THREE.Interpolant;
            }
        ).createInterpolant();
        interpolants.set(t, i);
    }
    return i;
}

/** The shortest turn of `q`'s bone (its +y) onto `dir`, applied to q. */
function swing(q: THREE.Quaternion, dir: THREE.Vector3): THREE.Quaternion {
    const axis = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    return new THREE.Quaternion()
        .setFromUnitVectors(axis, dir.clone().normalize())
        .multiply(q);
}

/** The knee for hip, knee, ankle reaching `target`, bending toward `hint` (om-pose `two_bone`). */
function twoBone(
    hip: THREE.Vector3,
    target: THREE.Vector3,
    hint: THREE.Vector3,
    l1: number,
    l2: number,
): THREE.Vector3 {
    const axis = target.clone().sub(hip);
    const D = Math.min(
        Math.max(axis.length(), Math.abs(l1 - l2) + 1e-4),
        l1 + l2 - 1e-6,
    );
    const u = axis.normalize();
    const a = (l1 * l1 + D * D - l2 * l2) / (2 * D);
    const r = Math.sqrt(Math.max(l1 * l1 - a * a, 0));
    const pole = hint.clone().sub(hip);
    pole.sub(u.clone().multiplyScalar(pole.dot(u))).normalize();
    return hip.clone().add(u.multiplyScalar(a)).add(pole.multiplyScalar(r));
}

/** A foot's frame from its heel, ankle and ball (retarget_v4 `foot_frame`): y at the ball, x by the heel. */
function footFrame(
    heel: THREE.Vector3,
    ank: THREE.Vector3,
    toe: THREE.Vector3,
): THREE.Quaternion {
    const y = toe.clone().sub(ank).normalize();
    const hint = toe.clone().sub(ank).cross(heel.clone().sub(ank));
    const x = hint.sub(y.clone().multiplyScalar(hint.dot(y))).normalize();
    const z = x.clone().cross(y);
    return new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(x, y, z),
    );
}

const loopKey = (a: string, a2: string | null, w: number) =>
    a2 && w > 0 ? `${a}+${a2}*${w.toFixed(1)}` : a;
const yawKey = (y: number) => {
    const n = Math.round(y / LIVE_YAW_STEP);
    return n === 0 ? "0" : `${n > 0 ? "L" : "R"}${Math.abs(n)}`;
};

/**
 * A live change's clip name: its loops (a blend as `a+a2*w`), each with its
 * legs' turn in LIVE_YAW_STEPs (`L` to the left), the starting count, and
 * `!c` for a corner. `mirrorName` swaps its sides like any clip's.
 */
export function liveName(r: LiveChangeRequest): string {
    return (
        `live${r.fromCount === 2 ? "2" : ""}_` +
        `${loopKey(r.a, r.a2, r.wa)}@${yawKey(r.yawA)}__` +
        `${loopKey(r.b, r.b2, r.wb)}@${yawKey(r.yawB)}${r.corner ? "!c" : ""}`
    );
}

const LIVE = /^live(2?)_(.+?)@([LR]?\d+)__(.+?)@([LR]?\d+)(!c)?$/;

/** Whether a clip name is a live change's. */
export const isLiveName = (name: string) => LIVE.test(name);

/** The request a live change's name says (yaws rounded as the name has them). */
export function parseLiveName(name: string): LiveChangeRequest | null {
    const m = LIVE.exec(name);
    if (!m) return null;
    const loop = (k: string) => {
        const b = /^(.+)\+(.+)\*([\d.]+)$/.exec(k);
        return b
            ? { a: b[1], a2: b[2], w: Number(b[3]) }
            : { a: k, a2: null, w: 0 };
    };
    const yaw = (k: string) =>
        k === "0"
            ? 0
            : (k[0] === "L" ? 1 : -1) * Number(k.slice(1)) * LIVE_YAW_STEP;
    const A = loop(m[2]);
    const B = loop(m[4]);
    return {
        a: A.a,
        a2: A.a2,
        wa: A.w,
        b: B.a,
        b2: B.a2,
        wb: B.w,
        yawA: yaw(m[3]),
        yawB: yaw(m[5]),
        fromCount: m[1] === "2" ? 2 : 1,
        corner: !!m[6],
    };
}

/** The bake rows a built change's clip takes (`bakeLayout`: its samples and a closing one). */
export const liveRows = (clip: THREE.AnimationClip) =>
    Math.round((clip.duration / COUNT_S) * SPC) + 1;

/** Every live change's rows: one count of samples and a closing one. */
export const LIVE_ROWS = SPC + 1;

/**
 * Built live changes kept on the CPU at most (`LiveChanges.keep`): a clip is
 * about 30 KB, so this is about 15 MB. A change dropped from the bake's pool
 * (`livePool.ts`) bakes again from its kept clip in a couple of
 * milliseconds; one no longer kept is built again (about 25 ms).
 */
export const KEEP_BUILT = 512;

/**
 * Builds and keeps live changes for one set of loaded clips. The planner
 * names them through `request`, which builds nothing (fork #1682); `build`
 * builds one when the 3D View needs it, adding its clip where the bake looks
 * for it and its manifest entry (its root travel) where the plan resolves it
 * (`resolveLive`). Built clips are kept up to `keep`, the oldest let go
 * first; every result's name, leg turn and manifest entry stay.
 */
export class LiveChanges {
    private readonly reaches = new Map<string, number>();

    /** Landing ankle along the loop's travel, in field meters. */
    landingReach = (name: string): number | undefined => {
        const cached = this.reaches.get(name);
        if (cached !== undefined) return cached;
        const entry = this.entryOf(name);
        const clip = this.clips.get(name);
        if (!clip || !entry) return undefined;
        const rig = (this.rig ??= new LiveRig(this.scene));
        const { joints } = rig.sample(clip, 0, 0);
        const [dx, dz] = entry.dir ?? [0, 1];
        const ankle = J.l_ankle * 3;
        const reach =
            (dx * joints[ankle] + dz * joints[ankle + 2]) * (entry.height ?? 1);
        this.reaches.set(name, reach);
        return reach;
    };

    private rig: LiveRig | null = null;
    private calibrated = false;
    /** Every change built so far: its result, or null when it didn't hold up. */
    private readonly made = new Map<string, LiveChange | null>();
    /** The changes whose clips are kept, oldest first. */
    private readonly kept = new Set<string>();
    private readonly entryByName = new Map<string, ManifestClip>();
    private indexedEntries = 0;
    /** Each change's measures, kept or not (`changeQuality`). */
    readonly quality = new Map<string, ChangeQuality>();
    /**
     * How each change kept came out: `straight` (the body straight across and
     * the swinging foot the shortest way), `body` (the body straight, the foot
     * on its own track), `part` (the body part of the way to the line,
     * `PART_WAY`), `tight` (straight, the knees closer: `KNEES_TIGHT`) or `round` (both as the two moves' lines go).
     */
    readonly path = new Map<
        string,
        "straight" | "body" | "part" | "tight" | "round"
    >();
    /**
     * The body goes straight across a change while the feet keep their spots
     * (`ChangeOptions.straight`). Off only to compare with om-pose's own
     * `change_` clips, which follow the two moves' lines.
     */
    straight = true;
    /** How many built clips to keep on the CPU ({@link KEEP_BUILT}). */
    keep = KEEP_BUILT;
    /** Changes built so far, again ones included: the cost to watch. */
    builds = 0;

    constructor(
        private readonly scene: THREE.Object3D,
        private readonly clips: Map<string, THREE.AnimationClip>,
        private readonly manifest: Manifest,
    ) {}

    private entries(): ManifestClip[] {
        return Array.isArray(this.manifest)
            ? this.manifest
            : this.manifest.clips;
    }

    private entryOf(n: string | null): ManifestClip | undefined {
        if (!n) return undefined;
        const list = this.entries();
        if (list.length < this.indexedEntries) {
            this.entryByName.clear();
            this.indexedEntries = 0;
        }
        while (this.indexedEntries < list.length) {
            const c = list[this.indexedEntries++];
            if (!this.entryByName.has(c.name)) this.entryByName.set(c.name, c);
        }
        return this.entryByName.get(n);
    }

    /**
     * The clip a live change's name says, built if it isn't kept: a right-
     * foot move's mirrored row bakes from its partner (`mirrorName`).
     */
    clipFor = (name: string): THREE.AnimationClip | undefined => {
        if (!this.build(name)) return undefined;
        return this.clips.get(name);
    };

    /**
     * Names the change the planner asks for, building nothing: its clip's
     * name and the leg turn left over. Always a name, even for a change known
     * not to hold up: its performers keep the swap (the site's stand-in),
     * whether their plan was made before or after the build failed. A
     * right-foot move plays its partner mirrored; the bake builds both.
     */
    request = (r: LiveChangeRequest): LiveChange => {
        const key = liveName(r);
        const qa = Math.round(r.yawA / LIVE_YAW_STEP) * LIVE_YAW_STEP;
        const qb = Math.round(r.yawB / LIVE_YAW_STEP) * LIVE_YAW_STEP;
        return { name: key, residual: [r.yawA - qa, r.yawB - qb] };
    };

    /** The manifest entry of clip `name`, a built change's too: its root travel. */
    entry(name: string): ManifestClip | undefined {
        return this.entryOf(name);
    }

    /** Takes the entry of a change built on another thread, as building it here adds it. */
    adopt(entry: ManifestClip): void {
        if (!this.entryOf(entry.name)) this.entries().push(entry);
    }

    /** Whether `name` was built and didn't hold up (its performers keep the swap). */
    failed(name: string): boolean {
        return this.made.get(name) === null;
    }

    /** Whether `name` is built and its clip kept: baking it builds nothing. */
    isKept(name: string): boolean {
        return this.kept.has(name);
    }

    /** Whether `name` was ever built (its manifest entry is there), kept or not. */
    wasBuilt(name: string): boolean {
        return !!this.made.get(name);
    }

    /**
     * The change `name` names (`liveName`), built if its clip isn't kept
     * (about 25 ms): null when it doesn't hold up or a loop isn't loaded.
     */
    build(name: string): LiveChange | null {
        const had = this.made.get(name);
        if (had === null) return null;
        if (had && this.kept.has(name)) {
            // the most recently used is let go last
            this.kept.delete(name);
            this.kept.add(name);
            return had;
        }
        const r = parseLiveName(name);
        if (!r) return null;
        let out: LiveChange | null = null;
        try {
            this.builds++;
            out = this.make(r, name);
        } catch (e) {
            // eslint-disable-next-line no-console -- the plan swaps instead; say why
            console.warn(`3D View: live change ${name} failed`, e);
        }
        this.made.set(name, out);
        if (out) {
            this.kept.add(name);
            this.letGo();
        }
        return out;
    }

    /** Lets the oldest kept clips go, past `keep`. */
    private letGo(): void {
        for (const name of this.kept) {
            if (this.kept.size <= this.keep) return;
            this.kept.delete(name);
            this.clips.delete(name);
        }
    }

    private make(r: LiveChangeRequest, key: string): LiveChange | null {
        const entry = (n: string | null) => this.entryOf(n);
        const ca = this.clips.get(r.a);
        const cb = this.clips.get(r.b);
        const ca2 = r.a2 ? this.clips.get(r.a2) : null;
        const cb2 = r.b2 ? this.clips.get(r.b2) : null;
        const ea = entry(r.a);
        const eb = entry(r.b);
        if (!ca || !cb || !ea || !eb) return null;
        if (
            (r.a2 && (!ca2 || !entry(r.a2))) ||
            (r.b2 && (!cb2 || !entry(r.b2)))
        )
            return null;
        const rig = (this.rig ??= new LiveRig(this.scene));
        if (!this.calibrated) {
            const loop =
                this.clips.get(`8to5${r.a.match(/-h\d+$/)?.[0] ?? ""}`) ?? ca;
            rig.calibrate(loop);
            this.calibrated = true;
        }
        const h = ea.height ?? 1;
        const qa = Math.round(r.yawA / LIVE_YAW_STEP) * LIVE_YAW_STEP;
        const qb = Math.round(r.yawB / LIVE_YAW_STEP) * LIVE_YAW_STEP;
        // a loop as it plays: one clip, or two sizes blended (the shader blends them)
        const loopFrames = (
            clip: THREE.AnimationClip,
            clip2: THREE.AnimationClip | null | undefined,
            w: number,
            yaw: number,
        ): { frames: Frames; s: Sampled[] } => {
            const counts = Math.round(clip.duration / COUNT_S);
            const s = Array.from({ length: counts * SPC }, (_, i) => {
                const t = (i / SPC) * COUNT_S;
                const x = rig.sample(clip, t, yaw);
                if (!clip2 || w <= 0) return x;
                const y = rig.sample(clip2, t, yaw);
                return {
                    pos: x.pos.map((p, k) => p.lerp(y.pos[k], w)),
                    rot: x.rot.map((q, k) => q.slerp(y.rot[k], w)),
                    world: x.world.map((q, k) => q.slerp(y.world[k], w)),
                    joints: x.joints.map((v, k) => v + (y.joints[k] - v) * w),
                };
            });
            return { frames: s.map((x) => x.joints), s };
        };
        const A = loopFrames(ca, ca2, r.wa, qa);
        const B = loopFrames(cb, cb2, r.wb, qb);
        const travel = (
            e: ManifestClip,
            e2: ManifestClip | undefined,
            w: number,
            yaw: number,
        ): [number, number] => {
            const of = (c: ManifestClip) => {
                const d = c.dir ?? [0, 1];
                const s = (c.step_m ?? 0) / (c.height ?? 1);
                return [d[0] * s, d[1] * s];
            };
            const [x0, z0] = of(e);
            const [x1, z1] = e2 && w > 0 ? of(e2) : [x0, z0];
            const x = x0 + (x1 - x0) * w;
            const z = z0 + (z1 - z0) * w;
            // the legs' turn turns the travel with them
            return [
                x * Math.cos(yaw) + z * Math.sin(yaw),
                -x * Math.sin(yaw) + z * Math.cos(yaw),
            ];
        };
        const ta = travel(ea, entry(r.a2), r.wa, qa);
        const tb = travel(eb, entry(r.b2), r.wb, qb);
        // Straight across first, the swinging foot the shortest way. Where that
        // doesn't hold up, the foot keeps its own track (the knees would pass
        // through each other), or failing that the shortest way with the knees
        // closer than a change is otherwise let (`KNEES_TIGHT`). Where the
        // standing leg can't reach from the line, the body goes as far toward
        // it as the legs allow (`PART_WAY`), and only last rounds the corner
        // as the two moves' lines go. Asked to round the corner, the foot's
        // own track (up its line to the planted foot, then out) comes first.
        const feet = r.corner ? [false, true] : [true, false];
        type Try = [number, boolean, number, number];
        const both = (part: number, tracks = 0): Try[] =>
            feet.map((short) => [part, short, KNEES_MIN, tracks]);
        // A planted foot let go early goes the shortest way first, with the
        // knees closer before it drifts (owner, 2026-12-03); where the legs
        // still can't pass it goes half way, then all the way, out to the
        // loops' tracks (`ChangeOptions.tracks`).
        const tries: Try[] = !this.straight
            ? [[0, false, KNEES_MIN, 1]]
            : [
                  ...RELEASE_TRACKS.flatMap((tr): Try[] => [
                      ...both(1, tr),
                      [1, true, KNEES_TIGHT, tr],
                  ]),
                  ...PART_WAY.flatMap((p) => both(p)),
                  [0, false, KNEES_MIN, 0],
              ];
        let change: ReturnType<typeof changeStep> | null = null;
        for (const [straight, shortFoot, knees, tracks] of tries) {
            const made = changeStep(
                rig.rest,
                A.frames,
                B.frames,
                ta,
                tb,
                r.fromCount,
                {
                    samples: SPC,
                    corner: r.corner ? ta : null,
                    straight,
                    shortFoot,
                    tracks,
                },
            );
            const quality = changeQuality(
                made,
                A.frames,
                B.frames,
                ta,
                tb,
                r.fromCount,
                SPC,
            );
            this.quality.set(key, quality);
            if (changeHoldsUp(quality, knees)) {
                change = made;
                this.path.set(
                    key,
                    straight === 0
                        ? "round"
                        : straight < 1
                          ? "part"
                          : knees < KNEES_MIN
                            ? "tight"
                            : shortFoot
                              ? "straight"
                              : "body",
                );
                break;
            }
        }
        if (!change) return null;
        const n = SPC;
        const sA = r.fromCount === 1 ? 0 : n;
        const TB = B.s.length;
        const eB = (sA + n) % TB;
        const nb = rig.bones.length;
        const poses = change.frames.map((f, k) => {
            const w = easeW(k / n);
            return rig.retarget(
                f,
                A.s[(sA + k) % A.s.length],
                B.s[(((eB - n + k) % TB) + TB) % TB],
                w,
            );
        });
        // the ends exactly the loops': the retarget's difference there eased out
        const startA = A.s[sA % A.s.length];
        const endB = B.s[eB];
        const times = Float32Array.from(
            { length: n + 1 },
            (_, k) => (k / n) * COUNT_S,
        );
        const tracks: THREE.KeyframeTrack[] = [];
        for (let i = 0; i < nb; i++) {
            const d0 = poses[0].rot[i].clone().invert().multiply(startA.rot[i]);
            const d1 = poses[n].rot[i].clone().invert().multiply(endB.rot[i]);
            const p0 = startA.pos[i].clone().sub(poses[0].pos[i]);
            const p1 = endB.pos[i].clone().sub(poses[n].pos[i]);
            const qv = new Float32Array((n + 1) * 4);
            const pv = new Float32Array((n + 1) * 3);
            let prev: THREE.Quaternion | null = null;
            for (let k = 0; k <= n; k++) {
                const w = easeW(k / n);
                const id = new THREE.Quaternion();
                const c = id
                    .clone()
                    .slerp(d0, 1 - w)
                    .multiply(id.clone().slerp(d1, w));
                const q = poses[k].rot[i].clone().multiply(c).normalize();
                if (prev && prev.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
                prev = q;
                q.toArray(qv, k * 4);
                poses[k].pos[i]
                    .clone()
                    .add(p0.clone().multiplyScalar(1 - w))
                    .add(p1.clone().multiplyScalar(w))
                    .toArray(pv, k * 3);
            }
            const bn = name(rig.bones[i]);
            tracks.push(
                new THREE.QuaternionKeyframeTrack(
                    `${bn}.quaternion`,
                    Array.from(times),
                    Array.from(qv),
                ),
            );
            tracks.push(
                new THREE.VectorKeyframeTrack(
                    `${bn}.position`,
                    Array.from(times),
                    Array.from(pv),
                ),
            );
        }
        const clip = new THREE.AnimationClip(key, COUNT_S, tracks);
        const root_x = change.root.map((p) =>
            round5((p[0] - change.root[0][0]) * h),
        );
        const root_z = change.root.map((p) =>
            round5((p[1] - change.root[0][1]) * h),
        );
        // built again after its clip was let go: the entry is the same
        if (!this.entryOf(key))
            this.entries().push({
                name: key,
                base: key,
                height: h,
                step_m: 0,
                loop: false,
                root_x,
                root_z,
                live: true,
            });
        this.clips.set(key, clip);
        return { name: key, residual: [r.yawA - qa, r.yawB - qb] };
    }
}

const round5 = (x: number) => Math.round(x * 1e5) / 1e5;
const easeW = (x: number) => {
    const t = Math.min(Math.max(x, 0), 1);
    return t * t * t * (t * (6 * t - 15) + 10);
};

export { LiveRig };
