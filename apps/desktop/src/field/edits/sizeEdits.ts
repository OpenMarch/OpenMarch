import type { Checkpoint, FieldProperties } from "@openmarch/core";
import {
    fieldArgs,
    fieldGeometry,
    samePosition,
    snapSteps,
    sortCheckpoints,
} from "./fieldModel";
import { finishEdit, invalidArgs, isFiniteNumber } from "./finish";
import type {
    FieldAxis,
    FieldEditIssue,
    FieldEditResult,
    SetFieldSizeArgs,
} from "./types";

/** Lines this close to the edge are one outer group: a template's grid and real sidelines */
const OUTER_GROUP_STEPS = 1;

/**
 * Moves the outer group of `checkpoints` (the outermost line and those within a step of it) so
 * the outermost sits at `target`, each keeping its offset from the edge and its names. `undefined`
 * when a line outside the group would end up at or beyond the group's inner edge.
 */
function moveOuter(
    checkpoints: readonly Checkpoint[],
    side: "min" | "max",
    target: number,
): Checkpoint[] | undefined {
    const steps = checkpoints.map((c) => c.stepsFromCenterFront);
    const edge = side === "min" ? Math.min(...steps) : Math.max(...steps);
    const group = checkpoints.filter(
        (c) =>
            Math.abs(c.stepsFromCenterFront - edge) < OUTER_GROUP_STEPS + 1e-9,
    );
    const delta = target - edge;
    const moved = group.map((c) => c.stepsFromCenterFront + delta);
    const innerEdge = side === "min" ? Math.max(...moved) : Math.min(...moved);
    const strictlyInside = (n: number) =>
        !samePosition(n, innerEdge) &&
        (side === "min" ? n > innerEdge : n < innerEdge);
    const rest = checkpoints.filter((c) => !group.includes(c));
    if (!rest.every((c) => strictlyInside(c.stepsFromCenterFront)))
        return undefined;
    return checkpoints.map((c) =>
        group.includes(c)
            ? {
                  ...c,
                  stepsFromCenterFront: snapSteps(
                      c.stepsFromCenterFront + delta,
                  ),
              }
            : c,
    );
}

function insideLines(axis: FieldAxis, what: string): FieldEditIssue {
    return {
        code: "size-inside-lines",
        axis,
        message: `The ${what} would put the outer ${axis.toUpperCase()} lines at or inside another line`,
    };
}

/**
 * Sets the field's width and/or depth, in steps (#904). The outermost X lines move to
 * ±width/2, so the field stays centered; the back Y line moves so the front-to-back distance is
 * `depth`. The lines keep their names, short names and yard numbers: a goal line stays the goal
 * line wherever it goes. Lines within a step of the edge (a template's grid and real back
 * sidelines) move together, keeping their spacing. Inner lines stay where they are, so a size that
 * would put an outer line at or inside one is refused (`size-inside-lines`). A field whose sides
 * weren't symmetric comes out symmetric.
 *
 * Marchers are stored in canvas pixels, so a new size moves the drill against the lines like
 * any resize does: the diff's `geometry.sizeChanged` is true and the edit warns `field-resized`.
 * What happens to the marchers is #826's decision, not made here.
 */
export function setFieldSize(
    fp: FieldProperties,
    args: SetFieldSizeArgs,
): FieldEditResult {
    const edit = "setFieldSize";
    const { width, depth } = args ?? {};
    if (width === undefined && depth === undefined)
        return finishEdit(edit, fp, null, {
            errors: [invalidArgs("Give `width`, `depth` or both, in steps")],
        });
    for (const [key, value] of [
        ["width", width],
        ["depth", depth],
    ] as const)
        if (value !== undefined && (!isFiniteNumber(value) || value <= 0))
            return finishEdit(edit, fp, null, {
                errors: [invalidArgs(`\`${key}\` must be a number above 0`)],
            });

    let xCheckpoints = fp.xCheckpoints;
    let yCheckpoints = fp.yCheckpoints;
    if (width !== undefined) {
        const half = snapSteps(width / 2);
        const left = moveOuter(xCheckpoints, "min", -half);
        const right = left && moveOuter(left, "max", half);
        if (!right)
            return finishEdit(edit, fp, null, {
                errors: [insideLines("x", `width of ${width} steps`)],
            });
        xCheckpoints = right;
    }
    if (depth !== undefined) {
        const front = fieldGeometry(fp).maxYSteps;
        const back = moveOuter(yCheckpoints, "min", snapSteps(front - depth));
        if (!back)
            return finishEdit(edit, fp, null, {
                errors: [insideLines("y", `depth of ${depth} steps`)],
            });
        yCheckpoints = back;
    }
    return finishEdit(
        edit,
        fp,
        {
            ...fieldArgs(fp),
            xCheckpoints: sortCheckpoints([...xCheckpoints]),
            yCheckpoints: sortCheckpoints([...yCheckpoints]),
        },
        {},
    );
}
