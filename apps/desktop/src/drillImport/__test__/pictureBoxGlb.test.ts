// @vitest-environment node
/**
 * The box a drill prop's picture is drawn on: a valid GLB that the model import takes as it is,
 * at the prop's size, with the picture on the faces the prop shows it on.
 */
import { describe, expect, it, vi } from "vitest";
import { validateBytes } from "gltf-validator";
import type { Primitive } from "@gltf-transform/core";
import { importModel } from "@/showAssets/modelImport/pipeline";
import { UPRIGHT } from "@/showAssets/modelImport/orientation";
import {
    env,
    readGlb,
    solidPng,
} from "@/showAssets/modelImport/__test__/fixtures";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Mesh, MeshStandardMaterial } from "three";
import { MIN_PROP_HEIGHT } from "@/view3d/core/props/propBlocks";
import { pictureBoxGlb } from "../pictureBoxGlb";

const tree = () => solidPng(4, 2, [0, 128, 0, 255]);

/** Each corner of a primitive's triangles as [x, y, z, u, v], and its normal */
function corners(primitive: Primitive) {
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

async function primitivesOf(glb: Uint8Array) {
    const doc = await readGlb(glb);
    const meshes = doc.getRoot().listMeshes();
    expect(meshes).toHaveLength(1);
    return { doc, primitives: meshes[0]!.listPrimitives() };
}

/** The materials three.js's loader makes of a GLB (its picture can't load in Node; that's left out) */
async function threeMaterials(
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

describe("pictureBoxGlb", () => {
    it("writes a valid GLB with the picture embedded once", async () => {
        const png = await tree();
        const glb = pictureBoxGlb({
            width: 2,
            depth: 0.25,
            height: 3,
            floor: false,
            picture: { bytes: png, mimeType: "image/png" },
        });
        const report = await validateBytes(glb, { maxIssues: 0 });
        expect(report.issues.messages.filter((m) => m.severity <= 1)).toEqual(
            [],
        );
        const { doc } = await primitivesOf(glb);
        const textures = doc.getRoot().listTextures();
        expect(textures).toHaveLength(1);
        expect(textures[0]!.getMimeType()).toBe("image/png");
        expect(Array.from(textures[0]!.getImage()!)).toEqual(Array.from(png));
    });

    it("puts the picture on the front and back of a prop that stands up, the rest plain", async () => {
        const glb = pictureBoxGlb({
            width: 2,
            depth: 0.5,
            height: 3,
            floor: false,
            picture: { bytes: await tree(), mimeType: "image/png" },
        });
        const { primitives } = await primitivesOf(glb);
        const pictured = primitives.find((p) =>
            p.getMaterial()?.getBaseColorTexture(),
        )!;
        const plain = primitives.find(
            (p) => !p.getMaterial()?.getBaseColorTexture(),
        )!;
        expect(primitives).toHaveLength(2);

        const faces = corners(pictured);
        // Two faces, two triangles each, facing the audience (+z) and away from it
        expect(faces).toHaveLength(12);
        expect(new Set(faces.map((c) => c.normal.join()))).toEqual(
            new Set(["0,0,1", "0,0,-1"]),
        );
        // The picture is stretched to the face: its top-left corner at the face's top left as
        // the audience sees it, its bottom-right at the bottom right
        const front = faces.filter((c) => c.normal[2] === 1);
        const uvAt = (x: number, y: number) =>
            front.find((c) => c.at[0] === x && c.at[1] === y)?.uv;
        expect(uvAt(-1, 3)).toEqual([0, 0]);
        expect(uvAt(1, 3)).toEqual([1, 0]);
        expect(uvAt(1, 0)).toEqual([1, 1]);
        expect(uvAt(-1, 0)).toEqual([0, 1]);
        expect(front.every((c) => c.at[2] === 0.25)).toBe(true);

        // Sides, top and bottom are gray with no picture
        const rest = corners(plain);
        expect(rest).toHaveLength(24);
        expect(new Set(rest.map((c) => c.normal.join()))).toEqual(
            new Set(["1,0,0", "-1,0,0", "0,1,0", "0,-1,0"]),
        );
        const [r, g, b] = plain.getMaterial()!.getBaseColorFactor();
        expect(r).toBe(g);
        expect(g).toBe(b);
    });

    it("winds every triangle to face the way its normal points", async () => {
        for (const height of [3, 0]) {
            const glb = pictureBoxGlb({
                width: 2,
                depth: 0.5,
                height,
                floor: height === 0,
                picture: { bytes: await tree(), mimeType: "image/png" },
            });
            const { primitives } = await primitivesOf(glb);
            for (const primitive of primitives) {
                const all = corners(primitive);
                for (let i = 0; i < all.length; i += 3) {
                    const [a, b, c] = [all[i]!, all[i + 1]!, all[i + 2]!];
                    const u = b.at.map((v, k) => v - a.at[k]!);
                    const w = c.at.map((v, k) => v - a.at[k]!);
                    const face = [
                        u[1]! * w[2]! - u[2]! * w[1]!,
                        u[2]! * w[0]! - u[0]! * w[2]!,
                        u[0]! * w[1]! - u[1]! * w[0]!,
                    ];
                    const along = face.reduce(
                        (sum, v, k) => sum + v * a.normal[k]!,
                        0,
                    );
                    expect(along).toBeGreaterThan(0);
                }
            }
        }
    });

    it("puts the picture on the back face too, the same by x, so it reads mirrored from behind", async () => {
        // As a print on a see-through sheet: from behind, the picture's left is still at -x
        const glb = pictureBoxGlb({
            width: 2,
            depth: 0.5,
            height: 3,
            floor: false,
            picture: { bytes: await tree(), mimeType: "image/png" },
        });
        const { primitives } = await primitivesOf(glb);
        const faces = corners(
            primitives.find((p) => p.getMaterial()?.getBaseColorTexture())!,
        );
        const back = faces.filter((c) => c.normal[2] === -1);
        const uvAt = (x: number, y: number) =>
            back.find((c) => c.at[0] === x && c.at[1] === y)?.uv;
        expect(back.every((c) => c.at[2] === -0.25)).toBe(true);
        expect(uvAt(-1, 3)).toEqual([0, 0]);
        expect(uvAt(1, 3)).toEqual([1, 0]);
        expect(uvAt(1, 0)).toEqual([1, 1]);
        expect(uvAt(-1, 0)).toEqual([0, 1]);
    });

    it("puts a floor piece's picture on its top, its top toward the back, the box just tall enough to show", async () => {
        // A height-0 piece and a thin one the planner makes a floor prop alike
        for (const height of [0, 0.02]) {
            const glb = pictureBoxGlb({
                width: 4,
                depth: 2,
                height,
                floor: true,
                picture: { bytes: await tree(), mimeType: "image/png" },
            });
            const { primitives } = await primitivesOf(glb);
            const pictured = primitives.find((p) =>
                p.getMaterial()?.getBaseColorTexture(),
            )!;
            const top = corners(pictured);
            expect(top).toHaveLength(6);
            expect(top.every((c) => c.normal.join() === "0,1,0")).toBe(true);
            const up = Math.fround(Math.max(height, MIN_PROP_HEIGHT));
            expect(top.every((c) => c.at[1] === up)).toBe(true);
            const uvAt = (x: number, z: number) =>
                top.find((c) => c.at[0] === x && c.at[2] === z)?.uv;
            expect(uvAt(-2, -1)).toEqual([0, 0]);
            expect(uvAt(2, -1)).toEqual([1, 0]);
            expect(uvAt(2, 1)).toEqual([1, 1]);
            expect(uvAt(-2, 1)).toEqual([0, 1]);
            // Every other face plain: the sides, the front and back, the bottom
            const rest = corners(
                primitives.find(
                    (p) => !p.getMaterial()?.getBaseColorTexture(),
                )!,
            );
            expect(new Set(rest.map((c) => c.normal.join()))).toEqual(
                new Set(["1,0,0", "-1,0,0", "0,0,1", "0,0,-1", "0,-1,0"]),
            );
        }
    });

    it("cuts a picture with see-through parts out, in the full and the distant copy alike", async () => {
        // Larger than the distant copy's texture cap, so that copy's texture is redrawn
        const glass = await solidPng(512, 512, [0, 0, 255, 0]);
        const result = await importModel(
            [
                {
                    name: "glass.glb",
                    bytes: pictureBoxGlb({
                        width: 2,
                        depth: 0.5,
                        height: 3,
                        floor: false,
                        picture: {
                            bytes: glass,
                            mimeType: "image/png",
                            cutout: true,
                        },
                    }),
                },
            ],
            { unitFix: "none", tilt: UPRIGHT, turn: 0 },
            env,
        );
        if (!result.ok)
            throw new Error(JSON.stringify(result.report.cantImport));
        const { model, distant } = result.model.parts;
        for (const copy of [model, distant]) {
            const doc = await readGlb(copy);
            const modes = doc
                .getRoot()
                .listMaterials()
                .map((m) => [!!m.getBaseColorTexture(), m.getAlphaMode()]);
            expect(new Set(modes.map((m) => m.join()))).toEqual(
                new Set(["true,MASK", "false,OPAQUE"]),
            );
            // three.js draws it as a cutout: a pixel under half opaque isn't drawn
            const materials = await threeMaterials(copy);
            const pictured = materials.find((m) => m.alphaTest > 0)!;
            expect(pictured.alphaTest).toBe(0.5);
            expect(pictured.transparent).toBe(false);
            expect(materials.filter((m) => m.alphaTest > 0)).toHaveLength(1);
        }
    });

    it("gives a cut-out prop that stands up only its two picture faces, over a floor no one sees", async () => {
        const png = await tree();
        const box = (cutout: boolean) =>
            pictureBoxGlb({
                width: 2,
                depth: 0.5,
                height: 3,
                floor: false,
                picture: { bytes: png, mimeType: "image/png", cutout },
            });
        const facesOf = async (glb: Uint8Array) => {
            const { primitives } = await primitivesOf(glb);
            const pictured = primitives.find((p) =>
                p.getMaterial()?.getBaseColorTexture(),
            )!;
            const plain = primitives.find(
                (p) => !p.getMaterial()?.getBaseColorTexture(),
            )!;
            return {
                pictured: corners(pictured),
                plain: corners(plain),
            };
        };

        // Cut out: no gray sides or top to frame the picture's see-through parts. Only the
        // ground-level bottom stays, facing the ground, so from above it still covers the footprint
        const cut = await facesOf(box(true));
        expect(new Set(cut.pictured.map((c) => c.normal.join()))).toEqual(
            new Set(["0,0,1", "0,0,-1"]),
        );
        expect(cut.pictured).toHaveLength(12);
        expect(cut.plain).toHaveLength(6);
        expect(cut.plain.every((c) => c.normal.join() === "0,-1,0")).toBe(true);
        expect(cut.plain.every((c) => c.at[1] === 0)).toBe(true);

        // Opaque: the whole box
        const solid = await facesOf(box(false));
        expect(new Set(solid.plain.map((c) => c.normal.join()))).toEqual(
            new Set(["1,0,0", "-1,0,0", "0,1,0", "0,-1,0"]),
        );

        // A floor piece is the whole box either way
        const { primitives } = await primitivesOf(
            pictureBoxGlb({
                width: 4,
                depth: 2,
                height: 0,
                floor: true,
                picture: {
                    bytes: png,
                    mimeType: "image/png",
                    cutout: true,
                },
            }),
        );
        const floorPlain = corners(
            primitives.find((p) => !p.getMaterial()?.getBaseColorTexture())!,
        );
        expect(new Set(floorPlain.map((c) => c.normal.join()))).toEqual(
            new Set(["1,0,0", "-1,0,0", "0,0,1", "0,0,-1", "0,-1,0"]),
        );
    });

    it("leaves an opaque picture opaque", async () => {
        const doc = await readGlb(
            pictureBoxGlb({
                width: 2,
                depth: 0.5,
                height: 3,
                floor: false,
                picture: { bytes: await tree(), mimeType: "image/png" },
            }),
        );
        expect(
            doc
                .getRoot()
                .listMaterials()
                .map((m) => m.getAlphaMode()),
        ).toEqual(["OPAQUE", "OPAQUE"]);
    });

    it("is taken by the model import as it is, at the prop's size", async () => {
        for (const height of [3, 0]) {
            const result = await importModel(
                [
                    {
                        name: "tree.glb",
                        bytes: pictureBoxGlb({
                            width: 2,
                            depth: 0.5,
                            height,
                            floor: height === 0,
                            picture: {
                                bytes: await tree(),
                                mimeType: "image/png",
                            },
                        }),
                    },
                ],
                { unitFix: "none", tilt: UPRIGHT, turn: 0 },
                env,
            );
            if (!result.ok)
                throw new Error(JSON.stringify(result.report.cantImport));
            // A floor piece's box is the thinnest block tall; its width and depth are the prop's,
            // so the app's size factor (by width and depth) is 1
            expect(result.model.sidecar.sizeM).toEqual({
                width: 2,
                height: height === 0 ? MIN_PROP_HEIGHT : height,
                depth: 0.5,
            });
            expect(result.report.fixedForYou.map((f) => f.code)).not.toContain(
                "pivotMoved",
            );
        }
    });

    it("gives a cut-out prop that stands up the same size and outline from above as an opaque one", async () => {
        const png = await tree();
        const imported = async (cutout: boolean) => {
            const result = await importModel(
                [
                    {
                        name: "tree.glb",
                        bytes: pictureBoxGlb({
                            width: 2,
                            depth: 0.5,
                            height: 3,
                            floor: false,
                            picture: {
                                bytes: png,
                                mimeType: "image/png",
                                cutout,
                            },
                        }),
                    },
                ],
                { unitFix: "none", tilt: UPRIGHT, turn: 0 },
                env,
            );
            if (!result.ok)
                throw new Error(JSON.stringify(result.report.cantImport));
            return result;
        };
        const [cut, solid] = [await imported(true), await imported(false)];
        expect(cut.model.sidecar.sizeM).toEqual({
            width: 2,
            height: 3,
            depth: 0.5,
        });
        expect(cut.report.fixedForYou.map((f) => f.code)).not.toContain(
            "pivotMoved",
        );
        expect(cut.model.sidecar.plan.outline).toEqual(
            solid.model.sidecar.plan.outline,
        );
    });
});
