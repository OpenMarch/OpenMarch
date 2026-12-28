import { describe, expect, it, vi, beforeEach } from "vitest";
import {
    parseDrillPackage,
    type DrillGrid,
    type DrillShow,
} from "@openmarch/drill-interop";
// Generated test shows, reached by path: the package entry does not export its test helpers
import { straightShow } from "../../../../../packages/drill-interop/src/__test__/threeDzShows";
import { writeThreeDz } from "../../../../../packages/drill-interop/src/__test__/threeDzWriter";
import { describeDbTests } from "@/test/base";
import { setFieldImage } from "@/db-functions/fieldImage";
import {
    activityWithDrill,
    applyDrillAudio,
    applyDrillFieldImage,
    drillFloorImage,
    fieldForDrill,
    fieldWithDrill,
} from "../drillShowAssets";
import { pngHeaderOnly } from "@/showAssets/modelImport/__test__/fixtures";
import { indoorFloorOf } from "@/global/classes/fieldTemplates/indoorFloors";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import { getFieldProperties } from "@/global/classes/FieldProperties";
import { FieldProperties } from "@openmarch/core";
import { fieldPictureCrop } from "../drillFieldPicture";

vi.mock("@/db-functions/fieldImage", () => ({ setFieldImage: vi.fn() }));

/** Width and depth of a field, in its own steps */
const sizeOf = (field: {
    xCheckpoints: { stepsFromCenterFront: number }[];
    yCheckpoints: { stepsFromCenterFront: number }[];
}) => {
    const xs = field.xCheckpoints.map((c) => c.stepsFromCenterFront);
    const ys = field.yCheckpoints.map((c) => c.stepsFromCenterFront);
    return {
        width: Math.max(...xs) - Math.min(...xs),
        depth: Math.max(...ys) - Math.min(...ys),
    };
};

/** A grid at 1.6 steps a unit (a unit is a yard), centered on the 50 */
const yardGrid = (
    depthYards: number,
    hashYardsFromFront: number[],
): DrillGrid => {
    const front = depthYards / 2;
    return {
        border: { minX: -50, maxX: 50, minY: -front, maxY: front },
        stepsPerUnitX: 1.6,
        stepsPerUnitY: 1.6,
        stepInches: 22.5,
        sidelinesY: [-front, front],
        hashesY: hashYardsFromFront.map((yards) => front - yards),
        yardLinesX: [],
        measurementSystem: "imperial",
    };
};

