import { z } from "zod";
import type { FieldProperties, Resolver } from "@openmarch/core";
import tolgee from "@/global/singletons/Tolgee";
import { queryClient } from "@/global/queryClient";
import { dbMarcherToMarcher } from "@/global/classes/Marcher";
import { idSchema } from "@/agents/agentIds";
import { getMarcherRowsIncludingItems } from "@/db-functions/marcher";
import { showRevision } from "@/agents/showRevision";
import { lockedItemMarcherIdsInTransaction } from "@/db-functions/lockedItems";
import { saveShapeRecipeInTransaction } from "@/db-functions/shapeRecipes";
import type { DbTransaction } from "@/db-functions/types";
import { fieldPropertiesQueryOptions } from "@/hooks/queries/useFieldProperties";
import { withoutLockedMarchers } from "@/timeline/basicLocks";
import { basicLockedRefusal } from "@/timeline/timelineEditRefusals";
import { editingPositionAt } from "@/timeline/timelineIsolationPlan";
import {
    planCanvasEdit,
    TimelineNotReadyError,
} from "@/timeline/timelineCoordinateWrites";
import {
    timelineResolverSettled,
    useTimelineResolverStore,
} from "@/timeline/timelineStore";
import {
    arcEnds,
    arcFootprint,
    arcGuide,
    arcStretch,
    bendOf,
    END_KEYS,
    flippedArc,
    isWide,
    MAX_BEND,
    MIN_BEND,
    withArcRadius,
    withStretch,
} from "@/shapes/arc/arcGeometry";
import {
    acrossOf,
    isSpread,
    ranksOf,
    type BoxParams,
} from "@/shapes/box/boxGeometry";
import { radiusOf, type CircleParams } from "@/shapes/circle/circleGeometry";
import { SEED_MAX } from "@/shapes/distribute/distribution";
import { closedOf, reshuffle, withSeed } from "@/shapes/distribute/modes";
import {
    withFiles,
    withRanks,
    withSpacing as withBoxSpacing,
} from "@/shapes/editor/boxEdits";
import { DEGREE, rotationDegrees } from "@/shapes/frame/frame";
import { flipShape, shapeTurn, turnShape } from "@/shapes/frame/gestures";
import { carryPivot, pivotOf } from "@/shapes/frame/pivot";
import {
    groupInterval,
    withGroupInterval,
    type GroupParams,
} from "@/shapes/group/groupGeometry";
import {
    isClosed,
    lineInterval,
    SMOOTH,
    type LineParams,
    type LinePoint,
} from "@/shapes/line/lineGeometry";
import {
    drawnSpots,
    layRows,
    LINE_ROWS,
    rowFrame,
    withRowsSet,
} from "@/shapes/line/lineRows";
import { keptInterval } from "@/shapes/line/lineTool";
import { MAX_ROWS, rowsOf } from "@/shapes/line/rowsParams";
import type { OrderChoice } from "@/shapes/assign";
import {
    assignMarchersOf,
    shapeContextAt,
} from "@/shapes/field/shapeFieldContext";
import {
    carriedOnto,
    recipeOrderFields,
    withSlots,
} from "@/shapes/placed/commitBox";
import { liveTargets } from "@/shapes/placed/liveBox";
import type { PlacedBox } from "@/shapes/placed/placedBox";
import { invalidatePlacedBoxes } from "@/shapes/placed/placedBoxStore";
import { placedOrderChoice } from "@/shapes/placed/placedOrder";
import {
    pairedSlots,
    placedOrderRefusal,
    recalculatePlaced,
    reorderPlaced,
    type PlacedComing,
} from "@/shapes/placed/placedWhoGoesWhere";
import {
    nobodyMovesIn,
    writePlacementIn,
    type PlacementWritten,
    type ShapePlacement,
} from "@/shapes/tool/shapePlacement";
import type { ShapeContext, XY } from "@/shapes/types";
import { validateSlots, validateStepSizes } from "@/shapes/validate";
import { warningFor } from "./positionEdit";
import { refuse, succeed } from "./runCommand";
import {
    agentKindOf,
    agentOrderSchema,
    ChangedSinceRead,
    changedMarchers,
    describeShapeParams,
    exactToolEnv,
    invalidParam,
    linePointSchema,
    orderChoiceOfAgent,
    orderRefusalFor,
    partlyHeldRefusal,
    readPlacedShapesAt,
    roundSteps,
    sameAngleDegrees,
    sameRounded,
    sameStepPoint,
    SHAPE_ISSUE_KEYS,
    shapeMemberRefusal,
    stepPointSchema,
    toFieldPoint,
    type AgentShapeKind,
    type StepPoint,
} from "./shapeHelpers";
import { timelineRefusal } from "./timelineRefusals";
import { resolveWhen, targetOf, whenSchema } from "./when";
import { N_TO_5_HINT } from "./spacing";
import { writeStep } from "./writeStep";
import type { CommandRefusal, CommandResult, CommandWarning } from "./result";
import type { CommandContext, CommandDefinition } from "./types";

/**
 * **Edit a placed shape** for agents: changes a placed shape's parameters the way the person's
 * shape handles, floating editor and Rows menu do, as one undo step. Matches `commitBox.ts`:
 * members keep their slots unless a new layout (like box columns/rows or fill mode) lays them out
 * again; an edit on a later page the shape was carried onto gives that page its own copy and
 * leaves the earlier page's shape untouched.
 */

const rowCountsSchema = z.array(z.number().int().min(1)).min(1).max(MAX_ROWS);
const rowSpacingSchema = z.number().min(0.5).max(100);
const rowSlantSchema = z.number().min(-100).max(100);
const rowDirectionSchema = z.enum(["slide", "follow", "back", "side"]);

/** A line or arc's rows as list_shapes shows them (`rows` passed back from a listing) */
const listedRowsSchema = z
    .object({
        count: z.number().int().min(1).max(MAX_ROWS),
        per_row: rowCountsSchema,
        apart_steps: rowSpacingSchema,
        slant_steps: rowSlantSchema,
        direction: rowDirectionSchema,
    })
    .strict();

