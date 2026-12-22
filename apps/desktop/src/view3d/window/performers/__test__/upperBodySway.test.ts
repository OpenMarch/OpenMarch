// @vitest-environment node
import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { beforeAll, describe, expect, it } from "vitest";
import { bakeChannels, type ChannelBake } from "@/view3d/render/channelBake";
import {
    composeSetupOf,
    composeSlot,
    type ComposeSetup,
} from "@/view3d/render/composeMath";
import {
    stateFloats,
    writeChannelState,
    writeFeetState,
    writeUpperShift,
} from "@/view3d/render/channelState";
import { batteryModel } from "@/view3d/core/instruments/battery";
import { holdId } from "@/view3d/core/instruments/holds";
import {
    eventIndexAt,
    planMarcher,
    plannedClips,
    type MarcherPlan,
} from "@/view3d/core/marchers/planner";
import type { Manifest } from "@/view3d/render/step-blend.js";
import { hornRowSpec, holdRowName } from "../marchers/hornRows";
import { INSTRUMENT_BONE_NAMES } from "../marchers/instrumentGeometry";
import { clipForBake } from "../marchers/marcherBodies";
import { platformRig } from "../marchers/platformClip";
import { prepBase } from "../marchers/platformClip";
import { restoreStillPose } from "../marchers/stillPose";
import { ClipSet } from "../marchers/useMarcherBodies";
import { feetPlayOf, upperBodySway } from "../marchers/upperBodySway";
import { bakeImage } from "@/view3d/render/bakeFormat";

const root = path.resolve(__dirname, "../../../assets/om-pose");
const json = (file: string) =>
    JSON.parse(fs.readFileSync(path.join(root, file), "utf8")) as {
        clips: unknown[];
    };
async function gltf(file: string) {
    const b = fs.readFileSync(path.join(root, file));
    const ab = new ArrayBuffer(b.byteLength);
    new Uint8Array(ab).set(b);
    return new GLTFLoader().parseAsync(ab, "");
}

const STEP = 0.5715; // 8 to 5
const HOLD = holdRowName(holdId("bass", "carry"));

/** Drill positions: K counts, still for 2, then `steps` steps of `step` m toward `dir` (radians, 0 = +z). */
function drill(K: number, steps: number, step: number, dir: number) {
    const pos = new Float64Array((K + 1) * 2);
    for (let b = 0; b <= K; b++) {
        const n = Math.min(Math.max(b - 2, 0), steps);
        pos[b * 2] = n * step * Math.sin(dir);
        pos[b * 2 + 1] = n * step * Math.cos(dir);
    }
    return pos;
}

