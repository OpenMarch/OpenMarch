import { afterEach, describe, expect, it } from "vitest";
import { FieldProperties, type Checkpoint } from "@openmarch/core";
import { ruledMove } from "@/field/editor/moveRules";
import { planField2d } from "@/field/fieldPlan";
import { snapToRounding } from "@/field/fieldPropTool";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import { ReadableCoords } from "@/global/classes/ReadableCoords";
import { defaultSettings, useUiSettingsStore } from "@/stores/UiSettingsStore";
import type { ShapeField } from "@/shapes/field/shapeField";
import { NO_ROLES, toolEnvFor } from "@/shapes/tool/toolEnv";
import { nudgedPositions } from "@/shortcuts/nudge";
import {
    getRoundCoordinates,
    getRoundCoordinates2,
} from "../CoordinateActions";

/**
 * Rounding on fields whose front line is a fraction of a step from the front edge (#318). The field
 * draws its step grid from that line, so rounding has to land on the same grid.
 */

const line = (
    axis: "x" | "y",
    id: number,
    steps: number,
    visible = true,
): Checkpoint => ({
    id,
    name: `${axis} ${steps}`,
    terseName: `${axis}${steps}`,
    axis,
    stepsFromCenterFront: steps,
    useAsReference: true,
    visible,
});

/** A custom floor: the front edge isn't drawn, and the first line is 1.3 steps behind it */
const CUSTOM = new FieldProperties({
    name: "Custom",
    xCheckpoints: [-8, 0, 8].map((s, i) => line("x", i, s)),
    yCheckpoints: [
        line("y", 10, 0, false),
        line("y", 11, -1.3),
        line("y", 12, -9.3),
        line("y", 13, -16, false),
    ],
    stepSizeInches: 24,
});

const FIELDS: [string, FieldProperties][] = [
    ...Object.entries(FieldPropertiesTemplates),
    ["CUSTOM", CUSTOM],
];
const {
    INDOOR_45x90_8to5: FLOOR_45x90,
    INDOOR_50x80_8to5: FLOOR_50x80,
    HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES: FOOTBALL,
} = FieldPropertiesTemplates;

const yOf = (fp: FieldProperties, steps: number) =>
    fp.centerFrontPoint.yPixels + steps * fp.pixelsPerStep;
const stepsOf = (fp: FieldProperties, y: number) =>
    (y - fp.centerFrontPoint.yPixels) / fp.pixelsPerStep;

/** The step grid's front-to-back lines as the field draws them */
const drawnY = (fp: FieldProperties) =>
    planField2d(fp, { gridLines: true, halfLines: false })
        .lines.filter((l) => l.role === "grid" && l.y1 === l.y2)
        .map((l) => l.y1);
const offDrawnLine = (fp: FieldProperties, y: number) =>
    Math.min(...drawnY(fp).map((drawn) => Math.abs(drawn - y)));

const ONE_STEP = { nearestXSteps: 1, nearestYSteps: 1 };
const marcher = (fp: FieldProperties, y: number) => ({
    marcher_id: 1,
    page_id: 1,
    x: fp.centerFrontPoint.xPixels,
    y,
    notes: null,
});

