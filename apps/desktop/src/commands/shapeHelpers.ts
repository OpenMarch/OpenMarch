import { z } from "zod";
import { FieldProperties, type Resolver } from "@openmarch/core";
import { schema } from "@/global/database/db";
import { encodeId, encodeIds } from "@/agents/agentIds";
import {
    readAllShapeRecipes,
    type StoredShapeRecipe,
} from "@/db-functions/shapeRecipes";
import { readTimelineEndBeats } from "@/db-functions/timelines";
import {
    hasHeldMarksTable,
    readHeldMarks,
} from "@/db-functions/timelineHeldArrival";
import type { TimelineMoveResult } from "@/db-functions/timelineMoves";
import type { DbConnection, DbTransaction } from "@/db-functions/types";
import type { CanvasEditPlan } from "@/timeline/timelineCoordinateWrites";
import { TimelineEditRefusedError } from "@/timeline/timelineEditRefusals";
import {
    editingPositionAt,
    type IsolationPlan,
} from "@/timeline/timelineIsolationPlan";
import { arcTool } from "@/shapes/arc/arcTool";
import {
    arcEnds,
    arcFootprint,
    arcGuide,
    arcStretch,
    bendOf,
} from "@/shapes/arc/arcGeometry";
import { boxTool } from "@/shapes/box/boxTool";
import {
    acrossOf,
    boxDistribution,
    ranksOf,
    type BoxParams,
} from "@/shapes/box/boxGeometry";
import { circleTool } from "@/shapes/circle/circleTool";
import {
    circleDistribution,
    radiusOf,
    type CircleParams,
} from "@/shapes/circle/circleGeometry";
import tolgee from "@/global/singletons/Tolgee";
import {
    choicesOn,
    type OrderChoice,
    type OrderRefusal,
} from "@/shapes/assign";
import { distributionOf } from "@/shapes/distribute/modes";
import { rotationDegrees } from "@/shapes/frame/frame";
import { groupTool } from "@/shapes/group/groupTool";
import {
    groupFrame,
    groupInterval,
    type GroupParams,
} from "@/shapes/group/groupGeometry";
import { lineTool } from "@/shapes/line/lineTool";
import {
    isClosed,
    lineInterval,
    type LineParams,
} from "@/shapes/line/lineGeometry";
import { drawnSpots, layRows, rowFrame } from "@/shapes/line/lineRows";
import { rowsOf } from "@/shapes/line/rowsParams";
import { boxesAt, type PlacedBox } from "@/shapes/placed/placedBox";
import { placedOrderChoice } from "@/shapes/placed/placedOrder";
import { partlyHeldAt } from "@/shapes/tool/shapePlacement";
import type { ToolEnv } from "@/shapes/tool/toolKind";
import type { XY } from "@/shapes/types";
import type { CommandRefusal } from "./result";
import { refuse } from "./runCommand";
import { timelineRefusal } from "./timelineRefusals";

/**
 * Shared helpers for the agent shape tools (`place_shape`, `list_shapes`, `edit_shape`,
 * `ungroup_shape`): reading placed shapes directly from `db` (never the UI's `usePlacedBoxStore`),
 * converting between field pixels and agent steps, and describing placed shapes in steps.
 */

export type AgentShapeKind = "box" | "circle" | "line" | "arc" | "group";

/** A point in steps from the field's center front, as agents give positions */
export const stepPointSchema = z
    .object({
        x_steps: z
            .number()
            .min(-500)
            .max(500)
            .describe(
                "Steps from the center (the 50 yard line) toward side 2.",
            ),
        y_steps: z
            .number()
            .min(-500)
            .max(500)
            .describe(
                "Steps from the front sideline toward the back (the front sideline is 0).",
            ),
    })
    .strict();

export type StepPoint = z.infer<typeof stepPointSchema>;

