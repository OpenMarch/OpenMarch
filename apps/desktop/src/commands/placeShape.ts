import { z } from "zod";
import type { FieldProperties, Resolver } from "@openmarch/core";
import tolgee from "@/global/singletons/Tolgee";
import { queryClient } from "@/global/queryClient";
import { dbMarcherToMarcher } from "@/global/classes/Marcher";
import { idSchema } from "@/agents/agentIds";
import { showRevision } from "@/agents/showRevision";
import { getMarcherRowsIncludingItems } from "@/db-functions/marcher";
import { readShapeRecipesOf } from "@/db-functions/shapeRecipes";
import { rememberedOrderAt } from "@/db-functions/rememberedOrder";
import { readTimelineEndBeats } from "@/db-functions/timelines";
import { lockedItemMarcherIdsInTransaction } from "@/db-functions/lockedItems";
import type { DbTransaction } from "@/db-functions/types";
import { fieldPropertiesQueryOptions } from "@/hooks/queries/useFieldProperties";
import { fieldReferenceLines } from "@/field/fieldPlan";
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
    DRAWN_BEND,
    MAX_BEND,
    MIN_BEND,
    withBend,
    withEnds,
} from "@/shapes/arc/arcGeometry";
import { arcTool } from "@/shapes/arc/arcTool";
import { boxTool } from "@/shapes/box/boxTool";
import { filesBox, ranksOf } from "@/shapes/box/boxGeometry";
import { circleTool } from "@/shapes/circle/circleTool";
import { intervalFor, outlineCircle } from "@/shapes/circle/circleGeometry";
import { isClosed, type LineParams } from "@/shapes/line/lineGeometry";
import { lineTool, pivoted } from "@/shapes/line/lineTool";
import {
    assignMarchersOf,
    shapeContextAt,
} from "@/shapes/field/shapeFieldContext";
import {
    choicesOn,
    orderRefusal,
    type AssignMarcher,
    type MenuChoice,
} from "@/shapes/assign";
import { groupAt } from "@/shapes/group/groupGeometry";
import { groupTool } from "@/shapes/group/groupTool";
import { SMOOTH } from "@/shapes/line/lineGeometry";
import { GROUP_MIN, groupPlacement } from "@/shapes/placed/groupMarchers";
import { boxesAt } from "@/shapes/placed/placedBox";
import { planShape, type PlannedShape } from "@/shapes/tool/headlessPlacement";
import {
    nobodyMovesIn,
    standsAsPlaced,
    writePlacementIn,
    type PlacementWritten,
    type ShapePlacement,
} from "@/shapes/tool/shapePlacement";
import type { AnyToolKind } from "@/shapes/tool/toolKind";
import type { XY } from "@/shapes/types";
import { warningFor } from "./positionEdit";
import { refuse, succeed } from "./runCommand";
import {
    agentOrderSchema,
    ChangedSinceRead,
    changedMarchers,
    exactToolEnv,
    invalidParam,
    linePointSchema,
    orderChoiceOfAgent,
    orderRefusalFor,
    readPlacedShapesAt,
    SHAPE_ISSUE_KEYS,
    stepPointSchema,
    toFieldPoint,
} from "./shapeHelpers";
import { timelineRefusal } from "./timelineRefusals";
import { resolveWhen, targetOf, whenSchema } from "./when";
import { N_TO_5_HINT } from "./spacing";
import type { CommandRefusal, CommandResult, CommandWarning } from "./result";
import type { CommandContext, CommandDefinition } from "./types";

/**
 * **Place a shape** for agents (fork #1600): a circle, box, line or arc on the marchers an agent
 * names, written exactly as the person's Shape tool writes it when they press Place. The shape
 * opens already drawn from the agent's numbers (`planShape`), so who goes where (least travel, or
 * keeping order along a placed line) and the recipe are the tool's own; `writePlacementIn` then
 * writes the members' spots and saves the recipe (ADR 0006) in one undo step, so the person can
 * select and edit the shape like one they placed.
 *
 * Nothing is read from the screen or the person's timeline: the field from its properties, where
 * the marchers stand from the resolver at the `when` the agent names, placed shapes from `ctx.db`,
 * the marchers from the show. The write is quiet and checked against the show's revision from when
 * the call arrived, as every agent position edit is (`positionEdit.ts`).
 */

const rotation = z
    .number()
    .min(-360)
    .max(360)
    .optional()
    .describe(
        "Turns the shape clockwise as seen from above with the front sideline at the bottom, in degrees. 0 (default): square to the field.",
    );