/** Where each way of rounding puts a marcher at `y`, with Coordinate Rounding at 1 step */
const WAYS: Record<string, (fp: FieldProperties, y: number) => number> = {
    getRoundCoordinates2: (fp, y) =>
        getRoundCoordinates2({
            coordinate: { xPixels: fp.centerFrontPoint.xPixels, yPixels: y },
            uiSettings: { coordinateRounding: ONE_STEP },
            fieldProperties: fp,
        }).yPixels,
    "Snap to grid": (fp, y) =>
        getRoundCoordinates({
            marcherPages: [marcher(fp, y)],
            denominatorX: 1,
            denominatorY: 1,
            fieldProperties: fp,
            xAxis: true,
            yAxis: true,
        })[0]!.y,
    "a drag": (fp, y) =>
        ruledMove(() => ({
            rounding: ONE_STEP,
            lockX: false,
            lockY: false,
            grid: fp,
        }))(
            { x: 0, y: y - fp.centerFrontPoint.yPixels },
            { fine: false, constrain: false, fromCenter: false },
            [{ id: 1, ...pointAt(fp, 0) }],
        )[0]!.y,
    "an arrow key": (fp, y) =>
        nudgedPositions({
            nudge: { direction: "up", step: "grid", snap: true },
            positions: [{ id: 1, x: fp.centerFrontPoint.xPixels, y }],
            rounding: ONE_STEP,
            field: fp,
            snapOn: true,
        })[0]!.y,
    "the prop tool": (fp, y) => {
        useUiSettingsStore.setState({
            uiSettings: { ...defaultSettings, coordinateRounding: ONE_STEP },
        });
        return snapToRounding({ x: fp.centerFrontPoint.xPixels, y }, fp).y;
    },
};
const pointAt = (fp: FieldProperties, steps: number) => ({
    x: fp.centerFrontPoint.xPixels,
    y: yOf(fp, steps),
});

afterEach(() => {
    useUiSettingsStore.setState({ uiSettings: { ...defaultSettings } });
});

describe("rounding to steps lands on the grid the field draws", () => {
    it.each(FIELDS)("%s", (_, fp) => {
        for (const [way, round] of Object.entries(WAYS))
            for (const steps of [-3.1, -6.45, -9.8]) {
                const y = round(fp, yOf(fp, steps));
                expect(offDrawnLine(fp, y), `${way} at ${steps}`).toBeLessThan(
                    2e-3,
                );
            }
    });

    it("puts a shape's half-step snap on the drawn grid or halfway between", () => {
        for (const fp of [FLOOR_45x90, FLOOR_50x80, CUSTOM, FOOTBALL]) {
            const field = { fieldProperties: fp, zoom: () => 1 } as ShapeField;
            const { y } = toolEnvFor(field, NO_ROLES).gridSnap(
                pointAt(fp, -5.4),
            );
            const halves = (stepsOf(fp, y) - stepsOf(fp, drawnY(fp)[0]!)) * 2;
            expect(halves).toBeCloseTo(Math.round(halves), 2);
        }
    });

    it("counts bigger steps from the front line too, so they reach the lines behind it", () => {
        const { yPixels } = getRoundCoordinates2({
            coordinate: { xPixels: 0, yPixels: yOf(FLOOR_45x90, -4.9) },
            uiSettings: { coordinateRounding: { nearestYSteps: 2 } },
            fieldProperties: FLOOR_45x90,
        });
        expect(stepsOf(FLOOR_45x90, yPixels)).toBeCloseTo(-5.25, 3);
    });

    it("shifts by the offset from the drawn grid", () => {
        const { yPixels } = getRoundCoordinates2({
            coordinate: { xPixels: 0, yPixels: yOf(FLOOR_50x80, -4.9) },
            uiSettings: {
                coordinateRounding: { nearestYSteps: 1, referencePointY: 0.5 },
            },
            fieldProperties: FLOOR_50x80,
        });
        expect(stepsOf(FLOOR_50x80, yPixels)).toBeCloseTo(-5, 3);
    });

    it("counts from the front, and still draws the grid, with every line hidden or only the back one shown", () => {
        const hideLines = (fp: FieldProperties, keepBack: boolean) => {
            const back = Math.min(
                ...fp.yCheckpoints.map((c) => c.stepsFromCenterFront),
            );
            return new FieldProperties({
                ...fp,
                yCheckpoints: fp.yCheckpoints.map((c) => ({
                    ...c,
                    visible: keepBack && c.stepsFromCenterFront === back,
                })),
            });
        };
        for (const template of [FOOTBALL, FLOOR_45x90])
            for (const keepBack of [false, true]) {
                const fp = hideLines(template, keepBack);
                expect(drawnY(fp).length).toBeGreaterThan(10);
                for (const [way, round] of Object.entries(WAYS))
                    expect(
                        stepsOf(fp, round(fp, yOf(fp, -4))),
                        way,
                    ).toBeCloseTo(way === "an arrow key" ? -5 : -4, 2);
            }
    });

    it("still counts from the front on a football field", () => {
        const { yPixels } = getRoundCoordinates2({
            coordinate: { xPixels: 0, yPixels: yOf(FOOTBALL, -5.2) },
            uiSettings: { coordinateRounding: { nearestYSteps: 2 } },
            fieldProperties: FOOTBALL,
        });
        expect(stepsOf(FOOTBALL, yPixels)).toBeCloseTo(-6, 3);
    });
});

