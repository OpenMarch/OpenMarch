// @vitest-environment node
import { describe, expect, it } from "vitest";
import { FieldProperties } from "@openmarch/core";
import FootballTemplates from "@/global/classes/fieldTemplates/Football";
import { fieldRoundingLinesOf } from "@/field/editor/linePull";
import type { NudgeArgs } from "../definitions";
import {
    nudgeToNextLine,
    nudgedPositions,
    resolveNudgeDistance,
} from "../nudge";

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

describe("nudgedPositions", () => {
    const FP = FootballTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES;
    const ONE = { nearestXSteps: 1, nearestYSteps: 1 };
    const NONE = { nearestXSteps: 0, nearestYSteps: 0 };
    type Variant = "" | "Free" | "Fine" | "Coarse" | "CoarseFree" | "Tenth";
    const VARIANTS: Record<Variant, Pick<NudgeArgs, "step" | "snap">> = {
        "": { step: "grid", snap: true },
        Free: { step: "grid", snap: false },
        Fine: { step: "quarter", snap: false },
        Coarse: { step: "four", snap: true },
        CoarseFree: { step: "four", snap: false },
        Tenth: { step: "tenth", snap: false },
    };
    const round3 = (v: number) => Math.round(v * 1000) / 1000;

    /** Marchers at `xs` steps from the 50 (on one row, 8 steps behind the front), nudged; their x in steps after */
    const nudgeXs = (
        xs: number[],
        direction: NudgeArgs["direction"],
        rounding: Parameters<typeof nudgedPositions>[0]["rounding"] = ONE,
        variant: Variant = "",
        snapOn = true,
    ) =>
        nudgedPositions({
            nudge: { direction, ...VARIANTS[variant] },
            positions: xs.map((x, id) => ({
                id,
                x: FP.centerFrontPoint.xPixels + x * FP.pixelsPerStep,
                y: FP.centerFrontPoint.yPixels - 8 * FP.pixelsPerStep,
            })),
            rounding,
            field: FP,
            snapOn,
        }).map((p) =>
            round3((p.x - FP.centerFrontPoint.xPixels) / FP.pixelsPerStep),
        );

    it("moves a group in whole steps, keeping its spacing", () => {
        expect(nudgeXs([0.25, 1.75, 3.25, 4.75], "right")).toEqual([
            1.25, 2.75, 4.25, 5.75,
        ]);
        // An arc: today two marchers would land on 17
        expect(nudgeXs([16, 15.54, 14.24, 12.3, 10], "right")).toEqual([
            17, 16.54, 15.24, 13.3, 11,
        ]);
        // Two marchers 0.8 apart never stack
        expect(nudgeXs([0.6, 1.4], "right")).toEqual([1.6, 2.4]);
        expect(nudgeXs([0.6, 1.4], "left")).toEqual([-0.4, 0.4]);
    });

    it("lands one marcher on the grid of the arrow's axis only", () => {
        const [moved] = nudgedPositions({
            nudge: { direction: "right", step: "grid", snap: true },
            positions: [
                {
                    id: 1,
                    x: FP.centerFrontPoint.xPixels + 2.3 * FP.pixelsPerStep,
                    y: FP.centerFrontPoint.yPixels - 1.7 * FP.pixelsPerStep,
                },
            ],
            rounding: ONE,
            field: FP,
            snapOn: true,
        });
        expect(
            round3((moved.x - FP.centerFrontPoint.xPixels) / FP.pixelsPerStep),
        ).toBe(3);
        expect(
            round3((moved.y - FP.centerFrontPoint.yPixels) / FP.pixelsPerStep),
        ).toBe(-1.7);
    });

    it("lands one marcher on the rounding offset", () => {
        expect(
            nudgeXs([0.5], "right", { ...ONE, referencePointX: 0.5 }),
        ).toEqual([1.5]);
    });

    it("takes the grid point nearer the start on a tie, either way", () => {
        expect(nudgeXs([0.5], "right")).toEqual([1]);
        expect(nudgeXs([0.5], "left")).toEqual([0]);
        expect(nudgeXs([0.25], "right", { nearestXSteps: 0.5 })).toEqual([0.5]);
        expect(nudgeXs([0.25], "left", { nearestXSteps: 0.5 })).toEqual([0]);
    });

    it("moves exactly one step with rounding None", () => {
        expect(nudgeXs([2.3], "right", NONE)).toEqual([3.3]);
        expect(nudgeXs([0.3, 1.6, 2.9], "right", NONE)).toEqual([
            1.3, 2.6, 3.9,
        ]);
        expect(nudgeXs([2.3], "left", {})).toEqual([1.3]);
    });

    it("moves Mod+Arrow four steps under the same rules", () => {
        expect(nudgeXs([1], "right", ONE, "Coarse")).toEqual([5]);
        expect(nudgeXs([1.4], "right", ONE, "Coarse")).toEqual([5]);
        expect(nudgeXs([1, 3, 5, 7], "right", ONE, "Coarse")).toEqual([
            5, 7, 9, 11,
        ]);
        expect(nudgeXs([0.3, 1.6], "left", NONE, "Coarse")).toEqual([
            -3.7, -2.4,
        ]);
    });

    it("goes on to the next line on a Lines axis", () => {
        const lines = { toLinesX: true };
        // Center 11.3 reaches the 12 line first
        expect(nudgeXs([10.3, 12.3], "right", lines)).toEqual([11, 13]);
        expect(nudgeXs([5.6], "right", lines)).toEqual([8]);
    });

    it("moves exactly past the last line instead of stacking", () => {
        expect(nudgeXs([80, 80.5], "right", { toLinesX: true })).toEqual([
            81, 81.5,
        ]);
    });

    it("moves Mod+Arrow four steps on a Lines axis, then onto a line", () => {
        expect(
            nudgeXs([10.3, 12.3], "right", { toLinesX: true }, "Coarse"),
        ).toEqual([14, 16]);
    });

    it("moves the free variants and Snap off exactly", () => {
        const group = [0.3, 1.6];
        expect(nudgeXs(group, "right", ONE, "Free")).toEqual([1.3, 2.6]);
        expect(nudgeXs(group, "right", ONE, "Fine")).toEqual([0.55, 1.85]);
        expect(nudgeXs(group, "right", ONE, "CoarseFree")).toEqual([4.3, 5.6]);
        expect(nudgeXs(group, "right", ONE, "Tenth")).toEqual([0.4, 1.7]);
        expect(nudgeXs(group, "right", ONE, "", false)).toEqual([1.3, 2.6]);
        expect(nudgeXs([2.3], "right", ONE, "", false)).toEqual([3.3]);
    });

    it("never changes a group's spacing, for any nudge or rounding", () => {
        const roundingSettings = [
            { nearestXSteps: 0.25, nearestYSteps: 0.25 },
            { nearestXSteps: 0.5, nearestYSteps: 0.5 },
            ONE,
            { nearestXSteps: 2, nearestYSteps: 2 },
            NONE,
            { ...ONE, referencePointX: 0.5, referencePointY: 0.5 },
            { toLinesX: true, toLinesY: true },
        ];
        const directions: NudgeArgs["direction"][] = [
            "up",
            "down",
            "left",
            "right",
        ];
        // A fixed scatter, off the grid by different amounts
        const starts = [
            [-20.13, -30.7],
            [-18.6, -29.05],
            [-15.45, -33.9],
            [-12.02, -31.33],
        ];
        for (const rounding of roundingSettings)
            for (const variant of Object.keys(VARIANTS) as Variant[])
                for (const direction of directions) {
                    const moved = nudgedPositions({
                        nudge: { direction, ...VARIANTS[variant] },
                        positions: starts.map(([x, y], id) => ({
                            id,
                            x:
                                FP.centerFrontPoint.xPixels +
                                x * FP.pixelsPerStep,
                            y:
                                FP.centerFrontPoint.yPixels +
                                y * FP.pixelsPerStep,
                        })),
                        rounding,
                        field: FP,
                        snapOn: true,
                    });
                    const dx = moved[0].x - moved[1].x;
                    const dy = moved[0].y - moved[1].y;
                    moved.forEach((p, i) => {
                        const first = moved[0];
                        const offsetX =
                            (starts[i][0] - starts[0][0]) * FP.pixelsPerStep;
                        const offsetY =
                            (starts[i][1] - starts[0][1]) * FP.pixelsPerStep;
                        expect(p.x - first.x).toBeCloseTo(offsetX, 2);
                        expect(p.y - first.y).toBeCloseTo(offsetY, 2);
                    });
                    expect(dx).not.toBeNaN();
                    expect(dy).not.toBeNaN();
                }
    });
});