const circle = z
    .object({
        kind: z.literal("circle"),
        center: stepPointSchema.describe("The circle's center."),
        radius_steps: z
            .number()
            .min(0.25)
            .max(500)
            .optional()
            .describe(
                "The circle's radius in steps, center to marcher. Give this or spacing_steps, not both.",
            ),
        spacing_steps: z
            .number()
            .min(0.5)
            .max(100)
            .optional()
            .describe(
                `Steps between neighbors around the circle (the circle's size follows from the count). 2 when neither this nor radius_steps is given. ${N_TO_5_HINT}`,
            ),
        rotation_degrees: rotation,
    })
    .strict()
    .describe(
        "A circle with the marchers spaced evenly around it, the first at the front.",
    );

const box = z
    .object({
        kind: z.literal("box"),
        center: stepPointSchema.describe("The box's center."),
        columns: z
            .number()
            .int()
            .min(1)
            .max(1000)
            .optional()
            .describe(
                "Marchers side to side (files). Rows follow from the count, a short last rank at the back. When left out, from `rows`, else as near a square as the count allows.",
            ),
        rows: z
            .number()
            .int()
            .min(1)
            .max(1000)
            .optional()
            .describe(
                "Marchers front to back (ranks). With `columns`, it must be the rows the count makes; refused otherwise.",
            ),
        spacing_steps: z
            .number()
            .min(0.5)
            .max(100)
            .optional()
            .describe(
                `Steps between neighbors side to side. 2 by default. ${N_TO_5_HINT}`,
            ),
        depth_steps: z
            .number()
            .min(0.5)
            .max(100)
            .optional()
            .describe(
                `Steps between ranks front to back. spacing_steps by default. ${N_TO_5_HINT}`,
            ),
        rotation_degrees: rotation,
    })
    .strict()
    .describe("A block of marchers in files and ranks (the Box shape).");

const line = z
    .object({
        kind: z.literal("line"),
        start: stepPointSchema
            .optional()
            .describe(
                "The first end of a straight line. Give start with end or direction_degrees, or points instead.",
            ),
        end: stepPointSchema
            .optional()
            .describe(
                "The other end of the line. Give this, or direction_degrees (with optional spacing_steps), not both.",
            ),
        direction_degrees: z
            .number()
            .min(-360)
            .max(360)
            .optional()
            .describe(
                "Direction from start to the far end, in degrees clockwise as seen from above with the front sideline at the bottom (0 toward side 2, 90 toward the front sideline, 180 or -180 toward side 1, -90 or 270 toward the back sideline). Give this or end, not both.",
            ),
        spacing_steps: z
            .number()
            .min(0.5)
            .max(100)
            .optional()
            .describe(
                `Steps between neighbors along the line when direction_degrees is given (2 by default). Refused with end. ${N_TO_5_HINT}`,
            ),
        points: z
            .array(linePointSchema)
            .min(2)
            .max(200)
            .optional()
            .describe(
                "A line through these points in order, each a corner or smooth, as the person's Line tool draws one by clicking points; the marchers spaced evenly along it. Refused with start, end or direction_degrees.",
            ),
        closed: z
            .boolean()
            .optional()
            .describe(
                "With points: true joins the last point back to the first (at least 3 points), as clicking the first point again does.",
            ),
    })
    .strict()
    .describe(
        "A line of marchers: a straight one by its two ends (spaced evenly between them) or by a start, direction and spacing; or one through points, with corners or curves, open or closed.",
    );

const group = z
    .object({ kind: z.literal("group") })
    .strict()
    .describe(
        "Group the performers into a shape where they stand at `when`, as the person's Group (Ctrl/Cmd+G) does: nobody moves, and the group can be listed and edited like any placed shape. At least 2 performers; order and keep_shape don't apply.",
    );

const points = z
    .object({
        kind: z.literal("points"),
        points: z
            .array(stepPointSchema)
            .min(2)
            .max(1000)
            .describe(
                "Every spot in the shape, in any order, as many as there are performers.",
            ),
    })
    .strict()
    .describe(
        "A custom shape from any spots you work out: letters, a logo, a picture. You say where the spots are and the app works out who goes to which. It's kept as a group (at least 2 performers), so list_shapes and edit_shape call it one, and the person can move, turn, flip and scale it as they do a group.",
    );

