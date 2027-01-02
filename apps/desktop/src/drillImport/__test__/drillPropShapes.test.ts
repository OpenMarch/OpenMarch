// @vitest-environment node
/**
 * The `.3dz` prop shape catalog: one row per prop id in the source application's asset index,
 * fallbacks by band for the rest, and the built-in front ensemble models pit rows wear.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
    DRILL_PROP_CATALOG,
    isStandInProp,
    PROP_BAND_FALLBACKS,
    propBuiltInModelOf,
    propKindOf,
    propOutlineOf,
    propShapeOf,
    propTakesPicture,
} from "../drillPropShapes";
import { PIT_MANIFEST, pitModelName } from "@/view3d/core/pit/pitModels";
import { isPlayedPitModel } from "@/view3d/core/pit/playingSpot";

/** Every prop id in the source application's asset index */
const INDEX_IDS = [
    ...Array.from({ length: 18 }, (_, i) => 12001 + i),
    ...Array.from({ length: 12 }, (_, i) => 12201 + i),
    12214,
    12220,
    12221,
    12222,
    12223,
    12224,
    ...Array.from({ length: 19 }, (_, i) => 12401 + i),
    12421,
    12422,
    12423,
];

/** The 22 shape ids the local files hold (the prop shapes investigation) */
const SEEN = [
    12001, 12003, 12004, 12005, 12006, 12008, 12009, 12201, 12204, 12205, 12207,
    12208, 12211, 12214, 12220, 12221, 12222, 12401, 12404, 12409, 12410,
];

/**
 * The one size each pit id has in every file, in meters (width, height, depth as the file
 * orders them), from the investigation's table
 */
const PIT_SIZES: Record<number, [number, number, number]> = {
    12204: [2.17, 1.08, 0.83],
    12205: [1.62, 1.08, 0.79],
    12208: [1.46, 1.13, 0.8],
    12211: [1.16, 1.08, 0.65],
    12214: [1.83, 1.3, 1.43],
};

/** A built-in stands in for a pit id only this close on every side, in meters */
const PIT_TOLERANCE_M = 0.3;
/** The import reads a size the file holds as yards: a yard in meters */
const METERS_PER_YARD = 0.9144;

const of = (propModel?: number) =>
    propModel === undefined ? {} : { propModel };

const english = JSON.parse(
    readFileSync(resolve(__dirname, "../../../i18n/en.json"), "utf8"),
) as Record<string, unknown>;
const context = JSON.parse(
    readFileSync(resolve(__dirname, "../../../i18n-meta/context.json"), "utf8"),
) as Record<string, string>;
/** The English text of a dotted key, nested or flat */
const textOf = (key: string): unknown =>
    english[key] ??
    key
        .split(".")
        .reduce<unknown>(
            (o, part) => (o as Record<string, unknown> | undefined)?.[part],
            english,
        );

