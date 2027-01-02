import { describe, it, expect } from "vitest";
import { FieldProperties, type Checkpoint } from "../FieldProperties";

const xCheckpoints: Checkpoint[] = [
    {
        id: 1,
        name: "50",
        axis: "x",
        terseName: "50",
        stepsFromCenterFront: 0,
        useAsReference: true,
        visible: true,
    },
    {
        id: 2,
        name: "45",
        axis: "x",
        terseName: "45",
        stepsFromCenterFront: 8,
        useAsReference: true,
        visible: true,
    },
    {
        id: 3,
        name: "45",
        axis: "x",
        terseName: "45",
        stepsFromCenterFront: -8,
        useAsReference: true,
        visible: true,
    },
    {
        id: 4,
        name: "Endzone",
        axis: "x",
        terseName: "EZ",
        stepsFromCenterFront: 80,
        useAsReference: true,
        visible: true,
    },
    {
        id: 5,
        name: "Endzone",
        axis: "x",
        terseName: "EZ",
        stepsFromCenterFront: -80,
        useAsReference: true,
        visible: true,
    },
];

const yCheckpoints: Checkpoint[] = [
    {
        id: 1,
        name: "Front Sideline",
        axis: "y",
        terseName: "FSL",
        stepsFromCenterFront: 0,
        useAsReference: true,
        visible: true,
    },
    {
        id: 2,
        name: "Front Hash",
        axis: "y",
        terseName: "FH",
        stepsFromCenterFront: 32,
        useAsReference: true,
        visible: true,
    },
    {
        id: 3,
        name: "Back Hash",
        axis: "y",
        terseName: "BH",
        stepsFromCenterFront: 53.33,
        useAsReference: true,
        visible: true,
    },
    {
        id: 4,
        name: "Back Sideline",
        axis: "y",
        terseName: "BSL",
        stepsFromCenterFront: 85.33,
        useAsReference: true,
        visible: true,
    },
];