/** A line's control point in steps: a corner, or smooth */
export const linePointSchema = z
    .object({
        x_steps: z
            .number()
            .min(-500)
            .max(500)
            .describe(
                "Steps from the center (the 50 yard line) toward side 2.",
            ),
        y_steps: z
            .number()
            .min(-500)
            .max(500)
            .describe(
                "Steps from the front sideline toward the back (the front sideline is 0).",
            ),
        smooth: z
            .boolean()
            .optional()
            .describe(
                "True: the line curves smoothly through this point. False or left out: a corner.",
            ),
    })
    .strict();

/** Reads the open show's `FieldProperties`, or null if the field isn't set up yet. */
export async function readFieldProperties(
    conn: DbConnection | DbTransaction,
): Promise<FieldProperties | null> {
    const row = await conn
        .select({ json_data: schema.field_properties.json_data })
        .from(schema.field_properties)
        .get();
    return row ? new FieldProperties(JSON.parse(row.json_data)) : null;
}

/** Round a coordinate or measurement in steps/degrees cleanly without float noise */
export const roundSteps = (value: number): number =>
    Math.round(value * 1000) / 1000 || 0;

/** Whether `given` matches `actual`, either exact or equal to `roundSteps(actual)` as `list_shapes` reports it */
export const sameRounded = (actual: number, given: number): boolean =>
    Math.abs(actual - given) < 1e-9 || roundSteps(actual) === given;

const wrapDeg360 = (deg: number): number => ((deg % 360) + 360) % 360;

/** Whether `givenDeg` matches `actualDeg` modulo 360°, either exact or as `roundSteps` reports it */
export const sameAngleDegrees = (
    actualDeg: number,
    givenDeg: number,
): boolean => {
    const a = wrapDeg360(actualDeg);
    const g = wrapDeg360(givenDeg);
    const diff = Math.abs(a - g);
    return (
        Math.min(diff, 360 - diff) < 1e-6 ||
        wrapDeg360(roundSteps(a)) === wrapDeg360(g)
    );
};

/** A point in steps converted to field pixels */
export const toFieldPoint = (field: FieldProperties, pt: StepPoint): XY => ({
    x: field.centerFrontPoint.xPixels + pt.x_steps * field.pixelsPerStep,
    y: field.centerFrontPoint.yPixels - pt.y_steps * field.pixelsPerStep,
});

/** A point in field pixels converted to steps from the field's center front */
export const toStepPoint = (field: FieldProperties, pt: XY): StepPoint => ({
    x_steps: roundSteps(
        (pt.x - field.centerFrontPoint.xPixels) / field.pixelsPerStep,
    ),
    y_steps: roundSteps(
        (field.centerFrontPoint.yPixels - pt.y) / field.pixelsPerStep,
    ),
});

/** Whether `given` matches `actual` in field pixels, either exact or as `toStepPoint` reports it */
export const sameStepPoint = (
    field: FieldProperties,
    actual: XY,
    given: StepPoint,
): boolean => {
    const xSteps =
        (actual.x - field.centerFrontPoint.xPixels) / field.pixelsPerStep;
    const ySteps =
        (field.centerFrontPoint.yPixels - actual.y) / field.pixelsPerStep;
    return (
        sameRounded(xSteps, given.x_steps) && sameRounded(ySteps, given.y_steps)
    );
};

/** The exact headless `ToolEnv` for agent shape edits (no UI grid-snap or field-line pull) */
export const exactToolEnv = (field: FieldProperties): ToolEnv => ({
    stepPx: field.pixelsPerStep,
    snap: false,
    pull: false,
    constrain: false,
    gridSnap: (p) => p,
    hitRadius: 1,
});

/** The write found the show changed since the read */
export class ChangedSinceRead extends Error {
    constructor() {
        super("The show changed between reading positions and writing them");
        this.name = "ChangedSinceRead";
    }
}

/** The marchers a timeline write changed: homes and slots set */
export const changedMarchers = (
    written: TimelineMoveResult | undefined,
): number[] =>
    written
        ? [
              ...new Set([
                  ...written.homes,
                  ...written.slots.map((s) => s.marcherId),
              ]),
          ].sort((a, b) => a - b)
        : [];

