// @vitest-environment node
// cspell:words plié
import { beforeAll, describe, expect, it } from "vitest";
import * as THREE from "three";
import { cloneRig } from "@/view3d/render/instanced-marchers.js";
import { PLIE_DROP, SWAY_CLIP, SWAY_SHIFT } from "@/view3d/core/guard/bodyWork";
import { bodyWorkClip } from "../marchers/bodyWorkClip";
import { stageAssets } from "./silkStageAssets";

let rig: THREE.Object3D;
let clip: THREE.AnimationClip;
let sway: THREE.AnimationClip;
let standing: THREE.AnimationClip;
const at = (name: string) =>
    new THREE.Vector3().setFromMatrixPosition(
        rig.getObjectByName(name)!.matrixWorld,
    );
/** The rig at give `g` of the row. */
function pose(g: number, from = clip) {
    const mixer = new THREE.AnimationMixer(rig);
    const action = mixer.clipAction(from);
    action.play();
    action.paused = true;
    action.time = ((g + 1) / 2) * from.duration;
    mixer.update(0);
    rig.updateMatrixWorld(true);
    const out = Object.fromEntries(
        ["spine", "spine003", "handR"]
            .concat(
                ...["L", "R"].map((s) =>
                    ["thigh", "shin", "foot", "toe"].map((b) => b + s),
                ),
            )
            .map((b) => [b, at(`DEF-${b}`)]),
    );
    const feet = ["L", "R"].map((s) =>
        rig
            .getObjectByName(`DEF-foot${s}`)!
            .getWorldQuaternion(new THREE.Quaternion()),
    );
    mixer.stopAllAction();
    mixer.uncacheRoot(rig);
    return { ...out, feet } as Record<string, THREE.Vector3> & {
        feet: THREE.Quaternion[];
    };
}

beforeAll(async () => {
    const assets = await stageAssets();
    standing = assets.clips.get("attention")!;
    const copy = () => cloneRig(THREE, assets.body.scene) as THREE.Object3D;
    clip = bodyWorkClip(standing, copy(), "guardGive");
    sway = bodyWorkClip(standing, copy(), SWAY_CLIP, SWAY_CLIP);
    rig = copy();
});

describe("the body work row", () => {
    it("stands at its middle exactly as the standing clip does", () => {
        const now = pose(0);
        const rest = pose(-1, standing);
        for (const b of Object.keys(rest))
            if (b !== "feet")
                expect(now[b].distanceTo(rest[b])).toBeLessThan(1e-4);
    });

    it("keeps both feet planted all the way down, flat, the hips dropping", () => {
        const rest = pose(0);
        for (const g of [0.25, 0.5, 0.75, 1]) {
            const now = pose(g);
            for (const s of ["L", "R"]) {
                expect(
                    now[`foot${s}`].distanceTo(rest[`foot${s}`]),
                ).toBeLessThan(0.002);
                expect(now[`toe${s}`].distanceTo(rest[`toe${s}`])).toBeLessThan(
                    0.002,
                );
                // the knee goes over the toe, a little out
                expect(now[`shin${s}`].z).toBeGreaterThan(rest[`shin${s}`].z);
                expect(Math.abs(now[`shin${s}`].x)).toBeGreaterThan(
                    Math.abs(rest[`shin${s}`].x) - 0.01,
                );
            }
            now.feet.forEach((q, i) =>
                expect(q.angleTo(rest.feet[i])).toBeLessThan(0.01),
            );
            expect(rest.spine.y - now.spine.y).toBeCloseTo(
                PLIE_DROP * g * g,
                3,
            );
            // the upper body rides the hips, upright
            expect(rest.spine003.y - now.spine003.y).toBeCloseTo(
                PLIE_DROP * g * g,
                3,
            );
        }
    });

    it("goes up over the balls of the feet, which stay where they are", () => {
        const rest = pose(0);
        const now = pose(-1);
        for (const s of ["L", "R"]) {
            expect(now[`toe${s}`].distanceTo(rest[`toe${s}`])).toBeLessThan(
                0.002,
            );
            expect(now[`foot${s}`].y - rest[`foot${s}`].y).toBeGreaterThan(
                0.03,
            );
            // the legs stay as straight as they stood
            expect(now[`thigh${s}`].distanceTo(now[`foot${s}`])).toBeCloseTo(
                rest[`thigh${s}`].distanceTo(rest[`foot${s}`]),
                2,
            );
        }
    });

    it("sways over planted feet, to the left foot and to the right", () => {
        const rest = pose(0, sway);
        for (const g of [-1, -0.5, 0.5, 1]) {
            const now = pose(g, sway);
            expect(now.spine.x - rest.spine.x).toBeCloseTo(SWAY_SHIFT * g, 3);
            for (const b of ["footL", "footR", "toeL", "toeR"])
                expect(now[b].distanceTo(rest[b])).toBeLessThan(0.002);
        }
    });
});
