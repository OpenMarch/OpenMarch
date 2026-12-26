import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { bakeClips } from "../instanced-marchers.js";
import { bakeChannels } from "../channelBake";
import { bakeImage, readBone, readTurnData } from "../bakeFormat";
import { hold } from "@/view3d/core/instruments/holds";
import { SHOULDER_R, elbowFor } from "@/view3d/core/instruments/arm";
import { holdOf } from "@/view3d/core/guard";
import { sampleChange } from "@/view3d/core/guard/sample";
import {
    armHold,
    armHoldOf,
    holdRowName,
} from "@/view3d/window/performers/marchers/hornRows";
import { restoreStillPose } from "@/view3d/window/performers/marchers/stillPose";

const root = path.resolve(__dirname, "../../assets/om-pose");

async function gltf(file: string) {
    const b = fs.readFileSync(path.join(root, file));
    const ab = new ArrayBuffer(b.byteLength);
    new Uint8Array(ab).set(b);
    return new GLTFLoader().parseAsync(ab, "");
}

async function fixture() {
    const body = await gltf("bodies/neutral-average.glb");
    let mesh: THREE.SkinnedMesh | null = null;
    body.scene.traverse((o) => {
        if ((o as THREE.SkinnedMesh).isSkinnedMesh)
            mesh = o as THREE.SkinnedMesh;
    });
    const clips = new Map<string, THREE.AnimationClip>();
    for (const c of restoreStillPose(
        (await gltf("clips/clips-h100.glb")).animations,
    ))
        clips.set(c.name, c);
    return { scene: body.scene, mesh: mesh! as THREE.SkinnedMesh, clips };
}

/** Bone `bone`'s matrix in row `row` of a bake laid out `bones` wide. */
function boneAt(
    data: Float32Array,
    width: number,
    layout: { rowsPerColumn: number; bones: number },
    row: number,
    bone: number,
) {
    return new THREE.Matrix4().fromArray(
        readBone(
            { data, width, rowsPerColumn: layout.rowsPerColumn },
            layout.bones,
            row,
            bone,
        ),
    );
}