const arc = z
    .object({
        kind: z.literal("arc"),
        start: stepPointSchema
            .optional()
            .describe(
                "The first end of the arc, as drawn with the Arc tool. Give start and end (with optional sweep_degrees), or center, radius_steps, start_angle_degrees and end_angle_degrees.",
            ),
        end: stepPointSchema
            .optional()
            .describe("The second end of the arc. Used with start."),
        sweep_degrees: z
            .number()
            .min(-MAX_BEND)
            .max(MAX_BEND)
            .optional()
            .describe(
                "How far the arc turns from start to end, in degrees (1 to 359 bows left of start to end; -359 to -1 bows right). 90 by default. Used with start and end.",
            ),
        center: stepPointSchema
            .optional()
            .describe(
                "Center of the arc's circle. Used with radius_steps, start_angle_degrees and end_angle_degrees.",
            ),
        radius_steps: z
            .number()
            .min(0.25)
            .max(500)
            .optional()
            .describe(
                "Radius of the arc's circle in steps. Used with center, start_angle_degrees and end_angle_degrees.",
            ),
        start_angle_degrees: z
            .number()
            .min(-360)
            .max(360)
            .optional()
            .describe(
                "Angle of the first end from center, in degrees clockwise from side 2 (0 side 2, 90 front, 180 or -180 side 1, -90 or 270 back). Used with center.",
            ),
        end_angle_degrees: z
            .number()
            .min(-360)
            .max(360)
            .optional()
            .describe(
                "Angle of the second end from center, in degrees clockwise from side 2; end_angle_degrees - start_angle_degrees is the signed sweep (1 to 359 degrees in either direction). Used with center.",
            ),
        ends: z
            .enum(["open", "chord", "circle"])
            .optional()
            .describe(
                "How the arc's ends close: open (default), chord (closed by a straight line between the ends), or circle (closed all the way around).",
            ),
    })
    .strict()
    .describe(
        "A circular arc of marchers, given by its two ends and sweep (as the Arc tool draws it) or by center, radius and start/end angles.",
    );

const params = z
    .object({
        performers: z
            .union([
                z
                    .array(idSchema("m"))
                    .min(1)
                    .max(1000)
                    .refine((ids) => new Set(ids).size === ids.length, {
                        message: "each marcher once",
                    }),
                z
                    .object({
                        section: z
                            .string()
                            .min(1)
                            .max(100)
                            .describe(
                                "A section's name as get_show_summary lists it, like Trumpet: every unlocked marcher in it.",
                            ),
                    })
                    .strict(),
            ])
            .describe(
                "Who stands in the shape: marchers and props by id like m_41, or a whole section.",
            ),
        when: whenSchema.describe(
            "Where: a page (by id), or the person's time selection as you read it with get_context (its `context` token). The marchers arrive on their spots at the end of that page.",
        ),
        shape: z
            .discriminatedUnion("kind", [circle, box, line, arc, group, points])
            .describe(
                "The shape and where it goes. Positions and sizes are in steps (8 to 5), from the field's center front.",
            ),
        order: agentOrderSchema
            .exclude(["by_hand"])
            .optional()
            .describe(
                "Who goes where, as the shape's Who goes where menu picks it: best_fit (the performers' form turned to face the shape, then least travel), least_travel, keep_order or reverse_order (their order along the placed line they all stand in), inside_out (that order with the middle going to the ends), zipper (two placed lines taking turns), or within_sections (each section takes a run of spots together). A box, circle or points takes best_fit or least_travel. Left out: keep_order for a line or arc on performers who all stand in one placed line, best_fit otherwise. Refused, saying why, when the performers don't fit it.",
            ),
        keep_shape: z
            .boolean()
            .optional()
            .describe(
                "false: the performers go to their spots and no shape is kept, as the person's Place without the shape (Shift+Enter) does, so they can't be edited as one afterwards. true by default.",
            ),
    })
    .strict();

export type PlaceShapeParams = z.infer<typeof params>;
type ShapeSpec = Exclude<PlaceShapeParams["shape"], { kind: "group" }>;

const shapeParam = (key: string) => `shape.${key}`;

const invalid = invalidParam;