const params = z
    .object({
        shape: idSchema(
            "sh",
            "The placed shape's id like sh_7, from list_shapes or place_shape.",
        ),
        when: whenSchema.describe(
            "Where the shape stands: a page (by id) or the person's time selection as read with get_context.",
        ),
        center: stepPointSchema
            .optional()
            .describe(
                "Move the shape so its center stands here, in steps from the center front (for an arc, the center of its circle/ellipse, matching place_shape and list_shapes). Works on any shape; refused with start, end or points.",
            ),
        rotation_degrees: z
            .number()
            .min(-360)
            .max(360)
            .optional()
            .describe(
                "Turn the shape to this angle, in degrees clockwise as seen from above with the front sideline at the bottom (0 for square to the field, or as drawn for a line or arc). Works on any shape.",
            ),
        flip: z
            .enum(["horizontal", "vertical"])
            .optional()
            .describe(
                "Mirror the shape across its center: horizontal (side to side) or vertical (front to back). Works on any shape.",
            ),
        spacing_steps: z
            .number()
            .min(0.5)
            .max(100)
            .optional()
            .describe(
                `Steps between neighbors (side to side for a box; along the curve for a line or arc; chord for a circle; smallest gap for a group). Refused with radius_steps on a circle. ${N_TO_5_HINT}`,
            ),
        depth_steps: z
            .number()
            .min(0.5)
            .max(500)
            .optional()
            .describe(
                `For a box: steps between ranks front to back (0.5 to 100). For an arc: depth of the arc from its ends' line to its far edge, in steps. ${N_TO_5_HINT}`,
            ),
        width_steps: z
            .number()
            .min(0.5)
            .max(500)
            .optional()
            .describe(
                "For an arc: width of the arc side to side on its own axes, in steps.",
            ),
        radius_steps: z
            .number()
            .min(0.25)
            .max(500)
            .optional()
            .describe(
                "For a circle or arc: the radius in steps. Refused with spacing_steps on a circle.",
            ),
        columns: z
            .number()
            .int()
            .min(1)
            .max(1000)
            .optional()
            .describe(
                "For a box (in files or outline mode): marchers side to side (files).",
            ),
        rows: z
            .union([z.number().int().min(1).max(1000), listedRowsSchema])
            .optional()
            .describe(
                "For a box: marchers front to back (ranks). For an open line or arc: number of rows alongside it (1 clears rows back to the single drawn line; up to 20), or list_shapes' rows object, which stands for rows, row_counts, row_spacing_steps, row_slant_steps and row_direction.",
            ),
        row_counts: rowCountsSchema
            .optional()
            .describe(
                "For an open line or arc: exact marcher counts per row from front to back, summing to the shape's spot count (one entry clears rows).",
            ),
        row_spacing_steps: rowSpacingSchema
            .optional()
            .describe(
                `For an open line or arc with more than one row: steps between rows (Rows apart). ${N_TO_5_HINT}`,
            ),
        row_slant_steps: rowSlantSchema
            .optional()
            .describe(
                "For an open line or arc with more than one row: how many steps further along each row starts than the one in front (signed).",
            ),
        row_direction: rowDirectionSchema
            .optional()
            .describe(
                "For an open line or arc with more than one row: which way rows step (Rows go): slide, follow (rings on an arc or follow bends on a curve; not on a straight line), back (front to back) or side (side to side).",
            ),
        mode: z
            .enum(["files", "outline", "spread"])
            .optional()
            .describe(
                "How a closed shape is filled: files, outline or spread (circle supports outline and spread only; line/arc must be closed).",
            ),
        start: stepPointSchema
            .optional()
            .describe(
                "For a line or arc: move the first end point here using the shape's end handle drag (with locked spacing, the other end and spacing stay put; on an arc past 180°, slides round its circle/ellipse). Dropped on the other end of an open line, it merges into it as the person's drag does: 4 or more points close the line, and a 3-point line loses that end (closed: true closes one instead). An end that isn't where you asked after the edit gets an end_moved warning. Refused with points or center.",
            ),
        end: stepPointSchema
            .optional()
            .describe(
                "For a line or arc: move the last end point here using the shape's end handle drag (with locked spacing, the other end and spacing stay put; on an arc past 180°, slides round its circle/ellipse). Dropped on the other end of an open line, it merges into it as the person's drag does: 4 or more points close the line, and a 3-point line loses that end (closed: true closes one instead). An end that isn't where you asked after the edit gets an end_moved warning. Refused with points or center.",
            ),
        points: z
            .array(linePointSchema)
            .min(2)
            .max(200)
            .optional()
            .describe(
                "For a line: replace its control points (corners or smooth). Refused with start, end or center.",
            ),
        closed: z
            .boolean()
            .optional()
            .describe(
                "For a line: close (requires at least 3 points) or open the loop.",
            ),
        spacing_mode: z
            .enum(["fit", "keep"])
            .optional()
            .describe(
                "For a line or arc: fit (unlocked; stretches with ends) or keep (locked interval).",
            ),
        sweep_degrees: z
            .number()
            .min(-MAX_BEND)
            .max(MAX_BEND)
            .optional()
            .describe(
                "For an arc: how far the arc turns in degrees (1 to 359 bows left of start to end; -359 to -1 bows right).",
            ),
        ends: z
            .enum(["open", "chord", "circle"])
            .optional()
            .describe(
                "For an arc: open, chord (closed by a straight line) or circle (closed all the way around).",
            ),
        stretch: z
            .number()
            .min(0.1)
            .max(10)
            .optional()
            .describe(
                "For an arc: ellipse depth-to-width ratio (1 for circular, >1 taller, <1 wider).",
            ),
        reshuffle: z
            .literal(true)
            .optional()
            .describe(
                "For a shape filled as a spread (mode spread): lay it out with the spread's next seed, as the person's Reshuffle does.",
            ),
        seed: z
            .number()
            .int()
            .min(1)
            .max(SEED_MAX)
            .optional()
            .describe(
                "For a spread: lay it out with this seed (list_shapes shows the current one); the same seed gives the same spread. Refused with reshuffle.",
            ),
        order: agentOrderSchema
            .optional()
            .describe(
                "Who goes where, as the shape's Who goes where menu picks it: everyone laid out again on the shape's own spots from where they start the move. best_fit, least_travel, keep_order, reverse_order, inside_out, zipper or within_sections (a box, circle or group takes best_fit or least_travel; refused, saying why, when the performers don't fit it). by_hand keeps everyone where they stand and marks the shape By hand, so recalculate keeps them. Give order, recalculate or assignment on its own, without shape changes.",
            ),
        recalculate: z
            .literal(true)
            .optional()
            .describe(
                "Work out who goes where again, in the shape's order, from where everyone starts the move, as the person's Recalculate does: moving and turning a shape keep who goes where until then, and a By hand shape keeps its picks. Needs a page that moves into the shape; not on a group, or a shape with empty spots. Changes nothing when everyone already stands where it puts them. On its own, like order.",
            ),
        assignment: z
            .array(
                z
                    .object({
                        performer: idSchema("m", "A member of the shape."),
                        spot: z
                            .number()
                            .int()
                            .min(0)
                            .max(999)
                            .describe(
                                "The spot to take, numbered from 0 in the order list_shapes lists the shape's members (a shape with empty spots also lists member_spots).",
                            ),
                    })
                    .strict(),
            )
            .min(1)
            .max(1000)
            .optional()
            .describe(
                "Pick who goes where by hand, as the person's Pick by hand does, in order: each performer takes its spot, and whoever stood there takes the performer's old one. The shape is By hand afterwards, so recalculate keeps the picks. Needs a page that moves into the shape. On its own, like order.",
            ),
    })
    .strict();

export type EditShapeParams = z.infer<typeof params>;
/** The parameters with list_shapes' `rows` object taken apart (`flatRows`) */
type FlatEdit = Omit<EditShapeParams, "rows"> & { rows?: number };

/** Who goes where: each goes on its own, as the person's menu, Recalculate and picking do */
const WHO_KEYS = ["order", "recalculate", "assignment"] as const;

const EDIT_KEYS = [
    "center",
    "rotation_degrees",
    "flip",
    "spacing_steps",
    "depth_steps",
    "width_steps",
    "radius_steps",
    "columns",
    "rows",
    "row_counts",
    "row_spacing_steps",
    "row_slant_steps",
    "row_direction",
    "mode",
    "start",
    "end",
    "points",
    "closed",
    "spacing_mode",
    "sweep_degrees",
    "ends",
    "stretch",
    "reshuffle",
    "seed",
    ...WHO_KEYS,
] as const;

const invalid = invalidParam;

/** Whether a parameter value is exactly what `list_shapes` shows (in a point, `smooth: false` is left out) */
function sameAsListed(given: unknown, listed: unknown): boolean {
    if (given === listed) return true;
    if (typeof given === "number" && typeof listed === "number")
        return Math.abs(given - listed) < 1e-9;
    if (
        typeof given !== "object" ||
        typeof listed !== "object" ||
        !given ||
        !listed ||
        Array.isArray(given) !== Array.isArray(listed)
    )
        return false;
    const entries = (o: object) =>
        Object.entries(o).filter(([, v]) => v !== undefined && v !== false);
    const eg = entries(given);
    const el = new Map(entries(listed));
    return (
        eg.length === el.size &&
        eg.every(([k, v]) => el.has(k) && sameAsListed(v, el.get(k)))
    );
}

/**
 * The edit without the parameters passed back with exactly the value `list_shapes` shows for the
 * shape before the edit (#1667). Those are unchanged, so a listing passed back with one value changed
 * changes only that value, and the rest move the way the person's control for that value moves them,
 * as when the person types one value into the shape's floating editor: a new sweep keeps the arc's
 * ends, so its center and size change with it rather than being put back.
 */
function changedOnly(
    input: FlatEdit,
    listed: Record<string, unknown>,
): FlatEdit {
    const out: Record<string, unknown> = { ...input };
    for (const key of EDIT_KEYS)
        if (
            out[key] !== undefined &&
            key in listed &&
            sameAsListed(out[key], listed[key])
        )
            delete out[key];
    return out as FlatEdit;
}

/**
 * List_shapes' `rows` object as the flat Rows parameters, so a listing passed back compares and
 * applies value by value. Flat values given alongside it win.
 */
function flatRows(o: Record<string, unknown>): Record<string, unknown> {
    const rows = o.rows;
    if (typeof rows !== "object" || rows === null) return o;
    const r = rows as z.infer<typeof listedRowsSchema>;
    return {
        row_counts: r.per_row,
        row_spacing_steps: r.apart_steps,
        row_slant_steps: r.slant_steps,
        row_direction: r.direction,
        ...o,
        rows: r.count,
    };
}

