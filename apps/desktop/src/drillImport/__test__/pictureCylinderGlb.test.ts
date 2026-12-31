// @vitest-environment node
/**
 * The round model a drill prop's picture is drawn on (a cylinder, `drillPropShapes.ts`): a valid
 * GLB the model import takes as it is, at the prop's size, with its picture wrapped once around
 * its side, or on its top for a floor piece, and its body in the prop's color.
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { DoubleSide, FrontSide } from "three";
import { importModel } from "@/showAssets/modelImport/pipeline";
import { UPRIGHT } from "@/showAssets/modelImport/orientation";
import { env } from "@/showAssets/modelImport/__test__/fixtures";
import { MIN_PROP_HEIGHT } from "@/view3d/core/props/propBlocks";
import {
    pictureCylinderGlb,
    type PictureCylinderInput,
} from "../pictureCylinderGlb";
import { MIN_PROP_DEPTH_M } from "../drillPropShapes";
import { PLAIN_GRAY_SRGB } from "../pictureBoxGlb";
import {
    corners,
    issues,
    primitivesOf,
    threeMaterials,
    tree,
} from "./glbTestKit";

async function partsOf(glb: Uint8Array) {
    const { doc, primitives } = await primitivesOf(glb);
    expect(primitives).toHaveLength(2);
    const pictured = primitives.find((p) =>
        p.getMaterial()?.getBaseColorTexture(),
    )!;
    const plain = primitives.find(
        (p) => !p.getMaterial()?.getBaseColorTexture(),
    )!;
    return { doc, pictured, plain };
}

const column = async (
    over: Partial<PictureCylinderInput> = {},
    cutout = false,
): Promise<Uint8Array> =>
    pictureCylinderGlb({
        width: 2,
        depth: 2,
        height: 3,
        floor: false,
        picture: { bytes: await tree(), mimeType: "image/png", cutout },
        ...over,
    });

const close = (a: number, b: number) => Math.abs(a - b) < 1e-5;

/** The materials three.js's loader makes of a GLB, by whether they wear the picture */
async function materialsByPicture(glb: Uint8Array) {
    const out = await threeMaterials(glb);
    // The picture can't load in Node, so the cut-out is how the pictured one shows
    return {
        pictured: out.find((m) => m.alphaTest > 0),
        plain: out.filter((m) => m.alphaTest === 0),
    };
}

