// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import * as THREE from "three";
import { cloneRig } from "@/view3d/render/instanced-marchers.js";
import {
    BAR_LEAN,
    footPoints,
    hipOf,
    isPosture,
    LEGS,
    PLIE_DEPTH,
    poseBetween,
    poseOf,
    poseThrough,
    type BodyPose,
    type Posture,
    type Rond,
} from "@/view3d/core/marchers/postures";
import { postureClip } from "../marchers/postureClip";
import { stageAssets } from "./silkStageAssets";

let scene: THREE.Object3D;
let standing: THREE.AnimationClip;

beforeAll(async () => {
    const assets = await stageAssets();
    standing = assets.clips.get("attention")!;
    scene = assets.body.scene;
});
const copy = () => cloneRig(THREE, scene) as THREE.Object3D;

type Joints = Record<string, THREE.Vector3>;
/** Where the row's joints are at each of `places` (0 to 1). */
function joints(clip: THREE.AnimationClip, places: readonly number[]) {
    const rig = copy();
    const mixer = new THREE.AnimationMixer(rig);
    const action = mixer.clipAction(clip);
    action.play();
    action.paused = true;
    return places.map((place): Joints => {
        action.time = place * clip.duration;
        mixer.update(0);
        rig.updateMatrixWorld(true);
        return Object.fromEntries(
            ["spine", "spine003", "spine006"]
                .concat(
                    ...["L", "R"].map((s) =>
                        ["thigh", "shin", "foot", "toe"].map((b) => b + s),
                    ),
                )
                .map((b) => [
                    b,
                    new THREE.Vector3().setFromMatrixPosition(
                        rig.getObjectByName(`DEF-${b}`)!.matrixWorld,
                    ),
                ]),
        );
    });
}
const held = (p: Posture, give = 0) =>
    joints(
        postureClip(standing, copy(), p, (u) => poseOf(p, u * 2 - 1)),
        [(give + 1) / 2],
    )[0];
const ROUND = [0, 45, 90, 135, 180, 225, 270, 315];
/** Every shape, its directions an eighth of the way round apart. */
const SHAPES: Posture[] = [
    "stand",
    ...["pos", "demi", "grand"].flatMap((k) =>
        ["1", "2", "3l", "3r", "4l", "4r", "5l", "5r", "6"].map((n) => k + n),
    ),
    "demi0",
    "grand0",
    ...["lunge", "bar", "kneel"].flatMap((k) =>
        ROUND.flatMap((d) => [`${k}${d}l`, `${k}${d}r`]),
    ),
];
const PLACES = Array.from({ length: 31 }, (_, i) => i / 30);
const v = (a: readonly number[]) => new THREE.Vector3(a[0], a[1], a[2]);

/** The rig is where the pose says, and nothing is in the ground. */
function checkRig(now: Joints, pose: BodyPose) {
    for (const [s, side] of [
        ["L", "left"],
        ["R", "right"],
    ] as const) {
        const { ankle, ball } = footPoints(pose[side], side);
        expect(now[`thigh${s}`].distanceTo(v(hipOf(pose, side)))).toBeLessThan(
            0.003,
        );
        expect(now[`foot${s}`].distanceTo(v(ankle))).toBeLessThan(0.004);
        expect(now[`toe${s}`].distanceTo(v(ball))).toBeLessThan(0.006);
        // the kneecap is about 5 cm in front of the joint
        expect(now[`shin${s}`].y).toBeGreaterThan(0.045);
        expect(now[`toe${s}`].y).toBeGreaterThan(0.03);
    }
}