/** Check that every supplied edit field is allowed for `kind` and not mutually conflicting */
// eslint-disable-next-line complexity
function validateFieldsForKind(
    input: FlatEdit,
    kind: AgentShapeKind,
): CommandRefusal | undefined {
    const onlyFor = (
        key: (typeof EDIT_KEYS)[number],
        allowed: readonly AgentShapeKind[],
    ): CommandRefusal | undefined =>
        input[key] !== undefined && !allowed.includes(kind)
            ? invalid(key, `only supported on ${allowed.join(" or ")} shapes`)
            : undefined;

    const checks: (CommandRefusal | undefined)[] = [
        onlyFor("depth_steps", ["box", "arc"]),
        onlyFor("width_steps", ["arc"]),
        onlyFor("radius_steps", ["circle", "arc"]),
        onlyFor("columns", ["box"]),
        onlyFor("rows", ["box", "line", "arc"]),
        onlyFor("row_counts", ["line", "arc"]),
        onlyFor("row_spacing_steps", ["line", "arc"]),
        onlyFor("row_slant_steps", ["line", "arc"]),
        onlyFor("row_direction", ["line", "arc"]),
        onlyFor("mode", ["box", "circle", "line", "arc"]),
        onlyFor("start", ["line", "arc"]),
        onlyFor("end", ["line", "arc"]),
        onlyFor("points", ["line"]),
        onlyFor("closed", ["line"]),
        onlyFor("spacing_mode", ["line", "arc"]),
        onlyFor("sweep_degrees", ["arc"]),
        onlyFor("ends", ["arc"]),
        onlyFor("stretch", ["arc"]),
        onlyFor("reshuffle", ["box", "circle", "line", "arc"]),
        onlyFor("seed", ["box", "circle", "line", "arc"]),
    ];
    for (const err of checks) if (err) return err;

    if (
        kind === "circle" &&
        input.radius_steps !== undefined &&
        input.spacing_steps !== undefined
    )
        return invalid(
            "radius_steps",
            "radius_steps or spacing_steps, not both",
        );
    if (
        kind === "box" &&
        input.depth_steps !== undefined &&
        input.depth_steps > 100
    )
        return invalid("depth_steps", "at most 100 steps for a box");
    if (
        input.points !== undefined &&
        (input.start !== undefined || input.end !== undefined)
    )
        return invalid("points", "points or start/end, not both");
    if (
        input.center !== undefined &&
        (input.start !== undefined ||
            input.end !== undefined ||
            input.points !== undefined)
    )
        return invalid("center", "center or start/end/points, not both");
    if (
        input.sweep_degrees !== undefined &&
        (Math.abs(input.sweep_degrees) < MIN_BEND ||
            Math.abs(input.sweep_degrees) > MAX_BEND)
    )
        return invalid(
            "sweep_degrees",
            "between 1 and 359 degrees, positive or negative",
        );
    return undefined;
}

/** Adjust `p` to have `want` rows using `LINE_ROWS.add` / `LINE_ROWS.remove` */
function setRowCount(
    p: LineParams,
    spots: number,
    want: number,
    env: ReturnType<typeof exactToolEnv>,
): LineParams | null {
    if (want === 1) return LINE_ROWS.clear(p);
    let next = p;
    while ((rowsOf(next)?.list.length ?? 1) < want) {
        const added = LINE_ROWS.add(next, spots, "far", env);
        if (!added) return null;
        next = added;
    }
    while ((rowsOf(next)?.list.length ?? 1) > want) {
        const cur = rowsOf(next)!;
        const drop = cur.list
            .map((_, i) => i)
            .filter((i) => i !== cur.drawn)
            .sort(
                (a, b) => Math.abs(b - cur.drawn) - Math.abs(a - cur.drawn),
            )[0];
        if (drop === undefined) return null;
        next = LINE_ROWS.remove(next, spots, drop);
    }
    return next;
}

/** Whether two recipe params match, allowing tiny float noise on numbers */
function sameParamsApprox(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if (typeof a === "number" && typeof b === "number")
        return Math.abs(a - b) < 1e-9;
    if (typeof a !== "object" || typeof b !== "object" || !a || !b)
        return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    const entries = (o: object) =>
        Object.entries(o).filter(([, v]) => v !== undefined);
    const ea = entries(a);
    const eb = new Map(entries(b));
    return (
        ea.length === eb.size &&
        ea.every(([k, v]) => eb.has(k) && sameParamsApprox(v, eb.get(k)))
    );
}

/** Pick a named `ToolChoice` value on `kind`, carrying the pivot */
function pickChoice<P>(
    kind: PlacedBox["kind"],
    p: P,
    spots: number,
    key: string,
    value: string,
    env: ReturnType<typeof exactToolEnv>,
): P {
    const choice = kind.choices?.find((c) => c.key === key);
    if (!choice) return p;
    return carryPivot(p, choice.pick(p, spots, value, env)) as P;
}

/** Set a named `ToolParam` numeric value on `kind`, carrying the pivot */
function setKindParam<P>(
    kind: PlacedBox["kind"],
    p: P,
    spots: number,
    key: string,
    value: number,
    env: ReturnType<typeof exactToolEnv>,
): P | null {
    const param = kind.params.find((item) => item.key === key);
    const next = param?.set?.(p, spots, value, env);
    return next ? (carryPivot(p, next) as P) : null;
}

/**
 * Drag two ends in an order that never collapses a segment onto itself when one target is near
 * the other end's starting spot (or when swapping both ends directly).
 */
function dragTwoEnds(
    lp: LineParams,
    firstKey: string,
    secondKey: string,
    a: XY,
    b: XY,
    step: number,
    allowSwapDetour: boolean,
    drag: (cur: LineParams, key: string, to: XY) => LineParams,
): LineParams {
    const curA = lp.points[0]!;
    const curB = lp.points[lp.points.length - 1]!;
    const aNearOldB =
        allowSwapDetour && Math.hypot(a.x - curB.x, a.y - curB.y) < step / 2;
    const bNearOldA =
        allowSwapDetour && Math.hypot(b.x - curA.x, b.y - curA.y) < step / 2;
    if (aNearOldB && bNearOldA && lp.spacing.mode !== "keep") {
        const dx = curB.x - curA.x;
        const dy = curB.y - curA.y;
        const len = Math.hypot(dx, dy) || 1;
        let next = drag(lp, firstKey, {
            x: curA.x - (dy / len) * step,
            y: curA.y + (dx / len) * step,
        });
        next = drag(next, secondKey, b);
        return drag(next, firstKey, a);
    }
    if (aNearOldB) return drag(drag(lp, secondKey, b), firstKey, a);
    return drag(drag(lp, firstKey, a), secondKey, b);
}

/** How far an end may land from where it was asked, in steps, and still count as where it was asked */
const LANDED_TOLERANCE_STEPS = 0.01;

/**
 * What moving the ends did: the ends the agent moved, where it asked for them, and whether an end
 * dropped on the other end of an open line merged into it (`closed` the line, or `dropped` that
 * end from a 3-point line, which can't close that way)
 */
interface EndsMoved {
    asked: Partial<Record<"start" | "end", StepPoint>>;
    merged?: "closed" | "dropped";
}

const askedEnds = (
    input: Pick<EditShapeParams, "start" | "end">,
    startChanged: boolean,
    endChanged: boolean,
): EndsMoved["asked"] => ({
    ...(startChanged ? { start: input.start! } : {}),
    ...(endChanged ? { end: input.end! } : {}),
});

/**
 * Move a Line's `start` and/or `end` through `lineTool.dragHandle` (matching the person's handle
 * drag). One end dropped on the other end of an open line merges into it, as the person's drag
 * does (`dragPoint`, #529): a line of 4 or more points closes; a 3-point line loses that end and
 * stays open with 2 points, since a closed line needs 3.
 */