describe("FieldProperties", () => {
    it("should initialize with default values", () => {
        const field = new FieldProperties({
            name: "Test Field",
            xCheckpoints,
            yCheckpoints,
        });

        expect(field.name).toBe("Test Field");
        expect(field.xCheckpoints).toEqual(xCheckpoints);
        expect(field.yCheckpoints).toEqual(yCheckpoints);
        expect(field.stepSizeInches).toBe(22.5);
        expect(field.measurementSystem).toBe("imperial");
        expect(field.isCustom).toBe(true);
    });

    it("should throw an error for duplicate x-checkpoint IDs", () => {
        const invalidXCheckpoints: Checkpoint[] = [
            ...xCheckpoints,
            {
                id: 1,
                name: "Duplicate",
                axis: "x",
                terseName: "Dup",
                stepsFromCenterFront: 10,
                useAsReference: false,
                visible: true,
            },
        ];
        expect(
            () =>
                new FieldProperties({
                    name: "Test Field",
                    xCheckpoints: invalidXCheckpoints,
                    yCheckpoints,
                }),
        ).toThrow("Duplicate x checkpoint ID found: 1");
    });

    it("should throw an error for duplicate y-checkpoint IDs", () => {
        const invalidYCheckpoints: Checkpoint[] = [
            ...yCheckpoints,
            {
                id: 1,
                name: "Duplicate",
                axis: "y",
                terseName: "Dup",
                stepsFromCenterFront: 10,
                useAsReference: false,
                visible: true,
            },
        ];
        expect(
            () =>
                new FieldProperties({
                    name: "Test Field",
                    xCheckpoints,
                    yCheckpoints: invalidYCheckpoints,
                }),
        ).toThrow("Duplicate y checkpoint id found: 1");
    });

    it("should calculate width, height, and centerFrontPoint correctly", () => {
        const field = new FieldProperties({
            name: "Test Field",
            xCheckpoints,
            yCheckpoints,
        });

        const minX = -80;
        const maxX = 80;
        const minY = 0;
        const maxY = 85.33;
        const pixelsPerStep = 22.5 * 0.5;

        const expectedWidth = (maxX - minX) * pixelsPerStep;
        const expectedHeight = (maxY - minY) * pixelsPerStep;

        expect(field.width).toBeCloseTo(expectedWidth);
        expect(field.height).toBeCloseTo(expectedHeight);
        expect(field.centerFrontPoint.xPixels).toBeCloseTo(expectedWidth / 2);
        expect(field.centerFrontPoint.yPixels).toBeCloseTo(expectedHeight);
    });

    describe("fields that aren't football fields", () => {
        /** Lines at these steps from the center front, with ids of their own */
        const lines = (axis: "x" | "y", steps: number[]): Checkpoint[] =>
            steps.map((stepsFromCenterFront, id) => ({
                id,
                name: `${axis} ${stepsFromCenterFront}`,
                axis,
                terseName: `${stepsFromCenterFront}`,
                stepsFromCenterFront,
                useAsReference: true,
                visible: true,
            }));
        const field = (
            x: number[],
            y: number[],
            more: Partial<
                ConstructorParameters<typeof FieldProperties>[0]
            > = {},
        ) =>
            new FieldProperties({
                name: "Test Field",
                xCheckpoints: lines("x", x),
                yCheckpoints: lines("y", y),
                ...more,
            });

        it.each([
            ["a gym floor", [-26, -13, 0, 13, 26], [0, 16, 32], 30],
            ["a narrow, deep stage", [-8, 0, 8], [0, 50, 100], 22.5],
            ["lines out of order", [10, -20, 0, 20, -10], [40, 0, 20], 24],
            ["only the outer lines", [-12, 12], [0, 24], 36],
        ])(
            "sizes %s by its outermost lines and step",
            (_name, x, y, stepSizeInches) => {
                const made = field(x, y, { stepSizeInches });
                const step = stepSizeInches * FieldProperties.PIXELS_PER_INCH;
                const width = 2 * Math.max(...x) * step;
                const height = Math.max(...y) * step;
                expect(made.width).toBeCloseTo(width);
                expect(made.height).toBeCloseTo(height);
                expect(made.centerFrontPoint.xPixels).toBeCloseTo(width / 2);
                expect(made.centerFrontPoint.yPixels).toBeCloseTo(height);
            },
        );

        it("counts the lines in front of the front sideline in the height", () => {
            const step = 22.5 * FieldProperties.PIXELS_PER_INCH;
            expect(field([-10, 10], [-4, 0, 20]).height).toBeCloseTo(24 * step);
        });

        // The Field panel warns about such a field, and it is drawn off-center
        it("puts the center halfway across when the sides don't match", () => {
            const made = field([-10, 0, 30], [0, 20]);
            const step = 22.5 * FieldProperties.PIXELS_PER_INCH;
            expect(made.width).toBeCloseTo(40 * step);
            expect(made.centerFrontPoint.xPixels).toBeCloseTo(20 * step);
        });

        it("needs no yard numbers", () => {
            const plain = field([-10, 10], [0, 20]);
            expect(plain.yardNumberCoordinates).toEqual({});
            const read = new FieldProperties(JSON.parse(JSON.stringify(plain)));
            expect(read.yardNumberCoordinates).toEqual({});
            expect(read.width).toBe(plain.width);
            expect(read.centerFrontPoint).toEqual(plain.centerFrontPoint);
        });
    });

    it("should calculate pixelsPerStep correctly", () => {
        const field = new FieldProperties({
            name: "Test Field",
            xCheckpoints,
            yCheckpoints,
            stepSizeInches: 20,
        });
        expect(field.pixelsPerStep).toBe(20 * FieldProperties.PIXELS_PER_INCH);
    });

    it("should calculate stepSizeInUnits correctly", () => {
        const imperialField = new FieldProperties({
            name: "Imperial Field",
            xCheckpoints,
            yCheckpoints,
            measurementSystem: "imperial",
            stepSizeInches: 22.5,
        });
        expect(imperialField.stepSizeInUnits).toBe(22.5);

        const metricField = new FieldProperties({
            name: "Metric Field",
            xCheckpoints,
            yCheckpoints,
            measurementSystem: "metric",
            stepSizeInches: 22.5,
        });
        expect(metricField.stepSizeInUnits).toBeCloseTo(22.5 * 2.54);
    });

    it("should convert centimeters to inches", () => {
        expect(FieldProperties.centimetersToInches(2.54)).toBe(1);
        expect(FieldProperties.centimetersToInches(10)).toBeCloseTo(3.937);
    });

    it("should calculate totalWidthInches and totalHeightInches correctly", () => {
        const field = new FieldProperties({
            name: "Test Field",
            xCheckpoints,
            yCheckpoints,
        });
        expect(field.totalWidthInches).toBe(
            field.width / FieldProperties.PIXELS_PER_INCH,
        );
        expect(field.totalHeightInches).toBe(
            field.height / FieldProperties.PIXELS_PER_INCH,
        );
    });

    it("should return prettyWidth and prettyHeight in imperial", () => {
        const field = new FieldProperties({
            name: "Imperial Field",
            xCheckpoints,
            yCheckpoints,
            measurementSystem: "imperial",
        });
        const widthInFeet = (field.totalWidthInches / 12).toFixed(2);
        const heightInFeet = (field.totalHeightInches / 12).toFixed(2);
        expect(field.prettyWidth).toBe(`${widthInFeet} ft`);
        expect(field.prettyHeight).toBe(`${heightInFeet} ft`);
    });

    it("should return prettyWidth and prettyHeight in metric", () => {
        const field = new FieldProperties({
            name: "Metric Field",
            xCheckpoints,
            yCheckpoints,
            measurementSystem: "metric",
        });
        const widthInMeters = (field.totalWidthInches * 0.0254).toFixed(2);
        const heightInMeters = (field.totalHeightInches * 0.0254).toFixed(2);
        expect(field.prettyWidth).toBe(`${widthInMeters} m`);
        expect(field.prettyHeight).toBe(`${heightInMeters} m`);
    });

    describe("stepSizeWarningThreshold", () => {
        const baseArgs = { name: "test", xCheckpoints, yCheckpoints };

        it("defaults to 45 inches when not provided", () => {
            const fp = new FieldProperties(baseArgs);
            expect(fp.stepSizeWarningThresholdInches).toBe(45);
            expect(
                FieldProperties.DEFAULT_STEP_SIZE_WARNING_THRESHOLD_INCHES,
            ).toBe(45);
        });

        it("preserves an explicit value", () => {
            const fp = new FieldProperties({
                ...baseArgs,
                stepSizeWarningThresholdInches: 30,
            });
            expect(fp.stepSizeWarningThresholdInches).toBe(30);
        });

        it("round-trips through JSON serialization", () => {
            const fp = new FieldProperties({
                ...baseArgs,
                stepSizeWarningThresholdInches: 30,
            });
            const restored = new FieldProperties(
                JSON.parse(JSON.stringify(fp)),
            );
            expect(restored.stepSizeWarningThresholdInches).toBe(30);
        });

        it("falls back to the default for legacy JSON without the field", () => {
            const fp = new FieldProperties(baseArgs);
            const legacy = JSON.parse(JSON.stringify(fp));
            delete legacy.stepSizeWarningThresholdInches;
            expect(
                new FieldProperties(legacy).stepSizeWarningThresholdInches,
            ).toBe(45);
        });

        it("converts to centimeters for metric fields", () => {
            const fp = new FieldProperties({
                ...baseArgs,
                measurementSystem: "metric",
                stepSizeWarningThresholdInches: 45,
            });
            expect(fp.stepSizeWarningThresholdInUnits).toBeCloseTo(114.3);
        });
    });
    describe("field-type-agnostic geometry", () => {
        it("calculates width, height, and centerFrontPoint for a field whose X checkpoints aren't mirrored around center", () => {
            // A gym floor laid out off-center: further to one side than the other,
            // unlike the football fixture above where xCheckpoints mirror -80..80.
            const gymXCheckpoints: Checkpoint[] = [
                {
                    id: 1,
                    name: "center",
                    axis: "x",
                    terseName: "C",
                    stepsFromCenterFront: 0,
                    useAsReference: true,
                    visible: true,
                },
                {
                    id: 2,
                    name: "near wall",
                    axis: "x",
                    terseName: "NW",
                    stepsFromCenterFront: -20,
                    useAsReference: true,
                    visible: true,
                },
                {
                    id: 3,
                    name: "far wall",
                    axis: "x",
                    terseName: "FW",
                    stepsFromCenterFront: 50,
                    useAsReference: true,
                    visible: true,
                },
            ];
            const gymYCheckpoints: Checkpoint[] = [
                {
                    id: 1,
                    name: "baseline",
                    axis: "y",
                    terseName: "BL",
                    stepsFromCenterFront: 0,
                    useAsReference: true,
                    visible: true,
                },
                {
                    id: 2,
                    name: "far baseline",
                    axis: "y",
                    terseName: "FB",
                    stepsFromCenterFront: 40,
                    useAsReference: true,
                    visible: true,
                },
            ];

            const field = new FieldProperties({
                name: "Gym Floor",
                xCheckpoints: gymXCheckpoints,
                yCheckpoints: gymYCheckpoints,
            });

            const pixelsPerStep = 22.5 * 0.5;
            const expectedWidth = (50 - -20) * pixelsPerStep;
            const expectedHeight = (40 - 0) * pixelsPerStep;

            expect(field.width).toBeCloseTo(expectedWidth);
            expect(field.height).toBeCloseTo(expectedHeight);
            expect(field.centerFrontPoint.xPixels).toBeCloseTo(
                expectedWidth / 2,
            );
            expect(field.centerFrontPoint.yPixels).toBeCloseTo(expectedHeight);
        });

        it("calculates width and height for a field with only one checkpoint per axis", () => {
            // The minimal non-football case: a single reference point away from
            // center on each axis, rather than football's five-plus per axis.
            const soloXCheckpoints: Checkpoint[] = [
                {
                    id: 1,
                    name: "edge",
                    axis: "x",
                    terseName: "E",
                    stepsFromCenterFront: 30,
                    useAsReference: true,
                    visible: true,
                },
            ];
            const soloYCheckpoints: Checkpoint[] = [
                {
                    id: 1,
                    name: "edge",
                    axis: "y",
                    terseName: "E",
                    stepsFromCenterFront: 15,
                    useAsReference: true,
                    visible: true,
                },
            ];

            const field = new FieldProperties({
                name: "Minimal Field",
                xCheckpoints: soloXCheckpoints,
                yCheckpoints: soloYCheckpoints,
            });

            const pixelsPerStep = 22.5 * 0.5;
            expect(field.width).toBeCloseTo(30 * pixelsPerStep);
            expect(field.height).toBeCloseTo(15 * pixelsPerStep);
            expect(field.centerFrontPoint.xPixels).toBeCloseTo(
                (30 * pixelsPerStep) / 2,
            );
            expect(field.centerFrontPoint.yPixels).toBeCloseTo(
                15 * pixelsPerStep,
            );
        });
    });

    describe("yardNumberCoordinates", () => {
        it("defaults to an empty object when creating a field with no yardNumberCoordinates", () => {
            const field = new FieldProperties({
                name: "Test Field",
                xCheckpoints,
                yCheckpoints,
            });

            expect(field.yardNumberCoordinates).toEqual({});
            expect(
                field.yardNumberCoordinates.homeStepsFromFrontToOutside,
            ).toBeUndefined();
            expect(
                field.yardNumberCoordinates.homeStepsFromFrontToInside,
            ).toBeUndefined();
            expect(
                field.yardNumberCoordinates.awayStepsFromFrontToInside,
            ).toBeUndefined();
            expect(
                field.yardNumberCoordinates.awayStepsFromFrontToOutside,
            ).toBeUndefined();
        });

        it("preserves a partially-specified yardNumberCoordinates object", () => {
            const field = new FieldProperties({
                name: "Test Field",
                xCheckpoints,
                yCheckpoints,
                yardNumberCoordinates: {
                    homeStepsFromFrontToOutside: 8,
                    homeStepsFromFrontToInside: 6,
                },
            });

            expect(
                field.yardNumberCoordinates.homeStepsFromFrontToOutside,
            ).toBe(8);
            expect(field.yardNumberCoordinates.homeStepsFromFrontToInside).toBe(
                6,
            );
            expect(
                field.yardNumberCoordinates.awayStepsFromFrontToInside,
            ).toBeUndefined();
        });
    });

    describe("templateId", () => {
        const baseArgs = { name: "test", xCheckpoints, yCheckpoints };

        it("round-trips through JSON serialization", () => {
            const fp = new FieldProperties({
                ...baseArgs,
                templateId: "COLLEGE_FOOTBALL_FIELD_NO_END_ZONES",
            });
            const restored = new FieldProperties(
                JSON.parse(JSON.stringify(fp)),
            );
            expect(restored.templateId).toBe(
                "COLLEGE_FOOTBALL_FIELD_NO_END_ZONES",
            );
        });

        it("stays out of the stored JSON when there is none (old files)", () => {
            const fp = new FieldProperties(baseArgs);
            expect(fp.templateId).toBeUndefined();
            expect(JSON.parse(JSON.stringify(fp))).not.toHaveProperty(
                "templateId",
            );
        });
    });
});