describe("fieldForDrill", () => {
    it("says nothing about a field of more steps than any floor or ground has", () => {
        const huge: DrillGrid = {
            ...yardGrid(52.5, []),
            border: {
                minX: -100000,
                maxX: 100000,
                minY: -100000,
                maxY: 100000,
            },
            sidelinesY: [-100000, 100000],
            stepInches: 1,
        };
        expect(fieldForDrill(huge)).toBeNull();
    });

    it("the generated files' 84-step-deep grid is the high-school template", async () => {
        const show = await parseDrillPackage(
            await writeThreeDz(straightShow()),
        );

        // 100 × 52.5 units at 1.6 steps a unit, hashes 28 and 56 steps back: 84 steps deep,
        // within 1.5 steps of the template's 85 (grid) and 85.33 (real) back sideline
        expect(fieldForDrill(show.grid)).toEqual({
            templateId: "HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES",
        });
    });

    it("the depth may be 1.5 steps off, and no more", () => {
        /** A high-school field `depth` steps deep, in steps */
        const deep = (depth: number): DrillGrid => ({
            border: { minX: -80, maxX: 80, minY: -depth / 2, maxY: depth / 2 },
            stepsPerUnitX: 1,
            stepsPerUnitY: 1,
            stepInches: 22.5,
            sidelinesY: [-depth / 2, depth / 2],
            hashesY: [depth / 2 - 28, depth / 2 - 56],
            yardLinesX: [],
            measurementSystem: "imperial",
        });

        expect(fieldForDrill(deep(85.33 + 1.4))).toEqual({
            templateId: "HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES",
        });
        const tooDeep = fieldForDrill(deep(85.33 + 1.6));
        expect(tooDeep).toHaveProperty("custom");
        // A custom field keeps the drill's own depth
        if (tooDeep && "custom" in tooDeep)
            expect(sizeOf(tooDeep.custom)).toEqual({
                width: 160,
                depth: 86.93,
            });
    });

    it("a high-school field 53⅓ yards deep with hashes 28 and 56 steps back is the high-school template", () => {
        expect(fieldForDrill(yardGrid(160 / 3, [17.5, 35]))).toEqual({
            templateId: "HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES",
        });
    });

    it("a college back hash matches at its real place as well as its grid one", () => {
        // 32 and 53.33 steps back (the real college back hash)
        expect(fieldForDrill(yardGrid(160 / 3, [20, 33.33]))).toEqual({
            templateId: "COLLEGE_FOOTBALL_FIELD_NO_END_ZONES",
        });
    });

    it("a metric grid never matches the imperial templates", () => {
        const grid = {
            ...yardGrid(160 / 3, [17.5, 35]),
            measurementSystem: "metric" as const,
        };
        const field = fieldForDrill(grid);
        expect(field).toHaveProperty("custom");
        if (field && "custom" in field)
            expect(field.custom.measurementSystem).toBe("metric");
    });

    it("a grid with no size says nothing about the field", () => {
        const noSize: DrillGrid = {
            border: { minX: 0, maxX: 0, minY: 0, maxY: 0 },
            stepsPerUnitX: 1.6,
            stepsPerUnitY: 1.6,
            stepInches: 22.5,
            sidelinesY: [],
            hashesY: [],
            yardLinesX: [],
            measurementSystem: "imperial",
        };
        expect(fieldForDrill(noSize)).toBeNull();
        expect(
            fieldForDrill({ ...yardGrid(52.5, []), stepsPerUnitX: NaN }),
        ).toBeNull();

        // The wizard's field stays exactly as it was, chosen or not
        const chosen = {
            template: FieldPropertiesTemplates.INDOOR_50x90_8to5,
            isCustom: false,
        };
        expect(fieldWithDrill(chosen, noSize)).toBe(chosen);
        expect(fieldWithDrill(null, noSize)).toBeNull();
    });

    it("a drill with a field presets the wizard's field", () => {
        expect(
            fieldWithDrill(
                {
                    template: FieldPropertiesTemplates.INDOOR_50x90_8to5,
                    isCustom: false,
                },
                yardGrid(160 / 3, [17.5, 35]),
            ),
        ).toEqual({
            template:
                FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES,
            isCustom: false,
        });
    });

    it("a 60 × 90 step grid with no hashes is a custom field of that size", () => {
        const grid: DrillGrid = {
            border: { minX: -45, maxX: 45, minY: -30, maxY: 30 },
            stepsPerUnitX: 1,
            stepsPerUnitY: 1,
            stepInches: 22.5,
            sidelinesY: [-30, 30],
            hashesY: [],
            yardLinesX: [],
            measurementSystem: "imperial",
        };

        const field = fieldForDrill(grid);

        expect(field).toHaveProperty("custom");
        if (!field || !("custom" in field)) return;
        expect(field.custom.isCustom).toBe(true);
        expect(field.custom.name).toBe("Imported field");
        expect(sizeOf(field.custom)).toEqual({ width: 90, depth: 60 });
    });
});

/**
 * A floor `depthFeet` by `widthFeet`, in yards like every grid, counted in `stepInches` steps,
 * with a line every 5 ft front to back like the stock 5 ft layouts
 */
