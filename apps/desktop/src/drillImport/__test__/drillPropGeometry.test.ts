// @vitest-environment node
/**
 * The shapes a drill prop is drawn as beyond the box and the cylinder (`drillPropGeometry.ts`):
 * each a valid GLB the model import takes as it is, filling the prop's size exactly, its faces
 * turned out, its picture where the module says, its footprint the outline its item draws.
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Primitive } from "@gltf-transform/core";
import { importModel } from "@/showAssets/modelImport/pipeline";
import { UPRIGHT } from "@/showAssets/modelImport/orientation";
import { env } from "@/showAssets/modelImport/__test__/fixtures";
import {
    shapeModelGlb,
    stairCount,
    STAIR_RISE_M,
    type ShapeModelInput,
} from "../drillPropGeometry";
import {
    DRILL_PROP_CATALOG,
    propOutlineOf,
    SLOPE_RISES_TOWARD,
    STAIRS_RISE_TOWARD,
    type GeneratedPropShape,
} from "../drillPropShapes";
import { issues, primitivesOf, tree } from "./glbTestKit";

const SHAPES: GeneratedPropShape[] = [
    "disc",
    "sphere",
    "dome",
    "cone",
    "pyramid3",
    "pyramid4",
    "prism",
    "lyingPrism",
    "tube",
    "ramp",
    "stairs",
];
/** Shapes with no dent: every face's normal points away from the middle */
const CONVEX: GeneratedPropShape[] = SHAPES.filter(
    (s) => s !== "tube" && s !== "stairs",
);
/** Shapes whose footprint is a triangle with an edge along the front */
const TRIANGULAR = new Set<GeneratedPropShape>(["pyramid3", "prism"]);
/** Shapes round from above */
const ROUND = new Set<GeneratedPropShape>(["sphere", "dome", "cone", "tube"]);

const SIZE = { width: 2, height: 3, depth: 1.5 };

const model = async (
    shape: GeneratedPropShape,
    over: Partial<ShapeModelInput> = {},
): Promise<Uint8Array> =>
    shapeModelGlb(shape, {
        ...SIZE,
        picture: { bytes: await tree(), mimeType: "image/png" },
        ...over,
    });

/** Each corner of each triangle of a primitive */
function triangles(primitive: Primitive) {
    const position = primitive.getAttribute("POSITION")!;
    const normal = primitive.getAttribute("NORMAL")!;
    const uv = primitive.getAttribute("TEXCOORD_0")!;
    const indices = primitive.getIndices()!;
    const corner = (i: number) => {
        const v = indices.getScalar(i);
        return {
            at: position.getElement(v, []) as number[],
            normal: normal.getElement(v, []) as number[],
            uv: uv.getElement(v, []) as number[],
        };
    };
    return Array.from({ length: indices.getCount() / 3 }, (_, t) => [
        corner(3 * t),
        corner(3 * t + 1),
        corner(3 * t + 2),
    ]);
}

const cross = (u: number[], v: number[]) => [
    u[1]! * v[2]! - u[2]! * v[1]!,
    u[2]! * v[0]! - u[0]! * v[2]!,
    u[0]! * v[1]! - u[1]! * v[0]!,
];
const minus = (a: number[], b: number[]) => a.map((x, i) => x - b[i]!);
const dot = (a: number[], b: number[]) =>
    a.reduce((sum, x, i) => sum + x * b[i]!, 0);

