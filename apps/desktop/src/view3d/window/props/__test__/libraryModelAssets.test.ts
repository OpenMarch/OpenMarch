import { Blob as NodeBlob } from "node:buffer";
import {
    afterAll,
    afterEach,
    beforeAll,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import { importModel } from "@/showAssets/modelImport/pipeline";
import { Document } from "@gltf-transform/core";
import {
    env,
    picked,
    writeGlb,
} from "@/showAssets/modelImport/__test__/fixtures";
import {
    _heldLibraryModelCount,
    _setLibraryModelBytes,
    acquireLibraryModel,
    applyExportTextures,
    holdChanges,
    mergeByMaterial,
    LibraryModelReleased,
    releaseLibraryModel,
    setDrawnLibraryModels,
    useDrawnLibraryModels,
    withExportTextures,
} from "../libraryModelAssets";
import { renderHook, act } from "@testing-library/react";
import {
    BoxGeometry,
    BufferGeometry,
    Float32BufferAttribute,
    Group,
    InterleavedBuffer,
    InterleavedBufferAttribute,
    Mesh,
    MeshStandardMaterial,
    Scene,
    SphereGeometry,
    Texture,
    Triangle,
    Vector3,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { partsOf } from "../pitModelAssets";

/**
 * Imported models in the 3D View (fork #1000): each stored GLB, read by hash and parsed once for
 * every item drawn as it, and freed from the GPU when the last one lets go.
 */

const JsdomBlob = globalThis.Blob;
afterAll(() => {
    globalThis.Blob = JsdomBlob;
});

let glb: Uint8Array;
beforeAll(async () => {
    // jsdom's Blob can't be read back; the import's PNG encoder reads one
    globalThis.Blob = NodeBlob as unknown as typeof Blob;
    // The import's own output, as the show stores it: plain GLB
    const result = await importModel(
        [picked("Box.gltf"), picked("Box.bin")],
        {},
        env,
    );
    if (!result.ok) throw new Error("the Box fixture should import");
    glb = result.model.parts.model;
});

afterEach(() => _setLibraryModelBytes(null));

describe("acquireLibraryModel", () => {
    it("parses a part once for every user, and frees it when the last lets go", async () => {
        const read = vi.fn(async () => glb);
        _setLibraryModelBytes(read);
        const [a, b] = await Promise.all([
            acquireLibraryModel("box"),
            acquireLibraryModel("box"),
        ]);
        expect(a).toBe(b);
        expect(read).toHaveBeenCalledTimes(1);
        expect(a.length).toBeGreaterThan(0);

        const disposed = vi.fn();
        a[0].geometry.addEventListener("dispose", disposed);
        releaseLibraryModel("box");
        expect(disposed).not.toHaveBeenCalled();
        releaseLibraryModel("box");
        expect(disposed).toHaveBeenCalled();
        expect(_heldLibraryModelCount()).toBe(0);
    });

    it("parses a copy, never the cache's shared bytes", async () => {
        _setLibraryModelBytes(async () => glb);
        const parse = vi.spyOn(GLTFLoader.prototype, "parseAsync");
        await acquireLibraryModel("copy");
        releaseLibraryModel("copy");
        expect(parse.mock.calls[0][0]).not.toBe(glb.buffer);
        parse.mockRestore();
    });

    it("ends a load whose last user let go before it finished", async () => {
        _setLibraryModelBytes(async () => glb);
        const load = acquireLibraryModel("early");
        releaseLibraryModel("early");
        await expect(load).rejects.toBeInstanceOf(LibraryModelReleased);
        expect(_heldLibraryModelCount()).toBe(0);
    });

    it("fails when the show doesn't have the part", async () => {
        _setLibraryModelBytes(async () => undefined);
        await expect(acquireLibraryModel("missing")).rejects.toThrow(
            /no model part missing/,
        );
        releaseLibraryModel("missing");
    });
});

describe("setDrawnLibraryModels", () => {
    it("tells blocks which imported models draw now, only when that changes", () => {
        const { result } = renderHook(() => useDrawnLibraryModels());
        act(() => setDrawnLibraryModels(new Set(["library:a@b"])));
        const first = result.current;
        expect(first.has("library:a@b")).toBe(true);
        act(() => setDrawnLibraryModels(new Set(["library:a@b"])));
        expect(result.current).toBe(first);
        act(() => setDrawnLibraryModels(new Set()));
        expect(result.current.size).toBe(0);
    });
});

describe("materials marked see-through", () => {
    it("loads one with nothing see-through in it as solid", async () => {
        const doc = new Document();
        const buffer = doc.createBuffer();
        const triangle = (name: string, alpha: number) =>
            doc.createNode(name).setMesh(
                doc.createMesh(name).addPrimitive(
                    doc
                        .createPrimitive()
                        .setAttribute(
                            "POSITION",
                            doc
                                .createAccessor()
                                .setType("VEC3")
                                .setBuffer(buffer)
                                .setArray(
                                    new Float32Array([
                                        0, 0, 0, 1, 0, 0, 0, 1, 0,
                                    ]),
                                ),
                        )
                        .setMaterial(
                            doc
                                .createMaterial(name)
                                .setAlphaMode("BLEND")
                                .setBaseColorFactor([1, 1, 1, alpha]),
                        ),
                ),
            );
        doc.createScene()
            .addChild(triangle("bird", 1))
            .addChild(triangle("glass", 0.5));
        const bytes = await writeGlb(doc);
        _setLibraryModelBytes(async () => bytes);
        const parts = await acquireLibraryModel("blends");
        const drawn = Object.fromEntries(
            parts.map(({ material }) => {
                const m = material as MeshStandardMaterial;
                return [m.name, [m.transparent, m.depthWrite]];
            }),
        );
        expect(drawn).toEqual({ bird: [false, true], glass: [true, false] });
        releaseLibraryModel("blends");
    });
});

describe("mergeByMaterial", () => {
    it("draws the meshes that share a material as one part", () => {
        const wood = new MeshStandardMaterial();
        const cloth = new MeshStandardMaterial();
        const parts = mergeByMaterial([
            { geometry: new BoxGeometry(), material: wood },
            { geometry: new BoxGeometry(2), material: wood },
            { geometry: new SphereGeometry(), material: wood },
            { geometry: new BoxGeometry(), material: cloth },
        ]);
        expect(parts).toHaveLength(2);
        const merged = parts.find((p) => p.material === wood)!;
        // Three boxes' and a sphere's vertices, in one geometry
        expect(merged.geometry.attributes.position.count).toBe(
            24 * 2 + new SphereGeometry().attributes.position.count,
        );
    });

    it("keeps a part whose layout can't merge as it is", () => {
        const wood = new MeshStandardMaterial();
        const plain = new BoxGeometry();
        plain.deleteAttribute("uv");
        const parts = mergeByMaterial([
            { geometry: new BoxGeometry(), material: wood },
            { geometry: plain, material: wood },
        ]);
        expect(parts).toHaveLength(2);
    });
});

/**
 * Twelve cubes, each its own mesh with its own copy of a red material, and one blue: as some
 * exporters write a car's parts. The left six are mirrored, the rest turned.
 */
async function partsWithCopiedMaterials(): Promise<Uint8Array> {
    const doc = new Document();
    const buffer = doc.createBuffer();
    const scene = doc.createScene();
    const corners = [0, 1].flatMap((x) =>
        [0, 1].flatMap((y) => [0, 1].map((z) => [x, y, z])),
    );
    const faces = [
        [0, 1, 3, 2],
        [4, 6, 7, 5],
        [0, 4, 5, 1],
        [2, 3, 7, 6],
        [0, 2, 6, 4],
        [1, 5, 7, 3],
    ].flatMap(([a, b, c, d]) => [a, b, c, a, c, d]);
    const cube = (color: [number, number, number, number]) =>
        doc.createMesh().addPrimitive(
            doc
                .createPrimitive()
                .setAttribute(
                    "POSITION",
                    doc
                        .createAccessor()
                        .setType("VEC3")
                        .setArray(new Float32Array(corners.flat()))
                        .setBuffer(buffer),
                )
                // Two attributes, so a writer that interleaves would interleave them
                .setAttribute(
                    "NORMAL",
                    doc
                        .createAccessor()
                        .setType("VEC3")
                        .setArray(
                            new Float32Array(
                                corners.flatMap(([x, y, z]) => {
                                    const l = Math.hypot(
                                        x - 0.5,
                                        y - 0.5,
                                        z - 0.5,
                                    );
                                    return [
                                        (x - 0.5) / l,
                                        (y - 0.5) / l,
                                        (z - 0.5) / l,
                                    ];
                                }),
                            ),
                        )
                        .setBuffer(buffer),
                )
                .setIndices(
                    doc
                        .createAccessor()
                        .setType("SCALAR")
                        .setArray(new Uint16Array(faces))
                        .setBuffer(buffer),
                )
                .setMaterial(doc.createMaterial().setBaseColorFactor(color)),
        );
    for (let i = 0; i < 13; i++) {
        const node = doc
            .createNode()
            .setMesh(cube(i < 12 ? [1, 0, 0, 1] : [0, 0, 1, 1]))
            .setTranslation([i * 2 - 12, 0, 0]);
        if (i < 6) node.setScale([-1, 1, 1]);
        else node.setRotation([0, Math.SQRT1_2, 0, Math.SQRT1_2]);
        scene.addChild(node);
    }
    return writeGlb(doc);
}

describe("an imported model's parts (#1201)", () => {
    it("draws parts with copies of one material as one part, in every copy", async () => {
        const result = await importModel(
            [picked("cubes.glb", await partsWithCopiedMaterials())],
            {},
            env,
        );
        if (!result.ok) throw new Error("the cubes should import");
        const { model, distant } = result.model.parts;
        _setLibraryModelBytes(async (hash) =>
            hash === "model" ? model : distant,
        );
        for (const hash of ["model", "distant"]) {
            const parts = await acquireLibraryModel(hash);
            // The red cubes in one draw, the blue one in another
            expect(parts).toHaveLength(2);
            const counts = parts
                .map((p) => p.geometry.attributes.position.count)
                .sort((a, b) => a - b);
            expect(counts[1]).toBe(counts[0] * 12);
            releaseLibraryModel(hash);
        }
    });

    it("keeps mirrored and rotated faces wound with their normals", async () => {
        const result = await importModel(
            [picked("cubes.glb", await partsWithCopiedMaterials())],
            {},
            env,
        );
        if (!result.ok) throw new Error("the cubes should import");
        const { model, distant } = result.model.parts;
        _setLibraryModelBytes(async (hash) =>
            hash === "model" ? model : distant,
        );
        for (const hash of ["model", "distant"]) {
            const parts = await acquireLibraryModel(hash);
            try {
                for (const { geometry } of parts) {
                    const position = geometry.getAttribute("position");
                    const normal = geometry.getAttribute("normal");
                    const index = geometry.getIndex()!;
                    const face = new Triangle();
                    const faceNormal = new Vector3();
                    const vertexNormal = new Vector3();
                    for (let i = 0; i < index.count; i += 3) {
                        const a = index.getX(i);
                        face.a.fromBufferAttribute(position, a);
                        face.b.fromBufferAttribute(position, index.getX(i + 1));
                        face.c.fromBufferAttribute(position, index.getX(i + 2));
                        face.getNormal(faceNormal);
                        vertexNormal.fromBufferAttribute(normal, a);
                        expect(faceNormal.dot(vertexNormal)).toBeGreaterThan(0);
                    }
                }
            } finally {
                releaseLibraryModel(hash);
            }
        }
    });
});

describe("partsOf", () => {
    it("reorders non-indexed vertex attributes together under a mirrored parent", () => {
        const geometry = new BufferGeometry();
        geometry.setAttribute(
            "position",
            new Float32BufferAttribute(
                [0, 0, 0, 1, 0, 0, 0, 1, 0, 2, 0, 0, 3, 0, 0, 2, 1, 0],
                3,
            ),
        );
        const texCoords = new InterleavedBuffer(
            new Uint8Array([
                0, 0, 10, 255, 0, 20, 0, 255, 30, 0, 0, 40, 255, 0, 50, 0, 255,
                60,
            ]),
            3,
        );
        geometry.setAttribute(
            "uv",
            new InterleavedBufferAttribute(texCoords, 2, 0, true),
        );
        geometry.setAttribute(
            "vertexTag",
            new InterleavedBufferAttribute(texCoords, 1, 2, true),
        );
        geometry.morphTargetsRelative = true;
        geometry.morphAttributes.position = [
            new Float32BufferAttribute(
                [0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0, 4, 0, 0, 5, 0, 0, 6],
                3,
            ),
        ];
        geometry.addGroup(0, 3, 0);
        geometry.addGroup(3, 3, 1);
        geometry.setDrawRange(3, 3);
        const materials = [
            new MeshStandardMaterial(),
            new MeshStandardMaterial(),
        ];
        const parent = new Group();
        parent.scale.x = -1;
        parent.add(new Mesh(geometry, materials));

        const [part] = partsOf(parent, "non-indexed triangles");

        expect(part.material).toBe(materials);
        expect(part.geometry.getIndex()).toBeNull();
        expect(part.geometry.groups).toEqual(geometry.groups);
        expect(part.geometry.drawRange).toEqual({ start: 3, count: 3 });
        const positions = part.geometry.getAttribute("position");
        expect(Array.from(positions.array)).toEqual([
            0, 0, 0, 0, 1, 0, -1, 0, 0, -2, 0, 0, -2, 1, 0, -3, 0, 0,
        ]);
        const morph = part.geometry.morphAttributes.position![0];
        expect(
            Array.from({ length: morph.count }, (_, i) => morph.getZ(i)),
        ).toEqual([1, 3, 2, 4, 6, 5]);
        const uv = part.geometry.getAttribute(
            "uv",
        ) as InterleavedBufferAttribute;
        const tag = part.geometry.getAttribute(
            "vertexTag",
        ) as InterleavedBufferAttribute;
        expect(uv.normalized).toBe(true);
        expect(tag.data).toBe(uv.data);
        expect(Array.from(uv.data.array)).toEqual([
            0, 0, 10, 0, 255, 30, 255, 0, 20, 0, 0, 40, 0, 255, 60, 255, 0, 50,
        ]);
        expect(Array.from(texCoords.array)).toEqual([
            0, 0, 10, 255, 0, 20, 0, 255, 30, 0, 0, 40, 255, 0, 50, 0, 255, 60,
        ]);
    });
});

describe("holdChanges", () => {
    it("holds what's newly needed and lets go of the rest, a changed part included", () => {
        const held = new Map([
            ["chair|high", "a"],
            ["chair|low", "b"],
            ["table|low", "c"],
        ]);
        const needed = new Map([
            ["chair|low", "b"],
            ["table|low", "c2"],
            ["stool|low", "d"],
        ]);
        expect(holdChanges(held, needed)).toEqual({
            acquire: [
                ["table|low", "c2"],
                ["stool|low", "d"],
            ],
            release: [
                ["chair|high", "a"],
                ["table|low", "c"],
            ],
        });
        expect(holdChanges(needed, needed)).toEqual({
            acquire: [],
            release: [],
        });
    });
});

describe("applyExportTextures (#1522)", () => {
    const sceneWith = (...maps: [Texture, Texture?][]) => {
        const scene = new Scene();
        for (const [map, normalMap] of maps)
            scene.add(
                new Mesh(
                    new BoxGeometry(),
                    new MeshStandardMaterial({ map, normalMap }),
                ),
            );
        return scene;
    };
    const picture = (name: string) =>
        ({ name, close: vi.fn() }) as unknown as ImageBitmap;
    const named = (texture: Texture) =>
        (texture.image as unknown as { name: string }).name;

    it("puts each larger picture on the textures that show its glTF image", async () => {
        // Written as glTF-transform does: images in list order, textures as materials use them,
        // so texture 0 (the base color) shows image 1 and texture 1 (the normal map) image 0
        const baseColor = new Texture(picture("stored image 1"));
        const normal = new Texture(picture("stored image 0"));
        const stored = baseColor.image as unknown as { close: () => void };
        // A copy for UV 2, as GLTFLoader makes one: no record of its own, the same picture
        const onUv2 = baseColor.clone();
        onUv2.channel = 1;
        const parser = {
            associations: new Map<unknown, { textures: number }>([
                [baseColor, { textures: 0 }],
                [normal, { textures: 1 }],
            ]),
            json: { textures: [{ source: 1 }, { source: 0 }] },
        };
        const larger = picture("larger image 1");
        const applied = await applyExportTextures(
            {
                scene: sceneWith([baseColor, normal], [onUv2]),
                parser: parser as never,
            },
            new Map([[1, "h1"]]),
            async () => new Uint8Array([1]),
            async () => larger,
        );
        expect(applied).toBe(1);
        expect(named(baseColor)).toBe("larger image 1");
        expect(named(onUv2)).toBe("larger image 1");
        expect(named(normal)).toBe("stored image 0");
        // The stored picture it replaced is let go
        expect(stored.close).toHaveBeenCalled();
    });

    it("finds a webp texture's image through its extension", async () => {
        const texture = new Texture(picture("stored"));
        const parser = {
            associations: new Map([[texture, { textures: 0 }]]),
            json: {
                textures: [{ extensions: { EXT_texture_webp: { source: 2 } } }],
            },
        };
        await applyExportTextures(
            { scene: sceneWith([texture]), parser: parser as never },
            new Map([[2, "h"]]),
            async () => new Uint8Array([1]),
            async () => picture("larger"),
        );
        expect(named(texture)).toBe("larger");
    });

    it("keeps a texture's own picture when its larger one can't be read or decoded", async () => {
        const texture = new Texture(picture("stored"));
        const parser = {
            associations: new Map([[texture, { textures: 0 }]]),
            json: { textures: [{ source: 0 }] },
        };
        const gltf = { scene: sceneWith([texture]), parser: parser as never };
        expect(
            await applyExportTextures(
                gltf,
                new Map([[0, "missing"]]),
                async () => undefined,
                async () => picture("never"),
            ),
        ).toBe(0);
        expect(
            await applyExportTextures(
                gltf,
                new Map([[0, "bad"]]),
                async () => new Uint8Array([1]),
                async () => {
                    throw new Error("not an image");
                },
            ),
        ).toBe(0);
        expect(named(texture)).toBe("stored");
    });

    it("names a model and its larger pictures in one key, in image order", () => {
        expect(
            withExportTextures(
                "m",
                new Map([
                    [3, "c"],
                    [0, "a"],
                ]),
            ),
        ).toBe("m+0:a+3:c");
    });
});
