/** The 3D View's bodies and clips read from disk, for tests of the silks over real marching and real guard work. */
import fs from "node:fs";
import path from "node:path";
import type * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Manifest } from "@/view3d/render/step-blend.js";
import type { HeightClass } from "@/view3d/core/marchers/looks";
import { restoreStillPose } from "../marchers/stillPose";
import type { StageAssets } from "./silkStage";

const root = path.resolve(__dirname, "../../../assets/om-pose");

async function glb(file: string) {
    const b = fs.readFileSync(path.join(root, file));
    // a buffer from this realm: jsdom's ArrayBuffer isn't Node's
    const ab = new ArrayBuffer(b.byteLength);
    new Uint8Array(ab).set(b);
    return new GLTFLoader().parseAsync(ab, "");
}

export async function stageAssets(
    height: HeightClass = 1,
): Promise<StageAssets> {
    const body = await glb("bodies/neutral-average.glb");
    let mesh: THREE.SkinnedMesh | null = null;
    body.scene.traverse((o) => {
        if ((o as THREE.SkinnedMesh).isSkinnedMesh)
            mesh = o as THREE.SkinnedMesh;
    });
    const tag = `h${String(Math.round(height * 100)).padStart(3, "0")}`;
    const clips = restoreStillPose(
        (await glb(`clips/clips-${tag}.glb`)).animations,
    );
    return {
        body: { scene: body.scene, mesh: mesh! },
        clips: new Map(clips.map((c) => [c.name, c])),
        manifest: JSON.parse(
            fs.readFileSync(path.join(root, "manifest.json"), "utf8"),
        ) as Manifest,
        height,
    };
}