// eslint-disable-next-line complexity
function dragLineEnds(
    lp: LineParams,
    spots: number,
    input: Pick<EditShapeParams, "start" | "end">,
    field: FieldProperties,
    env: ReturnType<typeof exactToolEnv>,
    kind: PlacedBox["kind"],
): (EndsMoved & { params: LineParams }) | { refusal: CommandRefusal } {
    const lastIdx = lp.points.length - 1;
    const curA = lp.points[0]!;
    const curB = lp.points[lastIdx]!;
    const startChanged =
        input.start !== undefined && !sameStepPoint(field, curA, input.start);
    const endChanged =
        input.end !== undefined && !sameStepPoint(field, curB, input.end);
    if (!startChanged && !endChanged) return { params: lp, asked: {} };

    const a = startChanged
        ? toFieldPoint(field, input.start!)
        : { x: curA.x, y: curA.y };
    const b = endChanged
        ? toFieldPoint(field, input.end!)
        : { x: curB.x, y: curB.y };
    const step = field.pixelsPerStep;
    const endParam = input.end !== undefined ? "end" : "start";
    if (lp.points.length === 2) {
        const minGap = lp.spacing.mode === "keep" ? 1e-6 : step / 2 - 1e-9;
        if (Math.hypot(b.x - a.x, b.y - a.y) < minGap)
            return {
                refusal: invalid(
                    endParam,
                    "at least 0.5 steps from the other end",
                ),
            };
    }

    // One end dropped on the other (to the listing's rounding) merges into it, as the person's
    // drag does. Moving both ends at once is two drags in a row: neither merges on the way.
    const dragEnv = {
        ...env,
        hitRadius:
            startChanged && endChanged ? -1 : LANDED_TOLERANCE_STEPS * step,
    };
    const drag = (cur: LineParams, key: string, to: XY): LineParams =>
        carryPivot(
            cur,
            kind.dragHandle(cur, spots, key, to, dragEnv) as LineParams,
        );
    const lastKey = `p${lastIdx}`;
    const next =
        startChanged && endChanged
            ? dragTwoEnds(lp, "p0", lastKey, a, b, step, true, drag)
            : startChanged
              ? drag(lp, "p0", a)
              : drag(lp, lastKey, b);
    if (next.points.length < lp.points.length)
        return {
            params: next,
            asked: {},
            merged: isClosed(next) ? "closed" : "dropped",
        };
    return { params: next, asked: askedEnds(input, startChanged, endChanged) };
}

/** Move an Arc's `start` and/or `end` through `arcTool.dragHandle` (matching narrow, wide and keep drags) */
// eslint-disable-next-line complexity
function dragArcEnds(
    ap: LineParams,
    spots: number,
    input: Pick<EditShapeParams, "start" | "end">,
    field: FieldProperties,
    env: ReturnType<typeof exactToolEnv>,
    kind: PlacedBox["kind"],
): (EndsMoved & { params: LineParams }) | { refusal: CommandRefusal } {
    const curA = ap.points[0]!;
    const curB = ap.points[1]!;
    const startChanged =
        input.start !== undefined && !sameStepPoint(field, curA, input.start);
    const endChanged =
        input.end !== undefined && !sameStepPoint(field, curB, input.end);
    if (!startChanged && !endChanged) return { params: ap, asked: {} };

    const a = startChanged
        ? toFieldPoint(field, input.start!)
        : { x: curA.x, y: curA.y };
    const b = endChanged
        ? toFieldPoint(field, input.end!)
        : { x: curB.x, y: curB.y };
    const step = field.pixelsPerStep;
    const endParam = input.end !== undefined ? "end" : "start";
    if (isWide(ap)) {
        const g = arcGuide(ap);
        if (g) {
            if (
                startChanged &&
                Math.hypot(a.x - g.center.x, a.y - g.center.y) < 1e-6
            )
                return {
                    refusal: invalid(
                        "start",
                        "away from the arc's circle center",
                    ),
                };
            if (
                endChanged &&
                Math.hypot(b.x - g.center.x, b.y - g.center.y) < 1e-6
            )
                return {
                    refusal: invalid(
                        "end",
                        "away from the arc's circle center",
                    ),
                };
        }
    } else if (Math.hypot(b.x - a.x, b.y - a.y) < step / 2 - 1e-9) {
        return {
            refusal: invalid(endParam, "at least 0.5 steps from the other end"),
        };
    }

    const drag = (cur: LineParams, key: string, to: XY): LineParams =>
        carryPivot(
            cur,
            kind.dragHandle(cur, spots, key, to, env) as LineParams,
        );
    const next =
        startChanged && endChanged
            ? dragTwoEnds(
                  ap,
                  END_KEYS[0],
                  END_KEYS[1],
                  a,
                  b,
                  step,
                  !isWide(ap),
                  drag,
              )
            : startChanged
              ? drag(ap, END_KEYS[0], a)
              : drag(ap, END_KEYS[1], b);
    return { params: next, asked: askedEnds(input, startChanged, endChanged) };
}

/** Apply Rows menu edits to an open Line or Arc */
// eslint-disable-next-line complexity, max-lines-per-function
function applyLineRows(
    p: LineParams,
    spots: number,
    input: FlatEdit,
    field: FieldProperties,
): { params: LineParams } | { refusal: CommandRefusal } {
    const hasRowEdit =
        input.rows !== undefined ||
        input.row_counts !== undefined ||
        input.row_spacing_steps !== undefined ||
        input.row_slant_steps !== undefined ||
        input.row_direction !== undefined;
    if (!hasRowEdit) return { params: p };
    if (isClosed(p)) {
        const param =
            input.rows !== undefined
                ? "rows"
                : input.row_counts !== undefined
                  ? "row_counts"
                  : input.row_spacing_steps !== undefined
                    ? "row_spacing_steps"
                    : input.row_slant_steps !== undefined
                      ? "row_slant_steps"
                      : "row_direction";
        return { refusal: invalid(param, "only on an open line or arc") };
    }
    const env = exactToolEnv(field);
    const step = field.pixelsPerStep;
    const maxRows = Math.min(MAX_ROWS, spots);
    let next = p;

    if (input.row_counts !== undefined) {
        const sum = input.row_counts.reduce((a, b) => a + b, 0);
        if (sum !== spots)
            return {
                refusal: invalid(
                    "row_counts",
                    `positive counts summing to ${spots}`,
                ),
            };
        if (input.rows !== undefined && input.rows !== input.row_counts.length)
            return {
                refusal: invalid(
                    "rows",
                    `${input.row_counts.length} to match row_counts`,
                ),
            };
        const curRows = rowsOf(next);
        const curOrdered = curRows
            ? (() => {
                  const laid = layRows(next, spots);
                  const { sign } = rowFrame(next);
                  return (sign === 1 ? laid : [...laid].reverse()).map(
                      (r) => r.count,
                  );
              })()
            : [spots];
        const sameCounts =
            curOrdered.length === input.row_counts.length &&
            curOrdered.every((c, i) => c === input.row_counts![i]);
        if (!sameCounts) {
            const resized = setRowCount(
                next,
                spots,
                input.row_counts.length,
                env,
            );
            if (!resized)
                return {
                    refusal: invalid(
                        "row_counts",
                        `between 1 and ${maxRows} rows`,
                    ),
                };
            next = resized;
            const cur = rowsOf(next);
            if (cur && input.row_counts.length > 1) {
                const { sign } = rowFrame(next);
                const order = cur.list.map((_, i) => i);
                if (sign === -1) order.reverse();
                const list = cur.list.map((r) => ({ ...r }));
                order.forEach((rowIdx, pos) => {
                    list[rowIdx] = {
                        ...list[rowIdx]!,
                        count: input.row_counts![pos]!,
                    };
                });
                next = withRowsSet(next, { ...cur, list });
            }
        }
    } else if (input.rows !== undefined) {
        if (input.rows > maxRows)
            return { refusal: invalid("rows", `between 1 and ${maxRows}`) };
        if (input.rows !== (rowsOf(next)?.list.length ?? 1)) {
            const resized = setRowCount(next, spots, input.rows, env);
            if (!resized)
                return { refusal: invalid("rows", `between 1 and ${maxRows}`) };
            next = resized;
        }
    }

    if (input.row_spacing_steps !== undefined) {
        const cur = rowsOf(next);
        if (!cur)
            return {
                refusal: invalid(
                    "row_spacing_steps",
                    "requires rows > 1 on the line or arc",
                ),
            };
        if (!sameRounded(cur.apart / step, input.row_spacing_steps))
            next =
                LINE_ROWS.apart.set!(
                    next,
                    spots,
                    input.row_spacing_steps,
                    env,
                ) ?? next;
    }
    if (input.row_slant_steps !== undefined) {
        const cur = rowsOf(next);
        if (!cur)
            return {
                refusal: invalid(
                    "row_slant_steps",
                    "requires rows > 1 on the line or arc",
                ),
            };
        if (!sameRounded((cur.slant ?? 0) / step, input.row_slant_steps))
            next =
                LINE_ROWS.slant.set!(next, spots, input.row_slant_steps, env) ??
                next;
    }
    if (input.row_direction !== undefined) {
        const cur = rowsOf(next);
        if (!cur)
            return {
                refusal: invalid(
                    "row_direction",
                    "requires rows > 1 on the line or arc",
                ),
            };
        const offered = LINE_ROWS.go.options(next, spots).map((o) => o.value);
        if (!offered.includes(input.row_direction))
            return {
                refusal: invalid(
                    "row_direction",
                    `one of ${offered.join(", ")}`,
                ),
            };
        if ((cur.go ?? "slide") !== input.row_direction)
            next = LINE_ROWS.go.pick(next, spots, input.row_direction, env);
    }

    return { params: carryPivot(p, next) };
}

