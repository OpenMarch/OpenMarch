// @vitest-environment node
/**
 * The far copy may collapse across shading seams to reach its target (#1188), but each triangle
 * must keep shading from its own side of a seam: CarConcept's far copy showed brake discs lit as
 * if they were their rims, torn and dark (#1473).
 */
import { expect, it } from "vitest";
import { Document, type Primitive } from "@gltf-transform/core";
import { importModel, splitTornShading, textureSeams } from "../pipeline";
import { DISTANT_TRIANGLE_CAP } from "../rules";
import { env, picked, readGlb, solidPng, writeGlb } from "./fixtures";

type Vec3 = [number, number, number];

interface MeshData {
    positions: number[];
    normals: number[];
    uvs: number[];
    indices: number[];
}

/**
 * An `n` × `n` grid from `corner` along `u` and `v`, flat-shaded with `normal`, its texture
 * coordinates from `uv` at each point
 */
function addGrid(
    out: MeshData,
    corner: Vec3,
    u: Vec3,
    v: Vec3,
    normal: Vec3,
    n: number,
    uv: (point: number[]) => [number, number],
) {
    const start = out.positions.length / 3;
    for (let j = 0; j <= n; j++)
        for (let i = 0; i <= n; i++) {
            const point = corner.map(
                (c, k) => c + (u[k] * i) / n + (v[k] * j) / n,
            );
            out.positions.push(...point);
            out.normals.push(...normal);
            out.uvs.push(...uv(point));
        }
    for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
            const a = start + j * (n + 1) + i;
            const b = a + n + 1;
            out.indices.push(a, a + 1, b, a + 1, b + 1, b);
        }
}

/** Texture laid on from above, continuous over every edge */
const fromAbove = (point: number[]): [number, number] => [
    point[0] / 2 + 0.5,
    point[2] / 2 + 0.5,
];

/**
 * A flat-shaded box standing on the plate, `size` m on each side, its sides and top each a 2 × 2
 * grid: every edge is a shading seam, none a texture seam
 */
function addStud(out: MeshData, x: number, z: number, size: number) {
    const h = size / 2;
    const sides: [Vec3, Vec3, Vec3, Vec3][] = [
        [
            [x - h, size, z - h],
            [0, 0, size],
            [size, 0, 0],
            [0, 1, 0],
        ],
        [
            [x - h, 0, z + h],
            [size, 0, 0],
            [0, size, 0],
            [0, 0, 1],
        ],
        [
            [x + h, 0, z - h],
            [-size, 0, 0],
            [0, size, 0],
            [0, 0, -1],
        ],
        [
            [x + h, 0, z + h],
            [0, 0, -size],
            [0, size, 0],
            [1, 0, 0],
        ],
        [
            [x - h, 0, z - h],
            [0, 0, size],
            [0, size, 0],
            [-1, 0, 0],
        ],
    ];
    for (const [corner, u, v, normal] of sides)
        addGrid(out, corner, u, v, normal, 2, fromAbove);
}

const STUD = 0.06;

/**
 * A flat 2 m plate of 32 stripes studded with 18 × 18 small flat-shaded boxes, 13,984 triangles,
 * occlusion baked onto the same texture
 */