/** Build a Line's `LineParams` in field units from the agent's spec */
function lineShapeOf(
    spec: Extract<ShapeSpec, { kind: "line" }>,
    n: number,
    field: FieldProperties,
): { kind: AnyToolKind; params: LineParams } | { refusal: CommandRefusal } {
    const step = field.pixelsPerStep;
    const hasEnd = spec.end !== undefined;
    const hasDir = spec.direction_degrees !== undefined;
    if (spec.points !== undefined) return clickedLineOf(spec, n, field);
    if (spec.closed !== undefined)
        return {
            refusal: invalid(shapeParam("closed"), "closed only with points"),
        };
    if (spec.start === undefined)
        return { refusal: invalid(shapeParam("start"), "start, or points") };
    if (hasEnd && hasDir)
        return {
            refusal: invalid(
                shapeParam("end"),
                "end or direction_degrees, not both",
            ),
        };
    if (!hasEnd && !hasDir)
        return {
            refusal: invalid(shapeParam("end"), "end or direction_degrees"),
        };
    if (hasEnd && spec.spacing_steps !== undefined)
        return {
            refusal: invalid(
                shapeParam("spacing_steps"),
                "spacing_steps only with direction_degrees",
            ),
        };
    const a = toFieldPoint(field, spec.start);
    let b: XY;
    if (spec.end !== undefined) {
        b = toFieldPoint(field, spec.end);
        if (Math.hypot(b.x - a.x, b.y - a.y) < step / 2 - 1e-9)
            return {
                refusal: invalid(
                    shapeParam("end"),
                    "at least 0.5 steps from start",
                ),
            };
    } else {
        if (n < 2)
            return {
                refusal: invalid(
                    "performers",
                    "at least 2 performers for a line from direction and spacing",
                ),
            };
        const interval = (spec.spacing_steps ?? 2) * step;
        const rad = (spec.direction_degrees! * Math.PI) / 180;
        const len = (n - 1) * interval;
        b = {
            x: a.x + Math.cos(rad) * len,
            y: a.y + Math.sin(rad) * len,
        };
    }
    // Drawing between two ends uses the Line tool's own draw with the field's reference lines so
    // a diagonal line between two yard lines keeps `measured: "x"` just like the person's draw.
    const env = hasEnd
        ? { ...exactToolEnv(field), fieldLines: fieldReferenceLines(field) }
        : exactToolEnv(field);
    const built = lineTool.draw(a, b, n, env);
    if (!built)
        return {
            refusal: invalid(
                shapeParam(hasEnd ? "end" : "spacing_steps"),
                "at least 0.5 steps from start",
            ),
        };
    return { kind: lineTool, params: built };
}

/**
 * A line through the agent's points, drawn as the person's Line tool draws clicked points
 * (`clickPoints`), closed as clicking the first point again closes it
 */
function clickedLineOf(
    spec: Extract<ShapeSpec, { kind: "line" }>,
    n: number,
    field: FieldProperties,
): { kind: AnyToolKind; params: LineParams } | { refusal: CommandRefusal } {
    const points = spec.points!;
    if (
        spec.start !== undefined ||
        spec.end !== undefined ||
        spec.direction_degrees !== undefined ||
        spec.spacing_steps !== undefined
    )
        return {
            refusal: invalid(
                shapeParam("points"),
                "points, or start with end or direction_degrees, not both",
            ),
        };
    if (spec.closed && points.length < 3)
        return {
            refusal: invalid(
                shapeParam("closed"),
                "at least 3 points to close a line",
            ),
        };
    const clicked = points.map((q) => ({
        ...toFieldPoint(field, q),
        tension: q.smooth ? SMOOTH : 0,
    }));
    const env = exactToolEnv(field);
    const click = lineTool.clickPoints!;
    const built = spec.closed
        ? click.close!(clicked, n, env)
        : click.draw(clicked, n, env);
    if (!built)
        return {
            refusal: invalid(
                shapeParam("points"),
                "a line at least 0.5 steps long",
            ),
        };
    // Repeated points count once, so a closed line needs 3 different ones
    if (spec.closed && !isClosed(built as LineParams))
        return {
            refusal: invalid(
                shapeParam("closed"),
                "at least 3 different points to close a line",
            ),
        };
    return { kind: lineTool, params: built };
}