/** The edited params, plus which ends the agent moved and whether dropping one merged it */
interface Edited extends EndsMoved {
    params: unknown;
    /** Who goes where asked for instead of a shape change (`WHO_KEYS`) */
    who?: Pick<FlatEdit, (typeof WHO_KEYS)[number]>;
}

/**
 * Who goes where asked for, which goes on its own as the person's controls for it do, or null
 * when none is
 */
function whoGoesWhereOf(
    input: FlatEdit,
    box: PlacedBox,
): Edited | { refusal: CommandRefusal } | null {
    const asked = WHO_KEYS.filter((key) => input[key] !== undefined);
    if (asked.length === 0) return null;
    const other = EDIT_KEYS.find(
        (key) =>
            !(WHO_KEYS as readonly string[]).includes(key) &&
            input[key] !== undefined,
    );
    if (asked.length > 1 || other)
        return {
            refusal: invalid(
                asked[1] ?? other!,
                `${asked[0]} on its own: make other changes in another call`,
            ),
        };
    return {
        params: box.params,
        asked: {},
        who: {
            order: input.order,
            recalculate: input.recalculate,
            assignment: input.assignment,
        },
    };
}

/**
 * Apply all requested edits to `box.params` using the shape tool's own functions. Parameters
 * passed back as `list_shapes` shows them are skipped (`changedOnly`); the rest apply in this
 * order, each the way the person's control for it does: spacing unlocked, ends or points, closing,
 * sweep, stretch, radius, width, depth, arc ends, fill mode, columns/rows, Rows menu, spacing
 * lock and spacing, flip, rotation, center.
 */