async function studdedPlate(
    stripes = 32,
    studs = 18,
    grid = 4,
): Promise<Uint8Array> {
    const mesh: MeshData = { positions: [], normals: [], uvs: [], indices: [] };
    // Stripes alternate between two islands of the texture, 0.4 apart at each stripe's edge
    for (let i = 0; i < stripes; i++)
        addGrid(
            mesh,
            [(2 * i) / stripes - 1, 0, -1],
            [0, 0, 2],
            [2 / stripes, 0, 0],
            [0, 1, 0],
            grid,
            ([x, , z]) => [
                (i % 2) * 0.6 + (((x + 1) * stripes) / 2 - i) * 0.2,
                (z + 1) / 2,
            ],
        );
    for (let z = 0; z < studs; z++)
        for (let x = 0; x < studs; x++)
            addStud(mesh, (x - 8.5) / 9.5, (z - 8.5) / 9.5, STUD);

    const doc = new Document();
    const buffer = doc.createBuffer();
    const accessor = (type: "VEC2" | "VEC3", values: number[]) =>
        doc
            .createAccessor()
            .setType(type)
            .setArray(new Float32Array(values))
            .setBuffer(buffer);
    const texture = doc
        .createTexture("image")
        .setMimeType("image/png")
        .setImage(await solidPng(64, 64, [200, 60, 60, 255]));
    const prim = doc
        .createPrimitive()
        .setAttribute("POSITION", accessor("VEC3", mesh.positions))
        .setAttribute("NORMAL", accessor("VEC3", mesh.normals))
        .setAttribute("TEXCOORD_0", accessor("VEC2", mesh.uvs))
        .setIndices(
            doc
                .createAccessor()
                .setType("SCALAR")
                .setArray(new Uint32Array(mesh.indices))
                .setBuffer(buffer),
        )
        .setMaterial(
            doc
                .createMaterial("plate")
                .setBaseColorTexture(texture)
                .setOcclusionTexture(texture),
        );
    doc.createScene().addChild(
        doc
            .createNode("plate")
            .setMesh(doc.createMesh("plate").addPrimitive(prim)),
    );
    return writeGlb(doc);
}

/** Corners lit as if facing more than 60° away from their own triangle */
function tornCorners(doc: Document) {
    let torn = 0;
    const p = [0, 1, 2].map(() => [0, 0, 0]);
    const n = [0, 1, 2].map(() => [0, 0, 0]);
    for (const mesh of doc.getRoot().listMeshes())
        for (const prim of mesh.listPrimitives()) {
            const indices = prim.getIndices()!;
            const position = prim.getAttribute("POSITION")!;
            const normal = prim.getAttribute("NORMAL")!;
            for (let i = 0; i < indices.getCount(); i += 3) {
                for (let k = 0; k < 3; k++) {
                    const v = indices.getScalar(i + k);
                    position.getElement(v, p[k]);
                    normal.getElement(v, n[k]);
                }
                const a = p[1].map((x, j) => x - p[0][j]);
                const b = p[2].map((x, j) => x - p[0][j]);
                const face = [
                    a[1] * b[2] - a[2] * b[1],
                    a[2] * b[0] - a[0] * b[2],
                    a[0] * b[1] - a[1] * b[0],
                ];
                const area = Math.hypot(...face);
                // A sliver of collinear points has no facing to compare with
                if (area < 1e-8) continue;
                for (const m of n)
                    if (
                        (m[0] * face[0] + m[1] * face[1] + m[2] * face[2]) /
                            (area * Math.hypot(...m)) <
                        0.5
                    )
                        torn++;
            }
        }
    return torn;
}

/** The widest any triangle reaches across the texture */
function uvSpan(doc: Document) {
    let span = 0;
    const t = [0, 1, 2].map(() => [0, 0]);
    for (const mesh of doc.getRoot().listMeshes())
        for (const prim of mesh.listPrimitives()) {
            const indices = prim.getIndices()!;
            const uv = prim.getAttribute("TEXCOORD_0")!;
            for (let i = 0; i < indices.getCount(); i += 3) {
                for (let k = 0; k < 3; k++)
                    uv.getElement(indices.getScalar(i + k), t[k]);
                for (let k = 0; k < 3; k++)
                    span = Math.max(
                        span,
                        Math.abs(t[k][0] - t[(k + 1) % 3][0]),
                    );
            }
        }
    return span;
}

it("lights each far-copy triangle from its own side of a shading seam", async () => {
    const result = await importModel(
        [picked("studs.glb", await studdedPlate())],
        { detail: "detailed" },
        env,
    );
    if (!result.ok) throw new Error(JSON.stringify(result.report.cantImport));
    const near = tornCorners(await readGlb(result.model.parts.model));
    const far = tornCorners(await readGlb(result.model.parts.distant));

    expect(result.model.sidecar.triangles).toBe(13_984);
    expect(near).toBe(0);
    // Only collapsing across the studs' shading seams gets this far
    expect(result.model.sidecar.distantTriangles).toBeLessThanOrEqual(
        DISTANT_TRIANGLE_CAP,
    );
    expect(far).toBe(0);
}, 60_000);

