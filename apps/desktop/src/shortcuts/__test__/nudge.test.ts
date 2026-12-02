// @vitest-environment node
import { describe, expect, it } from "vitest";
import { FieldProperties } from "@openmarch/core";
import FootballTemplates from "@/global/classes/fieldTemplates/Football";
import { fieldRoundingLinesOf } from "@/field/editor/linePull";
import type { NudgeArgs } from "../definitions";
import { nudgeToNextLine, resolveNudgeDistance } from "../nudge";

describe("resolveNudgeDistance", () => {
    it("grid uses axis rounding with fallback 1", () => {
        expect(
            resolveNudgeDistance(
                { direction: "up", step: "grid", snap: true },
                { nearestYSteps: 2, nearestXSteps: 3 },
            ),
        ).toBe(2);
        expect(
            resolveNudgeDistance(
                { direction: "left", step: "grid", snap: true },
                { nearestYSteps: 2, nearestXSteps: 3 },
            ),
        ).toBe(3);
        expect(
            resolveNudgeDistance({
                direction: "down",
                step: "grid",
                snap: true,
            }),
        ).toBe(1);
        expect(
            resolveNudgeDistance(
                { direction: "right", step: "grid", snap: true },
                { nearestXSteps: 0 },
            ),
        ).toBe(1);
    });

    it("fixed steps", () => {
        expect(
            resolveNudgeDistance({
                direction: "up",
                step: "quarter",
                snap: false,
            }),
        ).toBe(0.25);
        expect(
            resolveNudgeDistance({
                direction: "up",
                step: "tenth",
                snap: false,
            }),
        ).toBe(0.1);
        expect(
            resolveNudgeDistance({ direction: "up", step: "four", snap: true }),
        ).toBe(4);
    });
});

describe("nudgeToNextLine", () => {
    const HS = FootballTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES;
    const PRO = FootballTemplates.PRO_FOOTBALL_FIELD_NO_END_ZONES;
    const at = (fp: FieldProperties, xSteps: number, ySteps: number) => ({
        x: fp.centerFrontPoint.xPixels + xSteps * fp.pixelsPerStep,
        y: fp.centerFrontPoint.yPixels + ySteps * fp.pixelsPerStep,
    });
    const lines = { toLinesX: true, toLinesY: true };
    const nudge = (
        fp: FieldProperties,
        direction: NudgeArgs["direction"],
        points: [number, number][],
        rounding: Parameters<typeof nudgeToNextLine>[1] = lines,
        args: Partial<NudgeArgs> = {},
    ) => {
        const d = nudgeToNextLine(
            { direction, step: "grid", snap: true, ...args },
            rounding,
            points.map(([x, y]) => at(fp, x, y)),
            fieldRoundingLinesOf(fp),
            fp.pixelsPerStep,
        );
        return d === null ? null : Math.round(d * 1000) / 1000;
    };

    it("moves one marcher on to the next line or half line each way", () => {
        expect(nudge(HS, "right", [[4, -8]])).toBe(4);
        expect(nudge(HS, "left", [[4, -8]])).toBe(4);
        expect(nudge(HS, "right", [[5.6, -8]])).toBe(2.4);
        expect(nudge(HS, "up", [[0, -9.3]])).toBe(2.7);
        expect(nudge(HS, "down", [[0, -9.3]])).toBe(1.3);
    });

    it("moves a group until its first edge or center reaches a line", () => {
        // Edges at 1 and 6, center 3.5: the center reaches 4 first
        expect(
            nudge(HS, "right", [
                [1, -8],
                [6, -8],
            ]),
        ).toBe(0.5);
    });

    it("stops on a hash off the 4-step pattern", () => {
        expect(nudge(PRO, "up", [[0, -36]])).toBe(2);
        expect(nudge(PRO, "up", [[0, -38]])).toBe(2);
    });

    it("leaves the other nudges and axes alone", () => {
        expect(nudge(HS, "right", [[4, -8]], { toLinesY: true })).toBeNull();
        expect(
            nudge(HS, "right", [[4, -8]], lines, { snap: false }),
        ).toBeNull();
        expect(
            nudge(HS, "right", [[4, -8]], lines, { step: "four" }),
        ).toBeNull();
    });

    it("has nothing ahead past the last line", () => {
        expect(nudge(HS, "down", [[0, 0]])).toBeNull();
    });
});
