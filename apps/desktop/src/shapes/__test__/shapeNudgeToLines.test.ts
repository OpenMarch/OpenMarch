import { afterEach, describe, expect, it } from "vitest";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import { shapeNudge } from "../tool/toolEnv";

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

describe("shapeNudge with quarter-step rounding (fork #1664)", () => {
    const quarter = { nearestXSteps: 0.25, nearestYSteps: 0.25 };

    it.each(["left", "right", "up", "down"] as const)(
        "moves a snapping shape a half step %s, the grid it lands on",
        (direction) => {
            const { delta, env } = shapeNudge(
                field,
                { ...plain, direction },
                quarter,
                [at(5, 10)],
            );
            expect(env.snap).toBe(true);
            expect(Math.hypot(delta.x, delta.y) / STEP).toBeCloseTo(0.5);
        },
    );

    it.each(["left", "right"] as const)(
        "rounds a custom ¾ step up to a whole step %s, the same both ways",
        (direction) => {
            const { delta } = shapeNudge(
                field,
                { ...plain, direction },
                { nearestXSteps: 0.75, nearestYSteps: 0.75 },
                [at(5, 10)],
            );
            expect(Math.abs(delta.x) / STEP).toBeCloseTo(1);
        },
    );

    it("leaves a nudge that doesn't snap at its own distance", () => {
        useUiSettingsStore.getState().setSnap(false);
        const { delta } = shapeNudge(
            field,
            { ...plain, direction: "left" },
            quarter,
            [at(5, 10)],
        );
        expect(delta.x / STEP).toBeCloseTo(-0.25);
    });
});