/** Build an Arc's `LineParams` in field units from the agent's spec */
// eslint-disable-next-line complexity, max-lines-per-function
function arcShapeOf(
    spec: Extract<ShapeSpec, { kind: "arc" }>,
    field: FieldProperties,
): { kind: AnyToolKind; params: LineParams } | { refusal: CommandRefusal } {
    const step = field.pixelsPerStep;
    const hasEndsForm =
        spec.start !== undefined ||
        spec.end !== undefined ||
        spec.sweep_degrees !== undefined;
    const hasCenterForm =
        spec.center !== undefined ||
        spec.radius_steps !== undefined ||
        spec.start_angle_degrees !== undefined ||
        spec.end_angle_degrees !== undefined;
    if (hasEndsForm && hasCenterForm)
        return {
            refusal: invalid(
                shapeParam("center"),
                "start and end, or center with radius_steps and angles, not both",
            ),
        };
    if (!hasEndsForm && !hasCenterForm)
        return {
            refusal: invalid(
                shapeParam("start"),
                "start and end, or center, radius_steps, start_angle_degrees and end_angle_degrees",
            ),
        };
    let a: XY;
    let b: XY;
    let sweep: number;
    if (hasEndsForm) {
        if (spec.start === undefined)
            return {
                refusal: invalid(shapeParam("start"), "a point in steps"),
            };
        if (spec.end === undefined)
            return {
                refusal: invalid(shapeParam("end"), "a point in steps"),
            };
        sweep = spec.sweep_degrees ?? DRAWN_BEND;
        if (Math.abs(sweep) < MIN_BEND || Math.abs(sweep) > MAX_BEND)
            return {
                refusal: invalid(
                    shapeParam("sweep_degrees"),
                    "between 1 and 359 degrees, positive or negative",
                ),
            };
        a = toFieldPoint(field, spec.start);
        b = toFieldPoint(field, spec.end);
        if (Math.hypot(b.x - a.x, b.y - a.y) < step / 2 - 1e-9)
            return {
                refusal: invalid(
                    shapeParam("end"),
                    "at least 0.5 steps from start",
                ),
            };
    } else {
        if (spec.center === undefined)
            return {
                refusal: invalid(shapeParam("center"), "a point in steps"),
            };
        if (spec.radius_steps === undefined)
            return {
                refusal: invalid(
                    shapeParam("radius_steps"),
                    "a radius in steps (0.25 to 500)",
                ),
            };
        if (spec.start_angle_degrees === undefined)
            return {
                refusal: invalid(
                    shapeParam("start_angle_degrees"),
                    "an angle in degrees",
                ),
            };
        if (spec.end_angle_degrees === undefined)
            return {
                refusal: invalid(
                    shapeParam("end_angle_degrees"),
                    "an angle in degrees",
                ),
            };
        sweep = spec.end_angle_degrees - spec.start_angle_degrees;
        if (Math.abs(sweep) < MIN_BEND || Math.abs(sweep) > MAX_BEND)
            return {
                refusal: invalid(
                    shapeParam("end_angle_degrees"),
                    "within 1 to 359 degrees of start_angle_degrees",
                ),
            };
        const c = toFieldPoint(field, spec.center);
        const r = spec.radius_steps * step;
        const startRad = (spec.start_angle_degrees * Math.PI) / 180;
        const endRad = (spec.end_angle_degrees * Math.PI) / 180;
        a = {
            x: c.x + r * Math.cos(startRad),
            y: c.y + r * Math.sin(startRad),
        };
        b = {
            x: c.x + r * Math.cos(endRad),
            y: c.y + r * Math.sin(endRad),
        };
    }
    let built: LineParams = pivoted(
        withBend(
            {
                points: [
                    { x: a.x, y: a.y, tension: 0 },
                    { x: b.x, y: b.y, tension: 0 },
                ],
                spacing: { mode: "fit" },
            },
            sweep,
        ),
    );
    if (spec.ends && spec.ends !== "open") built = withEnds(built, spec.ends);
    return { kind: arcTool, params: built };
}

/** The kind and its params in field units for `n` marchers, or why the numbers don't make one */
function shapeOf(
    spec: ShapeSpec,
    n: number,
    field: FieldProperties,
): { kind: AnyToolKind; params: unknown } | { refusal: CommandRefusal } {
    if (spec.kind === "line") return lineShapeOf(spec, n, field);
    if (spec.kind === "arc") return arcShapeOf(spec, field);
    if (spec.kind === "points") {
        if (spec.points.length !== n)
            return {
                refusal: invalid(
                    shapeParam("points"),
                    `${n} points, one for each performer (${spec.points.length} given)`,
                ),
            };
        return {
            kind: groupTool,
            params: groupAt(spec.points.map((p) => toFieldPoint(field, p))),
        };
    }
    const step = field.pixelsPerStep;
    const center = toFieldPoint(field, spec.center);
    const turn = ((spec.rotation_degrees ?? 0) * Math.PI) / 180;
    if (spec.kind === "circle") {
        if (spec.radius_steps !== undefined && spec.spacing_steps !== undefined)
            return {
                refusal: invalid(
                    shapeParam("radius_steps"),
                    "radius_steps or spacing_steps, not both",
                ),
            };
        const interval =
            spec.radius_steps !== undefined
                ? intervalFor(spec.radius_steps * step, n)
                : (spec.spacing_steps ?? 2) * step;
        return {
            kind: circleTool,
            params: outlineCircle(center, interval, turn),
        };
    }
    const columns =
        spec.columns ??
        (spec.rows !== undefined
            ? Math.ceil(n / spec.rows)
            : Math.ceil(Math.sqrt(n)));
    if (columns > n)
        return {
            refusal: invalid(
                shapeParam("columns"),
                `at most ${n}, the number of performers`,
            ),
        };
    const across = (spec.spacing_steps ?? 2) * step;
    const deep = (spec.depth_steps ?? spec.spacing_steps ?? 2) * step;
    const made = filesBox(columns, across, deep, center, turn);
    const rows = ranksOf(made, n);
    if (spec.rows !== undefined && spec.rows !== rows)
        return {
            refusal: invalid(
                shapeParam("rows"),
                spec.columns === undefined
                    ? `rows that ${n} performers fill, front to back`
                    : `${columns} columns of ${n} performers make ${rows} rows`,
            ),
        };
    return { kind: boxTool, params: made };
}

