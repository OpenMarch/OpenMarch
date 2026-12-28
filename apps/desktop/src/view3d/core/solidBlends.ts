import type { Material, Mesh, MeshStandardMaterial, Object3D } from "three";

/**
 * Draws a loaded model's solid parts as solid. Some exporters mark every material as blending, even
 * one with nothing see-through in it. GLTFLoader draws those without writing depth, so what's in
 * front depends on the order the parts are drawn in: the far side of a two-sided prop could cover
 * the near one. A blending material at full opacity, with no texture or vertex color that could
 * carry alpha, looks the same solid, and then sorts by depth. The rest keep blending.
 */
export function solidifyOpaqueBlends(scene: Object3D): void {
    const solid = new Set<Material>();
    const seeThrough = new Set<Material>();
    scene.traverse((object) => {
        const mesh = object as Mesh;
        if (!mesh.isMesh) return;
        const vertexAlpha = mesh.geometry.attributes.color?.itemSize === 4;
        for (const material of Array.isArray(mesh.material)
            ? mesh.material
            : [mesh.material]) {
            const { map, alphaMap } = material as MeshStandardMaterial;
            if (
                material.transparent &&
                material.opacity >= 1 &&
                !map &&
                !alphaMap &&
                !vertexAlpha
            )
                solid.add(material);
            else seeThrough.add(material);
        }
    });
    for (const material of solid) {
        // Shared with a mesh whose vertex colors carry alpha
        if (seeThrough.has(material)) continue;
        material.transparent = false;
        material.depthWrite = true;
        material.needsUpdate = true;
    }
}
