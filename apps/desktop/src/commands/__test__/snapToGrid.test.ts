// @vitest-environment node
import { describe, expect, it } from "vitest";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import { roundedToGrid } from "../arrange";

/**
 * Snap to grid (Arrange's round_to_grid) by the person's Coordinate Rounding: whole steps on an
 * axis set to None (fork #1661), the offset as a drag reads it (fork #1662), and the locks.
 */

const field = FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES;
const STEP = field.pixelsPerStep;
const { xPixels: cx, yPixels: cy } = field.centerFrontPoint;

/** A record at (x, y) steps from the center front, y toward the back */
const at = (marcher_id: number, x: number, y: number) => ({
    marcher_id,
    page_id: 0,
    notes: null,
    x: cx + x * STEP,
    y: cy - y * STEP,
});
const stepsOf = (p: { x: number; y: number }) => [
    (p.x - cx) / STEP,
    (cy - p.y) / STEP,
];
const unlocked = { lockX: false, lockY: false };

describe("Snap to grid", () => {
    it("rounds to whole steps when Coordinate Rounding is None", () => {
        const [p] = roundedToGrid([at(1, 2.3, 10.7)], field, {
            ...unlocked,
            coordinateRounding: { nearestXSteps: 0, nearestYSteps: 0 },
        });
        const [x, y] = stepsOf(p!);
        expect(x).toBeCloseTo(2, 3);
        expect(y).toBeCloseTo(11, 3);
    });

    it("rounds to whole steps with no Coordinate Rounding settings at all", () => {
        const [p] = roundedToGrid([at(1, -2.3, 3.4)], field, {
            ...unlocked,
            coordinateRounding: undefined,
        });
        const [x, y] = stepsOf(p!);
        expect(x).toBeCloseTo(-2, 3);
        expect(y).toBeCloseTo(3, 3);
    });

    it("keeps the rounding a person set on the other axis", () => {
        const [p] = roundedToGrid([at(1, 2.3, 10.7)], field, {
            ...unlocked,
            coordinateRounding: { nearestXSteps: 0, nearestYSteps: 0.5 },
        });
        const [x, y] = stepsOf(p!);
        expect(x).toBeCloseTo(2, 3);
        expect(y).toBeCloseTo(10.5, 3);
    });

    it("honors the offset: with ½ a marcher at 0.4 lands on 0.5, as a drag does", () => {
        const [p] = roundedToGrid([at(1, 0.4, 4)], field, {
            ...unlocked,
            coordinateRounding: {
                nearestXSteps: 1,
                referencePointX: 0.5,
                nearestYSteps: 1,
            },
        });
        expect(stepsOf(p!)[0]).toBeCloseTo(0.5, 3);
    });

    it("rounds each marcher on its own", () => {
        const moved = roundedToGrid([at(1, 0.3, 4), at(2, 1.8, 4)], field, {
            ...unlocked,
            coordinateRounding: { nearestXSteps: 1, nearestYSteps: 1 },
        });
        expect(moved.map((p) => stepsOf(p)[0])).toEqual([
            expect.closeTo(0, 3),
            expect.closeTo(2, 3),
        ]);
    });

    it("leaves a locked axis where it is", () => {
        const start = at(1, 2.3, 10.7);
        const [p] = roundedToGrid([start], field, {
            lockX: true,
            lockY: false,
            coordinateRounding: { nearestXSteps: 1, nearestYSteps: 1 },
        });
        expect(p!.x).toBe(start.x);
        expect(stepsOf(p!)[1]).toBeCloseTo(11, 3);
    });
});