/** The shape tool's checks as warnings naming marchers */
export const SHAPE_ISSUE_KEYS: Record<string, string> = {
    same_spot: "commands.placeShape.warnings.sameSpot",
    too_close: "commands.placeShape.warnings.tooClose",
    off_field: "commands.placeShape.warnings.offField",
    big_steps: "commands.placeShape.warnings.bigSteps",
};

/** The agent-facing kind name of a placed shape (`block` is shown to agents as `box`) */
export function agentKindOf(box: PlacedBox): AgentShapeKind {
    if (box.kind === boxTool) return "box";
    if (box.kind === circleTool) return "circle";
    if (box.kind === lineTool) return "line";
    if (box.kind === arcTool) return "arc";
    if (box.kind === groupTool) return "group";
    return "group";
}

/**
 * Attach `param: "shape"` to a member-level refusal (whose `ids`, if any, are marcher ids), so
 * `agentRefusal` encodes those ids as `m_` rather than `sh_`.
 */
export function shapeMemberRefusal(refusal: CommandRefusal): CommandRefusal {
    return {
        ...refusal,
        param: "shape",
        ...(refusal.ids === undefined ? {} : { idsKind: "m" as const }),
    };
}

/**
 * Refusal when `memberIds` are only partly Held at `plan`, matching `commitBox`'s up-front
 * `partlyHeldAt` check so edits and dry runs agree with the person's tool.
 */
export async function partlyHeldRefusal(
    db: DbConnection | DbTransaction,
    memberIds: readonly number[],
    plan: CanvasEditPlan,
): Promise<CommandRefusal | undefined> {
    if (memberIds.length < 2 || !(await hasHeldMarksTable(db)))
        return undefined;
    const marks = await readHeldMarks(db, memberIds);
    if (!partlyHeldAt(memberIds, plan, marks)) return undefined;
    return shapeMemberRefusal(
        timelineRefusal(
            new TimelineEditRefusedError("shapePartlyHeld", {
                marcherIds: [...memberIds].sort((a, b) => a - b),
            }),
        ),
    );
}

/** Pure reconstruction of placed shapes standing at `beat` from already-read DB snapshots */
export function placedShapesFromSnapshot(
    recipes: readonly StoredShapeRecipe[],
    ends: ReadonlyMap<number, number>,
    beat: number,
    resolver: Pick<Resolver, "positionAt">,
    /** An isolated move's plan to read its members from; left out, the one being edited */
    isolation?: IsolationPlan | null,
): PlacedBox[] {
    if (recipes.length === 0) return [];
    return boxesAt({
        recipes,
        endBeatOf: (id) => (id === null ? 0 : ends.get(id)),
        beat,
        positionOf: (id) => {
            try {
                const [x, y] = editingPositionAt(resolver, id, beat, isolation);
                return { x, y };
            } catch {
                return undefined;
            }
        },
    });
}

/**
 * Every placed shape standing at `beat`, read directly from `db` and `resolver` (never from the
 * UI's `usePlacedBoxStore`).
 */
export async function readPlacedShapesAt(
    db: DbConnection | DbTransaction,
    beat: number,
    resolver: Pick<Resolver, "positionAt">,
): Promise<PlacedBox[]> {
    const recipes = await readAllShapeRecipes(db);
    if (recipes.length === 0) return [];
    const ends = await readTimelineEndBeats(
        db,
        recipes.flatMap((r) => (r.timelineId === null ? [] : [r.timelineId])),
    );
    return placedShapesFromSnapshot(recipes, ends, beat, resolver);
}

