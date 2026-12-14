/**
 * Fills in mirrored clips' travel in a clip manifest. Pure: no three.js or
 * fetching, so the planner's tests load manifests the way the app does.
 */
import type { Manifest } from "@/view3d/render/step-blend.js";

/**
 * The pack leaves a mirrored clip's travel out: it is its partner's with x
 * flipped (`mirror_of`). Fills it in, in place.
 */
export function fillMirrorTravel(manifest: Manifest): Manifest {
    const clips = Array.isArray(manifest) ? manifest : manifest.clips;
    const byName = new Map(clips.map((c) => [c.name, c]));
    for (const c of clips) {
        if (typeof c.mirror_of !== "string" || c.root_x) continue;
        const of = byName.get(c.mirror_of);
        if (!of?.root_x || !of.root_z) continue;
        c.root_x = of.root_x.map((x) => -x);
        c.root_z = of.root_z.slice();
    }
    return manifest;
}
