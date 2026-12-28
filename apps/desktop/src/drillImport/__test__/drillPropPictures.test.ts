// @vitest-environment node
/**
 * Drill props' pictures made into models: one per picture and size, through the model import
 * as a picked file would go. The import runs in Node here with the model import tests' stand-in
 * codec; pictures are made-up solid PNGs.
 */
import { describe, expect, it, vi } from "vitest";
import type { DrillPerformer, DrillShow } from "@openmarch/drill-interop";
import { importModel } from "@/showAssets/modelImport/pipeline";
import {
    env,
    pngHeaderOnly,
    solidPng,
} from "@/showAssets/modelImport/__test__/fixtures";
import { readImageHeader } from "@/showAssets/modelImport/imageSize";
import type { ImportedModel } from "@/showAssets/modelImport/types";
import {
    makePropPictureModels,
    MAX_PICTURE_EDGE,
    preparePicture,
    propPictureGroups,
    type PictureCodec,
    type PropPictureModelDeps,
} from "../drillPropPictures";
import { propItemSize } from "../planDrillImport";
import { PLAIN_GRAY_SRGB, type RgbColor } from "../pictureBoxGlb";
import { MIN_PROP_HEIGHT } from "@/view3d/core/props/propBlocks";
import { TEN_FOOT_GRID } from "./fixtures";

const grid = TEN_FOOT_GRID;

const prop = (
    id: string,
    propImage?: string,
    size = { width: 1, depth: 0, height: 1 },
): DrillPerformer => ({
    id,
    label: `Panel ${id}`,
    drill_prefix: "",
    drill_order: 0,
    propSize: size,
    propSizeSource: "file",
    ...(propImage ? { propImage } : {}),
});

const showWith = (
    props: DrillPerformer[],
    images: { name: string; data: Uint8Array }[],
): DrillShow => ({
    performers: [],
    props,
    supplemental: [],
    sets: [],
    field: grid.border,
    grid,
    totalCounts: 0,
    images: images.map((i) => ({ ...i, role: "prop" })),
});

/**
 * Decodes what has a PNG, JPEG or WebP header, at the header's size unless `drawnAs` gives the
 * size it draws at (a JPEG turned by its orientation flag); "draws" a solid PNG or a JPEG-tagged
 * stand-in. Pictures in `seeThrough` have see-through pixels.
 */
const fakeCodec = ({
    seeThrough = new Set<Uint8Array>(),
    drawnAs = new Map<Uint8Array, { width: number; height: number }>(),
} = {}): PictureCodec & {
    decodes: number;
    redraws: [number, number, string][];
    /** The color each redraw filled the see-through parts with, or null */
    fills: (RgbColor | null)[];
    alphaChecks: number;
} => {
    const codec = {
        decodes: 0,
        alphaChecks: 0,
        redraws: [] as [number, number, string][],
        fills: [] as (RgbColor | null)[],
        async decode(bytes: Uint8Array) {
            const header = readImageHeader(bytes);
            if (!header) throw new Error("not a picture");
            codec.decodes++;
            const size = drawnAs.get(bytes) ?? header;
            return {
                width: size.width,
                height: size.height,
                async seeThrough() {
                    codec.alphaChecks++;
                    return seeThrough.has(bytes);
                },
                async encode(
                    width: number,
                    height: number,
                    type: "image/png" | "image/jpeg",
                    under?: RgbColor,
                ) {
                    codec.redraws.push([width, height, type]);
                    codec.fills.push(under ?? null);
                    if (type === "image/png")
                        return solidPng(width, height, [0, 0, 255, 255]);
                    return new Uint8Array([0xff, 0xd8, 0xff]);
                },
                close() {},
            };
        },
    };
    return codec;
};

