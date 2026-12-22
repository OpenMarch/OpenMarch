import { SpotLight, Vector3, type Object3D } from "three";
import type { LightingValues } from "./lighting";

/**
 * Where the light that grounds a performer comes from, for their blob
 * shadow (fork #1267 item 1, fidelity.md §6): the soft dark patch on the
 * ground under each performer. It stands in for real shadows wherever the
 * marchers cast none (low quality, no sun, the lamps at night), and grounds
 * the feet under the real sun shadow where they do.
 *
 * - `ambient`: no direct light worth a shadow (a gym, a closed hall with its
 *   lamps off): a round contact blob only.
 * - `contact`: the sun is up and the marchers cast real sun shadows (high
 *   quality): a round contact blob only, so the real shadow is the one
 *   streak on the ground.
 * - `sun`: the sun is up. The blob stretches the way the shadow falls.
 * - `lamps`: night under the venue's lamps: a faint streak away from each of
 *   up to {@link MAX_BLOB_LAMPS} lamps, the classic stadium look.
 */
export type BlobLight =
    | { kind: "ambient" }
    | { kind: "contact" }
    | {
          kind: "sun";
          /** The ground direction the shadow falls toward, unit length. */
          dx: number;
          dz: number;
          /** The sun's height over the horizon, radians. */
          elevation: number;
      }
    | { kind: "lamps"; lamps: readonly BlobLamp[] };

/** A lamp (or a cluster of nearby lamps) that casts a blob streak. */
export interface BlobLamp {
    /** World position of the lamp head, meters. */
    x: number;
    y: number;
    z: number;
    /** Relative brightness: the summed intensity of the lamps it stands for. */
    weight: number;
}

export const AMBIENT_BLOB_LIGHT: BlobLight = { kind: "ambient" };
/** Under real sun shadows: the round blob alone. */
export const CONTACT_BLOB_LIGHT: BlobLight = { kind: "contact" };

/**
 * The most streaks under a performer at night. Real stadiums have four to
 * eight poles; more than four streaks muddy a tight block.
 */
export const MAX_BLOB_LAMPS = 4;

/**
 * The blob light for a lighting preset: the sun when it is up and casts
 * shadows, else the lit lamps (`lamps`, from {@link collectBlobLamps}),
 * else ambient. A moon (a sun with `castShadow: false`) is too faint to
 * stretch a blob. `sunShadows` is whether the sun's real shadow map is on
 * (the rig's `sun.castShadow`: high quality and a casting sun); then the
 * marchers cast their own sun shadows and the blob keeps only its round
 * contact patch, so the ground never shows two sun shadows.
 */
export function blobLightOf(
    values: Pick<LightingValues, "sun">,
    lamps: readonly BlobLamp[],
    sunShadows = false,
): BlobLight {
    const { sun } = values;
    if (sun.intensity > 0 && sun.castShadow !== false) {
        if (sunShadows && sun.offset[1] > 0) return CONTACT_BLOB_LIGHT;
        const [x, y, z] = sun.offset;
        const ground = Math.hypot(x, z);
        if (y > 0 && ground > 1e-6)
            return {
                kind: "sun",
                dx: -x / ground,
                dz: -z / ground,
                elevation: Math.atan2(y, ground),
            };
        // straight overhead: no direction to stretch toward
        if (y > 0) return AMBIENT_BLOB_LIGHT;
    }
    const lit = lamps.filter((l) => l.weight > 0);
    if (lit.length === 0) return AMBIENT_BLOB_LIGHT;
    return { kind: "lamps", lamps: spreadLamps(lit, MAX_BLOB_LAMPS) };
}

/**
 * Up to `max` lamps spread around the venue, by farthest-point picking on
 * the ground plane from the brightest. Every other lamp adds its weight to
 * the nearest pick, so a bank of spots on one pole counts as one bright
 * lamp. Deterministic for the same input order.
 */
export function spreadLamps(
    lamps: readonly BlobLamp[],
    max: number,
): BlobLamp[] {
    if (lamps.length === 0 || max <= 0) return [];
    let first = 0;
    for (let i = 1; i < lamps.length; i++)
        if (lamps[i].weight > lamps[first].weight) first = i;
    const picked = [first];
    const nearest = lamps.map((l) => ground2(l, lamps[first]));
    while (picked.length < Math.min(max, lamps.length)) {
        let far = -1;
        for (let i = 0; i < lamps.length; i++)
            if (far < 0 || nearest[i] > nearest[far]) far = i;
        // the rest stand on a lamp already picked
        if (nearest[far] < 1) break;
        picked.push(far);
        for (let i = 0; i < lamps.length; i++)
            nearest[i] = Math.min(nearest[i], ground2(lamps[i], lamps[far]));
    }
    const out = picked.map((i) => ({ ...lamps[i], weight: 0 }));
    for (const lamp of lamps) {
        let best = 0;
        for (let k = 1; k < out.length; k++)
            if (ground2(lamp, out[k]) < ground2(lamp, out[best])) best = k;
        out[best].weight += lamp.weight;
    }
    return out;
}

function ground2(a: BlobLamp, b: BlobLamp): number {
    return (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
}

const scratch = new Vector3();

/**
 * The lit spot lights under `root` (a kit's lamps: poles, roof spots,
 * catwalk lights), as blob lamps at their world positions. Call after the
 * kit's `setLighting`, which hides the lights it turns off.
 */
export function collectBlobLamps(root: Object3D): BlobLamp[] {
    root.updateWorldMatrix(true, true);
    const out: BlobLamp[] = [];
    root.traverseVisible((o) => {
        if (!(o as SpotLight).isSpotLight) return;
        const spot = o as SpotLight;
        if (spot.intensity <= 0) return;
        spot.getWorldPosition(scratch);
        out.push({
            x: scratch.x,
            y: scratch.y,
            z: scratch.z,
            weight: spot.intensity,
        });
    });
    return out;
}
