/** The shipped marcher assets read from disk, assembled as the window assembles them. */
import fs from "node:fs";
import path from "node:path";
import type { Group, SkinnedMesh } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Manifest } from "@/view3d/render/step-blend.js";
import { classTag, type HeightClass } from "@/view3d/core/marchers/looks";
import {
    assembleAssets,
    type AssetSpec,
    type MarcherAssets,
} from "../marchers/clipSet";
import { fillMirrorTravel } from "../marchers/fillMirrorTravel";
import { GlbClipPack } from "../marchers/glbClipPack";

const ROOT = path.resolve(__dirname, "../../../assets/om-pose");

/** A file's bytes in this realm's own ArrayBuffer: the loader refuses Node's under jsdom. */
function bytes(file: string): ArrayBuffer {
    const b = fs.readFileSync(path.join(ROOT, file));
    const out = new ArrayBuffer(b.byteLength);
    new Uint8Array(out).set(b);
    return out;
}
const json = (file: string) =>
    JSON.parse(fs.readFileSync(path.join(ROOT, file), "utf8")) as Manifest;
const packs = (dir: string, classes: readonly HeightClass[]) =>
    classes.map(
        (h) => new GlbClipPack(bytes(`${dir}/clips-${classTag(h)}.glb`)),
    );

/** `loadMarcherAssets`, from disk: everything new on every call, as on another thread. */
export async function shippedAssets(
    spec: AssetSpec,
    key = "",
): Promise<MarcherAssets> {
    const { scene } = (await new GLTFLoader().parseAsync(
        bytes(`bodies/${spec.body}.glb`),
        "",
    )) as { scene: Group };
    let mesh: SkinnedMesh | null = null;
    scene.traverse((o) => {
        if (!mesh && (o as SkinnedMesh).isSkinnedMesh) mesh = o as SkinnedMesh;
    });
    const { classes, crab, turns } = spec;
    return assembleAssets(
        new Map([[spec.body, { scene, mesh: mesh! }]]),
        [
            json("manifest.json"),
            turns ? fillMirrorTravel(json("turns/manifest.json")) : null,
            crab ? json("crab/manifest.json") : null,
        ],
        [
            ...packs("clips", classes),
            ...(turns ? packs("turns", classes) : []),
            ...(crab ? packs("crab", classes) : []),
        ],
        {
            classes: new Set(classes),
            isFull: spec.full,
            key,
            hasTurns: turns,
            spec,
        },
    );
}