// eslint-disable-next-line max-lines-per-function, complexity
function applyEdits(
    box: PlacedBox,
    given: EditShapeParams,
    field: FieldProperties,
): Edited | { refusal: CommandRefusal } {
    const kind = agentKindOf(box);
    if (!EDIT_KEYS.some((key) => given[key] !== undefined))
        return {
            refusal: invalid(
                "shape",
                "at least one shape parameter to change (such as center, spacing_steps, rotation_degrees, radius_steps, columns, rows, sweep_degrees or ends)",
            ),
        };
    const listed = describeShapeParams(box, field);
    // A line or arc listed without rows has one
    const input = changedOnly(
        flatRows(given) as FlatEdit,
        flatRows(
            kind === "line" || kind === "arc" ? { rows: 1, ...listed } : listed,
        ),
    );
    const fieldError = validateFieldsForKind(input, kind);
    if (fieldError) return { refusal: fieldError };
    const who = whoGoesWhereOf(input, box);
    if (who) return who;
    let moved: EndsMoved = { asked: {} };

    const step = field.pixelsPerStep;
    const spots = box.spots;
    const env = exactToolEnv(field);
    let next: unknown = box.params;

    // 0. If unlocking spacing to "fit", unlock before end drags so the end can stretch freely
    if (
        (kind === "line" || kind === "arc") &&
        input.spacing_mode === "fit" &&
        (next as LineParams).spacing.mode !== "fit"
    ) {
        next = pickChoice(
            box.kind,
            next as LineParams,
            spots,
            "spacing",
            "fit",
            env,
        );
    }

    // 1. Line / Arc points, ends, closing
    if (kind === "line") {
        let lp = next as LineParams;
        if (input.points !== undefined) {
            const samePoints =
                input.points.length === lp.points.length &&
                input.points.every((q, i) => {
                    const isSmooth = lp.points[i]!.tension > 0;
                    return (
                        sameStepPoint(field, lp.points[i]!, q) &&
                        Boolean(q.smooth) === isSmooth
                    );
                });
            if (!samePoints) {
                const pts: LinePoint[] = input.points.map((q) => ({
                    ...toFieldPoint(field, q),
                    tension: q.smooth ? SMOOTH : 0,
                }));
                if (isClosed(lp) && pts.length < 3 && input.closed !== false)
                    return {
                        refusal: invalid(
                            "points",
                            "at least 3 points for a closed line",
                        ),
                    };
                const updated: LineParams = { ...lp, points: pts };
                lp =
                    updated.spacing.mode === "keep" &&
                    !(input.closed === true && !isClosed(updated))
                        ? carryPivot(
                              lp,
                              keptInterval(
                                  updated,
                                  drawnSpots(updated, spots),
                                  env,
                              ),
                          )
                        : carryPivot(lp, updated);
            }
        }
        if (input.start !== undefined || input.end !== undefined) {
            const dragged = dragLineEnds(
                lp,
                spots,
                input,
                field,
                env,
                box.kind,
            );
            if ("refusal" in dragged) return dragged;
            ({ params: lp, ...moved } = dragged);
        }
        if (input.closed !== undefined) {
            if (input.closed && !isClosed(lp)) {
                if (lp.points.length < 3)
                    return {
                        refusal: invalid(
                            "closed",
                            "closing a line requires at least 3 points",
                        ),
                    };
                lp = pickChoice(box.kind, lp, spots, "ends", "closed", env);
            } else if (!input.closed && isClosed(lp)) {
                lp = pickChoice(box.kind, lp, spots, "ends", "open", env);
            }
        }
        next = lp;
    } else if (kind === "arc") {
        let ap = next as LineParams;
        if (input.start !== undefined || input.end !== undefined) {
            const dragged = dragArcEnds(ap, spots, input, field, env, box.kind);
            if ("refusal" in dragged) return dragged;
            ({ params: ap, ...moved } = dragged);
        }
        if (
            input.sweep_degrees !== undefined &&
            !sameRounded(bendOf(ap), input.sweep_degrees)
        ) {
            const wantSign = Math.sign(input.sweep_degrees) || 1;
            const curSign = Math.sign(bendOf(ap)) || 1;
            if (wantSign !== curSign) ap = carryPivot(ap, flippedArc(ap));
            ap =
                setKindParam(
                    box.kind,
                    ap,
                    spots,
                    "bend",
                    Math.abs(input.sweep_degrees),
                    env,
                ) ?? ap;
        }
        if (
            input.stretch !== undefined &&
            !sameRounded(arcStretch(ap) ?? 1, input.stretch)
        ) {
            ap = carryPivot(
                ap,
                keptInterval(
                    withStretch(ap, input.stretch),
                    drawnSpots(ap, spots),
                    env,
                ),
            );
        }
        if (input.radius_steps !== undefined) {
            const g = arcGuide(ap);
            if (!g || !sameRounded(g.rx / step, input.radius_steps))
                ap = carryPivot(
                    ap,
                    keptInterval(
                        withArcRadius(ap, input.radius_steps * step),
                        drawnSpots(ap, spots),
                        env,
                    ),
                );
        }
        if (input.width_steps !== undefined) {
            const fp = arcFootprint(ap);
            if (!fp || !sameRounded(fp.width / step, input.width_steps))
                ap =
                    setKindParam(
                        box.kind,
                        ap,
                        spots,
                        "width",
                        input.width_steps,
                        env,
                    ) ?? ap;
        }
        if (input.depth_steps !== undefined) {
            const fp = arcFootprint(ap);
            if (!fp || !sameRounded(fp.depth / step, input.depth_steps))
                ap =
                    setKindParam(
                        box.kind,
                        ap,
                        spots,
                        "depth",
                        input.depth_steps,
                        env,
                    ) ?? ap;
        }
        if (input.ends !== undefined && arcEnds(ap) !== input.ends) {
            ap = pickChoice(box.kind, ap, spots, "ends", input.ends, env);
        }
        next = ap;
    }

    // 2. Fill mode (closed shapes)
    if (input.mode !== undefined) {
        const closed = closedOf(box.kind, next, spots);
        if (!closed)
            return {
                refusal: invalid(
                    "mode",
                    "only supported on a box, circle, or closed line/arc",
                ),
            };
        if (!closed.modes.includes(input.mode))
            return {
                refusal: invalid(
                    "mode",
                    `one of ${closed.modes.join(", ")} for a ${kind}`,
                ),
            };
        if (closed.distribution(next, spots).mode !== input.mode) {
            const dist = closed.startMode(next, spots, input.mode);
            next = carryPivot(
                next,
                closed.withDistribution(next, spots, dist, env),
            );
        }
    }

    // A spread laid out again: Reshuffle, or a seed typed
    if (input.reshuffle !== undefined || input.seed !== undefined) {
        if (input.reshuffle !== undefined && input.seed !== undefined)
            return { refusal: invalid("seed", "seed or reshuffle, not both") };
        const spread =
            input.seed !== undefined
                ? withSeed(box.kind, next, spots, input.seed, env)
                : reshuffle(box.kind, next, spots, env);
        if (spread === null)
            return {
                refusal: invalid(
                    input.seed !== undefined ? "seed" : "reshuffle",
                    "a shape filled as a spread (mode: spread)",
                ),
            };
        next = carryPivot(next, spread);
    }

    // 3. Box columns & rows
    if (kind === "box") {
        let bp = next as BoxParams;
        if (input.columns !== undefined || input.rows !== undefined) {
            if (isSpread(bp))
                return {
                    refusal: invalid(
                        input.columns !== undefined ? "columns" : "rows",
                        "only on a box in files or outline mode",
                    ),
                };
            if (input.columns !== undefined) {
                if (input.columns > spots)
                    return {
                        refusal: invalid(
                            "columns",
                            `at most ${spots}, the shape's spot count`,
                        ),
                    };
                if (input.columns !== acrossOf(bp, spots))
                    bp = carryPivot(
                        bp,
                        withFiles(bp, spots, input.columns, env),
                    );
                if (input.rows !== undefined) {
                    const actualRows = ranksOf(bp, spots);
                    if (actualRows !== input.rows)
                        return {
                            refusal: invalid(
                                "rows",
                                `${input.columns} columns of ${spots} spots make ${actualRows} rows`,
                            ),
                        };
                }
            } else if (input.rows !== undefined) {
                if (input.rows > spots)
                    return {
                        refusal: invalid(
                            "rows",
                            `at most ${spots}, the shape's spot count`,
                        ),
                    };
                if (input.rows !== ranksOf(bp, spots)) {
                    const candidate = withRanks(bp, spots, input.rows, env);
                    if (ranksOf(candidate, spots) !== input.rows)
                        return {
                            refusal: invalid(
                                "rows",
                                `rows that ${spots} spots fill, front to back`,
                            ),
                        };
                    bp = carryPivot(bp, candidate);
                }
            }
        }
        next = bp;
    }

    // 4. Line / Arc Rows menu
    if (kind === "line" || kind === "arc") {
        const rowResult = applyLineRows(
            next as LineParams,
            spots,
            input,
            field,
        );
        if ("refusal" in rowResult) return rowResult;
        next = rowResult.params;
    }

    // 5. Spacing, depth (box), radius (circle), spacing_mode (line/arc)
    if (kind === "line" || kind === "arc") {
        let lp = next as LineParams;
        if (
            input.spacing_mode !== undefined &&
            lp.spacing.mode !== input.spacing_mode
        ) {
            lp = pickChoice(
                box.kind,
                lp,
                spots,
                "spacing",
                input.spacing_mode,
                env,
            );
        }
        if (
            input.spacing_steps !== undefined &&
            !sameRounded(
                lineInterval(lp, drawnSpots(lp, spots)) / step,
                input.spacing_steps,
            )
        ) {
            const spaced = setKindParam(
                box.kind,
                lp,
                spots,
                "interval",
                input.spacing_steps,
                env,
            );
            if (!spaced)
                return {
                    refusal: invalid("spacing_steps", "at least 0.5 steps"),
                };
            lp = spaced;
        }
        next = lp;
    } else if (kind === "circle") {
        let cp = next as CircleParams;
        if (
            input.radius_steps !== undefined &&
            !sameRounded(radiusOf(cp, spots) / step, input.radius_steps)
        ) {
            const rPx = input.radius_steps * step;
            const unitR = radiusOf({ ...cp, interval: 1 }, spots);
            const interval = unitR > 0 ? rPx / unitR : 2 * rPx;
            // Keep the circle's center fixed, matching dragRadius
            cp = carryPivot(cp, { ...cp, interval });
        } else if (
            input.spacing_steps !== undefined &&
            !sameRounded(cp.interval / step, input.spacing_steps)
        ) {
            cp =
                setKindParam(
                    box.kind,
                    cp,
                    spots,
                    "interval",
                    input.spacing_steps,
                    env,
                ) ?? cp;
        }
        next = cp;
    } else if (kind === "box") {
        let bp = next as BoxParams;
        if (
            input.spacing_steps !== undefined &&
            !sameRounded(bp.across / step, input.spacing_steps)
        )
            bp = carryPivot(
                bp,
                withBoxSpacing(
                    bp,
                    "across",
                    input.spacing_steps,
                    spots,
                    env,
                    true,
                ),
            );
        if (
            input.depth_steps !== undefined &&
            !sameRounded(bp.deep / step, input.depth_steps)
        )
            bp = carryPivot(
                bp,
                withBoxSpacing(bp, "deep", input.depth_steps, spots, env, true),
            );
        next = bp;
    } else if (kind === "group") {
        let gp = next as GroupParams;
        if (input.spacing_steps !== undefined) {
            const cur = groupInterval(gp);
            if (cur === null || !sameRounded(cur / step, input.spacing_steps)) {
                const scaled = withGroupInterval(
                    gp,
                    input.spacing_steps * step,
                    env,
                );
                if (!scaled)
                    return {
                        refusal: invalid(
                            "spacing_steps",
                            "group has fewer than 2 distinct spots to scale",
                        ),
                    };
                gp = carryPivot(gp, scaled);
            }
        }
        next = gp;
    }

    // 6. Flip, rotation, center
    if (input.flip !== undefined) {
        next = flipShape(
            box.kind,
            next,
            spots,
            input.flip === "horizontal" ? "across" : "deep",
            pivotOf(next),
            env,
        );
    }
    if (input.rotation_degrees !== undefined) {
        const curDegrees = rotationDegrees(shapeTurn(box.kind, next, spots));
        if (!sameAngleDegrees(curDegrees, input.rotation_degrees)) {
            next = turnShape(
                box.kind,
                next,
                spots,
                input.rotation_degrees * DEGREE,
                pivotOf(next),
                env,
            );
        }
    }
    if (input.center !== undefined) {
        // For an arc, `center` is its circle/ellipse center, matching `place_shape` and `list_shapes`
        const currentCenter =
            kind === "arc"
                ? (arcGuide(next as LineParams)?.center ??
                  box.kind.frameOf(next, spots).center)
                : box.kind.frameOf(next, spots).center;
        if (!sameStepPoint(field, currentCenter, input.center)) {
            const want = toFieldPoint(field, input.center);
            const delta: XY = {
                x: want.x - currentCenter.x,
                y: want.y - currentCenter.y,
            };
            if (Math.hypot(delta.x, delta.y) > 1e-9) {
                next = carryPivot(next, box.kind.move(next, spots, delta, env));
            }
        }
    }

    return { params: next, ...moved };
}

/**
 * Warnings for ends the agent moved that stand somewhere other than where it asked after the
 * whole edit (`shapeParams`, so they agree with the result's `shape_params`): the end handle's
 * drag limits where an end can go, and later changes in the same call move it too. Plus one for
 * an end dropped on the other end, which merged into it (#1667).
 */
