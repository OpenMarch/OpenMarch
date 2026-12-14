// @vitest-environment node
/**
 * The shipped direction change clips hold their own motion: every
 * placement (`place_`) ends in the pose its cut (`cut2_`) starts from, at
 * every step size. A pack whose files carry another clip's legs (a
 * retarget that wrote one clip's motion under many names, 2026-12-02)
 * fails here: the body's travel is in the manifest, so the planner's own
 * tests don't see it.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Manifest, ManifestClip } from "@/view3d/render/step-blend.js";
import { NJ } from "@/view3d/core/marchers/changeStep";
import { fillMirrorTravel } from "../marchers/fillMirrorTravel";
import { LiveRig } from "../marchers/liveChange";
import { restoreStillPose } from "../marchers/stillPose";
import { ClipSet } from "../marchers/useMarcherBodies";

const ASSETS = path.resolve(__dirname, "../../../assets/om-pose");
const COUNT_S = 0.5;

const parse = (file: string) =>
    new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>(
        (resolve, reject) => {
            const b = fs.readFileSync(path.join(ASSETS, file));
            new GLTFLoader().parse(
                b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength),
                "",
                resolve as never,
                reject,
            );
        },
    );

const read = (f: string) =>
    (
        JSON.parse(fs.readFileSync(path.join(ASSETS, f), "utf8")) as {
            clips: ManifestClip[];
        }
    ).clips;

describe("the shipped direction change clips", async () => {
    const body = await parse("bodies/neutral-average.glb");
    const manifest = fillMirrorTravel({
        clips: [...read("manifest.json"), ...read("turns/manifest.json")],
    } as Manifest) as { clips: ManifestClip[] };
    const set = new ClipSet(
        [
            ...restoreStillPose(
                (await parse("clips/clips-h100.glb")).animations,
            ),
            ...restoreStillPose(
                (await parse("turns/clips-h100.glb")).animations,
            ),
        ],
        manifest,
    );
    const rig = new LiveRig(body.scene);
    rig.calibrate(set.get("8to5")!);
    const places = manifest.clips
        .map((c) => c.name)
        .filter((n) => /^place2?_/.test(n) && !/-h\d+$/.test(n));

    it("has a placement and its cut for every pair", () => {
        expect(places.length).toBeGreaterThan(500);
    });

    it("ends each placement in the pose its cut starts from", () => {
        const off: string[] = [];
        for (const place of places) {
            const cut = place.startsWith("place2_")
                ? place.replace("place2_", "cut_")
                : place.replace("place_", "cut2_");
            const a = rig.sample(set.get(place)!, COUNT_S, 0).joints;
            const b = rig.sample(set.get(cut)!, 0, 0).joints;
            let worst = 0;
            for (let j = 0; j < NJ * 3; j++)
                worst = Math.max(worst, Math.abs(a[j] - b[j]));
            if (worst > 0.01) off.push(`${place} ${worst.toFixed(3)}`);
        }
        expect(off).toEqual([]);
    });
});
