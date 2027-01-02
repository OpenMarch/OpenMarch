/**
 * What the generated prop model tests share: a small picture, the corners and primitives of a
 * GLB read back, its validation issues, and the materials three.js makes of it.
 */
import { expect, vi } from "vitest";
import { validateBytes } from "gltf-validator";
import type { Primitive } from "@gltf-transform/core";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Mesh, MeshStandardMaterial } from "three";
import { readGlb, solidPng } from "@/showAssets/modelImport/__test__/fixtures";

/** A 4 × 2 green picture */
export const tree = () => solidPng(4, 2, [0, 128, 0, 255]);

/** Each corner of a primitive's triangles: position, normal and picture position */
export function corners(primitive: Primitive) {
    const position = primitive.getAttribute("POSITION")!;
    const normal = primitive.getAttribute("NORMAL")!;
    const uv = primitive.getAttribute("TEXCOORD_0");
    const indices = primitive.getIndices()!;
    return Array.from({ length: indices.getCount() }, (_, i) => {
        const v = indices.getScalar(i);
        return {
            at: position.getElement(v, []) as number[],
            normal: normal.getElement(v, []) as number[],
            uv: uv ? (uv.getElement(v, []) as number[]) : null,
        };
    });
}

/** The GLB's one mesh's primitives, and the document they are in */
export async function primitivesOf(glb: Uint8Array) {
    const doc = await readGlb(glb);
    const meshes = doc.getRoot().listMeshes();
    expect(meshes).toHaveLength(1);
    return { doc, primitives: meshes[0]!.listPrimitives() };
}

/** The validator's errors and warnings about a GLB */
export const issues = async (glb: Uint8Array) =>
    (await validateBytes(glb, { maxIssues: 0 })).issues.messages.filter(
        (m) => m.severity <= 1,
    );

/** The materials three.js's loader makes of a GLB (its picture can't load in Node; that's left out) */
export async function threeMaterials(
    glb: Uint8Array,
): Promise<MeshStandardMaterial[]> {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    // The loader reaches the URL API through `self`, as in a page
    vi.stubGlobal("self", globalThis);
    try {
        const gltf = await new GLTFLoader().parseAsync(glb.slice().buffer, "");
        const out: MeshStandardMaterial[] = [];
        gltf.scene.traverse((o) => {
            if ((o as Mesh).isMesh)
                out.push((o as Mesh).material as MeshStandardMaterial);
        });
        return out;
    } finally {
        vi.unstubAllGlobals();
        errors.mockRestore();
    }
}