function endWarnings(
    { asked, merged }: EndsMoved,
    shapeParams: Record<string, unknown>,
): CommandWarning[] {
    const moved = (["start", "end"] as const).flatMap(
        (end): CommandWarning[] => {
            const want = asked[end];
            const at = shapeParams[end] as StepPoint | undefined;
            if (!want || !at) return [];
            const off = Math.hypot(
                at.x_steps - want.x_steps,
                at.y_steps - want.y_steps,
            );
            if (off <= LANDED_TOLERANCE_STEPS) return [];
            return [
                {
                    code: "end_moved",
                    message: tolgee.t("commands.editShape.warnings.endMoved", {
                        end,
                        distance: roundSteps(off),
                        x: at.x_steps,
                        y: at.y_steps,
                    }),
                },
            ];
        },
    );
    if (merged === "closed")
        moved.push({
            code: "line_closed",
            message: tolgee.t("commands.editShape.warnings.lineClosed"),
        });
    if (merged === "dropped")
        moved.push({
            code: "end_merged",
            message: tolgee.t("commands.editShape.warnings.endMerged"),
        });
    return moved;
}

/** Where the edit is read: the members' moves into the shape come from `start` (none at Home) */
interface LayOutAt {
    readonly ctx: CommandContext;
    readonly resolver: Pick<Resolver, "positionAt">;
    readonly beat: number;
    readonly start: number | null;
    readonly shapeCtx: ShapeContext;
}

const noMoveHere = (param: string): CommandRefusal =>
    refuse("edit_refused", tolgee.t("commands.editShape.noMoveHere"), {
        param,
    });

/**
 * Where the members come from in the move into `box` (`placedSources`), read from the show: their
 * positions at `start`, and their places along the placed Lines standing there
 */
async function comingInto(
    box: PlacedBox,
    { ctx, resolver, beat, start }: LayOutAt,
): Promise<PlacedComing> {
    const ids = box.recipe.members.map((m) => m.marcherId);
    const positionsAt = (at: number) =>
        new Map(
            ids.map((id) => {
                const [x, y] = editingPositionAt(resolver, id, at);
                return [id, { x, y }] as const;
            }),
        );
    const origins = start === null ? new Map<number, XY>() : positionsAt(start);
    const rows = await getMarcherRowsIncludingItems({ db: ctx.db });
    return {
        origins,
        sources: assignMarchersOf({
            ids,
            marchers: rows.map(dbMarcherToMarcher),
            at: positionsAt(beat),
            from: origins,
            lines:
                start === null
                    ? []
                    : await readPlacedShapesAt(ctx.db, start, resolver),
        }),
    };
}

/**
 * Picks by hand on `box`, in order, as picking on the shape saves them: each performer takes its
 * spot and whoever stood there takes the old one; the shape is By hand afterwards
 */
function pickedByHand(
    box: PlacedBox,
    picks: NonNullable<FlatEdit["assignment"]>,
    shapeCtx: ShapeContext,
):
    | ({ order: OrderChoice } & ReturnType<typeof liveTargets>)
    | { refusal: CommandRefusal } {
    const members = new Set(box.recipe.members.map((m) => m.marcherId));
    const strangers = picks
        .map((a) => a.performer)
        .filter((id) => !members.has(id));
    if (strangers.length > 0)
        return {
            refusal: refuse(
                "not_found",
                tolgee.t("commands.refusals.notFound", {
                    param: "assignment.performer",
                }),
                { param: "assignment.performer", ids: strangers },
            ),
        };
    if (picks.some((a) => a.spot >= box.spots))
        return {
            refusal: invalid(
                "assignment.spot",
                `a spot from 0 to ${box.spots - 1}`,
            ),
        };
    const slots = pairedSlots(
        new Map(box.recipe.members.map((m) => [m.marcherId, m.slot])),
        picks.map((a) => [a.performer, a.spot] as const),
    );
    return {
        order: "hand",
        ...liveTargets(
            withSlots(box, slots),
            box.params,
            shapeCtx,
            false,
            undefined,
            "hand",
        ),
    };
}

/**
 * Each member's spot after the edit and who goes where it's saved with: kept on its spot for a
 * shape change, or laid out again as the person's Who goes where menu, Recalculate or picking by
 * hand lays it out (`placedWhoGoesWhere.ts`)
 */
// eslint-disable-next-line complexity
async function laidOut(
    { params, who }: Edited,
    box: PlacedBox,
    at: LayOutAt,
): Promise<
    | ({ order: OrderChoice } & ReturnType<typeof liveTargets>)
    | { refusal: CommandRefusal }
> {
    const { shapeCtx } = at;
    if (!who) {
        const order = placedOrderChoice(box);
        return {
            order,
            ...liveTargets(box, params, shapeCtx, false, undefined, order),
        };
    }
    const choice =
        who.order === undefined ? undefined : orderChoiceOfAgent(who.order);
    // By hand: picks made, or everyone kept where they stand, as picking on the shape saves them
    if (who.assignment || choice === "hand")
        return at.start === null
            ? { refusal: noMoveHere(who.assignment ? "assignment" : "order") }
            : pickedByHand(box, who.assignment ?? [], shapeCtx);
    if (who.recalculate) {
        if (at.start === null) return { refusal: noMoveHere("recalculate") };
        if (box.kind.asIs)
            return {
                refusal: invalid(
                    "recalculate",
                    "a shape that isn't a group: a group's performers stay where they were grouped",
                ),
            };
        if (placedOrderChoice(box) === "hand")
            return {
                refusal: invalid(
                    "recalculate",
                    "a shape whose order isn't by_hand: by_hand keeps its picks, so set another order",
                ),
            };
        if (box.recipe.members.length < box.spots)
            return {
                refusal: invalid(
                    "recalculate",
                    "a shape with no empty spots: set columns or rows to lay it out again",
                ),
            };
    }
    const coming = await comingInto(box, at);
    if (choice !== undefined) {
        const why = placedOrderRefusal(box, choice, coming.sources);
        if (why) return { refusal: orderRefusalFor("order", box.kind, why) };
        return {
            order: choice,
            ...reorderPlaced(box, choice, shapeCtx, coming),
        };
    }
    // Recalculate: unchanged when it puts everyone where they stand
    const order = placedOrderChoice(box);
    return {
        order,
        members:
            recalculatePlaced(box, shapeCtx, coming) ??
            liveTargets(box, params, shapeCtx).members,
        spots: box.spots,
    };
}