const floorGrid = (
    depthFeet: number,
    widthFeet: number,
    stepInches: number,
    templateName?: string,
): DrillGrid => {
    const [halfDepth, halfWidth] = [depthFeet / 6, widthFeet / 6];
    return {
        border: {
            minX: -halfWidth,
            maxX: halfWidth,
            minY: -halfDepth,
            maxY: halfDepth,
        },
        stepsPerUnitX: 1.6,
        stepsPerUnitY: 1.6,
        stepInches,
        sidelinesY: Array.from(
            { length: depthFeet / 5 + 1 },
            (_, i) => -halfDepth + (i * 5) / 3,
        ),
        hashesY: [],
        yardLinesX: [],
        measurementSystem: "imperial",
        templateName,
    };
};

describe("fieldForDrill on an indoor floor", () => {
    it("a drill file drawn on a 60 × 90 ft floor with a 5 ft grid in six-to-five steps is that stock floor", async () => {
        const line = (token: string, i: number, from: number) =>
            `${token} ${(from + (i * 5) / 3).toFixed(6)}`;
        const show = await parseDrillPackage(
            await writeThreeDz({
                ...straightShow(),
                gridTokens: [
                    "UNIT 0 1",
                    "GRID 6 5 6 5 1 1",
                    "BORD -15.0 -10.0 15.0 10.0",
                    ...Array.from({ length: 13 }, (_, i) =>
                        line("HZMJ", i, -10),
                    ),
                    ...Array.from({ length: 19 }, (_, i) =>
                        line("VTMJ", i, -15),
                    ),
                ],
            }),
        );
        expect(show.grid.stepInches).toBeCloseTo(30, 9);
        expect(fieldForDrill(show.grid)).toEqual({
            templateId: "INDOOR_60x90_6to5",
        });
    });

    it("a 60 × 90 ft floor in six-to-five steps is the stock floor, not the SoundSport field", () => {
        expect(fieldForDrill(floorGrid(60, 90, 30))).toEqual({
            templateId: "INDOOR_60x90_6to5",
        });
    });

    it("a 50 × 80 ft floor in 24-inch steps is the stock floor", () => {
        expect(fieldForDrill(floorGrid(50, 80, 24))).toEqual({
            templateId: "INDOOR_50x80_8to5",
        });
    });

    it("drawn on a SoundSport layout, it is the SoundSport field", () => {
        expect(
            fieldForDrill(floorGrid(60, 90, 30, "Sound Sport Grid 6 x 5")),
        ).toEqual({ templateId: "SOUNDSPORT_6to5" });
    });

    it("a floor no stock floor has keeps its size and step, and the floor picker reads it", () => {
        // Eight-to-five steps on a 60 × 90 floor, and a 6 ft grid counted in feet on 50 × 70
        for (const [depthFeet, widthFeet, stepInches] of [
            [60, 90, 22.5],
            [50, 70, 12],
            [44, 80, 30],
            // Within the outdoor tolerance of a stock floor's depth, and still not that floor
            [48, 80, 30],
            [58, 90, 30],
        ] as const) {
            const field = fieldForDrill(
                floorGrid(depthFeet, widthFeet, stepInches),
            );
            expect(field).toHaveProperty("custom");
            if (!field || !("custom" in field)) continue;
            expect(indoorFloorOf(field.custom)).toEqual({
                size: { depthFeet, widthFeet },
                stepInches,
            });
            expect(sizeOf(field.custom)).toEqual({
                width: (widthFeet * 12) / stepInches,
                depth: (depthFeet * 12) / stepInches,
            });
        }
    });

    it("a field too big for a floor is a plain imported field in the drill's own steps", () => {
        // 150 × 240 ft
        const field = fieldForDrill(floorGrid(150, 240, 30));
        expect(field).toHaveProperty("custom");
        if (!field || !("custom" in field)) return;
        expect(field.custom.name).toBe("Imported field");
        expect(field.custom.stepSizeInches).toBe(30);
        expect(sizeOf(field.custom)).toEqual({ width: 96, depth: 60 });
    });
});

