// cspell:words Mackey nendsolid precheck
// @vitest-environment node
// cspell:words basisu draco ktx
/**
 * The model import step on real-world files (fork #998, "Tests"): each fixture with its outcome.
 * Texture shrinking runs on a stand-in codec here; the browser end-to-end test runs the real one
 * in the worker.
 */
import { exportTextureIndex, exportTextureRole } from "../types";
import { describe, expect, it } from "vitest";
import { getBounds } from "@gltf-transform/functions";
import { validateBytes } from "gltf-validator";
import { importModel } from "../pipeline";
import { readImageHeader } from "../imageSize";
import { tipped, UPRIGHT } from "../orientation";
import { DETAILED_TRIANGLE_CAP, TRIANGLE_CAP } from "../rules";
import type {
    ModelImportChoices,
    ModelImportResult,
    PickedFile,
    Refusal,
} from "../types";
import {
    chairWith,
    editGlbJson,
    env,
    ktx2Header,
    picked,
    pngHeaderOnly,
    postGlb,
    read,
    readGlb,
    separateGltf,
    threeChairs,
    solidPng,
    wrapRoots,
} from "./fixtures";

const run = (files: PickedFile[], choices: ModelImportChoices = {}) =>
    importModel(files, choices, env);

function imported(result: ModelImportResult) {
    if (!result.ok)
        throw new Error(`refused: ${JSON.stringify(result.report.cantImport)}`);
    return result.model;
}

function refusal(result: ModelImportResult): Refusal {
    expect(result.ok).toBe(false);
    expect(result.report.cantImport).toHaveLength(1);
    return result.report.cantImport[0];
}

/** The stored GLB, checked: valid, plain, standing on the ground at the middle of its footprint */
async function checkStored(glb: Uint8Array) {
    const report = await validateBytes(glb, { maxIssues: 0 });
    expect(report.issues.messages.filter((m) => m.severity === 0)).toEqual([]);
    const doc = await readGlb(glb);
    const used = doc
        .getRoot()
        .listExtensionsUsed()
        .map((e) => e.extensionName);
    for (const ext of used)
        expect(["KHR_texture_transform", "KHR_materials_unlit"]).toContain(ext);
    const { min, max } = getBounds(doc.getRoot().listScenes()[0]);
    expect(min[1]).toBeCloseTo(0, 4);
    expect((min[0] + max[0]) / 2).toBeCloseTo(0, 4);
    expect((min[2] + max[2]) / 2).toBeCloseTo(0, 4);
    return { doc, min, max };
}

const choiceOf = <C extends string>(result: ModelImportResult, code: C) =>
    result.report.needsChoice.find((c) => c.code === code) as
        | Extract<
              ModelImportResult["report"]["needsChoice"][number],
              { code: C }
          >
        | undefined;

