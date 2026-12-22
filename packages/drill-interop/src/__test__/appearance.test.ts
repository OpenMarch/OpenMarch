import { describe, expect, it } from "vitest";
import { readPalette, readPictureLayers } from "../appearance";
import { parseDrillPackage } from "../package";
import { dressedShow, rigidPropShow, straightShow } from "./threeDzShows";
import { paletteChunk, writeThreeDz, type Synth3dShow } from "./threeDzWriter";

const read = async (show: Synth3dShow) =>
    parseDrillPackage(await writeThreeDz(show));

describe("readPalette", () => {
    it("reads each color as a CSS rgb() string, in file order", () => {
        expect(
            readPalette(
                paletteChunk([
                    [255, 0, 0],
                    [0, 128, 255],
                ]),
            ),
        ).toEqual(["rgb(255, 0, 0)", "rgb(0, 128, 255)"]);
    });

    it("an empty palette is an empty list", () => {
        expect(readPalette(paletteChunk([]))).toEqual([]);
    });
});

describe("readPictureLayers", () => {
    it("maps each [Files] key to its role, and ignores other sections", () => {
        const layers = readPictureLayers(
            "[Include]\r\nprops=a.png\r\n[Files]\r\nprops=a.png; b.jpg\r\nfigurines=c.png\r\nsurface=d.jpg\r\n",
        );
        expect(
            ["a.png", "B.JPG", "c.png", "d.jpg", "e.png"].map(layers.roleOf),
        ).toEqual(["prop", "prop", "figurine", "unknown", "unknown"]);
        expect(layers.surface).toEqual(["d.jpg"]);
    });

    it("an empty surface key lists no surface; a missing one is undefined", () => {
        expect(readPictureLayers("[Files]\nsurface=\n").surface).toEqual([]);
        expect(
            readPictureLayers("[Files]\nprops=a.png\n").surface,
        ).toBeUndefined();
    });

    it("an unknown key gives no role, even one named like an object property", () => {
        const layers = readPictureLayers("[Files]\nconstructor=a.png\n");
        expect(layers.roleOf("a.png")).toBe("unknown");
    });
});