describe("activityWithDrill", () => {
    const onFloor = {
        template: FieldPropertiesTemplates.INDOOR_60x90_6to5,
        isCustom: false,
    };
    const onField = {
        template:
            FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES,
        isCustom: false,
    };
    /** A show of performers whose section texts are `sections` */
    const castOf = (...sections: string[]) =>
        showWith({
            performers: sections.map((section, i) => ({
                id: `${i + 1}`,
                label: `${i + 1}`,
                drill_prefix: "",
                drill_order: i + 1,
                section,
            })),
        });

    it("a guard alone on a floor is a winter guard", () => {
        expect(
            activityWithDrill(
                undefined,
                onFloor,
                castOf("Color Guard", "Color Guard", "Rifle"),
            ),
        ).toBe("Winter Guard");
    });

    it("drums make it indoor percussion, and any wind player indoor winds", () => {
        expect(
            activityWithDrill(
                "Marching Band",
                onFloor,
                castOf("Snare", "Color Guard", "Marimba"),
            ),
        ).toBe("Indoor Percussion");
        expect(
            activityWithDrill(
                "Marching Band",
                onFloor,
                castOf("Snare", "Trumpet", "Color Guard"),
            ),
        ).toBe("Indoor Winds");
    });

    it("an indoor activity already picked stays", () => {
        expect(
            activityWithDrill(
                "Indoor Percussion",
                onFloor,
                castOf("Color Guard"),
            ),
        ).toBe("Indoor Percussion");
    });

    it("off a floor, an indoor activity goes back to the default and any other stays", () => {
        expect(activityWithDrill("Winter Guard", onField, castOf())).toBe(
            "Marching Band",
        );
        expect(activityWithDrill("Drum Corps", onField, castOf())).toBe(
            "Drum Corps",
        );
        expect(activityWithDrill(undefined, null, castOf())).toBe(
            "Marching Band",
        );
    });
});

const showWith = (extra: Partial<DrillShow>): DrillShow => ({
    performers: [],
    props: [],
    supplemental: [],
    sets: [],
    field: { minX: -50, maxX: 50, minY: -26.25, maxY: 26.25 },
    grid: yardGrid(52.5, [17.5, 35]),
    totalCounts: 0,
    ...extra,
});

describe("drillFloorImage", () => {
    const floor = {
        template: FieldPropertiesTemplates.INDOOR_60x90_6to5,
        isCustom: false,
    };
    const art = new Uint8Array([7, 8, 9]);

    it("gives an indoor floor the drill's picture whole, for the floor picker to show", () => {
        expect(
            drillFloorImage(
                showWith({ surface: { name: "floor.png", data: art } }),
                floor,
            ),
        ).toBe(art);
    });

    it("never crops, even a picture of the football ground's shape", () => {
        const ground = new Uint8Array(24);
        ground.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
        ground.set([0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52], 8);
        new DataView(ground.buffer).setUint32(16, 4400);
        new DataView(ground.buffer).setUint32(20, 2314);
        expect(
            drillFloorImage(
                showWith({ surface: { name: "floor.png", data: ground } }),
                floor,
            ),
        ).toBe(ground);
    });

    it("gives nothing for a picture of too many pixels to draw", () => {
        const data = pngHeaderOnly(20000, 20000);
        expect(
            drillFloorImage(
                showWith({ surface: { name: "floor.png", data } }),
                floor,
            ),
        ).toBeNull();
    });

    it("gives nothing for an outdoor field or a drill without a picture", () => {
        expect(
            drillFloorImage(
                showWith({ surface: { name: "field.png", data: art } }),
                {
                    template:
                        FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES,
                    isCustom: false,
                },
            ),
        ).toBeNull();
        expect(drillFloorImage(showWith({}), floor)).toBeNull();
        expect(
            drillFloorImage(
                showWith({ surface: { name: "floor.png", data: art } }),
                null,
            ),
        ).toBeNull();
    });
});