describe("pictureCylinderGlb", () => {
    it("writes a valid GLB with the picture embedded once", async () => {
        const png = await tree();
        for (const cutout of [false, true]) {
            const glb = pictureCylinderGlb({
                width: 2,
                depth: 2,
                height: 3,
                floor: false,
                picture: { bytes: png, mimeType: "image/png", cutout },
            });
            expect(await issues(glb)).toEqual([]);
            const { doc } = await partsOf(glb);
            const textures = doc.getRoot().listTextures();
            expect(textures).toHaveLength(1);
            expect(Array.from(textures[0]!.getImage()!)).toEqual(
                Array.from(png),
            );
        }
    });

    it("wraps the picture once around a standing prop's side, with smooth normals out from the axis", async () => {
        const { pictured } = await partsOf(await column());
        const side = corners(pictured);
        for (const c of side) {
            const [x, y, z] = c.at as [number, number, number];
            // On the round side, from the ground to the top
            expect(close(Math.hypot(x, z), 1)).toBe(true);
            expect(close(y, 0) || close(y, 3)).toBe(true);
            // Smooth: each corner's normal points straight out from the axis through it
            const [nx, ny, nz] = c.normal as [number, number, number];
            expect(close(ny, 0)).toBe(true);
            expect(close(nx, x) && close(nz, z)).toBe(true);
            // The picture's top at the top, its bottom on the ground
            expect(c.uv![1]).toBe(close(y, 3) ? 0 : 1);
        }
        // 32 to 48 segments around
        const angles = new Set(
            side.map((c) =>
                Math.round((Math.atan2(c.at[0]!, c.at[2]!) * 180) / Math.PI),
            ),
        );
        expect(angles.size).toBeGreaterThanOrEqual(32);
        expect(angles.size).toBeLessThanOrEqual(48);
    });

    it("puts the picture's middle at the front and its left on the audience's left, the seam at the back", async () => {
        const { pictured } = await partsOf(await column());
        const side = corners(pictured);
        const uAt = (x: number, z: number) => [
            ...new Set(
                side
                    .filter((c) => close(c.at[0]!, x) && close(c.at[2]!, z))
                    .map((c) => c.uv![0]),
            ),
        ];
        // Seen from the audience (+z): the middle in front, the left quarter on their left (-x)
        expect(uAt(0, 1)).toEqual([0.5]);
        expect(uAt(-1, 0)).toEqual([0.25]);
        expect(uAt(1, 0)).toEqual([0.75]);
        // The two ends of the picture meet at the back
        expect(uAt(0, -1).sort()).toEqual([0, 1]);
    });

    it("gives a standing prop plain gray caps on top and on the ground", async () => {
        const { plain } = await partsOf(await column());
        const caps = corners(plain);
        expect(new Set(caps.map((c) => c.normal.join()))).toEqual(
            new Set(["0,1,0", "0,-1,0"]),
        );
        for (const c of caps)
            expect(c.normal[1] === 1 ? close(c.at[1]!, 3) : c.at[1] === 0).toBe(
                true,
            );
        const [r, g, b] = plain.getMaterial()!.getBaseColorFactor();
        expect(r).toBe(g);
        expect(g).toBe(b);
    });

    it("winds every triangle to face the way its normals point", async () => {
        for (const height of [3, 0]) {
            for (const cutout of [false, true]) {
                const glb = await column(
                    { height, floor: height === 0 },
                    cutout,
                );
                const { pictured, plain } = await partsOf(glb);
                for (const primitive of [pictured, plain]) {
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
                        for (const corner of [a, b, c]) {
                            const along = face.reduce(
                                (sum, v, k) => sum + v * corner.normal[k]!,
                                0,
                            );
                            expect(along).toBeGreaterThan(0);
                        }
                    }
                }
            }
        }
    });

    it("puts a floor piece's picture on its top, its top toward the back, the cylinder just tall enough to show", async () => {
        for (const height of [0, 0.02]) {
            const { pictured, plain } = await partsOf(
                await column({ width: 4, depth: 4, height, floor: true }),
            );
            const top = corners(pictured);
            const up = Math.fround(Math.max(height, MIN_PROP_HEIGHT));
            expect(top.every((c) => c.normal.join() === "0,1,0")).toBe(true);
            expect(top.every((c) => c.at[1] === up)).toBe(true);
            const uvAt = (x: number, z: number) =>
                top.find((c) => close(c.at[0]!, x) && close(c.at[2]!, z))?.uv;
            expect(uvAt(0, 0)).toEqual([0.5, 0.5]);
            expect(uvAt(0, -2)).toEqual([0.5, 0]);
            expect(uvAt(-2, 0)).toEqual([0, 0.5]);
            expect(uvAt(2, 0)).toEqual([1, 0.5]);
            expect(uvAt(0, 2)).toEqual([0.5, 1]);
            // The side and the bottom are plain
            const rest = corners(plain);
            expect(rest.some((c) => c.normal.join() === "0,-1,0")).toBe(true);
            expect(
                rest.every(
                    (c) =>
                        c.normal.join() === "0,-1,0" || close(c.normal[1]!, 0),
                ),
            ).toBe(true);
        }
    });

    it("wraps a see-through picture too; hollow, its side shows from inside and it has no lid", async () => {
        const cut = await partsOf(await column({}, true));
        const pictured = cut.pictured.getMaterial()!;
        expect(pictured.getAlphaMode()).toBe("MASK");
        expect(pictured.getDoubleSided()).toBe(true);
        // The same wrapped side as a solid picture's
        const solid = await partsOf(await column());
        expect(corners(cut.pictured)).toEqual(corners(solid.pictured));
        // No lid, which would frame the see-through parts: only the bottom, facing the ground
        const plain = corners(cut.plain);
        expect(plain.every((c) => c.normal.join() === "0,-1,0")).toBe(true);
        expect(plain.every((c) => c.at[1] === 0)).toBe(true);
        // three.js draws the side from both sides, the bottom from below only
        const three = await materialsByPicture(await column({}, true));
        expect(three.pictured!.side).toBe(DoubleSide);
        expect(three.plain.map((m) => m.side)).toEqual([FrontSide]);
        // A floor piece keeps its whole cylinder, one-sided
        const floor = await partsOf(
            await column({ height: 0, floor: true }, true),
        );
        expect(floor.pictured.getMaterial()!.getDoubleSided()).toBe(false);
        expect(corners(floor.plain).some((c) => close(c.normal[1]!, 0))).toBe(
            true,
        );
    });

    it("draws its body, the caps, in the prop's own color, else gray", async () => {
        const factor = async (over: Partial<PictureCylinderInput>) =>
            (await partsOf(await column(over))).plain
                .getMaterial()!
                .getBaseColorFactor();
        // sRGB 255, 0, 188 as glTF's linear factors
        const red = await factor({ body: { r: 255, g: 0, b: 188 } });
        expect(red[0]).toBeCloseTo(1, 5);
        expect(red[1]).toBe(0);
        expect(red[2]).toBeCloseTo(0.503, 3);
        expect(red[3]).toBe(1);
        expect(await factor({})).toEqual([0.5, 0.5, 0.5, 1]);
        // The gray a see-through part is filled with is the caps' gray, as sRGB
        expect(PLAIN_GRAY_SRGB).toEqual({ r: 188, g: 188, b: 188 });
    });

    it("writes an opaque cylinder, a cut-out floor piece and a hollow cylinder the same bytes as before", () => {
        // A model is stored by its hash: a changed byte would store a second copy of it
        const sha = (floor: boolean, cutout: boolean) =>
            createHash("sha256")
                .update(
                    pictureCylinderGlb({
                        width: 2,
                        depth: 0.5,
                        height: floor ? 0 : 3,
                        floor,
                        picture: {
                            bytes: Uint8Array.from({ length: 16 }, (_, i) => i),
                            mimeType: "image/png",
                            cutout,
                        },
                    }),
                )
                .digest("hex");
        expect([sha(false, false), sha(true, false), sha(true, true)]).toEqual([
            "266d89efa18d04a8c12eb87b95a6a45a2b0f7160238476cb978671bca9a5d873",
            "29bc4732add35b8b567c6d5ca196dab69b238a2777bb3dbae0e6d8bd134a7e44",
            "183720e293cfa62bee5d02559a307e9f98e342b853263f1d897737f3ca68d79b",
        ]);
        // The hollow cylinder, pinned from its first version
        expect(sha(false, true)).toBe(
            "f070c31a43fb39245c41f59b954c54ffcb5e9e5d1275d1725b0bd695806106c0",
        );
    });

    it("stays a valid, finite model at a zero or non-number size, never thinner than a box", async () => {
        const png = await tree();
        for (const bad of [0, -1, NaN, Infinity])
            for (const cutout of [false, true])
                for (const floor of [false, true]) {
                    const glb = pictureCylinderGlb({
                        width: bad,
                        depth: bad,
                        height: floor ? bad : NaN,
                        floor,
                        picture: { bytes: png, mimeType: "image/png", cutout },
                    });
                    expect(await issues(glb)).toEqual([]);
                    const { pictured, plain } = await partsOf(glb);
                    const all = [...corners(pictured), ...corners(plain)];
                    for (const c of all)
                        for (const v of [...c.at, ...c.normal, ...(c.uv ?? [])])
                            expect(Number.isFinite(v)).toBe(true);
                    const across = Math.max(
                        ...all.map((c) => Math.hypot(c.at[0]!, c.at[2]!)),
                    );
                    expect(close(across, MIN_PROP_DEPTH_M / 2)).toBe(true);
                    const top = Math.max(...all.map((c) => c.at[1]!));
                    expect(top).toBe(Math.fround(MIN_PROP_HEIGHT));
                }
    });

    it("leaves an opaque picture opaque", async () => {
        const { doc } = await partsOf(await column());
        expect(
            doc
                .getRoot()
                .listMaterials()
                .map((m) => m.getAlphaMode()),
        ).toEqual(["OPAQUE", "OPAQUE"]);
    });

    it("is taken by the model import as it is, at the prop's size, cut out or not with the whole circle from above", async () => {
        const imported = async (height: number, cutout: boolean) => {
            const result = await importModel(
                [
                    {
                        name: "tree.glb",
                        bytes: await column(
                            {
                                width: 0.9,
                                depth: 0.9,
                                height,
                                floor: height === 0,
                            },
                            cutout,
                        ),
                    },
                ],
                { unitFix: "none", tilt: UPRIGHT, turn: 0 },
                env,
            );
            if (!result.ok)
                throw new Error(JSON.stringify(result.report.cantImport));
            return result;
        };
        for (const height of [3.7, 0]) {
            const solid = await imported(height, false);
            expect(solid.model.sidecar.sizeM).toEqual({
                width: 0.9,
                height: height === 0 ? MIN_PROP_HEIGHT : height,
                depth: 0.9,
            });
            expect(solid.report.fixedForYou.map((f) => f.code)).not.toContain(
                "pivotMoved",
            );
            const cut = await imported(height, true);
            expect(cut.model.sidecar.sizeM).toEqual(solid.model.sidecar.sizeM);
            // The whole circle from above, to a grid cell (5 mm): the solid one's side marks the
            // rim's cells too, so the two outlines differ by a few millimeters
            const [ring, ...more] = cut.model.sidecar.plan.outline;
            expect(more).toHaveLength(0);
            const points = Array.from(
                { length: ring!.length / 2 },
                (_, k) => [ring![2 * k]!, ring![2 * k + 1]!] as const,
            );
            for (const [x, z] of points)
                expect(Math.abs(Math.hypot(x, z) - 450)).toBeLessThanOrEqual(5);
            const area =
                Math.abs(
                    points.reduce(
                        (sum, [x, z], k) =>
                            sum +
                            x * points[(k + 1) % points.length]![1] -
                            points[(k + 1) % points.length]![0] * z,
                        0,
                    ),
                ) / 2;
            expect(area / (Math.PI * 450 ** 2)).toBeGreaterThan(0.97);
        }
    });
});