/** Builds the edited shape, checks it, and writes it as one undo step */
// eslint-disable-next-line max-lines-per-function, complexity
async function runEditShape(
    input: EditShapeParams,
    ctx: CommandContext,
): Promise<CommandResult> {
    const resolved = await resolveWhen(input.when, ctx.db);
    if ("refusal" in resolved) return resolved.refusal;
    const target = targetOf(resolved);
    const plan = planCanvasEdit(resolved.state);
    if (!plan.ok) return timelineRefusal(plan.error);

    const revision = ctx.revisionAtStart ?? showRevision();
    await timelineResolverSettled();
    const resolver = useTimelineResolverStore.getState().resolver;
    if (!resolver) return timelineRefusal(new TimelineNotReadyError());

    const boxes = await readPlacedShapesAt(ctx.db, plan.beat, resolver);
    const box = boxes.find((b) => b.recipe.id === input.shape);
    if (!box)
        return refuse(
            "not_found",
            tolgee.t("commands.refusals.notFound", { param: "shape" }),
            { param: "shape", ids: [input.shape] },
        );

    const field = await queryClient.fetchQuery(fieldPropertiesQueryOptions());
    const edited = applyEdits(box, input, field);
    if ("refusal" in edited) return edited.refusal;

    const { selection } = resolved.state;
    const counts =
        selection.kind === "range" ? selection.end - selection.start : null;
    const shapeCtx = shapeContextAt(field, counts);
    const start = selection.kind === "range" ? selection.start : null;
    const laid = await laidOut(edited, box, {
        ctx,
        resolver,
        beat: plan.beat,
        start,
        shapeCtx,
    });
    if ("refusal" in laid) return laid.refusal;
    const { order, members: targets, spots } = laid;
    const orderFields = recipeOrderFields(box, order);

    const memberIds = targets.map((m) => m.marcherId);
    const nextStoredParams = { ...(edited.params as object), spots };
    // The shape as it stands after the edit, as list_shapes would show it
    const shapeParams = describeShapeParams(
        {
            ...box,
            params: nextStoredParams,
            spots,
            recipe: { ...box.recipe, ...orderFields },
        },
        field,
    );
    const landedWarnings = endWarnings(edited, shapeParams);
    const carried = carriedOnto(plan, box);
    const paramsChanged = !sameParamsApprox(
        nextStoredParams,
        box.recipe.params,
    );
    const orderChanged = order !== placedOrderChoice(box);
    const placement: ShapePlacement = {
        recipe: {
            ...box.recipe,
            params: nextStoredParams,
            ...orderFields,
        },
        members: targets,
        replaces: box.recipe,
        setAll: carried && (paramsChanged || orderChanged),
    };

    const atNow = (id: number): XY | undefined => {
        try {
            const [x, y] = editingPositionAt(resolver, id, plan.beat);
            return { x, y };
        } catch {
            return undefined;
        }
    };

    // Unchanged edit writes nothing, even if a member is locked or partly Held
    if (
        !paramsChanged &&
        !orderChanged &&
        nobodyMovesIn(placement, atNow, memberIds)
    )
        return succeed(tolgee.t("commands.editShape.unchanged"), {
            target,
            changed: { marchers: [], shapes: [] },
            shape_params: shapeParams,
            ...(landedWarnings.length > 0 ? { warnings: landedWarnings } : {}),
            ...(ctx.dryRun ? { dryRun: true } : {}),
        });

    const lockedItems = await lockedItemMarcherIdsInTransaction(
        ctx.db as unknown as DbTransaction,
        memberIds,
    );
    if (lockedItems.size > 0)
        return refuse("locked", tolgee.t("commands.refusals.locked"), {
            param: "shape",
            ids: [...lockedItems].sort((a, b) => a - b),
            idsKind: "m",
        });

    const basicLocked = withoutLockedMarchers(
        plan.target,
        memberIds.map((marcherId) => ({ marcherId })),
    ).locked;
    if (basicLocked.length === memberIds.length)
        return shapeMemberRefusal(
            timelineRefusal(basicLockedRefusal(basicLocked)),
        );
    const editing = memberIds.filter((id) => !basicLocked.includes(id));
    const nobodyMoves = nobodyMovesIn(placement, atNow, editing);

    if (carried && nobodyMoves && basicLocked.length > 0)
        return shapeMemberRefusal(
            timelineRefusal(basicLockedRefusal(basicLocked)),
        );

    const heldRefusal = await partlyHeldRefusal(ctx.db, memberIds, plan);
    if (heldRefusal) return heldRefusal;

    // Validate resulting spots & step sizes, matching `place_shape`
    const slots = box.kind.shape.generate(edited.params, spots, shapeCtx);
    const bySlot = new Map(targets.map((t) => [t.slot, t.marcherId]));
    const walks = targets.map((t) => {
        const origin =
            start !== null
                ? (() => {
                      const [fx, fy] = editingPositionAt(
                          resolver,
                          t.marcherId,
                          start,
                      );
                      return { x: fx, y: fy };
                  })()
                : (atNow(t.marcherId) ?? { x: t.x, y: t.y });
        return {
            id: t.marcherId,
            from: origin,
            to: { x: t.x, y: t.y },
            slot: t.slot,
        };
    });
    const issues = [
        ...validateSlots(slots, shapeCtx),
        ...validateStepSizes(
            walks,
            walks.map((w) => w.slot),
            shapeCtx,
        ),
    ].flatMap((issue) =>
        issue.code
            ? [
                  {
                      code: issue.code,
                      marcherIds: [
                          ...new Set(
                              (issue.slots ?? []).flatMap((slot) => {
                                  const id = bySlot.get(slot);
                                  return id === undefined ? [] : [id];
                              }),
                          ),
                      ].sort((a, b) => a - b),
                  },
              ]
            : [],
    );

    const planWarnings: CommandWarning[] = [
        ...landedWarnings,
        ...warningFor(
            "expert_moves_here",
            "commands.warnings.expertMovesHere",
            basicLocked,
        ),
        ...issues.flatMap((issue) =>
            SHAPE_ISSUE_KEYS[issue.code]
                ? warningFor(
                      issue.code,
                      SHAPE_ISSUE_KEYS[issue.code]!,
                      issue.marcherIds.filter(
                          (id) => !basicLocked.includes(id),
                      ),
                  )
                : [],
        ),
    ];
    const withWarnings = (warnings: CommandWarning[]) =>
        warnings.length > 0 ? { warnings } : {};
    const kindName = agentKindOf(box);

    if (ctx.dryRun)
        return succeed(
            tolgee.t("commands.editShape.summaryDryRun", {
                kind: kindName,
                count: nobodyMoves ? 0 : editing.length,
            }),
            {
                target,
                changed: {
                    marchers: nobodyMoves ? [] : editing,
                    // A carried edit writes a new copy whose shape id isn't assigned yet
                    ...(placement.setAll || (carried && !nobodyMoves)
                        ? {}
                        : { shapes: [box.recipe.id] }),
                },
                shape_params: shapeParams,
                dryRun: true,
                ...withWarnings(planWarnings),
            },
        );

    // Recipe-only edit on the shape's own move (nobody moves and not carried onto a later page):
    // write directly in one transaction so we never open a no-op move transaction before it.
    if (nobodyMoves && !placement.setAll) {
        const outcome = await writeStep(ctx, "editShapeRecipe", async (tx) =>
            saveShapeRecipeInTransaction({
                tx,
                timelineId: box.recipe.timelineId,
                recipe: placement.recipe,
                members: placement.members,
                replaces: box.recipe.id,
            }),
        );
        if ("refusal" in outcome) return outcome.refusal;
        invalidatePlacedBoxes();
        return succeed(
            tolgee.t("commands.editShape.summary", {
                kind: kindName,
                count: 0,
            }),
            {
                target,
                changed: { marchers: [], shapes: [outcome.result] },
                shape_params: shapeParams,
                ...withWarnings(planWarnings),
            },
        );
    }

    let written: PlacementWritten;
    try {
        written = await writePlacementIn(placement, {
            database: ctx.db,
            plan,
            keepPlayhead: true,
            quiet: true,
            beforeWrite: () => {
                if (showRevision() !== revision) throw new ChangedSinceRead();
            },
        });
    } catch (error) {
        if (ctx.committed()) throw error;
        if (error instanceof ChangedSinceRead)
            return refuse(
                "stale_revision",
                tolgee.t("commands.refusals.changedWhilePlanning"),
            );
        return shapeMemberRefusal(timelineRefusal(error));
    }
    if (!ctx.committed()) {
        // Nothing was written: the shape stands as it was
        const before = describeShapeParams(box, field);
        return succeed(tolgee.t("commands.editShape.unchanged"), {
            target,
            changed: { marchers: [], shapes: [] },
            shape_params: before,
            ...withWarnings(endWarnings({ asked: edited.asked }, before)),
        });
    }
    await timelineResolverSettled();
    const changed = changedMarchers(written.result);
    const skipped = written.result?.skipped?.marcherIds ?? [];
    const warnings = [
        ...planWarnings,
        ...warningFor("kept_in_move", "commands.warnings.keptInMove", skipped),
        ...warningFor(
            "not_in_shape",
            "commands.placeShape.warnings.notInShape",
            written.leftOut,
        ),
    ];
    return succeed(
        tolgee.t("commands.editShape.summary", {
            kind: kindName,
            count: changed.length,
        }),
        {
            target,
            changed: {
                marchers: changed,
                ...(written.recipeId !== undefined
                    ? { shapes: [written.recipeId] }
                    : {}),
            },
            shape_params: shapeParams,
            ...withWarnings(warnings),
        },
    );
}

export const editShapeCommand: CommandDefinition<EditShapeParams> = {
    id: "editShape",
    params,
    writes: true,
    forAgents: {
        name: "edit_shape",
        titleKey: "commands.editShape.title",
        descriptionKey: "commands.editShape.description",
        destructive: true,
        idempotent: false,
    },
    stepLabel: () => tolgee.t("commands.editShape.step"),
    stepPage: ({ when }) => ("page" in when ? when.page : null),
    run: runEditShape,
};
