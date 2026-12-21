/**
 * The parts of a built venue that follow the quality tier live, without
 * rebuilding it (docs/3d/fidelity.md §4 "Architecture"):
 *
 * - {@link setKitShadows}: a kit's own shadow-casting lights (Mark Diesel's
 *   and Nightpound's field spots, the arena's and gym's overheads) cast
 *   only while the tier has shadows. The sun is the environment's
 *   (`Environment.setShadows`).
 * - {@link setGlareBloom}: lamp glare draws a wide halo of its own where the
 *   post pass doesn't bloom, and leaves the halo to the bloom where it does.
 *   Each glare material says how with {@link markGlareHalo}; switching sets
 *   uniforms only, so nothing compiles again.
 */
import type { Light, LightShadow, Material, Object3D } from "three";

const BUILT_CAST = "view3d.builtCastShadow";
const HALO_MODES = "view3d.glareHalo";

/** Uniform values for each case: with the bloom pass, and without. */
export interface GlareHaloModes {
    bloom: Record<string, number>;
    noBloom: Record<string, number>;
}

/** Records how `material`'s uniforms change with and without bloom. */
export function markGlareHalo(material: Material, modes: GlareHaloModes) {
    material.userData[HALO_MODES] = modes;
}

function materialsOf(object: Object3D): Material[] {
    const m = (object as { material?: Material | Material[] }).material;
    return !m ? [] : Array.isArray(m) ? m : [m];
}

/** Sets every marked glare under `root` for whether the post pass blooms. */
export function setGlareBloom(root: Object3D, bloom: boolean): void {
    root.traverse((object) => {
        for (const material of materialsOf(object)) {
            const modes = material.userData[HALO_MODES] as
                | GlareHaloModes
                | undefined;
            if (!modes) continue;
            const uniforms = (
                material as { uniforms?: Record<string, { value: unknown }> }
            ).uniforms;
            if (!uniforms) continue;
            for (const [name, value] of Object.entries(
                bloom ? modes.bloom : modes.noBloom,
            ))
                if (uniforms[name]) uniforms[name].value = value;
        }
    });
}

/**
 * Lets the lights under `root` that were built to cast shadows cast only
 * while `on`. A light built without a shadow never gets one.
 */
export function setKitShadows(root: Object3D, on: boolean): void {
    root.traverse((object) => {
        const light = object as Light & { shadow?: LightShadow };
        if (!light.isLight || !light.shadow) return;
        if (light.userData[BUILT_CAST] === undefined)
            light.userData[BUILT_CAST] = light.castShadow;
        light.castShadow = on && light.userData[BUILT_CAST] === true;
    });
}