/** Rows metadata in steps for a Line or Arc that has rows, or undefined for a single line */
function describeRows(
    p: LineParams,
    spots: number,
    step: number,
):
    | {
          count: number;
          per_row: number[];
          apart_steps: number;
          slant_steps: number;
          direction: "slide" | "follow" | "back" | "side";
      }
    | undefined {
    const rows = rowsOf(p);
    if (!rows) return undefined;
    const laid = layRows(p, spots);
    const { sign } = rowFrame(p);
    // Front to back (matching how row_counts is ordered and how the app numbers rows)
    const ordered = sign === 1 ? laid : [...laid].reverse();
    return {
        count: rows.list.length,
        per_row: ordered.map((r) => r.count),
        apart_steps: roundSteps(rows.apart / step),
        slant_steps: roundSteps((rows.slant ?? 0) / step),
        direction: rows.go ?? "slide",
    };
}

/** Arc parameters in steps and degrees */
function describeArcParams(
    p: LineParams,
    spots: number,
    field: FieldProperties,
): Record<string, unknown> {
    const step = field.pixelsPerStep;
    const g = arcGuide(p);
    const fp = arcFootprint(p);
    const rows = describeRows(p, spots, step);
    return {
        start: toStepPoint(field, p.points[0]!),
        end: toStepPoint(field, p.points[1]!),
        sweep_degrees: roundSteps(bendOf(p)),
        ends: arcEnds(p),
        ...(g
            ? {
                  center: toStepPoint(field, g.center),
                  radius_steps: roundSteps(g.rx / step),
              }
            : {}),
        ...(fp
            ? {
                  width_steps: roundSteps(fp.width / step),
                  depth_steps: roundSteps(fp.depth / step),
              }
            : {}),
        stretch: roundSteps(arcStretch(p) ?? 1),
        spacing_steps: roundSteps(lineInterval(p, drawnSpots(p, spots)) / step),
        spacing_mode: p.spacing.mode,
        rotation_degrees: roundSteps(p.turn ?? 0),
        ...(rows ? { rows } : {}),
    };
}

/**
 * Who goes where as agents name it (09-who-goes-where.md), in the menu's order: the person's Best
 * fit, Least travel, Keep order, Reverse order, Inside out, Zipper and Within sections. By hand is
 * set by picking (`edit_shape`'s assignment) and listed for a shape set that way.
 */
const AGENT_ORDERS = {
    best_fit: "fit",
    least_travel: "nearest",
    keep_order: "keep",
    reverse_order: "reverse",
    inside_out: "inside",
    zipper: "zipper",
    within_sections: "sections",
    by_hand: "hand",
} as const satisfies Record<string, OrderChoice>;

export type AgentOrder = keyof typeof AGENT_ORDERS;

export const agentOrderSchema = z.enum(
    Object.keys(AGENT_ORDERS) as [AgentOrder, ...AgentOrder[]],
);

/** An agent's order name as the shape tool's choice */
export const orderChoiceOfAgent = (order: AgentOrder): OrderChoice =>
    AGENT_ORDERS[order];

/** The shape tool's choice as agents name it */
export const agentOrderOf = (choice: OrderChoice): AgentOrder =>
    (Object.keys(AGENT_ORDERS) as AgentOrder[]).find(
        (k) => AGENT_ORDERS[k] === choice,
    )!;

/** The shape tools' refusal of a parameter, saying what it expects */
export const invalidParam = (param: string, expected: string): CommandRefusal =>
    refuse(
        "invalid_params",
        tolgee.t("commands.refusals.invalidParams", { param }),
        { param, expected },
    );

/** What an order needs of the performers, by why it doesn't fit them */
const ORDER_NEEDS: Record<OrderRefusal, string> = {
    noOrder: "performers who all stand in one placed line or arc",
    twoLines:
        "performers from one placed line or arc (these come from two: zipper fits them)",
    notTwoLines: "performers who all stand in exactly two placed lines or arcs",
    oneSection: "performers from at least two sections",
};

/**
 * `order` refused on a shape of `kind`: one its kind doesn't list (no `why`), or one that doesn't
 * fit the performers (`why`)
 */