describe("a drummer's upper body glides over the march", () => {
    let scene: THREE.Object3D;
    let skeleton: THREE.Skeleton;
    let clips: ClipSet;
    let manifest: Manifest;

    beforeAll(async () => {
        const body = await gltf("bodies/neutral-average.glb");
        body.scene.traverse((o) => {
            if ((o as THREE.SkinnedMesh).isSkinnedMesh)
                skeleton = (o as THREE.SkinnedMesh).skeleton;
        });
        scene = body.scene;
        const crab = json("crab/manifest.json");
        clips = new ClipSet(
            [
                ...restoreStillPose(
                    (await gltf("clips/clips-h100.glb")).animations,
                ),
                ...restoreStillPose(
                    (await gltf("crab/clips-h100.glb")).animations,
                ),
            ],
            crab as Manifest,
        );
        const base = json("manifest.json");
        manifest = {
            ...base,
            clips: [...base.clips, ...crab.clips],
        } as Manifest;
    });

    /** Everything the composer needs for `plan`'s rows, with the bass drum held. */
    function bakeFor(plan: MarcherPlan) {
        const rig = platformRig(skeleton);
        const named: Record<string, THREE.AnimationClip> = {};
        for (const n of plannedClips([plan])) {
            const c = clips.get(n) ?? clips.get(prepBase(n));
            if (c) named[n] = c;
        }
        const feet: Record<string, THREE.AnimationClip> = {};
        for (const n of Object.keys(named))
            feet[n] = clipForBake(n, named, "left", rig);
        const bake = bakeChannels(scene, {
            feet,
            horn: [hornRowSpec(HOLD, skeleton)!],
        });
        return { bake, setup: composeSetupOf(bake.boneNames, bake.turn) };
    }

    /**
     * Points that move as the bass drum does: points on the bone its pieces
     * ride, out where the drum sits; and the chest (DEF-spine.003) at its
     * joint. Bind space, metres.
     */
    function probes(setup: ComposeSetup) {
        const at = (bone: number, dx: number, dy: number, dz: number) => {
            const p = new THREE.Vector3()
                .setFromMatrixPosition(
                    skeleton.boneInverses[bone].clone().invert(),
                )
                .add(new THREE.Vector3(dx, dy, dz));
            return { bone, p };
        };
        const w = skeleton.bones.findIndex(
            (b) => b.name === INSTRUMENT_BONE_NAMES[batteryModel("bass").bone!],
        );
        return {
            drum: [
                at(w, 0, 0, 0),
                at(w, 0, 0, 0.3),
                at(w, 0, 0, -0.3),
                at(w, 0.3, 0, 0),
                at(w, -0.3, 0, 0),
                at(w, 0, 0.3, 0.3),
                at(w, 0, 0.3, -0.3),
            ],
            chest: [at(setup.anchorHorn, 0, 0, 0)],
        };
    }

    /**
     * How far the drum and the chest wander over plan clock c0..c1, per axis,
     * in metres: the widest range of any of their probe points.
     */
    function sway(
        plan: MarcherPlan,
        { bake, setup }: { bake: ChannelBake; setup: ComposeSetup },
        c0: number,
        c1: number,
        glide: boolean,
    ) {
        const state = new Float32Array(stateFloats(1));
        const h = bake.rows[HOLD];
        writeChannelState(state, 0, "horn", {
            ...h,
            phase: 0,
            rate: 1,
            once: false,
        });
        writeChannelState(state, 0, "body", null);
        const anim = bakeImage(bake);
        const out = new Float32Array(setup.bones * 16);
        const shift: [number, number, number] = [0, 0, 0];
        const groups = probes(setup);
        const ranges = Object.fromEntries(
            Object.entries(groups).map(([k, pts]) => [
                k,
                pts.map(() => ({
                    lo: [Infinity, Infinity, Infinity],
                    hi: [-Infinity, -Infinity, -Infinity],
                })),
            ]),
        );
        const m = new THREE.Matrix4();
        const v = new THREE.Vector3();
        for (let c = c0; c <= c1; c += 1 / 30) {
            const play = feetPlayOf(
                plan.events[eventIndexAt(plan, c)],
                bake.rows,
                c,
                0,
            )!;
            writeFeetState(state, 0, play);
            if (glide)
                upperBodySway(
                    plan,
                    c,
                    bake.rows,
                    anim,
                    bake.bones,
                    setup.anchorHorn,
                    0,
                    shift,
                );
            writeUpperShift(state, 0, shift[0], shift[1], shift[2]);
            composeSlot(anim, setup, state, 0, c, out, 0);
            for (const [k, pts] of Object.entries(groups))
                pts.forEach(({ bone, p }, i) => {
                    m.fromArray(out, bone * 16);
                    v.copy(p).applyMatrix4(m);
                    const r = ranges[k][i];
                    [v.x, v.y, v.z].forEach((x, a) => {
                        r.lo[a] = Math.min(r.lo[a], x);
                        r.hi[a] = Math.max(r.hi[a], x);
                    });
                });
        }
        const widest = (k: string): [number, number, number] =>
            [0, 1, 2].map((a) =>
                Math.max(...ranges[k].map((r) => r.hi[a] - r.lo[a])),
            ) as [number, number, number];
        return { drum: widest("drum"), chest: widest("chest") };
    }

    it("holds a bass drum facing side 2 still while it marches forward up the field", () => {
        // facing side 2 and traveling toward it: the plain march, not a crab
        const plan = planMarcher({
            manifest,
            heightClass: 1 as never,
            heading: Math.PI / 2,
            positions: drill(16, 12, STEP, Math.PI / 2),
            bpm: new Float64Array(16).fill(120),
            crab: true,
        });
        expect(
            plan.events.some((e) => e.kind === "loop" && e.clip === "8to5"),
        ).toBe(true);
        const baked = bakeFor(plan);
        // the steady march, away from the step off and the halt
        const still = sway(plan, baked, 5, 11, false);
        const glided = sway(plan, baked, 5, 11, true);
        // the march sways the drum side to side and bobs it...
        expect(still.drum[0]).toBeGreaterThan(0.01);
        expect(still.drum[1]).toBeGreaterThan(0.01);
        // ...and gliding holds the drum and the chest within a few millimeters
        for (const part of [glided.drum, glided.chest]) {
            expect(part[0]).toBeLessThan(0.003);
            expect(part[1]).toBeLessThan(0.004);
            expect(part[2]).toBeLessThan(0.003);
        }
    }, 60_000);

    it("leaves a crab step as it is: its upper body is already still", () => {
        const plan = planMarcher({
            manifest,
            heightClass: 1 as never,
            heading: 0,
            positions: drill(16, 12, STEP, Math.PI / 2),
            bpm: new Float64Array(16).fill(120),
            crab: true,
        });
        expect(plan.events.some((e) => e.clip.startsWith("crab"))).toBe(true);
        const baked = bakeFor(plan);
        const still = sway(plan, baked, 5, 11, false);
        const glided = sway(plan, baked, 5, 11, true);
        for (let k = 0; k < 3; k++) {
            expect(still.drum[k]).toBeLessThan(0.002);
            expect(glided.drum[k]).toBeLessThan(0.002);
        }
    }, 60_000);
});