it("keeps texture seams between distant parts of the texture in the far copy", async () => {
    const result = await importModel(
        [picked("stripes.glb", await studdedPlate(1024, 0, 2))],
        { detail: "detailed" },
        env,
    );
    if (!result.ok) throw new Error(JSON.stringify(result.report.cantImport));
    const far = await readGlb(result.model.parts.distant);

    // A stripe spans 0.2 of the texture; a triangle across its edge would reach the other island
    expect(uvSpan(await readGlb(result.model.parts.model))).toBeCloseTo(0.1);
    expect(uvSpan(far)).toBeLessThanOrEqual(0.2 + 1e-6);
    // Baked occlusion has seams everywhere; the far copy goes without it
    expect(
        far
            .getRoot()
            .listMaterials()
            .map((material) => material.getOcclusionTexture()),
    ).toEqual([null]);
}, 60_000);

/** One part of `positions` and `indices`, with `normals` and, if given, texture coordinates */
function part(
    positions: number[],
    normals: number[],
    indices: number[],
    uvs?: number[],
): Primitive {
    const doc = new Document();
    const buffer = doc.createBuffer();
    const accessor = (type: "VEC2" | "VEC3" | "SCALAR", values: number[]) =>
        doc
            .createAccessor()
            .setType(type)
            .setArray(
                type === "SCALAR"
                    ? new Uint32Array(values)
                    : new Float32Array(values),
            )
            .setBuffer(buffer);
    const prim = doc
        .createPrimitive()
        .setAttribute("POSITION", accessor("VEC3", positions))
        .setAttribute("NORMAL", accessor("VEC3", normals))
        .setIndices(accessor("SCALAR", indices));
    if (uvs)
        prim.setAttribute("TEXCOORD_0", accessor("VEC2", uvs)).setMaterial(
            doc
                .createMaterial()
                .setBaseColorTexture(
                    doc.createTexture().setMimeType("image/png"),
                ),
        );
    return prim;
}

it("splits a torn vertex by facing even when a sliver comes first", () => {
    // Vertex 0 at the origin, lit sideways, shared by a sliver, then a triangle facing up, then
    // one facing 150° away from it
    const away = [0.5, -Math.sqrt(3) / 2, 0];
    const prim = part(
        [
            0,
            0,
            0,
            1,
            0,
            0,
            2,
            0,
            0,
            0,
            0,
            1,
            1,
            0,
            0,
            0,
            0,
            1,
            away[1],
            -away[0],
            0,
        ],
        [1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, ...away, ...away],
        [0, 1, 2, 0, 3, 4, 0, 5, 6],
    );
    splitTornShading(prim);

    const position = prim.getAttribute("POSITION")!;
    const normal = prim.getAttribute("NORMAL")!;
    const indices = prim.getIndices()!;
    const p = [0, 1, 2].map(() => [0, 0, 0]);
    const n = [0, 0, 0];
    const facings: number[] = [];
    for (let i = 3; i < indices.getCount(); i += 3) {
        for (let k = 0; k < 3; k++)
            position.getElement(indices.getScalar(i + k), p[k]);
        const a = p[1].map((x, j) => x - p[0][j]);
        const b = p[2].map((x, j) => x - p[0][j]);
        const face = [
            a[1] * b[2] - a[2] * b[1],
            a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0],
        ];
        normal.getElement(indices.getScalar(i), n);
        facings.push(
            (n[0] * face[0] + n[1] * face[1] + n[2] * face[2]) /
                Math.hypot(...face),
        );
    }
    // Each triangle's corner at the origin is lit from the triangle's own facing
    expect(facings.map((f) => +f.toFixed(6))).toEqual([1, 1]);
});

it("finds a texture seam between any two vertices at a point", () => {
    // Three vertices at one point: A and C side by side in the texture, B far off
    const prim = part(
        [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
        [0, 4, 3, 1, 4, 3, 2, 4, 3],
        [0, 0, 0.6, 0, 0.1, 0, 0, 0, 0, 0],
    );
    const positions = prim.getAttribute("POSITION")!.getArray() as Float32Array;
    expect([...textureSeams(prim, positions, 3)!.slice(0, 3)]).toEqual([
        2, 2, 2,
    ]);
});