describe("colors, sections and pictures", () => {
    it("keeps the palette", async () => {
        const show = await read(dressedShow());
        expect(show.palette).toEqual([
            "rgb(255, 0, 0)",
            "rgb(0, 128, 255)",
            "rgb(20, 200, 40)",
        ]);
    });

    it("colors each performer and prop by its record's palette index", async () => {
        const show = await read(dressedShow());
        expect(
            show.performers.map((p) => [p.label, p.color, p.section]),
        ).toEqual([
            ["T1", "rgb(0, 128, 255)", "Trumpet"],
            ["T2", "rgb(0, 128, 255)", "Trumpet"],
            ["S1", "rgb(20, 200, 40)", "Snare"],
        ]);
        expect(show.props.map((p) => [p.id, p.color])).toEqual([
            ["101", "rgb(255, 0, 0)"],
        ]);
    });

    it("colors a supplemental performer", async () => {
        const base = dressedShow();
        const show = await read({
            ...base,
            markers: base.markers.map((m) =>
                m.id === "3" ? { ...m, kind: "supplemental" } : m,
            ),
        });
        expect(show.supplemental.map((p) => [p.id, p.color])).toEqual([
            ["3", "rgb(20, 200, 40)"],
        ]);
    });

    it("gives no color when the index is past the palette", async () => {
        const base = dressedShow();
        const show = await read({
            ...base,
            markers: base.markers.map((m) =>
                m.id === "3" ? { ...m, colorIndex: 3 } : m,
            ),
        });
        expect(show.performers[2]!.color).toBeUndefined();
        expect(show.performers[0]!.color).toBe("rgb(0, 128, 255)");
    });

    it("gives no color when the file has no palette", async () => {
        const show = await read({ ...dressedShow(), palette: undefined });
        expect(show.palette).toBeUndefined();
        expect([...show.performers, ...show.props].map((p) => p.color)).toEqual(
            [undefined, undefined, undefined, undefined],
        );
    });

    it("a merged prop takes its kept marker's color", async () => {
        const base = rigidPropShow();
        const show = await read({
            ...base,
            palette: [
                [1, 2, 3],
                [4, 5, 6],
            ],
            markers: base.markers.map((m) =>
                m.kind === "prop"
                    ? { ...m, colorIndex: m.id === "101" ? 1 : 0 }
                    : m,
            ),
        });
        expect(show.props.map((p) => [p.propParts, p.color])).toEqual([
            [["101", "102", "103"], "rgb(4, 5, 6)"],
        ]);
    });

    it("every picture but the surface goes to images, with its [Files] layer", async () => {
        const show = await read(dressedShow());
        expect(show.surface?.name).toBe("field.jpg");
        expect(
            show.images?.map(({ name, role, data }) => [
                name,
                role,
                data.length,
            ]),
        ).toEqual([
            ["banner.png", "prop", 16],
            ["turf.jpg", "ground", 16],
        ]);
    });

    it("a picture no [Files] key lists is unknown", async () => {
        const base = dressedShow();
        const show = await read({
            ...base,
            images: [
                ...base.images!,
                { name: "extra.png", bytes: new Uint8Array(4) },
            ],
        });
        expect(show.images?.map((i) => [i.name, i.role])).toEqual([
            ["banner.png", "prop"],
            ["turf.jpg", "ground"],
            ["extra.png", "unknown"],
        ]);
    });

    it("never falls back to the first picture when the manifest names the surface", async () => {
        const base = dressedShow();
        const show = await read({
            ...base,
            // The manifest names a surface the zip does not hold
            images: [
                ...base.images!.filter((i) => i.filesKey !== "surface"),
                { name: "gone.jpg", filesKey: "surface" },
            ],
        });
        expect(show.surface).toBeUndefined();
        expect(show.images?.map((i) => i.name)).toEqual([
            "banner.png",
            "turf.jpg",
        ]);
    });

    it("without a manifest the surface is still the first picture", async () => {
        const base = dressedShow();
        const show = await read({
            ...base,
            images: base.images!.map(({ name, bytes }) => ({ name, bytes })),
        });
        expect(show.surface?.name).toBe("banner.png");
        expect(show.images?.map((i) => [i.name, i.role])).toEqual([
            ["field.jpg", "unknown"],
            ["turf.jpg", "unknown"],
        ]);
    });
});

describe("notCarried", () => {
    it("names nothing for pictures with a PLS2 list, or for empty FAB1, PRP1 and CVR1", async () => {
        const source = dressedShow();
        expect(source.images?.some((i) => i.filesKey === "props")).toBe(true);
        const show = await read(source);
        expect(show.images?.map((i) => i.role)).toContain("prop");
        expect(show.notCarried).toBeUndefined();
    });

    it("names FAB1, PRP1 and CVR1 with content, in that order, once each, and never PLS2", async () => {
        const base = dressedShow();
        const prp1 = new Uint8Array(13);
        prp1.set([0, 3, 0x61, 0x62, 0x63]);
        const show = await read({
            ...base,
            extraChunks: [
                { tag: "PLS2", payload: Uint8Array.of(0, 0) },
                { tag: "CVR1", payload: Uint8Array.of(0, 0, 0, 1) },
                { tag: "PRP1", payload: prp1 },
                { tag: "FAB1", payload: Uint8Array.of(7) },
                { tag: "FAB1", payload: Uint8Array.of(7) },
            ],
        });
        expect(show.notCarried).toEqual(["FAB1", "PRP1", "CVR1"]);
    });

    it("follows the field-object codes", async () => {
        const base = dressedShow();
        const show = await read({
            ...base,
            fieldObjects: [{ afterFrame: 0, objects: [{ kind: "type4" }] }],
            extraChunks: [{ tag: "PRP1", payload: Uint8Array.of(0, 1, 0x61) }],
        });
        expect(show.notCarried).toEqual(["PRP8 type 4", "PRP1"]);
    });
});

describe("a show without dressing", () => {
    it("sets none of the new fields", async () => {
        const show = await read(straightShow());
        expect(show.palette).toBeUndefined();
        expect(show.images).toBeUndefined();
        expect(show.continuity).toBeUndefined();
        expect(show.notCarried).toBeUndefined();
        expect(show.performers[0]!.color).toBeUndefined();
        expect(show.performers[0]!.section).toBeUndefined();
    });
});