/** The marchers named, or every unlocked marcher in the section; or why they can't be placed */
async function performersOf(
    who: PlaceShapeParams["performers"],
    ctx: CommandContext,
): Promise<
    | {
          ids: number[];
          rows: Awaited<ReturnType<typeof getMarcherRowsIncludingItems>>;
      }
    | { refusal: CommandRefusal }
> {
    const rows = await getMarcherRowsIncludingItems({ db: ctx.db });
    if (!Array.isArray(who)) {
        const members = rows.filter(
            (r) => r.type !== "item" && r.section === who.section,
        );
        if (members.length === 0)
            return {
                refusal: refuse(
                    "not_found",
                    tolgee.t("commands.placeShape.noSuchSection"),
                    { param: "performers.section" },
                ),
            };
        // The shape is sized for those it can move: the section's locked ones stay put
        const ids = members.filter((r) => !r.locked).map((r) => r.id);
        if (ids.length === 0)
            return {
                refusal: refuse(
                    "locked",
                    tolgee.t("commands.refusals.locked"),
                    { param: "performers.section" },
                ),
            };
        return { ids, rows };
    }
    const known = new Set(rows.map((r) => r.id));
    const unknown = who.filter((id) => !known.has(id));
    if (unknown.length > 0)
        return {
            refusal: refuse(
                "not_found",
                tolgee.t("commands.refusals.notFound", {
                    param: "performers",
                }),
                { param: "performers", ids: unknown },
            ),
        };
    // A locked item stays put: naming one is refused rather than half done
    const locked = await lockedItemMarcherIdsInTransaction(
        ctx.db as unknown as DbTransaction,
        who,
    );
    if (locked.size > 0)
        return {
            refusal: refuse("locked", tolgee.t("commands.refusals.locked"), {
                param: "performers",
                ids: [...locked],
            }),
        };
    return { ids: [...who], rows };
}

/**
 * Whether `placement` changes nothing for the marchers it would move (`placing`: Basic leaves its
 * locked ones where they are): each stands on its spot, and they already stand as one placed shape
 * of its kind. Read from the show the command writes to, so a call straight after another sees
 * what that one wrote; the person's field may not have read it back yet.
 */
async function placesNothingFor(
    placement: ShapePlacement,
    placing: readonly number[],
    beat: number,
    resolver: Pick<Resolver, "positionAt">,
    ctx: CommandContext,
): Promise<boolean> {
    const at = (id: number): XY | undefined => {
        try {
            const [x, y] = editingPositionAt(resolver, id, beat);
            return { x, y };
        } catch {
            return undefined;
        }
    };
    if (!nobodyMovesIn(placement, at, placing)) return false;
    if (placement.plain) return true;
    // A member Basic leaves where it is isn't asked about: a recipe it's in stands without it
    const moving = new Set(placing);
    const stays = new Set(
        placement.members
            .map((m) => m.marcherId)
            .filter((id) => !moving.has(id)),
    );
    const recipes = (
        await readShapeRecipesOf({ db: ctx.db, marcherIds: placing })
    ).map((r) => ({
        ...r,
        members: r.members.filter((m) => !stays.has(m.marcherId)),
    }));
    const ends = await readTimelineEndBeats(
        ctx.db,
        recipes.flatMap((r) => (r.timelineId === null ? [] : [r.timelineId])),
    );
    return standsAsPlaced(
        placement,
        boxesAt({
            recipes,
            endBeatOf: (id) => (id === null ? 0 : ends.get(id)),
            beat,
            positionOf: at,
        }),
        placing,
    );
}