/** A JPEG's start and its frame header (SOF0) for a `width` × `height` picture */
function jpegHeaderOnly(width: number, height: number): Uint8Array {
    const out = new Uint8Array([
        0xff,
        0xd8,
        0xff,
        0xc0,
        0x00,
        0x11,
        0x08,
        height >> 8,
        height & 0xff,
        width >> 8,
        width & 0xff,
        0x03,
        0x01,
        0x22,
        0x00,
        0x02,
        0x11,
        0x01,
        0x03,
        0x11,
        0x01,
    ]);
    return out;
}

describe("propPictureGroups", () => {
    it("groups the props that wear one picture at one size, and leaves out the rest", () => {
        const tall = { width: 1, depth: 0, height: 2 };
        const show = showWith(
            [
                prop("p", "tree.png"),
                prop("q", "tree.png"),
                prop("r", "tree.png", tall),
                prop("s", "cloud.png"),
                prop("t"),
                prop("u", "tree.png"),
                // A picture the package doesn't hold
                prop("v", "missing.png"),
            ],
            [
                { name: "tree.png", data: new Uint8Array(1) },
                { name: "cloud.png", data: new Uint8Array(2) },
            ],
        );
        const groups = propPictureGroups(show, new Set(["u"]));
        expect(groups.map((g) => [g.picture?.name, g.props, g.size])).toEqual([
            ["tree.png", ["p", "q"], propItemSize(prop("p"), grid)],
            ["tree.png", ["r"], propItemSize(prop("r", undefined, tall), grid)],
            ["cloud.png", ["s"], propItemSize(prop("s"), grid)],
        ]);
    });
});

describe("preparePicture", () => {
    it("refuses a picture of too many pixels by its header, without decoding it", async () => {
        const codec = fakeCodec();
        expect(
            await preparePicture(pngHeaderOnly(20000, 20000), codec),
        ).toBeNull();
        expect(codec.decodes).toBe(0);
    });

    it("keeps a PNG or JPEG within the size as it is, once it decodes", async () => {
        const codec = fakeCodec();
        const png = await solidPng(8, 4, [0, 0, 0, 255]);
        expect(await preparePicture(png, codec)).toEqual({
            bytes: png,
            mimeType: "image/png",
            cutout: false,
        });
        const jpeg = jpegHeaderOnly(300, 200);
        expect(await preparePicture(jpeg, codec)).toEqual({
            bytes: jpeg,
            mimeType: "image/jpeg",
            cutout: false,
        });
        expect(codec.redraws).toEqual([]);
    });

    it("cuts out a picture with see-through pixels; a JPEG never has any", async () => {
        const png = await solidPng(8, 4, [0, 0, 0, 0]);
        const jpeg = jpegHeaderOnly(300, 200);
        const codec = fakeCodec({ seeThrough: new Set([png, jpeg]) });
        expect(await preparePicture(png, codec)).toEqual({
            bytes: png,
            mimeType: "image/png",
            cutout: true,
        });
        expect(codec.alphaChecks).toBe(1);
        expect((await preparePicture(jpeg, codec))?.cutout).toBe(false);
        expect(codec.alphaChecks).toBe(1);
    });

    it("fills a see-through picture's clear parts with a color when given one, so nothing is cut out", async () => {
        const clear = await solidPng(8, 4, [0, 0, 0, 0]);
        const opaque = await solidPng(8, 4, [0, 0, 0, 255]);
        const codec = fakeCodec({ seeThrough: new Set([clear]) });
        const red = { r: 255, g: 0, b: 0 };
        const filled = await preparePicture(clear, codec, red);
        expect(filled?.cutout).toBe(false);
        expect(filled?.mimeType).toBe("image/png");
        expect(filled?.bytes).not.toBe(clear);
        expect(codec.redraws).toEqual([[8, 4, "image/png"]]);
        expect(codec.fills).toEqual([red]);
        // An opaque picture has nothing to fill: kept as it is
        expect((await preparePicture(opaque, codec, red))?.bytes).toBe(opaque);
        expect(codec.redraws).toHaveLength(1);
    });

    it("shrinks a picture whose longer side is past the cap, in its own format", async () => {
        const codec = fakeCodec();
        const big = pngHeaderOnly(MAX_PICTURE_EDGE * 2, 1000);
        const prepared = await preparePicture(big, codec);
        expect(codec.redraws).toEqual([[MAX_PICTURE_EDGE, 500, "image/png"]]);
        expect(prepared?.mimeType).toBe("image/png");
    });

    it("takes the size the picture draws at, so a JPEG its orientation flag turns isn't squashed", async () => {
        // The header says landscape; the picture, turned upright as it is drawn, is portrait
        const big = jpegHeaderOnly(4000, 3000);
        const small = jpegHeaderOnly(300, 200);
        const codec = fakeCodec({
            drawnAs: new Map([
                [big, { width: 3000, height: 4000 }],
                [small, { width: 200, height: 300 }],
            ]),
        });
        await preparePicture(big, codec);
        // Kept small, it's still redrawn: as stored it would draw on its side
        await preparePicture(small, codec);
        expect(codec.redraws).toEqual([
            [1536, MAX_PICTURE_EDGE, "image/jpeg"],
            [200, 300, "image/jpeg"],
        ]);
    });

    it("redraws a picture in another format as a PNG", async () => {
        const codec = fakeCodec();
        // A WebP (VP8X) header for a 300 × 200 picture
        const webp = new Uint8Array(30);
        webp.set([0x52, 0x49, 0x46, 0x46], 0);
        webp.set([0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58], 8);
        webp.set([0x2b, 0x01, 0x00, 0xc7, 0x00, 0x00], 24);
        expect(readImageHeader(webp)).toMatchObject({
            width: 300,
            height: 200,
        });
        const prepared = await preparePicture(webp, codec);
        expect(codec.redraws).toEqual([[300, 200, "image/png"]]);
        expect(prepared?.mimeType).toBe("image/png");
    });

    it("gives nothing for a picture that can't be decoded", async () => {
        expect(
            await preparePicture(new Uint8Array([1, 2, 3]), fakeCodec()),
        ).toBeNull();
        const failing: PictureCodec = {
            decode: () => Promise.reject(new Error("broken")),
        };
        expect(
            await preparePicture(await solidPng(2, 2, [0, 0, 0, 255]), failing),
        ).toBeNull();
    });
});