describe("the .3dz prop shape catalog", () => {
    it("has one row for every prop id in the source application's index, typed by its band", () => {
        expect(DRILL_PROP_CATALOG.map((r) => r.id)).toEqual(INDEX_IDS);
        expect(INDEX_IDS).toEqual(expect.arrayContaining(SEEN));
        for (const row of DRILL_PROP_CATALOG) {
            const band = Math.floor(row.id / 100);
            expect(row.type).toBe(
                band === 120
                    ? "shape"
                    : band === 122
                      ? "pit"
                      : band === 124
                        ? "structure"
                        : "custom",
            );
            expect(row.label).toMatch(/^[a-z][a-z0-9 ,()-]*$/);
            expect(row.key).toMatch(/^[a-z][A-Za-z0-9]*$/);
            // Every row's identity is the index's
            expect(row.identityConfirmed).toBe(true);
        }
        expect(new Set(DRILL_PROP_CATALOG.map((r) => r.key)).size).toBe(
            DRILL_PROP_CATALOG.length,
        );
        expect(
            Object.fromEntries(
                [
                    12002, 12004, 12005, 12008, 12009, 12201, 12205, 12211,
                    12220, 12221, 12222, 12401, 12404, 12409, 12410,
                ].map((id) => [id, propKindOf(of(id))!.label]),
            ),
        ).toEqual({
            12002: "floor panel",
            12004: "floor circle",
            12005: "standing circle",
            12008: "sphere",
            12009: "dome",
            12201: "percussion rack",
            12205: "xylophone",
            12211: "pedal glockenspiel",
            12220: "whole front ensemble (small)",
            12221: "whole front ensemble (medium)",
            12222: "whole front ensemble (large)",
            12401: "square arch",
            12404: "ramp",
            12409: "stairs",
            12410: "two-tier podium",
        });
    });

    it("keeps the index's default size in yards, a box 0.914 yd on every side", () => {
        expect(propKindOf(of(12001))!.defaultSize).toEqual([
            0.914, 0.914, 0.914,
        ]);
        // Yards, as the file's sizes: the marimba's default is the 2.17 m width the files hold it at
        const [marimbaWidth] = propKindOf(of(12204))!.defaultSize!;
        expect(marimbaWidth! * METERS_PER_YARD).toBeCloseTo(
            PIT_SIZES[12204]![0],
            2,
        );
        for (const row of DRILL_PROP_CATALOG)
            if (row.defaultSize)
                for (const v of row.defaultSize) {
                    expect(Number.isFinite(v)).toBe(true);
                    expect(v).toBeGreaterThanOrEqual(0);
                }
        expect(
            DRILL_PROP_CATALOG.filter((r) => !r.defaultSize).map((r) => r.id),
        ).toEqual([12419, 12421, 12422, 12423]);
    });

    it("draws the shapes it can generate, the built-in models within reach of the size, and blocks for the rest", () => {
        expect(
            Object.fromEntries(
                DRILL_PROP_CATALOG.filter(
                    (r) => r.drawsRealShape && !r.base.startsWith("pit/"),
                ).map((r) => [r.id, r.base]),
            ),
        ).toEqual({
            12001: "box",
            12002: "floor",
            12003: "panel",
            12004: "cylinder",
            12005: "disc",
            12006: "cylinder",
            12007: "tube",
            12008: "sphere",
            12009: "dome",
            12010: "pyramid3",
            12011: "pyramid4",
            12012: "cone",
            12017: "prism",
            12018: "lyingPrism",
            12404: "ramp",
            12409: "stairs",
        });
        const standIns = DRILL_PROP_CATALOG.filter((r) => !r.drawsRealShape);
        expect(standIns.map((r) => r.id)).toEqual([
            12013, 12014, 12015, 12016, 12201, 12206, 12207, 12210, 12211,
            12220, 12221, 12222, 12223, 12224, 12401, 12402, 12403, 12405,
            12406, 12407, 12408, 12410, 12411, 12412, 12413, 12414, 12415,
            12416, 12417, 12418, 12419, 12421, 12422, 12423,
        ]);
        for (const row of standIns) {
            expect(isStandInProp(of(row.id))).toBe(true);
            // A plain block, but the pedal glockenspiel, which the xylophone stands in for
            expect(row.base).toBe(
                row.id === 12211 ? "pit/xylophone-3.5" : "box",
            );
        }
        for (const row of DRILL_PROP_CATALOG.filter((r) => r.drawsRealShape))
            expect(isStandInProp(of(row.id))).toBe(false);
    });

    it("names every stand-in kind, and every band's, for the import's notice", () => {
        const keys = [
            ...DRILL_PROP_CATALOG.filter((r) => !r.drawsRealShape).map(
                (r) => r.key,
            ),
            ...Object.values(PROP_BAND_FALLBACKS).map((f) => f.key),
        ];
        for (const key of new Set(keys)) {
            const full = `drillImport.propKind.${key}`;
            expect(textOf(full), full).toMatch(
                /^\{count, plural, =1 \{an? [^{}]+\} other \{# [^{}]+\}\}$/,
            );
            expect(context[full], full).toBeTruthy();
        }
    });

    it("keeps the shapes it built before as they were built: boxes and a cylinder", () => {
        expect(
            [12001, 12002, 12003, 12006].map((id) => propShapeOf(of(id))),
        ).toEqual(["box", "box", "box", "cylinder"]);
        expect(propKindOf(of(12006))).toMatchObject({
            base: "cylinder",
            size: "diameter",
            picture: "wrap",
        });
        for (const id of [12001, 12002, 12003]) {
            expect(propKindOf(of(id))).toMatchObject({
                size: "file",
                picture: "faces",
            });
            expect(propBuiltInModelOf(of(id))).toBeNull();
        }
    });

    it("draws a floor circle as a round floor piece, its picture on top, at the file's size", () => {
        expect(propKindOf(of(12004))).toMatchObject({
            base: "cylinder",
            size: "file",
            picture: "wrap",
        });
        expect(propShapeOf(of(12004))).toBe("cylinder");
        expect(propOutlineOf(of(12004))).toBe("circle");
    });

    it("outlines a round prop as a circle and every other as a rectangle", () => {
        const round = DRILL_PROP_CATALOG.filter(
            (r) => propOutlineOf(of(r.id)) === "circle",
        ).map((r) => r.id);
        expect(round).toEqual([12004, 12006, 12007, 12008, 12009, 12012]);
        expect(propOutlineOf(of())).toBe("rectangle");
    });

    it("never puts a picture on a pit prop, and puts one on every other", () => {
        for (const row of DRILL_PROP_CATALOG)
            expect(propTakesPicture(of(row.id))).toBe(row.type !== "pit");
    });

    it("dresses pit props as the nearest built-in front ensemble model, only within reach of their size", () => {
        const dressed = DRILL_PROP_CATALOG.filter((r) =>
            r.base.startsWith("pit/"),
        );
        expect(Object.fromEntries(dressed.map((r) => [r.id, r.base]))).toEqual({
            12202: "pit/concert-bass-36",
            12203: "pit/gong-32",
            12204: "pit/marimba-4.3",
            12205: "pit/xylophone-3.5",
            12208: "pit/vibraphone-3.0",
            12209: "pit/synth-61",
            12211: "pit/xylophone-3.5",
            12212: "pit/chimes",
            12214: "pit/drum-set-cage",
        });
        for (const row of dressed) {
            expect(row).toMatchObject({ type: "pit", size: "own" });
            // A model the app ships, played from its playing spot
            const name = pitModelName(row.base);
            expect(name, row.label).not.toBeNull();
            expect(isPlayedPitModel(row.base), row.label).toBe(true);
            const { width, height, depth } = PIT_MANIFEST[name!]!.high.sizeM;
            // The size the file was seen at, else the index's default, in yards like the file's
            const [w, h, d] =
                PIT_SIZES[row.id] ??
                row.defaultSize!.map((v) => v * METERS_PER_YARD);
            const near =
                Math.abs(width - w!) < PIT_TOLERANCE_M &&
                Math.abs(height - h!) < PIT_TOLERANCE_M &&
                Math.abs(depth - d!) < PIT_TOLERANCE_M;
            expect(near, row.label).toBe(true);
            // The pedal glockenspiel's own built-in is too small: the xylophone, near its size,
            // stands in for it
            expect(row.drawsRealShape, row.label).toBe(row.id !== 12211);
            expect(propBuiltInModelOf(of(row.id))).toBe(row.base);
            expect(propShapeOf(of(row.id))).toBe("box");
        }
        const glockenspiel =
            PIT_MANIFEST[pitModelName("pit/glockenspiel-2.5")!]!;
        expect(
            Math.abs(glockenspiel.high.sizeM.width - PIT_SIZES[12211]![0]),
        ).toBeGreaterThan(PIT_TOLERANCE_M);
        // The rest of the pit stays blocks
        for (const id of [
            12201, 12206, 12207, 12210, 12220, 12221, 12222, 12223, 12224,
        ])
            expect(propBuiltInModelOf(of(id))).toBeNull();
    });

    it("falls back by band for an id it hasn't seen, then to a box", () => {
        expect(propKindOf(of(12099))).toMatchObject({
            type: "shape",
            base: "box",
            picture: "faces",
            identityConfirmed: false,
            drawsRealShape: false,
            from: "band",
        });
        expect(propKindOf(of(12299))).toMatchObject({
            type: "pit",
            base: "box",
            picture: "none",
            from: "band",
        });
        expect(propKindOf(of(12499))).toMatchObject({
            type: "structure",
            base: "box",
            picture: "faces",
            from: "band",
        });
        // A custom prop may differ from one installation to another
        expect(propKindOf(of(13034))).toMatchObject({
            type: "custom",
            label: "custom prop",
            base: "box",
            picture: "faces",
            identityConfirmed: false,
            from: "band",
        });
        expect(propKindOf(of(99999))).toMatchObject({
            base: "box",
            picture: "faces",
            from: "default",
        });
        expect(propKindOf(of(12001))?.from).toBe("catalog");
        for (const id of [12099, 12299, 12499, 13034, 99999]) {
            expect(propShapeOf(of(id))).toBe("box");
            expect(propBuiltInModelOf(of(id))).toBeNull();
            expect(isStandInProp(of(id))).toBe(true);
        }
    });

    it("treats a prop with no shape id as a plain box, not a stand-in", () => {
        expect(propKindOf(of())).toBeNull();
        expect(propShapeOf(of())).toBe("box");
        expect(propTakesPicture(of())).toBe(true);
        expect(isStandInProp(of())).toBe(false);
    });
});