describe("importModel", () => {
    describe("a good file (TextureCoordinateTest)", () => {
        it("imports with nothing to choose but the tilt and the turn", async () => {
            const result = await run([picked("TextureCoordinateTest.glb")]);
            const model = imported(result);
            expect(result.report.needsChoice.map((c) => c.code)).toEqual([
                "tilt",
                "turn",
            ]);
            expect(result.report.cantImport).toEqual([]);
            await checkStored(model.parts.model);
            await checkStored(model.parts.distant);
            expect(model.name).toBe("TextureCoordinateTest");
            expect(model.sidecar.format).toBe("openmarch-model/1");
            expect(model.sidecar.facing).toEqual({ front: "+z", turnDeg: 0 });
            expect(model.sidecar.triangles).toBe(10);
            expect(model.sidecar.plan.outline.length).toBeGreaterThan(0);
        });

        it("makes a 256 px PNG thumbnail", async () => {
            const model = imported(
                await run([picked("TextureCoordinateTest.glb")]),
            );
            expect(readImageHeader(model.parts.thumbnail)).toEqual({
                mimeType: "image/png",
                width: 256,
                height: 256,
            });
        });

        it("prefills credits from asset.copyright", async () => {
            const model = imported(
                await run([picked("TextureCoordinateTest.glb")]),
            );
            expect(model.credits).toEqual({
                license: "CC-BY-4.0",
                attribution:
                    "Copyright 2017-2018 Analytical Graphics, Inc., CC-BY 4.0 https://creativecommons.org/licenses/by/4.0/ - Mesh and textures by Ed Mackey.",
            });
        });

        it("gives the same bytes for the same file and choices", async () => {
            const a = imported(await run([picked("SheenChair.glb")]));
            const b = imported(await run([picked("SheenChair.glb")]));
            expect(b.parts).toEqual(a.parts);
            expect(b.sidecar).toEqual(a.sidecar);
        });
    });

    describe("a real chair over the triangle cap (SheenChair)", () => {
        it("simplifies to Light by default, with a distant version and no Light copy", async () => {
            const result = await run([picked("SheenChair.glb")]);
            const model = imported(result);
            const detail = choiceOf(result, "detail")!;
            expect(detail).toMatchObject({
                triangles: 39_936,
                // Under 100,000 there's no Detailed level
                levels: ["light", "original"],
                preselected: "light",
                applied: "light",
                lightTriangles: null,
            });
            expect(detail.appliedTriangles).toBeLessThanOrEqual(TRIANGLE_CAP);
            expect(model.sidecar.triangles).toBe(detail.appliedTriangles);
            expect(model.sidecar.detail).toBe("light");
            expect(model.parts.light).toBeUndefined();
            expect(model.sidecar.distantTriangles).toBeLessThanOrEqual(2_000);
            const { max } = await checkStored(model.parts.model);
            expect(max[1]).toBeCloseTo(0.686, 2);
            expect(model.sidecar.sizeM.width).toBeCloseTo(0.827, 2);
            expect(model.sidecar.sizeM.height).toBeCloseTo(0.686, 2);
            expect(model.sidecar.sizeM.depth).toBeCloseTo(0.57, 2);
        });

        it("keeps every triangle at Original, with a Light copy beside it", async () => {
            const result = await run([picked("SheenChair.glb")], {
                detail: "original",
            });
            const model = imported(result);
            expect(model.sidecar.triangles).toBe(39_936);
            expect(model.sidecar.detail).toBe("original");
            expect(result.report.notes).not.toContainEqual(
                expect.objectContaining({ code: "overTriangleCap" }),
            );
            // The Light copy: simplified to the cap, the same size and place
            expect(model.parts.light).toBeInstanceOf(Uint8Array);
            expect(model.sidecar.lightTriangles).toBeLessThanOrEqual(
                TRIANGLE_CAP,
            );
            expect(choiceOf(result, "detail")!.lightTriangles).toBe(
                model.sidecar.lightTriangles,
            );
            // Simplifying may move its lowest point a fraction of a millimeter: same place to 1 cm
            const light = getBounds(
                (await readGlb(model.parts.light!)).getRoot().listScenes()[0],
            );
            const full = await checkStored(model.parts.model);
            for (const i of [0, 1, 2]) {
                expect(light.max[i]).toBeCloseTo(full.max[i], 2);
                expect(light.min[i]).toBeCloseTo(full.min[i], 2);
            }
        });

        it("ignores a level it doesn't offer", async () => {
            const result = await run([picked("SheenChair.glb")], {
                detail: "detailed",
            });
            expect(choiceOf(result, "detail")!.applied).toBe("light");
        });

        it("drops the extensions GLTFLoader can't use and says so", async () => {
            const result = await run([picked("SheenChair.glb")]);
            expect(result.report.fixedForYou).toContainEqual({
                code: "extensionsDropped",
                extensions: ["KHR_materials_sheen", "KHR_materials_variants"],
            });
        });

        it("draws the chair from above for the field, with a stand point on its seat", async () => {
            const model = imported(await run([picked("SheenChair.glb")]));
            const ring = model.sidecar.plan.outline[0];
            const xs = ring.filter((_, i) => i % 2 === 0);
            expect(Math.min(...xs)).toBeLessThan(-380);
            expect(Math.max(...xs)).toBeGreaterThan(380);
            expect(model.sidecar.plan.details.length).toBeGreaterThan(0);
            expect(model.sidecar.stand?.topM).toBeGreaterThan(0.3);
            expect(model.sidecar.stand?.topM).toBeLessThan(0.6);
        });
    });

    it("offers cm for a file in centimeters, pre-selected", async () => {
        const glb = await chairWith((doc) =>
            wrapRoots(doc, { scale: [100, 100, 100] }),
        );
        const result = await run([picked("chair-cm.glb", glb)]);
        const unit = choiceOf(result, "unitFix")!;
        expect(unit).toMatchObject({
            options: ["none", "cm", "in"],
            preselected: "cm",
            applied: "cm",
        });
        expect(imported(result).sidecar.sizeM.width).toBeCloseTo(0.827, 2);

        const declined = await run([picked("chair-cm.glb", glb)], {
            unitFix: "none",
        });
        expect(declined.report.notes).toContainEqual(
            expect.objectContaining({ code: "sizeOutOfRange" }),
        );
    });

    it("keeps a car facing glTF's front upright, though it's longest along Z", async () => {
        // A car 4 m long facing +Z, 1.4 m tall: the shape of a Z-up post, so no guess (#1200)
        const result = await run([
            picked("car.glb", await postGlb([1.8, 1.4, 4])),
        ]);
        expect(choiceOf(result, "tilt")).toEqual({
            code: "tilt",
            preselected: UPRIGHT,
            applied: UPRIGHT,
        });
        expect(imported(result).sidecar.sizeM.height).toBeCloseTo(1.4, 3);
    });

    it("leaves a Z-up file as it is until tipped", async () => {
        // A post saved Z-up lies on its back; Rotate X stands it up
        const glb = await postGlb(
            [0.3, 1.8, 0.3],
            [Math.SQRT1_2, 0, 0, Math.SQRT1_2],
        );
        const result = await run([picked("post-z-up.glb", glb)]);
        expect(choiceOf(result, "tilt")).toMatchObject({
            preselected: UPRIGHT,
        });
        expect(imported(result).sidecar.sizeM.height).toBeCloseTo(0.3, 3);
        const model = imported(
            await run([picked("post-z-up.glb", glb)], {
                tilt: tipped(UPRIGHT, 0, "x"),
            }),
        );
        expect(model.sidecar.sizeM.height).toBeCloseTo(1.8, 3);
        await checkStored(model.parts.model);
    });

    it("leaves an upright model alone", async () => {
        const result = await run([
            picked("post.glb", await postGlb([0.3, 1.8, 0.3])),
        ]);
        expect(choiceOf(result, "tilt")).toEqual({
            code: "tilt",
            preselected: UPRIGHT,
            applied: UPRIGHT,
        });
        expect(imported(result).sidecar.sizeM.height).toBeCloseTo(1.8, 3);
    });

    it("stands up a long model lying on its side when tipped", async () => {
        // A car 4 m long, 1.4 m tall and 1.8 m wide, lying on its side facing right: it stays
        // as it is until tipped
        const glb = await postGlb([4, 1.8, 1.4]);
        const result = await run([picked("car-on-side.glb", glb)]);
        expect(choiceOf(result, "tilt")).toMatchObject({
            preselected: UPRIGHT,
        });
        expect(imported(result).sidecar.sizeM.height).toBeCloseTo(1.8, 3);

        const tilt = tipped(UPRIGHT, 0, "x");
        const model = imported(
            await run([picked("car-on-side.glb", glb)], { tilt }),
        );
        expect(model.sidecar.sizeM.width).toBeCloseTo(4, 3);
        expect(model.sidecar.sizeM.height).toBeCloseTo(1.4, 3);
        expect(model.sidecar.sizeM.depth).toBeCloseTo(1.8, 3);
        await checkStored(model.parts.model);
    });

    it("tips after turning the way the picture shows", async () => {
        // Turned a quarter, the 4 m side runs toward the audience; tipping forward then stands
        // it up (tipping about the file's own axis would stand the 1.8 m side up instead)
        const glb = await postGlb([4, 1.4, 1.8]);
        const turn = 90;
        const tilt = tipped(UPRIGHT, turn, "x");
        const model = imported(
            await run([picked("car.glb", glb)], { turn, tilt }),
        );
        expect(model.sidecar.sizeM.width).toBeCloseTo(1.8, 3);
        expect(model.sidecar.sizeM.height).toBeCloseTo(4, 3);
        expect(model.sidecar.sizeM.depth).toBeCloseTo(1.4, 3);
    });

    it("ignores a tilt that isn't a quarter-turn rotation", async () => {
        const glb = await postGlb([0.3, 1.8, 0.3]);
        const result = await run([picked("post.glb", glb)], {
            tilt: [1, 0, 0, 0, 1, 0, 0, 0, -1],
        });
        expect(choiceOf(result, "tilt")?.applied).toEqual(UPRIGHT);
    });

    it("turns the front toward the audience when asked", async () => {
        const glb = await postGlb([2, 1, 0.5]);
        const model = imported(
            await run([picked("bench.glb", glb)], { turn: 90 }),
        );
        expect(model.sidecar.facing.turnDeg).toBe(90);
        expect(model.sidecar.sizeM.width).toBeCloseTo(0.5, 3);
        expect(model.sidecar.sizeM.depth).toBeCloseTo(2, 3);
    });

    it("moves an off-center pivot to the bottom center", async () => {
        const glb = await chairWith((doc) =>
            wrapRoots(doc, { translation: [5, 2, -3] }),
        );
        const result = await run([picked("chair-off-center.glb", glb)]);
        const fix = result.report.fixedForYou.find(
            (f) => f.code === "pivotMoved",
        );
        expect(fix).toBeDefined();
        await checkStored(imported(result).parts.model);
    });

    it("imports a model far over Light, offering Detailed past 100,000 triangles (#1091)", async () => {
        // Three chairs sharing one mesh: 119,808 triangles drawn, once refused
        const glb = await threeChairs();
        const light = await run([picked("three-chairs.glb", glb)]);
        expect(choiceOf(light, "detail")).toMatchObject({
            triangles: 119_808,
            levels: ["light", "detailed", "original"],
            applied: "light",
        });
        const detailed = imported(
            await run([picked("three-chairs.glb", glb)], {
                detail: "detailed",
            }),
        );
        expect(detailed.sidecar.triangles).toBeLessThanOrEqual(
            DETAILED_TRIANGLE_CAP,
        );
        expect(detailed.sidecar.triangles).toBeGreaterThan(TRIANGLE_CAP);
        expect(detailed.parts.light).toBeInstanceOf(Uint8Array);
    });

    it("refuses meshopt data that would decode past its budget", async () => {
        const glb = editGlbJson(read("TextureCoordinateTest.glb"), (json) => {
            (json.bufferViews as Record<string, unknown>[])[0].extensions = {
                EXT_meshopt_compression: {
                    buffer: 0,
                    byteLength: 4,
                    byteStride: 4,
                    count: 100_000_000,
                    mode: "ATTRIBUTES",
                },
            };
        });
        expect(refusal(await run([picked("meshopt.glb", glb)]))).toMatchObject({
            code: "tooLarge",
            bytes: 400_000_000,
        });
    });

    describe("textures", () => {
        const withTexture = (image: Uint8Array) =>
            chairWith((doc) => {
                doc.getRoot()
                    .listTextures()[0]
                    .setImage(image)
                    .setMimeType("image/png");
            });

        it("shrinks one past the cap to 1024", async () => {
            const glb = await withTexture(
                await solidPng(2048, 2048, [200, 50, 50, 255]),
            );
            const result = await run([picked("chair-2k.glb", glb)]);
            const fix = result.report.fixedForYou.find(
                (f) => f.code === "texturesShrunk",
            );
            expect(fix).toMatchObject({
                cap: 1024,
                textures: [{ from: [2048, 2048], to: [1024, 1024] }],
            });
            const doc = await readGlb(imported(result).parts.model);
            for (const texture of doc.getRoot().listTextures())
                expect(Math.max(...texture.getSize()!)).toBeLessThanOrEqual(
                    1024,
                );
        });

        it("keeps them larger beside an Original model, for a Full video export (#1522)", async () => {
            const glb = await withTexture(
                await solidPng(2048, 2048, [200, 50, 50, 255]),
            );
            const original = imported(
                await run([picked("chair-2k.glb", glb)], {
                    detail: "original",
                }),
            );
            const model = await readGlb(original.parts.model);
            const textures = model.getRoot().listTextures();
            // Only the texture that was past the cap, by its index in the stored model
            const roles = Object.keys(original.parts).filter((role) =>
                role.startsWith("export-image-"),
            );
            expect(roles).toHaveLength(1);
            const index = exportTextureIndex(roles[0]!)!;
            expect(Math.max(...textures[index]!.getSize()!)).toBe(1024);
            const larger = readImageHeader(
                original.parts[exportTextureRole(index)]!,
            );
            expect([larger?.width, larger?.height]).toEqual([2048, 2048]);
            // Light (the default) keeps none
            const light = imported(await run([picked("chair-2k.glb", glb)]));
            expect(
                Object.keys(light.parts).some((role) =>
                    role.startsWith("export-image-"),
                ),
            ).toBe(false);
        });

        it("refuses one past 8192 px from its header, before decoding", async () => {
            const glb = await withTexture(pngHeaderOnly(16384, 16384));
            expect(
                refusal(await run([picked("chair-16k.glb", glb)])),
            ).toMatchObject({
                code: "imageTooLarge",
                width: 16384,
                height: 16384,
                limit: 8192,
            });
        });

        it("accepts 8192 px exactly", async () => {
            const glb = await withTexture(pngHeaderOnly(8192, 8192));
            const result = await run([picked("chair-8k.glb", glb)]);
            // The stand-in codec never decodes; the header passed the check
            expect(result.report.cantImport.map((r) => r.code)).not.toContain(
                "imageTooLarge",
            );
        });

        it("keeps a PNG with alpha as PNG, blending", async () => {
            const glb = await withTexture(
                await solidPng(64, 64, [255, 255, 255, 128]),
            );
            const blended = await chairWith(async (doc) => {
                const material = doc.getRoot().listMaterials()[0];
                material.setAlphaMode("BLEND");
                material
                    .getBaseColorTexture()!
                    .setImage(await solidPng(64, 64, [255, 255, 255, 128]))
                    .setMimeType("image/png");
            });
            for (const bytes of [glb, blended]) {
                const doc = await readGlb(
                    imported(await run([picked("a.glb", bytes)])).parts.model,
                );
                expect(
                    doc
                        .getRoot()
                        .listTextures()
                        .map((t) => t.getMimeType()),
                ).toContain("image/png");
            }
            const doc = await readGlb(
                imported(await run([picked("blend.glb", blended)])).parts.model,
            );
            expect(
                doc
                    .getRoot()
                    .listMaterials()
                    .map((m) => m.getAlphaMode()),
            ).toContain("BLEND");
        });

        it("refuses a model that requires KTX2 textures", async () => {
            const glb = editGlbJson(
                read("TextureCoordinateTest.glb"),
                (json) => {
                    json.extensionsUsed = ["KHR_texture_basisu"];
                    json.extensionsRequired = ["KHR_texture_basisu"];
                    (json.images as object[]).push({
                        uri: `data:image/ktx2;base64,${Buffer.from(ktx2Header(512, 512)).toString("base64")}`,
                    });
                },
            );
            expect(refusal(await run([picked("ktx2.glb", glb)]))).toEqual({
                code: "requiredExtension",
                extensions: ["KHR_texture_basisu"],
            });
        });
    });

    describe("files the model names", () => {
        it("imports a .gltf with its .bin and textures picked beside it", async () => {
            const files = await separateGltf();
            expect(files.map((f) => f.name).sort()).toEqual([
                "TextureCoordinateTest.bin",
                "TextureCoordinateTest.gltf",
                "texture0.png",
            ]);
            const model = imported(await run(files));
            await checkStored(model.parts.model);
            expect(model.name).toBe("TextureCoordinateTest");
        });

        it("reports a file the .gltf names that wasn't picked", async () => {
            const files = await separateGltf();
            const withoutTexture = files.filter(
                (f) => !f.name.endsWith(".png"),
            );
            expect(refusal(await run(withoutTexture))).toEqual({
                code: "missingFile",
                uri: "textures/texture0.png",
            });
        });

        it.each([
            ["https://example.com/wood.png", "externalUri"],
            ["file:///etc/passwd", "externalUri"],
            ["../wood.png", "outsidePickedFiles"],
            ["/home/someone/wood.png", "outsidePickedFiles"],
            ["C:/models/wood.png", "outsidePickedFiles"],
            ["%2E%2E/wood.png", "outsidePickedFiles"],
        ])("refuses an image at %s", async (uri, code) => {
            const glb = editGlbJson(
                read("TextureCoordinateTest.glb"),
                (json) => {
                    (
                        json.images as { uri?: string; bufferView?: number }[]
                    )[0] = { uri };
                },
            );
            expect(refusal(await run([picked("outside.glb", glb)]))).toEqual({
                code,
                uri,
            });
        });
    });

    it("decodes a Draco-compressed model and stores it plain (Box)", async () => {
        const result = await run([picked("Box.gltf"), picked("Box.bin")]);
        const model = imported(result);
        expect(result.report.fixedForYou).toContainEqual({
            code: "dracoDecoded",
        });
        expect(model.sidecar.triangles).toBe(12);
        await checkStored(model.parts.model);
        expect(model.sidecar.sizeM).toEqual({ width: 1, height: 1, depth: 1 });
    });

    describe("invalid files", () => {
        it("refuses validator errors with the first messages", async () => {
            const glb = editGlbJson(
                read("TextureCoordinateTest.glb"),
                (json) => {
                    // Off by one: the accessor reads past the end of its buffer view
                    const accessor = (json.accessors as { count: number }[])[0];
                    accessor.count += 1;
                },
            );
            const refused = refusal(await run([picked("invalid.glb", glb)]));
            expect(refused.code).toBe("validatorErrors");
        });

        it("refuses a file that isn't glTF", async () => {
            const bytes = new TextEncoder().encode(
                "solid cube\nendsolid cube\n",
            );
            expect(refusal(await run([picked("cube.gltf", bytes)]))).toEqual({
                code: "unreadable",
                reason: "not a GLB or glTF JSON file",
            });
        });

        it("refuses picks with no model, or with two", async () => {
            expect(
                refusal(
                    await run([picked("cube.fbx", new Uint8Array([1, 2, 3]))]),
                ),
            ).toEqual({ code: "noModelFile", names: ["cube.fbx"] });
            expect(
                refusal(
                    await run([
                        picked("TextureCoordinateTest.glb"),
                        picked("SheenChair.glb"),
                    ]),
                ),
            ).toEqual({
                code: "severalModelFiles",
                names: ["TextureCoordinateTest.glb", "SheenChair.glb"],
            });
        });

        /** The chair with its first mesh skinned to one joint */
        const riggedChair = () =>
            chairWith((doc) => {
                const node = doc
                    .getRoot()
                    .listNodes()
                    .find((n) => n.getMesh())!;
                const joint = doc.createNode("joint");
                doc.getRoot().listScenes()[0].addChild(joint);
                const skin = doc.createSkin("rig").addJoint(joint);
                node.setSkin(skin);
                const mesh = node.getMesh()!;
                const buffer = doc.getRoot().listBuffers()[0];
                for (const prim of mesh.listPrimitives()) {
                    const n = prim.getAttribute("POSITION")!.getCount();
                    prim.setAttribute(
                        "JOINTS_0",
                        doc
                            .createAccessor()
                            .setType("VEC4")
                            .setArray(new Uint8Array(n * 4))
                            .setBuffer(buffer),
                    );
                    prim.setAttribute(
                        "WEIGHTS_0",
                        doc
                            .createAccessor()
                            .setType("VEC4")
                            .setArray(
                                Float32Array.from({ length: n * 4 }, (_, i) =>
                                    i % 4 === 0 ? 1 : 0,
                                ),
                            )
                            .setBuffer(buffer),
                    );
                }
            });

        it("imports a model whose only checker errors are in its animations (#1168)", async () => {
            // Sketchfab's converter strides animation data, which glTF forbids, in every
            // animated model; the import drops animations anyway
            const glb = editGlbJson(
                await chairWith((doc) => {
                    const node = doc.getRoot().listNodes()[0];
                    const buffer = doc.getRoot().listBuffers()[0];
                    const accessor = (
                        type: "SCALAR" | "VEC3",
                        array: number[],
                    ) =>
                        doc
                            .createAccessor()
                            .setType(type)
                            .setArray(new Float32Array(array))
                            .setBuffer(buffer);
                    const sampler = doc
                        .createAnimationSampler()
                        .setInput(accessor("SCALAR", [0, 1]))
                        .setOutput(accessor("VEC3", [0, 0, 0, 0, 1, 0]));
                    doc.createAnimation("bob")
                        .addSampler(sampler)
                        .addChannel(
                            doc
                                .createAnimationChannel()
                                .setTargetNode(node)
                                .setTargetPath("translation")
                                .setSampler(sampler),
                        );
                }),
                (json) => {
                    // The output gets a view of its own, with a stride
                    const animations = json.animations as {
                        samplers: { output: number }[];
                    }[];
                    const accessors = json.accessors as {
                        bufferView: number;
                        byteOffset?: number;
                    }[];
                    const views = json.bufferViews as {
                        buffer: number;
                        byteOffset?: number;
                        byteLength: number;
                        byteStride?: number;
                    }[];
                    const output = accessors[animations[0].samplers[0].output];
                    const view = views[output.bufferView];
                    views.push({
                        buffer: view.buffer,
                        byteOffset:
                            (view.byteOffset ?? 0) + (output.byteOffset ?? 0),
                        byteLength: 24,
                        byteStride: 12,
                    });
                    output.bufferView = views.length - 1;
                    output.byteOffset = 0;
                },
            );
            const result = await run([picked("animated.glb", glb)]);
            imported(result);
            expect(result.report.notes).toContainEqual(
                expect.objectContaining({ code: "validatorWarnings" }),
            );
        });

        it("imports a rigged model standing still, without its rig (#1168)", async () => {
            const result = await run([
                picked("rigged.glb", await riggedChair()),
            ]);
            const model = imported(result);
            expect(result.report.fixedForYou).toContainEqual({
                code: "rigFrozen",
            });
            const stored = await readGlb(model.parts.model);
            expect(stored.getRoot().listSkins()).toEqual([]);
            for (const mesh of stored.getRoot().listMeshes())
                for (const prim of mesh.listPrimitives())
                    expect(prim.listSemantics()).not.toContain("JOINTS_0");
        });
    });
});