describeDbTests("applyDrillFieldImage", (it) => {
    beforeEach(() => vi.mocked(setFieldImage).mockClear());

    it("stores the surface picture and turns the field image on, in one step", async ({
        db,
    }) => {
        expect(db).toBeDefined(); // the fixture sets up the database
        const data = new Uint8Array([137, 80, 78, 71]);

        await applyDrillFieldImage(
            showWith({ surface: { name: "surface.png", data } }),
        );

        expect(setFieldImage).toHaveBeenCalledTimes(1);
        expect(setFieldImage).toHaveBeenCalledWith({
            db: expect.anything(),
            image: data,
            edits: [
                {
                    edit: "setFieldSettings",
                    args: {
                        patch: expect.objectContaining({
                            showFieldImage: true,
                        }),
                    },
                },
            ],
        });
    });

    it("does nothing without a surface picture", async ({ db }) => {
        expect(db).toBeDefined(); // the fixture sets up the database
        await applyDrillFieldImage(showWith({}));
        expect(setFieldImage).not.toHaveBeenCalled();
    });

    /** A PNG's signature and size chunk: enough header to read, no pixels */
    const pngHeader = (width: number, height: number) => {
        const bytes = new Uint8Array(24);
        bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
        bytes.set([0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52], 8);
        const view = new DataView(bytes.buffer);
        view.setUint32(16, width);
        view.setUint32(20, height);
        return bytes;
    };
    const storedImage = () => vi.mocked(setFieldImage).mock.calls[0]![0].image;
    const NOT_FITTED = {
        kind: "fieldPictureNotFitted",
        page: "",
        label: "field picture",
        amount: 0,
    };

    it("crops a .3dz picture to the field it covers and stores the crop", async ({
        db,
    }) => {
        expect(db).toBeDefined(); // the fixture sets up the database
        const data = pngHeader(4400, 2314);
        const cropped = new Uint8Array([1, 2, 3]);
        const cropImage = vi.fn().mockResolvedValue(cropped);

        const notices = await applyDrillFieldImage(
            showWith({ surface: { name: "surface.png", data } }),
            { cropToField: true, cropImage },
        );

        const field = await getFieldProperties();
        const yards = (px: number) => px / FieldProperties.PIXELS_PER_INCH / 36;
        expect(cropImage).toHaveBeenCalledWith(
            data,
            "image/png",
            fieldPictureCrop(
                { width: 4400, height: 2314 },
                {
                    widthYards: yards(field.width),
                    depthYards: yards(field.height),
                },
            ),
        );
        expect(storedImage()).toBe(cropped);
        expect(notices).toEqual([]);
    });

    it("keeps a .3dz picture that isn't the usual shape whole, and says it may not line up", async ({
        db,
    }) => {
        expect(db).toBeDefined(); // the fixture sets up the database
        const data = pngHeader(4000, 3000);
        const cropImage = vi.fn();

        const notices = await applyDrillFieldImage(
            showWith({ surface: { name: "surface.png", data } }),
            { cropToField: true, cropImage },
        );

        expect(cropImage).not.toHaveBeenCalled();
        expect(storedImage()).toBe(data);
        expect(notices).toEqual([NOT_FITTED]);
    });

    for (const cropToField of [true, false])
        it(`leaves out a picture of too many pixels to draw, and says so (crop: ${cropToField})`, async ({
            db,
        }) => {
            expect(db).toBeDefined(); // the fixture sets up the database
            const cropImage = vi.fn();

            const notices = await applyDrillFieldImage(
                showWith({
                    surface: {
                        name: "surface.png",
                        data: pngHeaderOnly(20000, 20000),
                    },
                }),
                { cropToField, cropImage },
            );

            expect(cropImage).not.toHaveBeenCalled();
            expect(setFieldImage).not.toHaveBeenCalled();
            expect(notices).toEqual([
                {
                    kind: "fieldPictureTooLarge",
                    page: "",
                    label: "field picture",
                    amount: 0,
                },
            ]);
        });

    it("keeps the picture whole when cropping fails, and says it may not line up", async ({
        db,
    }) => {
        expect(db).toBeDefined(); // the fixture sets up the database
        const data = pngHeader(4400, 2314);
        const log = vi.spyOn(console, "error").mockImplementation(() => {});

        const notices = await applyDrillFieldImage(
            showWith({ surface: { name: "surface.png", data } }),
            {
                cropToField: true,
                cropImage: vi.fn().mockRejectedValue(new Error("no canvas")),
            },
        );

        expect(storedImage()).toBe(data);
        expect(notices).toEqual([NOT_FITTED]);
        log.mockRestore();
    });

    it("leaves the picture whole and says nothing unless asked to crop", async ({
        db,
    }) => {
        expect(db).toBeDefined(); // the fixture sets up the database
        const data = pngHeader(4400, 2314);
        const cropImage = vi.fn();

        const notices = await applyDrillFieldImage(
            showWith({ surface: { name: "surface.png", data } }),
            { cropImage },
        );

        expect(cropImage).not.toHaveBeenCalled();
        expect(storedImage()).toBe(data);
        expect(notices).toEqual([]);
    });
});

