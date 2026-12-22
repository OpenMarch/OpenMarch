// @vitest-environment node
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mirrorClip, mirrorName, shiftLoop } from "../marchers/mirrorClip";
import { restoreStillPose } from "@/view3d/window/performers/marchers/stillPose";

async function load() {
    const b = fs.readFileSync(
        path.resolve(
            __dirname,
            "../../../assets/om-pose/bodies/neutral-average.glb",
        ),
    );
    const body = await new GLTFLoader().parseAsync(
        b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength),
        "",
    );
    const c = fs.readFileSync(
        path.resolve(__dirname, "../../../assets/om-pose/clips/clips-h100.glb"),
    );
    const clips = await new GLTFLoader().parseAsync(
        c.buffer.slice(c.byteOffset, c.byteOffset + c.byteLength),
        "",
    );
    return { scene: body.scene, clips: restoreStillPose(clips.animations) };
}

/** World position of a bone after posing `scene` with `clip` at `t`. */
function posed(
    scene: THREE.Object3D,
    clip: THREE.AnimationClip,
    t: number,
    bone: string,
): THREE.Vector3 {
    const rig = scene.clone(true);
    const mixer = new THREE.AnimationMixer(rig);
    const action = mixer.clipAction(clip);
    action.play();
    mixer.update(t);
    rig.updateMatrixWorld(true);
    return new THREE.Vector3().setFromMatrixPosition(
        rig.getObjectByName(bone)!.matrixWorld,
    );
}

describe("mirrorClip", () => {
    it("swaps the sides so the mirrored pose is the reflection of the original", async () => {
        const { scene, clips } = await load();
        const clip = clips.find((c) => c.name === "8to5")!;
        const m = mirrorClip(clip, "8to5~R");
        expect(m.name).toBe("8to5~R");
        expect(m.duration).toBe(clip.duration);
        expect(m.tracks.length).toBe(clip.tracks.length);
        for (const t of [0.1, 0.4, 0.8]) {
            const footL = posed(scene, clip, t, "DEF-footL");
            const footR = posed(scene, clip, t, "DEF-footR");
            const mL = posed(scene, m, t, "DEF-footL");
            const mR = posed(scene, m, t, "DEF-footR");
            // the mirrored left foot is where the original right foot was, reflected in x
            expect(mL.x).toBeCloseTo(-footR.x, 4);
            expect(mL.y).toBeCloseTo(footR.y, 4);
            expect(mL.z).toBeCloseTo(footR.z, 4);
            expect(mR.x).toBeCloseTo(-footL.x, 4);
            expect(mR.z).toBeCloseTo(footL.z, 4);
            // the hips stay on the center line
            const hip = posed(scene, m, t, "DEF-spine");
            expect(Math.abs(hip.x)).toBeLessThan(0.05);
        }
    });

    it("leaves the source clip untouched", async () => {
        const { clips } = await load();
        const clip = clips.find((c) => c.name === "stepoff_8to5")!;
        const before = Array.from(
            clip.tracks.find((t) => t.name === "DEF-thighL.quaternion")!.values,
        );
        mirrorClip(clip, "x");
        expect(
            Array.from(
                clip.tracks.find((t) => t.name === "DEF-thighL.quaternion")!
                    .values,
            ),
        ).toEqual(before);
    });
});

describe("mirrorName", () => {
    it("swaps slides and built turns, and leaves symmetric clips alone", () => {
        expect(mirrorName("slideL8to5")).toBe("slideR8to5");
        expect(mirrorName("stepoff_slideR12to5")).toBe("stepoff_slideL12to5");
        expect(mirrorName("halt2_back8to5_L45")).toBe("halt2_back8to5_R45");
        expect(mirrorName("place2_8to5_L45__back8to5_R90")).toBe(
            "place2_8to5_R45__back8to5_L90",
        );
        expect(mirrorName("change_8to5__slideL8to5")).toBe(
            "change_8to5__slideR8to5",
        );
        expect(mirrorName("change2_slideR8to5__slideL8to5")).toBe(
            "change2_slideL8to5__slideR8to5",
        );
        expect(mirrorName("crabL045_8to5-h095")).toBe("crabR045_8to5-h095");
        expect(mirrorName("halt2_crabR090_6to5")).toBe("halt2_crabL090_6to5");
        expect(mirrorName("8to5-h105")).toBe("8to5-h105");
        expect(mirrorName("marktime")).toBe("marktime");
    });
});

describe("the step-off foot is the performer's own", () => {
    it("steps off on the performer's left as baked, and on their right mirrored", async () => {
        const { scene, clips } = await load();
        const clip = (name: string) => clips.find((c) => c.name === name)!;
        // the body faces +Z (the toes point that way), so the performer's left is +X
        const att = clip("attention");
        expect(posed(scene, att, 0, "DEF-toeL").z).toBeGreaterThan(
            posed(scene, att, 0, "DEF-footL").z,
        );
        expect(posed(scene, att, 0, "DEF-footL").x).toBeGreaterThan(0);

        // three tenths of the way through the step-off count: which foot is out front?
        const lead = (c: THREE.AnimationClip) => {
            const a = posed(scene, c, 0.3, "DEF-footL");
            const b = posed(scene, c, 0.3, "DEF-footR");
            return a.z > b.z ? a : b;
        };
        // "left": the clip as baked
        const left = lead(clip("stepoff_8to5"));
        expect(left.x).toBeGreaterThan(0);
        expect(left.z).toBeGreaterThan(0.2);
        // "right": every row mirrored from its partner
        const right = lead(
            mirrorClip(clip(mirrorName("stepoff_8to5")), "stepoff_8to5"),
        );
        expect(right.x).toBeLessThan(0);
        expect(right.z).toBeGreaterThan(0.2);
    });
});

describe("shiftLoop", () => {
    const loop = () => {
        // 5 keys: the last repeats the first; and a held track of 2 keys
        const times = [0, 0.25, 0.5, 0.75, 1];
        return new THREE.AnimationClip("loop", 1, [
            new THREE.VectorKeyframeTrack(
                "DEF-spine.position",
                times,
                [0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0, 0, 0, 0],
            ),
            new THREE.VectorKeyframeTrack(
                "DEF-footL.scale",
                [0, 1],
                [1, 1, 1, 1, 1, 1],
            ),
        ]);
    };

    it("starts the loop half way round and still closes", () => {
        const shifted = shiftLoop(loop(), "later");
        const x = Array.from(shifted.tracks[0].values).filter(
            (_, i) => i % 3 === 0,
        );
        expect(x).toEqual([2, 3, 0, 1, 2]);
        expect(shifted.name).toBe("later");
        expect(shifted.duration).toBe(1);
    });

    it("leaves held tracks and the source alone", () => {
        const source = loop();
        const shifted = shiftLoop(source, "later");
        expect(Array.from(shifted.tracks[1].values)).toEqual([
            1, 1, 1, 1, 1, 1,
        ]);
        expect(source.tracks[0].values[0]).toBe(0);
    });
});

describe("mirrorName on a live change", () => {
    it("swaps its loops' sides and its legs' turns", () => {
        expect(mirrorName("live2_8to5@L2__crabL045_8to5@0")).toBe(
            "live2_8to5@R2__crabR045_8to5@0",
        );
        expect(mirrorName("live_slideR6to5@R1__back6to5@L3!c")).toBe(
            "live_slideL6to5@L1__back6to5@R3!c",
        );
    });
});
