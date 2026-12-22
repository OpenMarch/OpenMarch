// @vitest-environment node
import { describe, expect, it } from "vitest";
import { FieldProperties } from "@openmarch/core";
import FootballTemplates from "@/global/classes/fieldTemplates/Football";
import { getRoundCoordinates2 } from "@/utilities/CoordinateActions";
import type { Roles } from "@/input/modifierRoles";
import { fieldRoundingLinesOf, nearestLine } from "../linePull";
import { ruledMove, type MoveRules } from "../moveRules";
import type { MarcherPosition } from "../moveGesture";

const HS = FootballTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES;
const PRO = FootballTemplates.PRO_FOOTBALL_FIELD_NO_END_ZONES;

/** A field position in steps from center front: x right of center, y toward the back (negative) */
const at = (fp: FieldProperties, xSteps: number, ySteps: number) => ({
    x: fp.centerFrontPoint.xPixels + xSteps * fp.pixelsPerStep,
    y: fp.centerFrontPoint.yPixels + ySteps * fp.pixelsPerStep,
});
const stepsX = (fp: FieldProperties, px: number) =>
    Math.round(((px - fp.centerFrontPoint.xPixels) / fp.pixelsPerStep) * 1000) /
    1000;
const stepsY = (fp: FieldProperties, py: number) =>
    Math.round(((py - fp.centerFrontPoint.yPixels) / fp.pixelsPerStep) * 1000) /
    1000;

const roundTo = (
    fp: FieldProperties,
    xSteps: number,
    ySteps: number,
    rounding: MoveRules["rounding"],
) => {
    const p = at(fp, xSteps, ySteps);
    const r = getRoundCoordinates2({
        coordinate: { xPixels: p.x, yPixels: p.y },
        uiSettings: { coordinateRounding: rounding },
        fieldProperties: fp,
    });
    return { x: stepsX(fp, r.xPixels), y: stepsY(fp, r.yPixels) };
};

describe("fieldRoundingLinesOf", () => {
    it("has the yard lines and the half lines between them, side to side", () => {
        const xs = fieldRoundingLinesOf(HS).x.map((x) => stepsX(HS, x));
        for (const steps of [-8, -4, 0, 4, 8, 12, 16])
            expect(xs).toContain(steps);
        expect(xs).not.toContain(2);
        expect(xs).not.toContain(6);
    });

    it("has the sidelines, hashes and half lines every 4 steps front to back", () => {
        const ys = fieldRoundingLinesOf(HS).y.map((y) => stepsY(HS, y));
        for (const steps of [0, -4, -8, -24, -28, -32, -56])
            expect(ys).toContain(steps);
        expect(ys).not.toContain(-2);
    });

    it("keeps a checkpoint off the half-line grid: the NFL hash at 38 steps", () => {
        const ys = fieldRoundingLinesOf(PRO).y.map((y) => stepsY(PRO, y));
        expect(ys).toContain(-38);
        expect(ys).toContain(-36);
        expect(ys).toContain(-40);
    });

    it("follows the field's own half-line spacing, not a fixed 4 steps", () => {
        // Yard lines every 6 steps (a 30-inch step), half lines every 3
        const six = new FieldProperties({
            name: "Six to five",
            xCheckpoints: [-2, -1, 0, 1, 2].map((n, i) => ({
                id: i,
                name: `line ${n}`,
                axis: "x" as const,
                terseName: `${n}`,
                stepsFromCenterFront: n * 6,
                useAsReference: true,
                visible: true,
            })),
            yCheckpoints: [
                {
                    id: 10,
                    name: "front",
                    axis: "y",
                    terseName: "F",
                    stepsFromCenterFront: 0,
                    useAsReference: true,
                    visible: true,
                },
                {
                    id: 11,
                    name: "back",
                    axis: "y",
                    terseName: "B",
                    stepsFromCenterFront: -12,
                    useAsReference: true,
                    visible: true,
                },
            ],
            stepSizeInches: 30,
            halfLineXInterval: 3,
            halfLineYInterval: 3,
        });
        const xs = fieldRoundingLinesOf(six).x.map((x) => stepsX(six, x));
        for (const steps of [-6, -3, 0, 3, 6, 9]) expect(xs).toContain(steps);
        expect(xs).not.toContain(4);
        expect(roundTo(six, 4.2, -1, { toLinesX: true })).toEqual({
            x: 3,
            y: -1,
        });
    });
});