describe("a marcher exactly between two grid lines", () => {
    // Whole steps from the front are all halfway between lines on the half-step floors
    it.each(FIELDS)("%s: Snap to grid picks the line a drag does", (_, fp) => {
        const front = drawnY(fp)[0]!;
        for (const between of [0.5, 1.5, 2.5, 3.5]) {
            const y = front - between * fp.pixelsPerStep;
            expect(WAYS["Snap to grid"]!(fp, y), `${between}`).toBeCloseTo(
                WAYS.getRoundCoordinates2!(fp, y),
                2,
            );
        }
        for (const between of [-2.5, -0.5, 0.5, 1.5]) {
            const x = fp.centerFrontPoint.xPixels + between * fp.pixelsPerStep;
            const [snapped] = getRoundCoordinates({
                marcherPages: [{ ...marcher(fp, 0), x }],
                denominatorX: 1,
                denominatorY: 1,
                fieldProperties: fp,
                xAxis: true,
                yAxis: false,
            });
            const dragged = getRoundCoordinates2({
                coordinate: { xPixels: x, yPixels: 0 },
                uiSettings: { coordinateRounding: ONE_STEP },
                fieldProperties: fp,
            });
            expect(snapped!.x, `${between}`).toBeCloseTo(dragged.xPixels, 2);
        }
    });
});