describe("makePropPictureModels", () => {
    const deps = (): PropPictureModelDeps & { saved: ImportedModel[] } => {
        const saved: ImportedModel[] = [];
        return {
            saved,
            codec: fakeCodec(),
            importModel: (files, choices) => importModel(files, choices, env),
            async save(model) {
                saved.push(model);
                return `library:m${saved.length}@${"a".repeat(64)}`;
            },
        };
    };

    it("makes one model per picture and size, at that size, for every prop that wears it", async () => {
        const tall = { width: 1, depth: 0, height: 2 };
        const tree = await solidPng(4, 2, [0, 128, 0, 255]);
        const show = showWith(
            [
                prop("p", "tree.png"),
                prop("q", "tree.png"),
                prop("r", "tree.png", tall),
                prop("s", "broken.png"),
                prop("t", "tree.png"),
            ],
            [
                { name: "tree.png", data: tree },
                { name: "broken.png", data: new Uint8Array([1, 2, 3]) },
            ],
        );
        const using = deps();
        const errors = vi.spyOn(console, "error").mockImplementation(() => {});
        const { models } = await makePropPictureModels(show, {
            skip: new Set(["t"]),
            deps: using,
        });
        errors.mockRestore();
        const one = `library:m1@${"a".repeat(64)}`;
        const two = `library:m2@${"a".repeat(64)}`;
        expect([...models]).toEqual([
            ["p", one],
            ["q", one],
            ["r", two],
        ]);
        expect(using.saved.map((m) => m.sidecar.sizeM)).toEqual(
            [prop("p"), prop("r", undefined, tall)].map((p) => {
                const { width, depth, height } = propItemSize(p, grid);
                const round = (v: number) => Math.round(v * 1e6) / 1e6;
                return {
                    width: round(width),
                    height: round(height),
                    depth: round(depth),
                };
            }),
        );
        // One picture at two sizes: two models, told apart by their size
        expect(using.saved.map((m) => m.name)).toEqual([
            "tree 10' 0\" × 10' 0\"",
            "tree 10' 0\" × 20' 0\"",
        ]);
        // Each picture is decoded once, however many sizes wear it
        expect((using.codec as ReturnType<typeof fakeCodec>).decodes).toBe(1);
    });

    it("names a floor piece's model by its width and depth", async () => {
        const mat = { width: 2, depth: 1, height: 0 };
        const show = showWith(
            [prop("p", "mat.png", mat)],
            [{ name: "mat.png", data: await solidPng(4, 2, [0, 0, 0, 255]) }],
        );
        const using = deps();
        await makePropPictureModels(show, { deps: using });
        expect(using.saved.map((m) => m.name)).toEqual([
            "mat 20' 0\" × 10' 0\"",
        ]);
        // Its width and depth are the prop's; the box is the thinnest block tall
        expect(using.saved[0]!.sidecar.sizeM).toMatchObject({
            width: 6.096,
            depth: 3.048,
            height: MIN_PROP_HEIGHT,
        });
    });

    it("names a model in feet and inches to the nearest inch, but keeps sizes that round alike apart", async () => {
        // 1 source unit is 10 ft here: 0.7 units is 7 ft, 0.6 units 6 ft, and 0.6004 units
        // 6 ft and a fraction of an inch more
        const show = showWith(
            [
                prop("p", "tree.png", { width: 0.7, depth: 0, height: 0.6 }),
                prop("q", "tree.png", {
                    width: 0.7,
                    depth: 0,
                    height: 0.6004,
                }),
                prop("r", "tree.png", { width: 0.05, depth: 0, height: 0.6 }),
            ],
            [{ name: "tree.png", data: await solidPng(4, 2, [0, 0, 0, 255]) }],
        );
        const using = deps();
        const { models } = await makePropPictureModels(show, { deps: using });
        expect(using.saved.map((m) => m.name)).toEqual([
            "tree 7' 0\" × 6' 0\"",
            "tree 7' 0\" × 6' 0\"",
            'tree 6" × 6\' 0"',
        ]);
        // Grouped by the exact size, not by the name
        expect(new Set(models.values()).size).toBe(3);
    });

    it("puts no picture on a pit prop: the source never pictures one", async () => {
        const size = { width: 1, depth: 1, height: 1 };
        const show = showWith(
            [
                { ...prop("p", "tree.png", size), propModel: 12204 },
                { ...prop("q", "tree.png", size), propModel: 12201 },
                { ...prop("r", "tree.png", size), propModel: 12299 },
                { ...prop("s", "tree.png", size), propModel: 12401 },
            ],
            [{ name: "tree.png", data: await solidPng(4, 2, [0, 0, 0, 255]) }],
        );
        expect(propPictureGroups(show).map((g) => g.props)).toEqual([["s"]]);
    });

    it("makes a round prop's picture a cylinder at its size, apart from a box wearing it at that size", async () => {
        const size = { width: 1, depth: 1, height: 2 };
        const show = showWith(
            [
                { ...prop("p", "tree.png", size), propModel: 12006 },
                { ...prop("q", "tree.png", size), propModel: 12001 },
                { ...prop("r", "tree.png", size), propModel: 12006 },
            ],
            [{ name: "tree.png", data: await solidPng(4, 2, [0, 0, 0, 255]) }],
        );
        expect(propPictureGroups(show).map((g) => g.props)).toEqual([
            ["p", "r"],
            ["q"],
        ]);
        const using = deps();
        const { models } = await makePropPictureModels(show, { deps: using });
        expect(new Set(models.values()).size).toBe(2);
        expect(models.get("p")).toBe(models.get("r"));
        // Named by its size as a box is, and told apart from the box
        expect(using.saved.map((m) => m.name)).toEqual([
            "tree round 10' 0\" × 20' 0\"",
            "tree 10' 0\" × 20' 0\"",
        ]);
        const [round, box] = using.saved;
        // A cylinder has many more faces than a box's 12 triangles
        expect(box!.sidecar.triangles).toBe(12);
        expect(round!.sidecar.triangles).toBeGreaterThan(100);
        expect(round!.sidecar.sizeM).toEqual(box!.sidecar.sizeM);
    });

    it("wraps a see-through round prop's picture over its body: the prop's color, else gray", async () => {
        const tree = await solidPng(4, 2, [0, 128, 0, 255]);
        const using = deps();
        const codec = fakeCodec({ seeThrough: new Set([tree]) });
        using.codec = codec;
        const size = { width: 1, depth: 1, height: 2 };
        const round = (id: string, color?: string): DrillPerformer => ({
            ...prop(id, "tree.png", size),
            propModel: 12006,
            ...(color ? { color } : {}),
        });
        const show = showWith(
            [
                round("p", "rgb(255, 0, 0)"),
                round("q"),
                round("r", "rgb(255, 0, 0)"),
                round("s", "rgb(0, 0, 255)"),
                // A box keeps its cut-out, whatever its color
                { ...prop("t", "tree.png", size), color: "rgb(0, 0, 255)" },
            ],
            [{ name: "tree.png", data: tree }],
        );
        // One model per body color; the box's color doesn't split it
        expect(propPictureGroups(show).map((g) => g.props)).toEqual([
            ["p", "r"],
            ["q"],
            ["s"],
            ["t"],
        ]);
        const { models } = await makePropPictureModels(show, { deps: using });
        expect(models.get("p")).toBe(models.get("r"));
        expect(new Set(models.values()).size).toBe(4);
        // Filled under each body color once; the box's picture is never filled
        expect(codec.fills).toEqual([
            { r: 255, g: 0, b: 0 },
            PLAIN_GRAY_SRGB,
            { r: 0, g: 0, b: 255 },
        ]);
        expect(codec.decodes).toBe(4);
        // Wrapped cylinders at the prop's size, named as one
        const [red, gray, blue, box] = using.saved;
        for (const m of [red!, gray!, blue!]) {
            expect(m.name).toBe("tree round 10' 0\" × 20' 0\"");
            expect(m.sidecar.triangles).toBeGreaterThan(100);
            expect(m.sidecar.sizeM).toEqual(box!.sidecar.sizeM);
        }
    });

    it("makes a generated shape wearing its picture over its body, and one with none plain in its color", async () => {
        const tree = await solidPng(4, 2, [0, 128, 0, 255]);
        const using = deps();
        const codec = fakeCodec({ seeThrough: new Set([tree]) });
        using.codec = codec;
        const size = { width: 1, depth: 1, height: 1 };
        const shaped = (
            id: string,
            propModel: number,
            picture?: string,
            color?: string,
        ): DrillPerformer => ({
            ...prop(id, picture, size),
            propModel,
            ...(color ? { color } : {}),
        });
        const show = showWith(
            [
                shaped("sphere", 12008, "tree.png", "rgb(255, 0, 0)"),
                shaped("ramp", 12404, undefined, "rgb(0, 0, 255)"),
                shaped("stairs", 12409),
                shaped("stairs2", 12409),
                // A box and a cylinder with no picture stay blocks, as before
                shaped("box", 12001),
                shaped("column", 12006),
                // A stand-in block is never made a model
                shaped("podium", 12410),
            ],
            [{ name: "tree.png", data: tree }],
        );
        expect(
            propPictureGroups(show).map((g) => [
                g.shape,
                g.picture?.name ?? null,
                g.body,
                g.props,
            ]),
        ).toEqual([
            ["sphere", "tree.png", { r: 255, g: 0, b: 0 }, ["sphere"]],
            ["ramp", null, { r: 0, g: 0, b: 255 }, ["ramp"]],
            ["stairs", null, null, ["stairs", "stairs2"]],
        ]);
        const { models } = await makePropPictureModels(show, { deps: using });
        expect([...models.keys()]).toEqual([
            "sphere",
            "ramp",
            "stairs",
            "stairs2",
        ]);
        // The see-through picture is filled with the body's color, never cut out
        expect(codec.fills).toEqual([{ r: 255, g: 0, b: 0 }]);
        expect(using.saved.map((m) => m.name)).toEqual([
            "tree sphere 10' 0\" × 10' 0\"",
            "ramp 10' 0\" × 10' 0\"",
            "stairs 10' 0\" × 10' 0\"",
        ]);
        for (const m of using.saved)
            expect(m.sidecar.sizeM).toEqual(using.saved[0]!.sidecar.sizeM);
    });

    it("makes a generated shape plain when its picture can't be read, and says which", async () => {
        const using = deps();
        const ramp = { ...prop("ramp", "bad.png"), propModel: 12404 };
        const { models, withoutPicture } = await makePropPictureModels(
            showWith(
                // A box is nothing without its picture: it stays a block
                [ramp, prop("panel", "bad.png")],
                [{ name: "bad.png", data: new Uint8Array([1, 2, 3]) }],
            ),
            { deps: using },
        );
        expect([...models.keys()]).toEqual(["ramp"]);
        expect([...withoutPicture]).toEqual(["ramp"]);
    });

    it("names a round floor piece by its diameter twice, picture on top", async () => {
        const disc = { width: 2, depth: 2, height: 0 };
        const show = showWith(
            [{ ...prop("p", "mat.png", disc), propModel: 12006 }],
            [{ name: "mat.png", data: await solidPng(4, 4, [0, 0, 0, 255]) }],
        );
        const using = deps();
        await makePropPictureModels(show, { deps: using });
        expect(using.saved.map((m) => m.name)).toEqual([
            "mat round 20' 0\" × 20' 0\"",
        ]);
        expect(using.saved[0]!.sidecar.sizeM).toMatchObject({
            width: 6.096,
            depth: 6.096,
            height: MIN_PROP_HEIGHT,
        });
    });

    it("leaves a prop a block when the model import refuses or fails, and goes on", async () => {
        const tree = await solidPng(4, 2, [0, 128, 0, 255]);
        const show = showWith(
            [prop("p", "tree.png"), prop("q", "cloud.png")],
            [
                { name: "tree.png", data: tree },
                { name: "cloud.png", data: tree },
            ],
        );
        const using = deps();
        let call = 0;
        using.importModel = async (files, choices) => {
            call++;
            if (call === 1) throw new Error("worker stopped");
            return importModel(files, choices, env);
        };
        const errors = vi.spyOn(console, "error").mockImplementation(() => {});
        const { models } = await makePropPictureModels(show, { deps: using });
        expect(errors).toHaveBeenCalled();
        errors.mockRestore();
        expect([...models.keys()]).toEqual(["q"]);
    });

    it("leaves a prop a block when the model import answers with a refusal", async () => {
        const tree = await solidPng(4, 2, [0, 128, 0, 255]);
        const show = showWith(
            [prop("p", "tree.png"), prop("q", "cloud.png")],
            [
                { name: "tree.png", data: tree },
                { name: "cloud.png", data: tree },
            ],
        );
        const using = deps();
        let call = 0;
        using.importModel = async (files, choices) => {
            call++;
            if (call === 1)
                return {
                    ok: false,
                    report: {
                        cantImport: [{ code: "unreadable", reason: "test" }],
                        needsChoice: [],
                        fixedForYou: [],
                        notes: [],
                    },
                };
            return importModel(files, choices, env);
        };
        const errors = vi.spyOn(console, "error").mockImplementation(() => {});
        const { models } = await makePropPictureModels(show, { deps: using });
        expect(errors).toHaveBeenCalledTimes(1);
        errors.mockRestore();
        expect([...models.keys()]).toEqual(["q"]);
        expect(using.saved).toHaveLength(1);
    });
});