describe("getRoundCoordinates2 with the Lines option", () => {
    it("puts an axis on the nearest line or half line", () => {
        expect(
            roundTo(HS, 5.7, -13.2, { toLinesX: true, toLinesY: true }),
        ).toEqual({
            x: 4,
            y: -12,
        });
        expect(
            roundTo(HS, 6.2, -26.5, { toLinesX: true, toLinesY: true }),
        ).toEqual({
            x: 8,
            y: -28,
        });
    });

    it("lands on a hash off the half-line grid", () => {
        expect(roundTo(PRO, 0, -37.4, { toLinesY: true })).toEqual({
            x: 0,
            y: -38,
        });
    });

    it("rounds one axis to lines and the other to steps", () => {
        expect(
            roundTo(HS, 5.7, -13.2, { toLinesX: true, nearestYSteps: 1 }),
        ).toEqual({ x: 4, y: -13 });
    });

    it("wins over a step size left on the same axis", () => {
        expect(
            roundTo(HS, 5.7, -13.2, { toLinesX: true, nearestXSteps: 1 }),
        ).toEqual({ x: 4, y: -13.2 });
    });

    it("leaves the axis alone on a bare grid with no lines", () => {
        const r = getRoundCoordinates2({
            coordinate: { xPixels: 503, yPixels: 404 },
            uiSettings: { coordinateRounding: { toLinesX: true } },
            fieldProperties: {
                pixelsPerStep: 10,
                centerFrontPoint: { xPixels: 500, yPixels: 400 },
            },
        });
        expect(r).toEqual({ xPixels: 503, yPixels: 404 });
    });
});

describe("ruledMove with the Lines option", () => {
    const noRoles: Roles = { fine: false, constrain: false, fromCenter: false };
    const rules = (overrides: Partial<MoveRules> = {}): MoveRules => ({
        rounding: { toLinesX: true, toLinesY: true },
        lockX: false,
        lockY: false,
        grid: HS,
        ...overrides,
    });
    const move = (
        overrides: Partial<MoveRules>,
        delta: { x: number; y: number },
        starts: MarcherPosition[],
        roles: Roles = noRoles,
    ) =>
        ruledMove(() => rules(overrides))(delta, roles, starts).map((p) => ({
            id: p.id,
            x: stepsX(HS, p.x),
            y: stepsY(HS, p.y),
        }));
    const step = HS.pixelsPerStep;
    const start = (id: number, xSteps: number, ySteps: number) => ({
        id,
        ...at(HS, xSteps, ySteps),
    });

    it("lands one marcher on the nearest line", () => {
        expect(
            move({}, { x: 5.6 * step, y: -9.3 * step }, [start(1, 0, 0)]),
        ).toEqual([{ id: 1, x: 4, y: -8 }]);
    });

    it("lands a group's nearest edge on a line and keeps its shape", () => {
        // Dragged 7.2 right, the edges are at 7.2 and 12.2: the right edge is nearest a line (12)
        const group = [start(1, 0, -8), start(2, 2, -8), start(3, 5, -12)];
        expect(move({}, { x: 7.2 * step, y: 0 }, group)).toEqual([
            { id: 1, x: 7, y: -8 },
            { id: 2, x: 9, y: -8 },
            { id: 3, x: 12, y: -12 },
        ]);
    });

    it("leaves a locked axis where it is", () => {
        expect(
            move({ lockY: true }, { x: 5.6 * step, y: -9.3 * step }, [
                start(1, 0, -1),
            ]),
        ).toEqual([{ id: 1, x: 4, y: -1 }]);
    });

    it("turns off with fine, like any rounding", () => {
        expect(
            move({}, { x: 5.6 * step, y: 0 }, [start(1, 0, -1)], {
                ...noRoles,
                fine: true,
            }),
        ).toEqual([{ id: 1, x: 5.6, y: -1 }]);
    });
});

describe("nearestLine", () => {
    it("is the value itself with no lines", () => {
        expect(nearestLine(3, [])).toBe(3);
    });
});
