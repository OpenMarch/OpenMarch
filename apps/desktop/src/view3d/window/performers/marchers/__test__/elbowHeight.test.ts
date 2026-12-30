/**
 * The flag's flats against the elbows of the real bodies (owner,
 * 2026-12-15: "the flat should always sit at elbow height"). The elbow's
 * height is the hanging one: the shoulder joint less the upper arm, read
 * from each body the app draws, so a new body or a change to the arm's
 * measures in `arm.ts` fails here and not in a show.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { holdOf } from "@/view3d/core/guard";
import { poseOfHold } from "@/view3d/core/guard/pose";
import { ELBOW_HEIGHT } from "@/view3d/core/instruments/arm";
import { HEIGHT_CLASSES } from "@/view3d/core/marchers/looks";
import { poseArms } from "../armPose";

const BODIES = path.resolve(__dirname, "../../../../assets/om-pose/bodies");
const INCH = 0.0254;
/** Half an inch. */
const TOLERANCE = INCH / 2;

async function skeletonOf(file: string): Promise<THREE.Skeleton> {
    const b = fs.readFileSync(path.join(BODIES, file));
    const ab = new ArrayBuffer(b.byteLength);
    new Uint8Array(ab).set(b);
    const body = await new GLTFLoader().parseAsync(ab, "");
    body.scene.updateMatrixWorld(true);
    let mesh: THREE.SkinnedMesh | null = null;
    body.scene.traverse((o) => {
        if ((o as THREE.SkinnedMesh).isSkinnedMesh)
            mesh = o as THREE.SkinnedMesh;
    });
    return (mesh! as THREE.SkinnedMesh).skeleton;
}

const jointOf = (skeleton: THREE.Skeleton, name: string) =>
    new THREE.Vector3().setFromMatrixPosition(
        skeleton.bones.find((b) => b.name === name)!.matrixWorld,
    );

/** How high the pole's line is where it crosses the body's center, meters. */
function heightAtCenter(ref: "flag.flatRight" | "flag.flatLeft"): number {
    const { origin, bellAxis } = holdOf("flag", ref).instrument;
    return origin[1] - (bellAxis[1] * origin[0]) / bellAxis[0];
}

const FLATS = ["flag.flatRight", "flag.flatLeft"] as const;
const FILES = fs.readdirSync(BODIES).filter((f) => f.endsWith(".glb"));

describe("the flag's flats at elbow height", () => {
    it("reads every body the app draws", () => {
        expect(FILES.length).toBeGreaterThanOrEqual(9);
    });

    it.each(FILES)(
        "on %s the pole crosses the body's center within half an inch of both hanging elbows, for the shortest performer and the tallest",
        async (file) => {
            const skeleton = await skeletonOf(file);
            for (const side of ["L", "R"]) {
                const shoulder = jointOf(skeleton, `DEF-upper_arm${side}`);
                const elbow =
                    shoulder.y -
                    shoulder.distanceTo(
                        jointOf(skeleton, `DEF-forearm${side}`),
                    );
                expect(Math.abs(ELBOW_HEIGHT - elbow)).toBeLessThan(TOLERANCE);
                // a performer and what they hold are drawn at one scale (`MarcherBodies.writeFrame`)
                for (const scale of HEIGHT_CLASSES)
                    for (const ref of FLATS)
                        expect(
                            Math.abs(heightAtCenter(ref) - elbow) * scale,
                            `${ref} at ${scale}, ${side}`,
                        ).toBeLessThan(TOLERANCE);
            }
        },
    );

    it("the arms as posed: the elbows hang within 2 in of that height, and neither forearm is more than 15 degrees off level", async () => {
        const skeleton = await skeletonOf("neutral-average.glb");
        for (const ref of FLATS) {
            const hold = holdOf("flag", ref);
            expect(poseOfHold(hold).on).toEqual({ right: true, left: true });
            const { local } = poseArms(skeleton, hold);
            const bind = skeleton.bones.map((b) => b.quaternion.clone());
            for (const b of skeleton.bones) {
                const q = local.get(b.name);
                if (q) b.quaternion.copy(q);
            }
            let root: THREE.Object3D = skeleton.bones[0];
            while (root.parent) root = root.parent;
            root.updateMatrixWorld(true);
            for (const side of ["L", "R"]) {
                const [shoulder, elbow, wrist] = [
                    "upper_arm",
                    "forearm",
                    "hand",
                ].map((n) => jointOf(skeleton, `DEF-${n}${side}`));
                // no shrug: the shoulder joint is where it is at rest
                expect(shoulder.y).toBeCloseTo(1.397, 2);
                expect(elbow.y - ELBOW_HEIGHT, `${ref} ${side}`).toBeLessThan(
                    2 * INCH,
                );
                const slope =
                    (Math.asin((elbow.y - wrist.y) / elbow.distanceTo(wrist)) *
                        180) /
                    Math.PI;
                expect(Math.abs(slope), `${ref} ${side}`).toBeLessThan(15);
            }
            skeleton.bones.forEach((b, i) => b.quaternion.copy(bind[i]));
            root.updateMatrixWorld(true);
        }
    });
});