describe("generated prop shapes", () => {
    it("writes each as a valid GLB with its picture embedded once, and with none as a plain one", async () => {
        const png = await tree();
        for (const shape of SHAPES) {
            const glb = await model(shape);
            expect(await issues(glb), shape).toEqual([]);
            const { doc, primitives } = await primitivesOf(glb);
            const textures = doc.getRoot().listTextures();
            expect(textures, shape).toHaveLength(1);
            expect(Array.from(textures[0]!.getImage()!)).toEqual(
                Array.from(png),
            );
            expect(
                primitives.filter((p) =>
                    p.getMaterial()?.getBaseColorTexture(),
                ),
            ).toHaveLength(1);

            const plain = shapeModelGlb(shape, {
                ...SIZE,
                picture: null,
                body: { r: 255, g: 0, b: 0 },
            });
            expect(await issues(plain), shape).toEqual([]);
            const bare = await primitivesOf(plain);
            expect(bare.doc.getRoot().listTextures()).toHaveLength(0);
            expect(bare.primitives).toHaveLength(1);
            expect(
                bare.primitives[0]!.getMaterial()!.getBaseColorFactor(),
            ).toEqual([1, 0, 0, 1]);
        }
    });

    it("fills the prop's size exactly: width along x, height up from the ground, depth along z", async () => {
        for (const shape of SHAPES)
            for (const picture of [true, false]) {
                const { primitives } = await primitivesOf(
                    await model(shape, picture ? {} : { picture: null }),
                );
                const position = primitives.map(
                    (p) => p.getAttribute("POSITION")!,
                );
                const min = [0, 1, 2].map((a) =>
                    Math.min(...position.map((p) => p.getMin([])[a]!)),
                );
                const max = [0, 1, 2].map((a) =>
                    Math.max(...position.map((p) => p.getMax([])[a]!)),
                );
                expect(
                    min.map((v) => +v.toFixed(5)),
                    shape,
                ).toEqual([-1, 0, -0.75]);
                expect(
                    max.map((v) => +v.toFixed(5)),
                    shape,
                ).toEqual([1, 3, 0.75]);
            }
    });

    it("turns every face out: counter-clockwise from where its normals point, and out from a convex shape's middle", async () => {
        for (const shape of SHAPES) {
            const { primitives } = await primitivesOf(await model(shape));
            const all = primitives.flatMap(triangles);
            const corners = all.flat();
            const middle = [0, 1, 2].map(
                (a) =>
                    corners.reduce((sum, c) => sum + c.at[a]!, 0) /
                    corners.length,
            );
            for (const [a, b, c] of all) {
                const face = cross(minus(b!.at, a!.at), minus(c!.at, a!.at));
                if (Math.hypot(...face) < 1e-9) continue;
                for (const corner of [a!, b!, c!]) {
                    expect(dot(face, corner.normal), shape).toBeGreaterThan(0);
                    expect(Math.hypot(...corner.normal)).toBeCloseTo(1, 4);
                    for (const u of corner.uv) {
                        expect(u).toBeGreaterThanOrEqual(0);
                        expect(u).toBeLessThanOrEqual(1);
                    }
                }
                if (CONVEX.includes(shape)) {
                    const center = [0, 1, 2].map(
                        (i) => (a!.at[i]! + b!.at[i]! + c!.at[i]!) / 3,
                    );
                    expect(
                        dot(face, minus(center, middle)),
                        shape,
                    ).toBeGreaterThan(0);
                }
            }
        }
    });

    it("stays a valid, finite model at a zero or non-number size", async () => {
        for (const shape of SHAPES)
            for (const bad of [0, -1, NaN, Infinity]) {
                const glb = await model(shape, {
                    width: bad,
                    depth: bad,
                    height: bad,
                });
                expect(await issues(glb), `${shape} ${bad}`).toEqual([]);
                const { primitives } = await primitivesOf(glb);
                for (const p of primitives) {
                    const position = p.getAttribute("POSITION")!;
                    const normal = p.getAttribute("NORMAL")!;
                    for (const a of [position, normal])
                        for (let i = 0; i < a.getCount(); i++)
                            for (const v of a.getElement(i, []))
                                expect(Number.isFinite(v), shape).toBe(true);
                }
            }
    });

    it("wraps a sphere's picture as a world map is: its middle at the front, its top at the top", async () => {
        const { primitives } = await primitivesOf(await model("sphere"));
        const corners = triangles(primitives[0]!).flat();
        const middle = corners.find(
            (c) =>
                Math.abs(c.uv[0]! - 0.5) < 1e-6 &&
                Math.abs(c.uv[1]! - 0.5) < 1e-6,
        )!;
        expect(middle.at.map((v) => +v.toFixed(5) + 0)).toEqual([0, 1.5, 0.75]);
        // A quarter round toward the audience's left
        const left = corners.find(
            (c) =>
                Math.abs(c.uv[0]! - 0.25) < 1e-6 &&
                Math.abs(c.uv[1]! - 0.5) < 1e-6,
        )!;
        expect(left.at.map((v) => +v.toFixed(5) + 0)).toEqual([-1, 1.5, 0]);
        for (const c of corners.filter((c) => c.uv[1] === 0))
            expect(c.at[1]).toBeCloseTo(3, 5);
    });

    it("cuts a standing circle's picture to the circle, front and back", async () => {
        const { primitives } = await primitivesOf(await model("disc"));
        const pictured = primitives.find((p) =>
            p.getMaterial()?.getBaseColorTexture(),
        )!;
        for (const c of triangles(pictured).flat()) {
            // On a front or back face, inside the circle the picture's square is cut to
            expect(Math.abs(Math.abs(c.at[2]!) - 0.75)).toBeLessThan(1e-6);
            const [u, v] = c.uv as [number, number];
            expect(Math.hypot(u - 0.5, v - 0.5)).toBeLessThanOrEqual(
                0.5 + 1e-6,
            );
            expect(c.at[0]).toBeCloseTo((u - 0.5) * 2, 5);
            expect(c.at[1]).toBeCloseTo((1 - v) * 3, 5);
        }
    });

    it("raises a ramp toward the back at angle 0, and stairs in steps of about 7 inches", async () => {
        expect(SLOPE_RISES_TOWARD).toBe("back");
        {
            const { primitives } = await primitivesOf(
                await model("ramp", { picture: null }),
            );
            const corners = triangles(primitives[0]!).flat();
            // The top is all at the back, the front edge on the ground
            for (const c of corners.filter(
                (c) => Math.abs(c.at[1]! - 3) < 1e-6,
            ))
                expect(c.at[2]!).toBeLessThan(0.75 - 1e-6);
            expect(
                corners.some(
                    (c) => Math.abs(c.at[1]! - 3) < 1e-6 && c.at[2] === -0.75,
                ),
            ).toBe(true);
            for (const c of corners.filter(
                (c) => Math.abs(c.at[2]! - 0.75) < 1e-6,
            ))
                expect(c.at[1]!).toBeLessThanOrEqual(1e-6);
        }
        expect(stairCount(1.2)).toBe(7);
        expect(stairCount(3)).toBe(17);
        expect(stairCount(0)).toBe(1);
        expect(stairCount(NaN)).toBe(1);
        // Each tread is level: a staircase 3 m tall has 17 heights of corners above the ground
        const { primitives } = await primitivesOf(
            await model("stairs", { picture: null }),
        );
        const heights = new Set(
            triangles(primitives[0]!)
                .flat()
                .map((c) => c.at[1]!.toFixed(4)),
        );
        expect(heights.size).toBe(18);
    });

    describe("stairs rise along their longer side", () => {
        const stairsOf = async (width: number, depth: number) => {
            const { primitives } = await primitivesOf(
                await model("stairs", { width, depth, picture: null }),
            );
            const corners = triangles(primitives[0]!).flat();
            const top = corners.filter((c) => Math.abs(c.at[1]! - 3) < 1e-6);
            const ground = corners.filter(
                (c) =>
                    c.at[1]! <= 1e-6 &&
                    corners.some(
                        (o) =>
                            o.at[0] === c.at[0] &&
                            o.at[2] === c.at[2] &&
                            o.at[1]! > 0.1,
                    ),
            );
            const bounds = (axis: number) => [
                Math.min(...corners.map((c) => c.at[axis]!)),
                Math.max(...corners.map((c) => c.at[axis]!)),
            ];
            return { corners, top, ground, bounds };
        };

        it("toward the back when deeper than wide, and on a tie", async () => {
            for (const [width, depth] of [
                [1.5, 2],
                [2, 2],
            ] as const) {
                const { top, bounds } = await stairsOf(width, depth);
                expect(bounds(0)).toEqual([-width / 2, width / 2]);
                expect(bounds(2)).toEqual([-depth / 2, depth / 2]);
                // The top step is the last tread, one of 17 along the depth, ending at the back
                for (const c of top) {
                    expect(c.at[2]!).toBeLessThanOrEqual(
                        -depth / 2 + depth / stairCount(3) + 1e-6,
                    );
                }
                expect(Math.min(...top.map((c) => c.at[2]!))).toBeCloseTo(
                    -depth / 2,
                    6,
                );
            }
        });

        it("toward STAIRS_RISE_TOWARD when wider than deep, its treads spanning the depth", async () => {
            const { top, corners, bounds } = await stairsOf(2, 1.5);
            expect(bounds(0)).toEqual([-1, 1]);
            expect(bounds(2)).toEqual([-0.75, 0.75]);
            expect(bounds(1)).toEqual([0, 3]);
            const high = STAIRS_RISE_TOWARD === "right" ? 1 : -1;
            // The top step is the last tread, one of 17 along the width, ending at the high end
            for (const c of top)
                expect(c.at[0]! * high).toBeGreaterThanOrEqual(
                    1 - 2 / stairCount(3) - 1e-6,
                );
            expect(Math.max(...top.map((c) => c.at[0]! * high))).toBeCloseTo(
                1,
                6,
            );
            // The low end is on the ground: nothing at the other end is above one riser
            for (const c of corners.filter(
                (c) => Math.abs(c.at[0]! + high) < 1e-6,
            ))
                expect(c.at[1]!).toBeLessThanOrEqual(STAIR_RISE_M + 1e-6);
            // Faces still point out of the stairs: every normal agrees with its triangle's winding
            for (const [a, b, c] of triangles(
                (await primitivesOf(await model("stairs", { picture: null })))
                    .primitives[0]!,
            )) {
                const n = cross(minus(b!.at, a!.at), minus(c!.at, a!.at));
                expect(dot(n, a!.normal)).toBeGreaterThanOrEqual(-1e-9);
            }
        });

        it("lifts the two stairs of file 34, turned 135 and -45 degrees end to end, toward the seam between them", () => {
            const width = 9 * 0.3048;
            // The prop's width axis points by its turn, clockwise on the canvas (y down), as
            // `onFootprint` in `planDrillImport.ts` takes it
            const axis = (degrees: number) => [
                Math.cos((degrees * Math.PI) / 180),
                Math.sin((degrees * Math.PI) / 180),
            ];
            // The seam is the origin; each prop's center is half a width from it along its axis
            // (file 34: the two sit end to end, a performer at the seam)
            const toward = STAIRS_RISE_TOWARD === "right" ? 1 : -1;
            const highEnd = (degrees: number) => {
                const [ax, ay] = axis(degrees);
                // The seam end of the prop is its +x end for the 135 one and also for the -45
                const center = [(-width / 2) * ax!, (-width / 2) * ay!];
                return [
                    center[0]! + toward * (width / 2) * ax!,
                    center[1]! + toward * (width / 2) * ay!,
                ];
            };
            for (const end of [highEnd(135), highEnd(-45)]) {
                expect(end[0]).toBeCloseTo(0, 9);
                expect(end[1]).toBeCloseTo(0, 9);
            }
        });
    });

    it("is taken by the model import as it is, its footprint the outline its item draws", async () => {
        const rowOf = (shape: GeneratedPropShape) =>
            DRILL_PROP_CATALOG.find((r) => r.base === shape)!;
        for (const shape of SHAPES) {
            const result = await importModel(
                [{ name: `${shape}.glb`, bytes: await model(shape) }],
                { unitFix: "none", tilt: UPRIGHT, turn: 0 },
                env,
            );
            if (!result.ok)
                throw new Error(JSON.stringify(result.report.cantImport));
            const { sizeM, plan } = result.model.sidecar;
            expect(sizeM, shape).toEqual(SIZE);
            const outline = propOutlineOf({ propModel: rowOf(shape).id });
            expect(outline, shape).toBe(
                ROUND.has(shape) ? "circle" : "rectangle",
            );
            // The footprint from above, in mm: a circle's area, a triangle's or the whole box's
            const [ring] = plan.outline;
            const points = Array.from(
                { length: ring!.length / 2 },
                (_, k) => [ring![2 * k]!, ring![2 * k + 1]!] as const,
            );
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
            const box = SIZE.width * SIZE.depth * 1e6;
            const expected = ROUND.has(shape)
                ? (Math.PI / 4) * box
                : TRIANGULAR.has(shape)
                  ? box / 2
                  : box;
            expect(area / expected, shape).toBeGreaterThan(0.95);
            expect(area / expected, shape).toBeLessThan(1.06);
        }
    });

    it("writes each shape the same bytes as its first version", () => {
        // A model is stored by its hash: a changed byte would store a second copy of it
        const sha = (shape: GeneratedPropShape, pictured: boolean) =>
            createHash("sha256")
                .update(
                    shapeModelGlb(shape, {
                        width: 2,
                        depth: 0.5,
                        height: 3,
                        picture: pictured
                            ? {
                                  bytes: Uint8Array.from(
                                      { length: 16 },
                                      (_, i) => i,
                                  ),
                                  mimeType: "image/png",
                              }
                            : null,
                    }),
                )
                .digest("hex")
                .slice(0, 16);
        expect(
            Object.fromEntries(
                SHAPES.map((s) => [s, [sha(s, true), sha(s, false)]]),
            ),
        ).toEqual({
            // [wearing a picture, plain], the first 16 hex digits of each
            disc: ["27755ff6b7e40742", "e468fde1c2e359c4"],
            sphere: ["d3e89228e3940e66", "c7202a98ceafced0"],
            dome: ["b53e0117dfbf001e", "a0dd8cae74edeb4b"],
            cone: ["9e060386160cbdb7", "0549ee6593f6fa8c"],
            pyramid3: ["735e00d8fa7a6196", "84e88f9cf817ac5e"],
            pyramid4: ["fe43822727e56d2e", "cf40d9797d9de5b6"],
            prism: ["c9deca3c1ecca7f1", "85adb28b498824ac"],
            lyingPrism: ["d1680f6d8524b23d", "c64d01bb2c34d936"],
            tube: ["45fb3d65d8f85ae8", "0388e8d8156f13d3"],
            ramp: ["de67b702700b42b3", "7e27e4d550b0767c"],
            stairs: ["f0f3402871cff361", "5306356c2fb18ac3"],
        });
    });
});
