// @vitest-environment node
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import type { Scene } from "@gltf-transform/core";
import { listTextureInfoByMaterial } from "@gltf-transform/functions";
import { expect, it } from "vitest";
import { importModel } from "../pipeline";
import {
    primitiveTriangles,
    sceneNodes,
    sceneOf,
    sceneTriangles,
    worldTriangles,
} from "../sceneTriangles";
import {
    renderThumbnail,
    thumbnailView,
    THUMBNAIL_SIZE,
    type ColoredTriangle,
} from "../thumbnail";
import { env, picked, readGlb } from "./fixtures";

const dir = process.env.MODEL_IMPORT_CAR_FIXTURES;

function filesFor(dir: string, name: string) {
    const load = (file: string) =>
        picked(file, new Uint8Array(readFileSync(join(dir, file))));
    if (name.endsWith(".glb")) return [load(name)];
    const model = load(name);
    const json = JSON.parse(new TextDecoder().decode(model.bytes));
    const uris = new Set<string>(
        [...json.buffers, ...json.images].map(({ uri }) => uri),
    );
    return [model, ...Array.from(uris, load)];
}

function alpha(png: Uint8Array) {
    const imageData: Uint8Array[] = [];
    const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
    for (let offset = 8; offset < png.length; ) {
        const length = view.getUint32(offset);
        if (view.getUint32(offset + 4) === 0x49444154)
            imageData.push(png.subarray(offset + 8, offset + 8 + length));
        offset += length + 12;
    }
    const data = inflateSync(Buffer.concat(imageData));
    const pixels: number[] = [];
    for (let y = 0; y < THUMBNAIL_SIZE; y++) {
        const row = y * (1 + THUMBNAIL_SIZE * 4);
        expect(data[row]).toBe(0);
        for (let x = 0; x < THUMBNAIL_SIZE; x++)
            pixels.push(data[row + 4 + x * 4]);
    }
    return pixels;
}

function measure(near: number[], far: number[]) {
    let intersection = 0;
    let union = 0;
    let missing = 0;
    let original = 0;
    for (let i = 0; i < near.length; i++) {
        intersection += Math.min(near[i], far[i]);
        union += Math.max(near[i], far[i]);
        missing += Math.max(0, near[i] - far[i]);
        original += near[i];
    }
    return { overlap: intersection / union, missing: missing / original };
}

function rotated(triangles: ReturnType<typeof worldTriangles>, yaw: number) {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    return triangles.map(
        ({ positions, material }): ColoredTriangle => ({
            positions: positions.map((value, i) => {
                if (i % 3 === 0) return c * value + s * positions[i + 2];
                if (i % 3 === 2) return c * value - s * positions[i - 2];
                return value;
            }),
            color: (material?.getBaseColorFactor().slice(0, 3) as
                | [number, number, number]
                | undefined) ?? [0.5, 0.5, 0.5],
        }),
    );
}

// Degenerate triangles share the detailed model's framing but contribute no pixels.
function framing(triangles: ColoredTriangle[]): ColoredTriangle[] {
    const extrema = [Infinity, -Infinity, Infinity, -Infinity];
    const points = extrema.map(() => [0, 0, 0]);
    for (const { positions } of triangles)
        for (let i = 0; i < positions.length; i += 3) {
            const p: [number, number, number] = [
                positions[i],
                positions[i + 1],
                positions[i + 2],
            ];
            const [x, y] = thumbnailView(...p);
            for (const [j, value] of [x, x, y, y].entries())
                if (j % 2 === 0 ? value < extrema[j] : value > extrema[j]) {
                    extrema[j] = value;
                    points[j] = p;
                }
        }
    return points.map((p) => ({
        positions: [...p, ...p, ...p],
        color: [0, 0, 0],
    }));
}

// The far copy goes without baked occlusion (#1473)
function partLayouts(scene: Scene, occlusion = true) {
    return sceneNodes(scene).flatMap((node) =>
        (node.getMesh()?.listPrimitives() ?? [])
            .filter((primitive) => primitiveTriangles(primitive) > 0)
            .map((primitive) => {
                const material = primitive.getMaterial();
                return {
                    node: node.getName(),
                    material: material?.getName(),
                    attributes: primitive
                        .listSemantics()
                        .sort()
                        .map((semantic) => {
                            const attribute = primitive.getAttribute(semantic)!;
                            return [
                                semantic,
                                attribute.getType(),
                                attribute.getNormalized(),
                            ];
                        }),
                    textures:
                        material &&
                        listTextureInfoByMaterial(material)
                            .filter(
                                (info) =>
                                    occlusion ||
                                    info !== material.getOcclusionTextureInfo(),
                            )
                            .map((info) => [
                                info.getTexCoord(),
                                info.getMagFilter(),
                                info.getMinFilter(),
                                info.getWrapS(),
                                info.getWrapT(),
                            ]),
                };
            }),
    );
}

it.skipIf(!dir).each(["CarConcept.gltf", "ToyCar.glb"])(
    "measures distant copy of %s",
    async (name) => {
        if (!dir) throw new Error("Set MODEL_IMPORT_CAR_FIXTURES");
        const result = await importModel(
            filesFor(dir, name),
            { detail: "detailed" },
            env,
        );
        if (!result.ok)
            throw new Error(JSON.stringify(result.report.cantImport));
        const { parts, sidecar } = result.model;
        const near = sceneOf(await readGlb(parts.model));
        const far = sceneOf(await readGlb(parts.distant));
        expect(parts.light).toBeDefined();
        const light = sceneOf(await readGlb(parts.light!));
        expect(partLayouts(far)).toEqual(partLayouts(light, false));
        expect(sceneTriangles(near)).toBe(sidecar.triangles);
        expect(sceneTriangles(far)).toBe(sidecar.distantTriangles);
        const nearTriangles = worldTriangles(near);
        const farTriangles = worldTriangles(far);
        const views = [];
        const label = process.env.MODEL_IMPORT_MEASUREMENT_LABEL ?? "current";
        for (let i = 0; i < 8; i++) {
            const yaw = (i * Math.PI) / 4;
            const reference = rotated(nearTriangles, yaw);
            const candidate = rotated(farTriangles, yaw);
            const anchors = framing(reference);
            const nearPng = await renderThumbnail(reference);
            const farPng = await renderThumbnail([...candidate, ...anchors]);
            writeFileSync(join(dir, `${name}-${label}-near-${i}.png`), nearPng);
            writeFileSync(join(dir, `${name}-${label}-far-${i}.png`), farPng);
            views.push(measure(alpha(nearPng), alpha(farPng)));
        }
        writeFileSync(
            join(dir, `${name}-${label}.json`),
            JSON.stringify(
                {
                    name,
                    near: sidecar.triangles,
                    far: sidecar.distantTriangles,
                    light: sceneTriangles(light),
                    lightHash: createHash("sha256")
                        .update(parts.light!)
                        .digest("hex"),
                    nearHash: createHash("sha256")
                        .update(parts.model)
                        .digest("hex"),
                    views,
                },
                null,
                2,
            ),
        );
        expect(sidecar.distantTriangles).toBeLessThanOrEqual(2_400);
        const minimumOverlap = name === "CarConcept.gltf" ? 0.95 : 0.934;
        expect(
            Math.min(...views.map(({ overlap }) => overlap)),
        ).toBeGreaterThanOrEqual(minimumOverlap);
    },
    60_000,
);