describe("the posture rows", () => {
    it("are asked for by names that are postures", () => {
        expect(SHAPES.filter((p) => !isPosture(p))).toEqual([]);
    });

    it("is the standing clip's stance when it stands", () => {
        const now = held("stand");
        const [rest] = joints(standing, [0]);
        for (const b of Object.keys(rest))
            expect(now[b].distanceTo(rest[b])).toBeLessThan(0.006);
    });

    it.each(SHAPES)("puts the legs where %s has them", (p) => {
        for (const give of [-1, -0.5, 0, 0.5, 1])
            checkRig(held(p, give), poseOf(p, give));
    });

    it("goes between any two with the feet where they are said to be", () => {
        const some = SHAPES.filter((_, i) => i % 5 === 0);
        for (const a of some)
            for (const b of some) {
                if (a === b) continue;
                const rows = joints(
                    postureClip(standing, copy(), "x", (u) =>
                        poseBetween(a, b, u),
                    ),
                    [...PLACES],
                );
                rows.forEach((now, k) =>
                    checkRig(now, poseBetween(a, b, PLACES[k])),
                );
            }
    });

    it.each(
        ["Out", "In"].flatMap((way) =>
            ["Groundl", "Groundr", "Airl", "Airr"].map(
                (rest) => `rond${way}${rest}` as Rond,
            ),
        ),
    )("takes the leg round as %s says, no toe in the ground", (rond) => {
        const rows = joints(
            postureClip(standing, copy(), rond, (u) => poseThrough(rond, u)),
            PLACES,
        );
        rows.forEach((now, k) => checkRig(now, poseThrough(rond, PLACES[k])));
    });

    it("bends a plié over both toes, the heels down", () => {
        const [now, rest] = [held("demi0"), held("stand")];
        expect(rest.spine.y - now.spine.y).toBeCloseTo(PLIE_DEPTH, 3);
        for (const s of ["L", "R"]) {
            expect(now[`foot${s}`].distanceTo(rest[`foot${s}`])).toBeLessThan(
                0.003,
            );
            // out the way the toes point
            const knee = now[`shin${s}`].clone().sub(now[`thigh${s}`]);
            const toe = now[`toe${s}`].clone().sub(now[`foot${s}`]);
            expect(Math.atan2(knee.x, knee.z)).toBeCloseTo(
                Math.atan2(toe.x, toe.z),
                0,
            );
        }
    });

    it("has each knee over its ankle, or a little past it, in a deep second", () => {
        const now = held("grand2");
        for (const s of ["L", "R"]) {
            const out =
                Math.abs(now[`shin${s}`].x) - Math.abs(now[`foot${s}`].x);
            expect(out).toBeGreaterThan(-0.02);
            expect(out).toBeLessThan(0.08);
        }
    });

    it.each(["demi2", "grand1", "pos5l", "lunge0l"])(
        "%s turns the whole leg out with the foot",
        (p) => {
            const pose = poseOf(p);
            for (const s of ["L", "R"] as const) {
                const side = s === "L" ? "left" : "right";
                const turned = pose[side].yaw - poseOf("stand")[side].yaw;
                const bone = (shape: Posture, name: string) => {
                    const rig = copy();
                    const clip = postureClip(standing, copy(), shape, () =>
                        poseOf(shape),
                    );
                    const mixer = new THREE.AnimationMixer(rig);
                    mixer.clipAction(clip).play();
                    mixer.update(0);
                    rig.updateMatrixWorld(true);
                    return rig
                        .getObjectByName(`DEF-${name}${s}`)!
                        .getWorldQuaternion(new THREE.Quaternion());
                };
                // the hinge of the knee, level across the leg however it bends
                const level = new THREE.Vector3(1, 0, 0).applyAxisAngle(
                    new THREE.Vector3(0, 1, 0),
                    poseOf("stand")[side].yaw,
                );
                const hinge = level
                    .clone()
                    .applyQuaternion(bone("stand", "shin").invert())
                    .applyQuaternion(bone(p, "shin"));
                const want = level.applyAxisAngle(
                    new THREE.Vector3(0, 1, 0),
                    turned,
                );
                // (seen from above: a leg that is out leans)
                expect(hinge.setY(0).angleTo(want)).toBeLessThan(0.35);
            }
        },
    );

    it("kneels on the right knee, the left foot flat where it stood", () => {
        const [now, rest] = [held("kneel0l"), held("stand")];
        expect(now.footL.distanceTo(rest.footL)).toBeLessThan(0.003);
        expect(now.shinR.y).toBeLessThan(0.075);
        // the back and the right thigh upright, the left shin too
        expect(Math.abs(now.shinR.z - now.thighR.z)).toBeLessThan(0.08);
        expect(Math.abs(now.shinL.z - now.footL.z)).toBeLessThan(0.12);
        expect(now.spine003.x).toBeCloseTo(rest.spine003.x, 3);
    });

    it.each([
        ["lunge90l", "L", "R"],
        ["lunge270r", "R", "L"],
    ] as const)(
        "%s: one knee bent, the other leg straight",
        (p, bent, long) => {
            const [now, rest] = [held(p), held("stand")];
            const reach = (s: string) =>
                now[`thigh${s}`].distanceTo(now[`foot${s}`]);
            expect(reach(long)).toBeGreaterThan(LEGS.reach * 0.995);
            expect(reach(bent)).toBeLessThan(LEGS.reach * 0.93);
            expect(
                now[`foot${long}`].distanceTo(rest[`foot${long}`]),
            ).toBeLessThan(0.003);
            // the back upright
            expect(now.spine003.x - now.spine.x).toBeCloseTo(0, 2);
        },
    );

    it.each([
        ["bar90l", "R", 1],
        ["bar270r", "L", -1],
    ] as const)("%s: one line from the head to the ground", (p, long, way) => {
        const now = held(p);
        const lean = (a: THREE.Vector3, b: THREE.Vector3) =>
            Math.atan2(way * (b.x - a.x), b.y - a.y);
        const deg = Math.PI / 180;
        expect(lean(now[`foot${long}`], now[`thigh${long}`])).toBeCloseTo(
            BAR_LEAN,
            2,
        );
        expect(
            Math.abs(lean(now[`foot${long}`], now.spine006) - BAR_LEAN),
        ).toBeLessThan(5 * deg);
    });
});