describe("a rounded marcher's coordinate", () => {
    it.each(FIELDS)("%s reads in whole steps from its line", (_, fp) => {
        ReadableCoords.setFieldProperties(fp);
        const front = Math.max(
            ...fp.yCheckpoints
                .filter((c) => c.visible)
                .map((c) => c.stepsFromCenterFront),
        );
        // From the first drawn line back 7 steps: nearer it or the next line than the edges
        for (let back = 0; back < 8; back++) {
            const { yPixels } = getRoundCoordinates2({
                coordinate: {
                    xPixels: fp.centerFrontPoint.xPixels,
                    yPixels: yOf(fp, front - back + 0.2),
                },
                uiSettings: { coordinateRounding: ONE_STEP },
                fieldProperties: fp,
            });
            for (const roundingDenominator of [1, 2, 4, 8, 10, 100]) {
                const { ySteps } = new ReadableCoords({
                    x: fp.centerFrontPoint.xPixels,
                    y: yPixels,
                    roundingDenominator,
                });
                expect(ySteps, `1/${roundingDenominator}, ${back}`).toBe(
                    Math.round(ySteps),
                );
            }
        }
    });

    it("says a marcher on a line is on it, however coarse the sheet's rounding", () => {
        for (const fp of [FLOOR_45x90, FLOOR_50x80, CUSTOM]) {
            ReadableCoords.setFieldProperties(fp);
            for (const c of fp.yCheckpoints.filter((c) => c.visible))
                for (const roundingDenominator of [1, 2, 4, 8, 10]) {
                    const coords = new ReadableCoords({
                        ...pointAt(fp, c.stepsFromCenterFront),
                        roundingDenominator,
                    });
                    expect([
                        coords.yDescription,
                        coords.yCheckpoint.name,
                    ]).toEqual(["On", c.name]);
                }
        }
    });

    it("doesn't misstate a marcher between the lines, side to side", () => {
        // 22 steps out on a floor whose side edges are 22.5 steps out: half a step inside, not on it
        ReadableCoords.setFieldProperties(FLOOR_45x90);
        const read = (steps: number) =>
            new ReadableCoords({
                x:
                    FLOOR_45x90.centerFrontPoint.xPixels +
                    steps * FLOOR_45x90.pixelsPerStep,
                y: yOf(FLOOR_45x90, -4.25),
                roundingDenominator: 1,
            });
        expect([read(22).xDescription, read(22).xSteps]).toEqual([
            "inside",
            0.5,
        ]);
        expect([read(-22).xDescription, read(-22).xSteps]).toEqual([
            "inside",
            0.5,
        ]);
        expect(read(22.5).xDescription).toBe("On");
        expect(read(-22.5).xDescription).toBe("On");
    });

    it("keeps the center dead center, however the lines fall", () => {
        const fp = new FieldProperties({
            name: "No center line",
            xCheckpoints: [-12.6, -4.6, 4.6, 12.6].map((s, i) =>
                line("x", i, s),
            ),
            yCheckpoints: [line("y", 10, 0), line("y", 11, -16)],
            stepSizeInches: 24,
        });
        ReadableCoords.setFieldProperties(fp);
        const { sideDescription, xSteps } = new ReadableCoords({
            ...pointAt(fp, -4),
            roundingDenominator: 1,
        });
        expect([sideDescription, xSteps]).toEqual(["", 4.6]);
    });

    it("reads from a line on the marcher's own side, however uneven the lines are", () => {
        const uneven = (xs: number[]) =>
            new FieldProperties({
                name: "Uneven",
                xCheckpoints: xs.map((s, i) => line("x", i, s)),
                yCheckpoints: [line("y", 10, 0), line("y", 11, -16)],
                stepSizeInches: 24,
            });
        /** Where the reading puts the marcher, in steps from the center */
        const stated = (fp: FieldProperties, steps: number, per: number) => {
            ReadableCoords.setFieldProperties(fp);
            const c = new ReadableCoords({
                x: fp.centerFrontPoint.xPixels + steps * fp.pixelsPerStep,
                y: yOf(fp, -4),
                roundingDenominator: per,
            });
            const at = c.xCheckpoint.stepsFromCenterFront;
            const out = c.xDescription === "outside" ? c.xSteps : -c.xSteps;
            return { at, steps: Math.sign(steps) * (Math.abs(at) + out) };
        };
        const fp = uneven([-20, -0.8, 1.3, 20]);
        for (const per of [1, 2, 4, 10, 100])
            for (const steps of [0.15, 0.2, 0.6, -0.2, -0.9, 1.9]) {
                const read = stated(fp, steps, per);
                if (Math.round(steps * per) !== 0)
                    expect(Math.sign(read.at)).toBe(Math.sign(steps));
                if (Math.sign(read.at) === Math.sign(steps))
                    expect(
                        Math.abs(read.steps - steps),
                        `${steps} at 1/${per}`,
                    ).toBeLessThanOrEqual(0.5 / per + 0.006);
            }
        // No line on that side: the whole way to the other side's
        const oneSided = uneven([-8, -2]);
        ReadableCoords.setFieldProperties(oneSided);
        const across = new ReadableCoords({
            x: oneSided.centerFrontPoint.xPixels + oneSided.pixelsPerStep,
            y: 0,
        });
        expect([across.xSteps, across.xDescription]).toEqual([3, "outside"]);
    });

    it.each(FIELDS)("%s is stated to within half the rounding", (_, fp) => {
        ReadableCoords.setFieldProperties(fp);
        for (const roundingDenominator of [1, 2, 4, 10])
            for (let steps = 0; steps > -30; steps -= 0.37) {
                const c = new ReadableCoords({
                    ...pointAt(fp, steps),
                    roundingDenominator,
                });
                const stated =
                    c.yCheckpoint.stepsFromCenterFront +
                    (c.yDescription === "behind" ? -c.ySteps : c.ySteps);
                expect(Math.abs(stated - steps)).toBeLessThanOrEqual(
                    0.5 / roundingDenominator + 0.006,
                );
            }
    });
});
