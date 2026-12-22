import type { FieldProperties } from "@openmarch/core";
import type { FieldPoint } from "@/field/editor/fieldEditor";
import {
    edgesAndCenter,
    nextLineShift,
    type FieldLines,
} from "@/field/editor/linePull";
import type { MarcherPosition } from "@/field/editor/moveGesture";
import { ruledMove } from "@/field/editor/moveRules";
import { fieldDirection, useFieldViewStore } from "@/field/three/fieldView";
import type { UiSettings } from "@/stores/UiSettingsStore";
import { roundingLinesOf } from "@/utilities/CoordinateActions";
import type { NudgeArgs } from "./definitions";

type Direction = NudgeArgs["direction"];

/** Each arrow's way on screen (y down) */
const ON_SCREEN: Record<Direction, { x: number; y: number }> = {
    up: { x: 0, y: -1 },
    down: { x: 0, y: 1 },
    left: { x: -1, y: 0 },
    right: { x: 1, y: 0 },
};

/** The arrow whose way on the field is `(x, y)` (one of the four, exactly) */
const arrowOf = (x: number, y: number): Direction =>
    x < 0 ? "left" : x > 0 ? "right" : y < 0 ? "up" : "down";

/**
 * A nudge as the field shows it: the arrow keys move what's selected the way they point on
 * screen, however the field is turned (`fieldViewTurns.ts`). Seen from the performers' side, Up
 * moves toward the front sideline.
 */
export function nudgeOnScreen(nudge: NudgeArgs): NudgeArgs {
    const way = ON_SCREEN[nudge.direction];
    const onField = fieldDirection(useFieldViewStore.getState(), way.x, way.y);
    const direction = arrowOf(onField.x, onField.y);
    return direction === nudge.direction ? nudge : { ...nudge, direction };
}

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

/**
 * How far short of its distance a step-rounded nudge moves, in pixels, before the rounding: a
 * marcher exactly halfway between two grid points then takes the one nearer where it started, so a
 * press never jumps further than its distance, Right and Left alike. The rounding takes it off again.
 */
const TIE_TOWARD_START_PX = 1e-6;

const NO_ROLES = { fine: false, constrain: false, fromCenter: false };

/**
 * Where a nudge puts `positions`: a drag of the nudge's distance along its arrow, through the drag's
 * own rules (`ruledMove`), the other axis held, so the keys and the drag are one tool.
 *
 * - One marcher lands on the Coordinate Rounding grid of the arrow's axis, offset included.
 * - A group moves in whole rounding steps and keeps its shape: no marcher is rounded on its own
 *   (Snap to grid is the command that does that).
 * - With rounding None, the plain arrow moves exactly one step, as a drag moves freely there.
 * - An axis set to Lines goes on to the next line (`nudgeToNextLine`); with no line ahead (the
 *   field's edge) it moves its distance exactly. Mod+Arrow moves 4 steps, then lands on a line as a
 *   drag does.
 * - The free, fine, tenth and coarse-free nudges, and any with the Snap toggle off, move exactly.
 * - Keys never pull onto the field's lines (#585 is a pointer's reach): four presses, four steps.
 *
 * One position per start, in the same order.
 */
export function nudgedPositions({
    nudge,
    positions,
    rounding,
    field,
    snapOn,
}: {
    nudge: NudgeArgs;
    positions: readonly MarcherPosition[];
    rounding: UiSettings["coordinateRounding"];
    field: FieldProperties;
    snapOn: boolean;
}): MarcherPosition[] {
    const snap = nudge.snap && snapOn;
    const vertical = nudge.direction === "up" || nudge.direction === "down";
    const toLine = nudgeToNextLine(
        { ...nudge, snap },
        rounding,
        positions,
        roundingLinesOf(field),
        field.pixelsPerStep,
    );
    const onLines = !!(vertical ? rounding?.toLinesY : rounding?.toLinesX);
    const onSteps =
        !onLines &&
        !!(vertical ? rounding?.nearestYSteps : rounding?.nearestXSteps);
    // A Lines axis with no line ahead: its distance, unrounded, so marchers never stack on the last line
    const pastLastLine =
        snap && nudge.step === "grid" && onLines && toLine === null;
    const ruled = snap && !pastLastLine;
    const short = ruled && onSteps ? TIE_TOWARD_START_PX : 0;
    const sign =
        nudge.direction === "up" || nudge.direction === "left" ? -1 : 1;
    const by =
        sign *
        ((toLine ?? resolveNudgeDistance(nudge, rounding)) *
            field.pixelsPerStep -
            short);
    const move = ruledMove(() => ({
        rounding,
        grid: field,
        snap: ruled,
        pull: null,
        lockX: vertical,
        lockY: !vertical,
    }));
    const moved = move(
        vertical ? { x: 0, y: by } : { x: by, y: 0 },
        NO_ROLES,
        positions,
    );
    // The other axis exactly as it was (the drag's group rule saves both to thousandths)
    return moved.map((p, i) =>
        vertical ? { ...p, x: positions[i].x } : { ...p, y: positions[i].y },
    );
}