/** Builds the shape, checks it, and writes it as one undo step */
// eslint-disable-next-line max-lines-per-function, complexity
async function runPlaceShape(
    { performers, when, shape, order, keep_shape }: PlaceShapeParams,
    ctx: CommandContext,
): Promise<CommandResult> {
    const resolved = await resolveWhen(when, ctx.db);
    if ("refusal" in resolved) return resolved.refusal;
    const target = targetOf(resolved);
    const plan = planCanvasEdit(resolved.state);
    if (!plan.ok) return timelineRefusal(plan.error);
    const who = await performersOf(performers, ctx);
    if ("refusal" in who) return who.refusal;
    const { ids, rows } = who;
    if (shape.kind === "group") {
        if (order !== undefined || keep_shape !== undefined)
            return invalid(
                order !== undefined ? "order" : "keep_shape",
                "nothing with a group: its performers stay where they stand",
            );
    }
    // Both are saved as a group
    const grouped = shape.kind === "group" || shape.kind === "points";
    if (grouped && ids.length < GROUP_MIN)
        return invalid("performers", `at least ${GROUP_MIN} performers`);

    const field = await queryClient.fetchQuery(fieldPropertiesQueryOptions());
    const made =
        shape.kind === "group"
            ? ({ kind: groupTool, params: null } as const)
            : shapeOf(shape, ids.length, field);
    if ("refusal" in made) return made.refusal;

    // From before the command read anything (`runCommand`), so a change while it read is caught
    const revision = ctx.revisionAtStart ?? showRevision();
    // Every committed write has reached the resolver before positions are read from it
    await timelineResolverSettled();
    const resolver = useTimelineResolverStore.getState().resolver;
    if (!resolver) return timelineRefusal(new TimelineNotReadyError());
    const { selection } = resolved.state;
    const start = selection.kind === "range" ? selection.start : null;
    const showing = new Set(resolver.marcherIds());
    const at = new Map<number, XY>();
    const from = new Map<number, XY>();
    for (const id of ids) {
        if (!showing.has(id)) continue;
        const [x, y] = editingPositionAt(resolver, id, plan.beat);
        at.set(id, { x, y });
        if (start !== null) {
            const [fx, fy] = editingPositionAt(resolver, id, start);
            from.set(id, { x: fx, y: fy });
        }
    }
    const missing = ids.filter((id) => !at.has(id));
    if (missing.length > 0)
        return refuse(
            "not_found",
            tolgee.t("commands.refusals.notFound", { param: "performers" }),
            { param: "performers", ids: missing },
        );
    // An ordered kind (a Line or Arc) reads placed Lines from ctx.db, so marchers already in one
    // keep their order along it just as the person's Line and Arc tools do
    const lines = made.kind.ordered
        ? await readPlacedShapesAt(ctx.db, plan.beat, resolver)
        : [];
    const assigned = assignMarchersOf({
        ids,
        marchers: rows.map(dbMarcherToMarcher),
        at,
        from,
        lines,
    });
    // Marchers in no placed Line take the order set by hand where they start, as the person's
    // Shape tool does (`useHandOrder`), so Keep order follows Set order
    const marchers =
        assigned.length > 1 && assigned.every((m) => m.along === undefined)
            ? withHandOrder(
                  assigned,
                  await rememberedOrderAt(
                      ctx.db,
                      assigned.map((m) => m.id),
                      start ?? plan.beat,
                  ),
              )
            : assigned;
    const counts =
        selection.kind === "range" ? selection.end - selection.start : null;
    const choice = order === undefined ? undefined : orderChoiceOfAgent(order);
    if (choice !== undefined) {
        if (!choicesOn(made.kind).includes(choice as MenuChoice))
            return orderRefusalFor("order", made.kind, null);
        const why = orderRefusal(marchers, choice);
        if (why) return orderRefusalFor("order", made.kind, why);
    }
    // Grouped where they stand (#603), or the shape as the tool places it
    const planned: Pick<PlannedShape, "placement" | "issues"> | null =
        made.params === null
            ? {
                  placement: groupPlacement(
                      ids.map((id) => ({ id, ...at.get(id)! })),
                  ),
                  issues: [],
              }
            : planShape(
                  made.kind,
                  made.params,
                  marchers,
                  shapeContextAt(field, counts),
                  choice,
              );
    if (!planned)
        return refuse(
            "invalid_params",
            tolgee.t("commands.refusals.invalidParams", { param: "shape" }),
            { param: "shape" },
        );
    // Place without the shape (Shift+Enter): no recipe, as Place then Ungroup would leave them
    const placement =
        keep_shape === false
            ? { ...planned.placement, plain: true }
            : // A group is kept even when nobody moves, as Group keeps one (`groupPlacement`)
              { ...planned.placement, ...(grouped ? { setAll: true } : {}) };

    // Basic leaves a marcher it can't edit on this page where it is (V-203)
    const basicLocked = withoutLockedMarchers(
        plan.target,
        ids.map((marcherId) => ({ marcherId })),
    ).locked;
    if (basicLocked.length === ids.length)
        return {
            ...timelineRefusal(basicLockedRefusal(basicLocked)),
            param: "performers",
        };
    const planWarnings: CommandWarning[] = [
        ...warningFor(
            "expert_moves_here",
            "commands.warnings.expertMovesHere",
            basicLocked,
        ),
        // About the marchers that go to their spots: Basic's locked ones stay where they are
        ...planned.issues.flatMap((issue) =>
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
    const placing = ids.filter((id) => !basicLocked.includes(id));
    const kindName = shape.kind;
    // They already stand in this shape: nothing is written, as for the person's Place. Asked
    // first, so a dry run says so too rather than what it would place
    if (await placesNothingFor(placement, placing, plan.beat, resolver, ctx))
        return succeed(tolgee.t("commands.placeShape.unchanged"), {
            target,
            changed: { marchers: [] },
            ...(ctx.dryRun ? { dryRun: true } : {}),
        });
    if (ctx.dryRun)
        return succeed(
            tolgee.t("commands.placeShape.summaryDryRun", {
                kind: kindName,
                count: placing.length,
            }),
            {
                target,
                changed: { marchers: placing },
                dryRun: true,
                ...withWarnings(planWarnings),
            },
        );
    let written: PlacementWritten;
    try {
        written = await writePlacementIn(placement, {
            database: ctx.db,
            plan,
            // The person's playhead stays where they left it
            keepPlayhead: true,
            quiet: true,
            beforeWrite: () => {
                if (showRevision() !== revision) throw new ChangedSinceRead();
            },
        });
    } catch (error) {
        // Past the commit, the write stands: the runner says so
        if (ctx.committed()) throw error;
        if (error instanceof ChangedSinceRead)
            return refuse(
                "stale_revision",
                tolgee.t("commands.refusals.changedWhilePlanning"),
            );
        // A refusal from the write that names marchers names them by the parameter they came in
        const refusal = timelineRefusal(error);
        return refusal.ids ? { ...refusal, param: "performers" } : refusal;
    }
    if (!ctx.committed())
        return succeed(tolgee.t("commands.results.unchanged"), {
            target,
            changed: { marchers: [] },
        });
    // The next read sees the edit (ADR 0022 §4.6)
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
        tolgee.t("commands.placeShape.summary", {
            kind: kindName,
            // A group's count is who's in it: some or all may stand on their spots already
            count:
                grouped && keep_shape !== false
                    ? placing.length - written.leftOut.length
                    : changed.length,
        }),
        {
            target,
            changed: {
                marchers: changed,
                ...(written.recipeId !== undefined
                    ? { shapes: [written.recipeId] }
                    : {}),
            },
            ...withWarnings(warnings),
        },
    );
}

export const placeShapeCommand: CommandDefinition<PlaceShapeParams> = {
    id: "placeShape",
    params,
    writes: true,
    forAgents: {
        name: "place_shape",
        titleKey: "commands.placeShape.title",
        descriptionKey: "commands.placeShape.description",
        destructive: true,
        idempotent: true,
    },
    stepLabel: ({ shape }) =>
        tolgee.t("commands.placeShape.step", { kind: shape.kind }),
    stepPage: ({ when }) => ("page" in when ? when.page : null),
    run: runPlaceShape,
};

/** `marchers` placed along `order` (ids, first to last) when it is exactly them, as `takeHandOrder` */
function withHandOrder(
    marchers: AssignMarcher[],
    order: readonly number[] | null,
): AssignMarcher[] {
    const place = new Map(order?.map((id, i) => [id, i]));
    return place.size === marchers.length &&
        marchers.every((m) => place.has(m.id))
        ? marchers.map((m) => ({ ...m, along: place.get(m.id)! }))
        : marchers;
}