describe("bakeChannels", () => {
    it("samples a Feet row as om-pose's bakeClips does, bone for bone", async () => {
        const f = await fixture();
        const feet = {
            attention: f.clips.get("attention")!,
            "8to5": f.clips.get("8to5")!,
        };
        const ours = bakeChannels(f.scene, { feet });
        const theirs = bakeClips(THREE, f.scene, feet);
        const a = ours.texture.image.data as Float32Array;
        const b = theirs.texture.image.data as Float32Array;
        let worst = 0;
        for (const name of Object.keys(feet)) {
            expect(ours.rows[name].frames).toBe(theirs.rows[name].frames);
            for (let i = 0; i <= ours.rows[name].frames; i++)
                for (let bone = 0; bone < theirs.bones; bone++) {
                    const m = boneAt(
                        a,
                        ours.layout.width,
                        ours.layout,
                        ours.rows[name].row + i,
                        bone,
                    ).elements;
                    const n = boneAt(
                        b,
                        theirs.texture.image.width,
                        {
                            rowsPerColumn: theirs.rowsPerColumn,
                            bones: theirs.bones,
                        },
                        theirs.rows[name].row + i,
                        bone,
                    ).elements;
                    for (let k = 0; k < 16; k++)
                        worst = Math.max(worst, Math.abs(m[k] - n[k]));
                }
        }
        // the root's bottom row holds the leg turn's data in both
        expect(worst).toBeLessThan(1e-6);
    });

    it("bakes a hold as one Horn row whose prop bone holds the instrument where the hold places it", async () => {
        const f = await fixture();
        const h = hold("trumpet", "carry");
        const bake = bakeChannels(f.scene, {
            feet: { attention: f.clips.get("attention")! },
            horn: [
                {
                    name: holdRowName("brass:carry"),
                    from: armHold(f.mesh.skeleton, "trumpet", "carry"),
                },
            ],
        });
        const row = bake.rows[holdRowName("brass:carry")];
        expect(row).toMatchObject({ frames: 1, channel: "horn" });
        const prop = boneAt(
            bake.texture.image.data as Float32Array,
            bake.layout.width,
            bake.layout,
            row.row,
            bake.propBone,
        );
        // holds.ts: the instrument's origin, its bell along bellAxis
        const origin = new THREE.Vector3().applyMatrix4(prop);
        expect(
            origin.distanceTo(new THREE.Vector3(...h.instrument.origin)),
        ).toBeLessThan(1e-4);
        const bell = new THREE.Vector3(0, 0, 1).applyMatrix4(prop).sub(origin);
        expect(
            bell.distanceTo(new THREE.Vector3(...h.instrument.bellAxis)),
        ).toBeLessThan(1e-4);
    });

    it("bakes a prop path in body space as the prop bone, in place of the hand and grip", async () => {
        const f = await fixture();
        const up = armHold(f.mesh.skeleton, "trumpet", "up");
        // a prop rising 2 m over the row, in body space
        const bake = bakeChannels(f.scene, {
            feet: { attention: f.clips.get("attention")! },
            horn: [
                {
                    name: "toss",
                    from: up,
                    frames: 4,
                    propPath: (u) =>
                        new THREE.Matrix4().makeTranslation(0, 2 * u, 0),
                },
            ],
        });
        const row = bake.rows.toss;
        expect(row.frames).toBe(4);
        const data = bake.texture.image.data as Float32Array;
        for (const [i, y] of [
            [0, 0],
            [2, 1],
            [4, 2],
        ]) {
            const m = boneAt(
                data,
                bake.layout.width,
                bake.layout,
                row.row + i,
                bake.propBone,
            );
            expect(m.elements[13]).toBeCloseTo(y, 6);
            expect(m.elements[12]).toBeCloseTo(0, 6);
        }
    });

    it("bakes a sampled row frame by frame", async () => {
        const f = await fixture();
        const { skeleton } = f.mesh;
        const [from, to] = [
            holdOf("rifle", "up"),
            holdOf("rifle", "rifle.vertical"),
        ];
        const frames = 6;
        let calls = 0;
        const bake = bakeChannels(f.scene, {
            feet: { attention: f.clips.get("attention")! },
            horn: [
                {
                    name: "sampled",
                    from: armHoldOf(skeleton, from),
                    frames,
                    at: (u) => {
                        calls++;
                        return armHoldOf(skeleton, sampleChange(from, to, u));
                    },
                },
            ],
        });
        const row = bake.rows.sampled;
        expect(row).toMatchObject({ frames, channel: "horn" });
        // once a frame, the closing one too: linear in the row's length
        expect(calls).toBe(frames + 1);
        const data = bake.texture.image.data as Float32Array;
        const handR = bake.boneNames.indexOf("DEF-handR");
        const hands: THREE.Vector3[] = [];
        for (let i = 0; i <= frames; i++) {
            const want = sampleChange(from, to, i / frames).instrument;
            const prop = boneAt(
                data,
                bake.layout.width,
                bake.layout,
                row.row + i,
                bake.propBone,
            );
            const origin = new THREE.Vector3().applyMatrix4(prop);
            expect(
                origin.distanceTo(new THREE.Vector3(...want.origin)),
            ).toBeLessThan(1e-4);
            const axis = new THREE.Vector3(0, 0, 1)
                .applyMatrix4(prop)
                .sub(origin);
            expect(
                axis.distanceTo(
                    new THREE.Vector3(...want.bellAxis).normalize(),
                ),
            ).toBeLessThan(1e-4);
            hands.push(
                new THREE.Vector3(0, 1.2, 0).applyMatrix4(
                    boneAt(
                        data,
                        bake.layout.width,
                        bake.layout,
                        row.row + i,
                        handR,
                    ),
                ),
            );
        }
        // the arms are posed per frame too: the hand goes with the piece
        expect(hands[0].distanceTo(hands[frames])).toBeGreaterThan(0.05);
        expect(hands[0].distanceTo(hands[3])).toBeGreaterThan(0.02);
    });

    it("puts the prop at the hold's piece frame even when the right hand is elsewhere", async () => {
        const f = await fixture();
        const { skeleton } = f.mesh;
        const up = holdOf("rifle", "up");
        // the right hand off the piece, down by the side (the piece in the air)
        const free = {
            ...up,
            right: {
                elbow: elbowFor(SHOULDER_R, [-0.26, 1, 0.04], [-1, -0.5, 0]),
                wrist: [-0.26, 1, 0.04],
                fingers: [0, -1, 0],
            },
            instrument: { ...up.instrument, origin: [0.1, 2.5, 0.4] },
        } satisfies typeof up;
        const bake = bakeChannels(f.scene, {
            feet: { attention: f.clips.get("attention")! },
            horn: [{ name: "free", from: armHoldOf(skeleton, free) }],
        });
        const data = bake.texture.image.data as Float32Array;
        const at = (bone: number) =>
            boneAt(
                data,
                bake.layout.width,
                bake.layout,
                bake.rows.free.row,
                bone,
            );
        const prop = at(bake.propBone);
        const origin = new THREE.Vector3().applyMatrix4(prop);
        expect(
            origin.distanceTo(new THREE.Vector3(0.1, 2.5, 0.4)),
        ).toBeLessThan(1e-4);
        const axis = new THREE.Vector3(0, 0, 1).applyMatrix4(prop).sub(origin);
        expect(
            axis.distanceTo(
                new THREE.Vector3(...up.instrument.bellAxis).normalize(),
            ),
        ).toBeLessThan(1e-4);
        // and the hand is where the hold has it, well away from the piece
        const handR = bake.boneNames.indexOf("DEF-handR");
        const bind = skeleton.boneInverses[handR].clone().invert();
        const wrist = new THREE.Vector3()
            .setFromMatrixPosition(bind)
            .applyMatrix4(at(handR));
        expect(
            wrist.distanceTo(new THREE.Vector3(-0.26, 1, 0.04)),
        ).toBeLessThan(0.02);
        expect(wrist.distanceTo(origin)).toBeGreaterThan(1);
    });

    it("gives a Feet row's prop bone the right hand's matrix", async () => {
        const f = await fixture();
        const bake = bakeChannels(f.scene, {
            feet: { "8to5": f.clips.get("8to5")! },
        });
        const handR = bake.boneNames.indexOf("DEF-handR");
        const data = bake.texture.image.data as Float32Array;
        for (const i of [0, 7, 30]) {
            const r = bake.rows["8to5"].row + i;
            expect(
                boneAt(data, bake.layout.width, bake.layout, r, bake.propBone)
                    .elements,
            ).toEqual(
                boneAt(data, bake.layout.width, bake.layout, r, handR).elements,
            );
        }
    });
});