describe("applyDrillAudio", () => {
    beforeEach(() => {
        window.electron ??= {} as typeof window.electron;
        window.electron.insertAudioBytes = vi
            .fn()
            .mockResolvedValue({ success: true, result: [] });
    });

    it("sends the music's bytes once, under its base name only", async () => {
        const data = new Uint8Array([1, 2, 3]);

        await applyDrillAudio(
            showWith({ audio: { name: "media\\audio/music.mp3", data } }),
        );

        expect(window.electron.insertAudioBytes).toHaveBeenCalledTimes(1);
        expect(window.electron.insertAudioBytes).toHaveBeenCalledWith({
            name: "music.mp3",
            data,
        });
    });

    it("does nothing without music", async () => {
        expect(await applyDrillAudio(showWith({}))).toEqual([]);
        expect(window.electron.insertAudioBytes).not.toHaveBeenCalled();
    });

    it("has nothing to report when the music is stored", async () => {
        const notices = await applyDrillAudio(
            showWith({
                audio: { name: "music.mp3", data: new Uint8Array([1]) },
            }),
        );
        expect(notices).toEqual([]);
    });

    const musicNotStored = {
        kind: "musicNotStored",
        page: "",
        label: "music",
        amount: 0,
    };

    it("reports music too large for the reader to unzip", async () => {
        const notices = await applyDrillAudio(
            showWith({
                audio: {
                    name: "music.wav",
                    data: new Uint8Array(0),
                    tooLarge: true,
                },
            }),
        );

        expect(notices).toEqual([musicNotStored]);
        expect(window.electron.insertAudioBytes).not.toHaveBeenCalled();
    });

    it("reports music the show refused to store (too large, unreadable, no show open)", async () => {
        window.electron.insertAudioBytes = vi.fn().mockResolvedValue({
            success: false,
            error: { message: "The music is larger than 200 MB" },
        });
        const log = vi.spyOn(console, "error").mockImplementation(() => {});

        const notices = await applyDrillAudio(
            showWith({
                audio: { name: "music.mp3", data: new Uint8Array([1]) },
            }),
        );

        expect(notices).toEqual([musicNotStored]);
        log.mockRestore();
    });

    it("reports music whose store failed outright, without throwing", async () => {
        window.electron.insertAudioBytes = vi
            .fn()
            .mockRejectedValue(new Error("no handler"));
        const log = vi.spyOn(console, "error").mockImplementation(() => {});

        const notices = await applyDrillAudio(
            showWith({
                audio: { name: "music.mp3", data: new Uint8Array([1]) },
            }),
        );

        expect(notices).toEqual([musicNotStored]);
        log.mockRestore();
    });
});