export const orderRefusalFor = (
    param: string,
    kind: { readonly ordered?: boolean },
    why: OrderRefusal | "notOnKind" | null,
): CommandRefusal =>
    invalidParam(
        param,
        why && why !== "notOnKind"
            ? `an order that fits ${ORDER_NEEDS[why]}`
            : `one of ${choicesOn(kind).map(agentOrderOf).join(", ")} on this kind of shape`,
    );

/**
 * A placed shape's parameters in steps and degrees, matching the names `place_shape` /
 * `edit_shape` take, with who goes where (`order`) and a spread's seed
 */
export function describeShapeParams(
    box: PlacedBox,
    field: FieldProperties,
): Record<string, unknown> {
    const d = distributionOf(box.kind, box.params, box.spots);
    return {
        ...describeKindParams(box, field),
        ...(d?.mode === "spread" ? { seed: d.seed } : {}),
        order: agentOrderOf(placedOrderChoice(box)),
    };
}

/** A placed shape's own parameters, by its kind */
function describeKindParams(
    box: PlacedBox,
    field: FieldProperties,
): Record<string, unknown> {
    const step = field.pixelsPerStep;
    const spots = box.spots;
    if (box.kind === circleTool) {
        const p = box.params as CircleParams;
        return {
            center: toStepPoint(field, p.center),
            radius_steps: roundSteps(radiusOf(p, spots) / step),
            spacing_steps: roundSteps(p.interval / step),
            rotation_degrees: roundSteps(rotationDegrees(p.rotation)),
            mode: circleDistribution(p).mode,
        };
    }
    if (box.kind === boxTool) {
        const p = box.params as BoxParams;
        return {
            center: toStepPoint(field, p.center),
            columns: acrossOf(p, spots),
            rows: ranksOf(p, spots),
            spacing_steps: roundSteps(p.across / step),
            depth_steps: roundSteps(p.deep / step),
            rotation_degrees: roundSteps(rotationDegrees(p.rotation)),
            mode: boxDistribution(p).mode,
        };
    }
    if (box.kind === arcTool)
        return describeArcParams(box.params as LineParams, spots, field);
    if (box.kind === lineTool) {
        const p = box.params as LineParams;
        const rows = describeRows(p, spots, step);
        return {
            start: toStepPoint(field, p.points[0]!),
            end: toStepPoint(field, p.points[p.points.length - 1]!),
            points: p.points.map((q) => ({
                ...toStepPoint(field, q),
                ...(q.tension > 0 ? { smooth: true } : {}),
            })),
            spacing_steps: roundSteps(
                lineInterval(p, drawnSpots(p, spots)) / step,
            ),
            spacing_mode: p.spacing.mode,
            closed: isClosed(p),
            rotation_degrees: roundSteps(p.turn ?? 0),
            ...(rows ? { rows } : {}),
        };
    }
    const p = box.params as GroupParams;
    const frame = groupFrame(p);
    const interval = groupInterval(p);
    return {
        center: toStepPoint(field, p.center),
        width_steps: roundSteps((2 * frame.halfWidth) / step),
        depth_steps: roundSteps((2 * frame.halfDepth) / step),
        // A group with no gap between members has no spacing to show or pass back
        ...(interval === null
            ? {}
            : { spacing_steps: roundSteps(interval / step) }),
        rotation_degrees: roundSteps(rotationDegrees(p.rotation)),
    };
}

/** One placed shape as `list_shapes` returns it */
export function describePlacedShape(box: PlacedBox, field: FieldProperties) {
    return {
        id: encodeId("sh", box.recipe.id),
        kind: agentKindOf(box),
        members: encodeIds(
            "m",
            box.recipe.members.map((m) => m.marcherId),
        ),
        spots: box.spots,
        // Members are listed in spot order; with empty spots, which spot each stands on
        ...(box.recipe.members.length < box.spots
            ? { member_spots: box.recipe.members.map((m) => m.slot) }
            : {}),
        placed_at_beat: box.endBeat,
        params: describeShapeParams(box, field),
    };
}
