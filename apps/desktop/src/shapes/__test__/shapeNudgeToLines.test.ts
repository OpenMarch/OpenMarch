import { afterEach, describe, expect, it } from "vitest";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import { arcTool } from "../arc/arcTool";
import { boxTool } from "../box/boxTool";
import { circleTool } from "../circle/circleTool";
import { lineTool } from "../line/lineTool";
import { NO_ROLES, shapeNudge, toolEnvFor } from "../tool/toolEnv";
import type { AnyToolKind } from "../tool/toolKind";

/**
 * The arrow keys on a shape under Coordinate Rounding's Lines option (#1436): a selected or open
 * shape goes on to the next line or half line its corners or center reach, as marchers do, and is
 * moved there exactly, off the half-step grid.
 */

const fieldProperties =
    FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES;
const STEP = fieldProperties.pixelsPerStep;
const { xPixels: cx, yPixels: cy } = fieldProperties.centerFrontPoint;
const field = {
    fieldProperties,
    zoom: () => 1,
    marchers: () => [],
    drawn: () => new Map(),
};
const at = (xSteps: number, ySteps: number) => ({
    x: cx + xSteps * STEP,
    y: cy - ySteps * STEP,
});
const plain = { step: "grid", snap: true } as const;

afterEach(() => {
    useUiSettingsStore.getState().setSnap(true);
});

describe("shapeNudge", () => {
    it("moves a shape's nearest corner on to the next half line, exactly", () => {
        // Corners 5 and 7 steps right of the 50, center 6: the 8-step line is 1 step ahead
        const { delta, env } = shapeNudge(
            field,
            { ...plain, direction: "right" },
            { toLinesX: true },
            [at(5, 10), at(7, 10), at(6, 10)],
        );
        expect(delta.x / STEP).toBeCloseTo(1);
        expect(delta.y).toBe(0);
        expect(env.snap).toBe(false);
    });

    it("moves a step at a time on an axis not set to lines", () => {
        const { delta, env } = shapeNudge(
            field,
            { ...plain, direction: "up" },
            { toLinesX: true },
            [at(5, 10)],
        );
        expect(delta).toEqual({ x: 0, y: -STEP });
        expect(env.snap).toBe(true);
    });

    it("moves a step with the Snap toggle off", () => {
        useUiSettingsStore.getState().setSnap(false);
        const { delta } = shapeNudge(
            field,
            { ...plain, direction: "right" },
            { toLinesX: true },
            [at(5, 10)],
        );
        expect(delta.x).toBe(STEP);
    });

    const kinds: [string, AnyToolKind][] = [
        ["line", lineTool],
        ["arc", arcTool],
        ["box", boxTool],
        ["circle", circleTool],
    ];
    /** A shape of 8 drawn with snapping off, so it stands just where it's put */
    const drawnOffGrid = (kind: AnyToolKind) =>
        kind.draw(
            at(4.3, 9.8),
            at(12.3, 13.8),
            8,
            toolEnvFor(field, NO_ROLES, { snapOn: false, rounding: null }),
        )!;
    const spotsOf = (kind: AnyToolKind, p: unknown) =>
        kind.shape.generate(p, 8, { stepPx: STEP, snapPoint: (q) => q });

    it.each(kinds)(
        "puts the %s tool's shape on a line that's off the half-step grid, exactly",
        (_name, kind) => {
            // The 8-step line is 1.3 steps ahead, which half steps would round off
            const p = drawnOffGrid(kind);
            const { delta, env } = shapeNudge(
                field,
                { ...plain, direction: "right" },
                { toLinesX: true, toLinesY: true },
                [at(6.7, 9.8)],
            );
            expect(delta.x / STEP).toBeCloseTo(1.3, 6);
            const before = spotsOf(kind, p);
            spotsOf(kind, kind.move(p, 8, delta, env)).forEach((spot, i) => {
                expect((spot.x - before[i]!.x) / STEP).toBeCloseTo(1.3, 6);
                expect(spot.y).toBeCloseTo(before[i]!.y, 6);
            });
        },
    );

    it.each(
        kinds.flatMap(([name, kind]) => [
            [name, "up", { toLinesX: true }, kind] as const,
            [name, "right", { toLinesY: true }, kind] as const,
        ]),
    )(
        "holds the %s tool's shape across from the %s arrow, that way on Lines",
        (_name, direction, rounding, kind) => {
            const p = drawnOffGrid(kind);
            const { delta, env } = shapeNudge(
                field,
                { ...plain, direction },
                rounding,
                [at(4.3, 9.8)],
            );
            const across = direction === "up" ? "x" : "y";
            const along = direction === "up" ? "y" : "x";
            const before = spotsOf(kind, p);
            spotsOf(kind, kind.move(p, 8, delta, env)).forEach((spot, i) => {
                expect(spot[across]).toBeCloseTo(before[i]![across], 6);
                expect(spot[along]).not.toBeCloseTo(before[i]![along], 1);
            });
        },
    );

    it("still puts a shape on half steps both ways with rounding off", () => {
        const { env } = shapeNudge(field, { ...plain, direction: "up" }, {}, [
            at(4.3, 9.8),
        ]);
        const on = env.gridSnap(at(4.3, 9.8));
        expect((on.x - cx) / STEP).toBeCloseTo(4.5, 2);
        expect((cy - on.y) / STEP).toBeCloseTo(10, 2);
    });

    it("leaves the fine nudge a quarter step", () => {
        const { delta } = shapeNudge(
            field,
            { step: "quarter", snap: false, direction: "right" },
            { toLinesX: true },
            [at(5, 10)],
        );
        expect(delta.x).toBe(STEP / 4);
    });
});
