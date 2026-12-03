import type { FieldPoint } from "@/field/editor/fieldEditor";
import {
    edgesAndCenter,
    nextLineShift,
    type FieldLines,
} from "@/field/editor/linePull";
import type { NudgeArgs } from "./definitions";

const FIXED_STEPS = { quarter: 0.25, tenth: 0.1, one: 1, four: 4 } as const;

export function resolveNudgeDistance(
    { direction, step }: NudgeArgs,
    rounding: { nearestXSteps?: number; nearestYSteps?: number } = {},
): number {
    if (step !== "grid") return FIXED_STEPS[step];
    const vertical = direction === "up" || direction === "down";
    return (vertical ? rounding.nearestYSteps : rounding.nearestXSteps) || 1;
}

/**
 * With Coordinate Rounding's Lines option on the nudge's axis, how far the plain arrow nudge
 * moves the selection, in steps: to the next line or half line ahead, the first that one of its
 * edges or its center reaches, so a group keeps its shape as a drag does. Null when the nudge isn't
 * the plain snapping one, the axis isn't set to lines, or there's no line ahead (the field's edge);
 * the nudge then moves as it otherwise would.
 */
export function nudgeToNextLine(
    { direction, step, snap }: NudgeArgs,
    rounding: { toLinesX?: boolean; toLinesY?: boolean } = {},
    positions: readonly FieldPoint[],
    lines: FieldLines | null,
    pixelsPerStep: number,
): number | null {
    if (step !== "grid" || !snap || !lines) return null;
    const vertical = direction === "up" || direction === "down";
    if (!(vertical ? rounding.toLinesY : rounding.toLinesX)) return null;
    const axis = vertical ? "y" : "x";
    // Up is toward the back sideline: smaller y
    const sign = direction === "up" || direction === "left" ? -1 : 1;
    const shift = nextLineShift(
        edgesAndCenter(positions, axis),
        lines[axis],
        sign,
    );
    return shift === null ? null : Math.abs(shift) / pixelsPerStep;
}