describe("a hold row composed onto a Feet clip", () => {
    it("draws what om-pose's bake of the clip in that hold drew, every bone, turned or not", async () => {
        const { composeSlot, composeSetupOf } = await import("../composeMath");
        const { emptyState, writeChannelState, writeFeetState } =
            await import("../channelState");
        const { holdClip, poseArms } =
            await import("@/view3d/window/performers/marchers/armPose");
        const f = await fixture();
        const clip = f.clips.get("8to5")!;
        const ours = bakeChannels(f.scene, {
            feet: { "8to5": clip },
            horn: [
                {
                    name: "hold:trumpet:up",
                    from: armHold(f.mesh.skeleton, "trumpet", "up"),
                },
            ],
        });
        // the independent source: today's clip baked with the hold's arms
        const pose = poseArms(f.mesh.skeleton, hold("trumpet", "up"));
        const theirs = bakeClips(THREE, f.scene, {
            held: holdClip(clip, pose, "held"),
        });
        const setup = composeSetupOf(ours.boneNames, ours.turn);
        const anim = bakeImage(ours);
        const state = emptyState(1);
        const h = ours.rows["hold:trumpet:up"];
        writeChannelState(state, 0, "horn", {
            row: h.row,
            frames: h.frames,
            counts: h.counts,
            phase: 0,
            rate: 1,
            once: false,
        });
        const out = new Float32Array(ours.bones * 16);
        const old = theirs.texture.image.data as Float32Array;
        let worst = 0;
        for (const legYaw of [0, 0.6]) {
            writeFeetState(state, 0, {
                row: ours.rows["8to5"],
                legYaw,
            });
            for (const i of [0, 9, 17, 29]) {
                // the clock at sample i of the one-count clip
                composeSlot(anim, setup, state, 0, i / 30, out, 0);
                for (let bone = 0; bone < theirs.bones; bone++) {
                    const m = boneAt(
                        old,
                        theirs.texture.image.width,
                        {
                            rowsPerColumn: theirs.rowsPerColumn,
                            bones: theirs.bones,
                        },
                        theirs.rows.held.row + i,
                        bone,
                    ).elements;
                    // om-pose turns a bone the same way, as a sum per class
                    const want = turnedLikeOmPose(m, bone, legYaw, ours, i);
                    for (let k = 0; k < 16; k++)
                        worst = Math.max(
                            worst,
                            Math.abs(out[bone * 16 + k] - want[k]),
                        );
                }
            }
        }
        expect(worst).toBeLessThan(2e-5);
    });
});

/**
 * om-pose's per-class leg turn on one bone of an old bake row (its shader's
 * LEG TURN, written out again here from instanced-marchers.js), the turn's
 * data read from that row of our bake (the same clip's Feet row).
 */
function turnedLikeOmPose(
    m: number[],
    bone: number,
    t: number,
    bake: ReturnType<typeof bakeChannels>,
    sample: number,
): number[] {
    if (t === 0 || !bake.turn) return m;
    const img = bakeImage(bake);
    const turn = bake.turn;
    const w = (k: number) =>
        readTurnData(
            img,
            bake.bones,
            bake.rows["8to5"].row + sample,
            turn.root,
            k,
        );
    const h = new THREE.Vector3(w(0), 0, w(1));
    const a = w(2);
    const r = bake.turn.waist;
    const M = new THREE.Matrix4().fromArray(m);
    const cls = bake.turn.classes[bone];
    const yaw = (v: number) => new THREE.Matrix4().makeRotationY(v);
    const th = h.clone().applyMatrix4(yaw(t));
    if (cls === 1) return yaw(t).multiply(M).elements;
    if (cls === 2) {
        const tw =
            Math.atan2(r * Math.sin(a + t), 1 + r * Math.cos(a + t)) -
            Math.atan2(r * Math.sin(a), 1 + r * Math.cos(a));
        const out = yaw(tw).multiply(M);
        const d = th.clone().sub(h.clone().applyMatrix4(yaw(tw)));
        out.elements[12] += d.x;
        out.elements[14] += d.z;
        return out.elements;
    }
    M.elements[12] += th.x - h.x;
    M.elements[14] += th.z - h.z;
    return M.elements;
}
