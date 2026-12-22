import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Manifest } from "@/view3d/render/step-blend.js";
import { GlbClipPack } from "../marchers/glbClipPack";
import { restoreStillPose, STILL_POSE } from "../marchers/stillPose";
import { ClipSet } from "../marchers/useMarcherBodies";

const root = path.resolve(__dirname, "../../../assets/om-pose");

function readAb(rel: string): ArrayBuffer {
    const b = fs.readFileSync(path.join(root, rel));
    const ab = new ArrayBuffer(b.byteLength);
    new Uint8Array(ab).set(b);
    return ab;
}

describe("GlbClipPack", () => {
    it("decodes clips matching GLTFLoader + restoreStillPose", async () => {
        const ab = readAb("clips/clips-h100.glb");
        const pack = new GlbClipPack(ab);
        const gltf = await new GLTFLoader().parseAsync(ab, "");
        const expected = new Map(
            restoreStillPose(gltf.animations).map((c) => [c.name, c]),
        );

        expect(pack.has(STILL_POSE)).toBe(false);
        expect(pack.get(STILL_POSE)).toBeUndefined();

        for (const name of ["attention", "8to5", "stepoff_8to5", "halt_8to5"]) {
            const actual = pack.get(name)!;
            const ref = expected.get(name)!;
            expect(actual).toBeDefined();
            expect(actual.duration).toBeCloseTo(ref.duration, 6);
            expect(actual.tracks.length).toBe(ref.tracks.length);
            const refByName = new Map(ref.tracks.map((t) => [t.name, t]));
            for (const t of actual.tracks) {
                const rt = refByName.get(t.name)!;
                expect(rt).toBeDefined();
                expect(t.getInterpolation()).toBe(rt.getInterpolation());
                expect(t.times.length).toBe(rt.times.length);
                expect(t.values.length).toBe(rt.values.length);
                for (let i = 0; i < t.times.length; i++) {
                    expect(t.times[i]).toBeCloseTo(rt.times[i], 5);
                }
                for (let i = 0; i < t.values.length; i++) {
                    expect(t.values[i]).toBeCloseTo(rt.values[i], 5);
                }
            }
        }
    });

    it("backs ClipSet lazily including mirrored and still crab clips", () => {
        const ab = readAb("crab/clips-h100.glb");
        const manifest = JSON.parse(
            fs.readFileSync(path.join(root, "crab/manifest.json"), "utf8"),
        ) as Manifest;
        const set = new ClipSet([], manifest, [new GlbClipPack(ab)]);
        expect(set.get("crabL090_8to5")).toBeDefined();
        expect(set.get("crabR090_8to5")).toBeDefined();
        expect(set.get("hold_crabL090_8to5")).toBeDefined();
        expect(set.get("crabR999_8to5")).toBeUndefined();
    });
});
