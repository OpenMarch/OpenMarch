import { z } from "zod";
import type { FieldProperties } from "@openmarch/core";
import tolgee from "@/global/singletons/Tolgee";
import { queryClient } from "@/global/queryClient";
import { idSchema } from "@/agents/agentIds";
import { nearestLine } from "@/field/editor/linePull";
import { boundsOf } from "@/field/editor/groupTransform";
import {
    anchorPoint,
    rotateAbout,
    type BoxPointKey,
    type PivotAnchor,
} from "@/field/editor/selectionPivot";
import { fieldPropertiesQueryOptions } from "@/hooks/queries/useFieldProperties";
import { allItemsQueryOptions } from "@/hooks/queries/useItems";
import { getSelectedMarchers } from "@/stores/SelectedMarchersStore";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import * as CoordinateActions from "@/utilities/CoordinateActions";
import type { CoordinateRecord } from "@/utilities/CoordinateActions";
import {
    runPositionEdit,
    type NewPosition,
    type PositionRecord,
} from "./positionEdit";
import { refuse } from "./runCommand";
import { N_TO_5_HINT } from "./spacing";
import { whenSchema } from "./when";
import type { CommandDefinition } from "./types";

/**
 * Position commands for agents and the person's Arrange tools (fork #1600 phase 2): **arrange**
 * (line up, space evenly, mirror, round to the grid), **move** (a number of steps toward a
 * sideline or side) and **place** (exact spots). Each is one undo step through `runPositionEdit`.
 *
 * Positions an agent gives or reads are in steps from the field's center front: `x_steps` toward
 * side 2, `y_steps` toward the back, as `get_page_positions` reads them.
 */

async function fieldProperties(): Promise<FieldProperties> {
    return queryClient.fetchQuery(fieldPropertiesQueryOptions());
}

/** The selection without locked items, which stay where they are (props epic, fork #1239) */
function unlockedSelection(): number[] {
    const items = queryClient.getQueryData(allItemsQueryOptions().queryKey);
    const locked = new Set(
        (items ?? []).filter((i) => i.locked).map((i) => i.marcher_id),
    );
    return getSelectedMarchers()
        .map((m) => m.id)
        .filter((id) => !locked.has(id));
}

const performers = z
    .array(idSchema("m"))
    .min(1)
    .max(1000)
    .refine((ids) => new Set(ids).size === ids.length, {
        message: "each marcher once",
    })
    .describe("The marchers and props, by id like m_41.");

const when = whenSchema
    .optional()
    .describe(
        "Where: a page (by id), or the person's time selection as you read it with get_context (its `context` token). On a page, the positions at the end of that page change.",
    );

/** Records as `CoordinateActions` takes them */
const asRecords = (records: readonly PositionRecord[]): CoordinateRecord[] =>
    records.map((r) => ({ ...r, page_id: 0, notes: null }));

const positionsOf = (
    changes: readonly { marcher_id: number; x: number; y: number }[],
): NewPosition[] =>
    changes.map(({ marcher_id, x, y }) => ({ marcher_id, x, y }));

// ---------------------------------------------------------------------------------------------
// arrange_performers

export const ARRANGE_OPS = [
    "line_side_to_side",
    "line_front_to_back",
    "space_side_to_side",
    "space_front_to_back",
    "mirror_side_to_side",
    "mirror_front_to_back",
    "round_to_grid",
    "rotate",
] as const;
export type ArrangeOp = (typeof ARRANGE_OPS)[number];

/** The pivot grid's 9 points of the box around them, as agents name them (`BoxPointKey`) */
const BOX_POINTS = {
    center: "c",
    front: "s",
    back: "n",
    side_1: "w",
    side_2: "e",
    front_side_1: "sw",
    front_side_2: "se",
    back_side_1: "nw",
    back_side_2: "ne",
} as const satisfies Record<string, BoxPointKey>;
type BoxPointName = keyof typeof BOX_POINTS;
const BOX_POINT_NAMES = Object.keys(BOX_POINTS) as [
    BoxPointName,
    ...BoxPointName[],
];

const arrangeParams = z
    .object({
        performers,
        op: z
            .enum(ARRANGE_OPS)
            .describe(
                "line_side_to_side: everyone the same distance from the front (the app's Align vertically). line_front_to_back: everyone at the same side-to-side spot (Align horizontally). space_side_to_side / space_front_to_back: even spacing between the outermost two (Distribute horizontally / vertically), or `spacing_steps` apart. mirror_side_to_side / mirror_front_to_back: flipped about their center or `pivot` (Flip horizontal / vertical). round_to_grid: onto the nearest grid step, by the person's Coordinate rounding settings. rotate: turned `degrees` about their center or `pivot` (the Rotation box).",
            ),
        pivot: z
            .union([
                z.object({ x_steps: z.number(), y_steps: z.number() }).strict(),
                z.enum(BOX_POINT_NAMES),
            ])
            .optional()
            .describe(
                'For the mirror ops and rotate only: the point to turn or mirror about. A spot in steps from the field\'s center front (x toward side 2, y toward the back), or one of the 9 points of the box around them (the pivot grid): "center", "front", "back", "side_1", "side_2", "front_side_1", "front_side_2", "back_side_1", "back_side_2". Their center when left out.',
            ),
        degrees: z
            .number()
            .finite()
            .min(-360)
            .max(360)
            .optional()
            .describe(
                "For rotate only (and needed there): how far to turn, clockwise as the field is drawn with the front sideline at the bottom; negative turns counterclockwise.",
            ),
        spacing_steps: z
            .number()
            .finite()
            .positive()
            .optional()
            .describe(
                `For the space ops only: steps between neighbors (the Steps box). The one nearest side 1 (space_side_to_side) or the back (space_front_to_back) stays, the others follow toward side 2 or the front. ${N_TO_5_HINT}`,
            ),
        when,
    })
    .strict()
    .superRefine(({ op, pivot, degrees, spacing_steps }, issues) => {
        const misplaced = (path: string, message: string) =>
            issues.addIssue({ code: "custom", path: [path], message });
        if (op === "rotate" && degrees === undefined)
            misplaced("degrees", "degrees, for rotate");
        if (op !== "rotate" && degrees !== undefined)
            misplaced("degrees", "degrees only with rotate");
        if (spacing_steps !== undefined && !op.startsWith("space"))
            misplaced("spacing_steps", "spacing_steps only with a space op");
        if (pivot !== undefined && op !== "rotate" && !op.startsWith("mirror"))
            misplaced("pivot", "pivot only with a mirror op or rotate");
    });

export type ArrangeParams = z.infer<typeof arrangeParams>;

/** The positions rounded as the person's Round to grid does (Coordinate rounding settings) */
function roundedToGrid(
    records: CoordinateRecord[],
    field: FieldProperties,
): NewPosition[] {
    const { uiSettings } = useUiSettingsStore.getState();
    const rounding = uiSettings.coordinateRounding;
    const denominator = (steps: number | undefined) =>
        steps === 0 || steps === undefined ? 0 : 1 / steps;
    const { toLinesX, toLinesY } = rounding ?? {};
    const rounded = CoordinateActions.getRoundCoordinates({
        marcherPages: records,
        fieldProperties: field,
        denominatorX: toLinesX ? 0 : denominator(rounding?.nearestXSteps),
        denominatorY: toLinesY ? 0 : denominator(rounding?.nearestYSteps),
        xAxis: !uiSettings.lockX,
        yAxis: !uiSettings.lockY,
    });
    // An axis rounded to the field's lines: each marcher onto the nearest one
    const lines =
        toLinesX || toLinesY ? CoordinateActions.roundingLinesOf(field) : null;
    return positionsOf(
        lines
            ? rounded.map((change) => ({
                  ...change,
                  x:
                      toLinesX && !uiSettings.lockX
                          ? CoordinateActions.roundToThousandths(
                                nearestLine(change.x, lines.x),
                            )
                          : change.x,
                  y:
                      toLinesY && !uiSettings.lockY
                          ? CoordinateActions.roundToThousandths(
                                nearestLine(change.y, lines.y),
                            )
                          : change.y,
              }))
            : rounded,
    );
}

/** A point in steps from the center front, in pixels */
const pixelsOf = (
    field: FieldProperties,
    point: { x_steps: number; y_steps: number },
) => ({
    x: field.centerFrontPoint.xPixels + point.x_steps * field.pixelsPerStep,
    y: field.centerFrontPoint.yPixels - point.y_steps * field.pixelsPerStep,
});

/** What `op` turns or mirrors about: a spot or a point of their box, else their center */
function anchorOf(
    field: FieldProperties,
    pivot: ArrangeParams["pivot"],
): PivotAnchor {
    if (pivot === undefined) return { kind: "box", key: "c" };
    if (typeof pivot === "string")
        return { kind: "box", key: BOX_POINTS[pivot] };
    return { kind: "point", at: pixelsOf(field, pivot) };
}

/** `op`'s new positions */
function arranged(
    { op, pivot, degrees, spacing_steps }: Omit<ArrangeParams, "performers">,
    records: CoordinateRecord[],
    field: FieldProperties,
): NewPosition[] {
    const anchor = anchorOf(field, pivot);
    const box = boundsOf(records);
    // The flips take a point: their own center unless a pivot was given
    const around =
        pivot === undefined || !box
            ? undefined
            : anchorPoint(anchor, box, () => undefined);
    const space = (axis: "x" | "y") =>
        positionsOf(
            spacing_steps === undefined
                ? axis === "x"
                    ? CoordinateActions.evenlyDistributeHorizontally({
                          marcherPages: records,
                          fieldProperties: field,
                      })
                    : CoordinateActions.evenlyDistributeVertically({
                          marcherPages: records,
                          fieldProperties: field,
                      })
                : CoordinateActions.distributeAtInterval({
                      marcherPages: records,
                      axis,
                      steps: spacing_steps,
                      fieldProperties: field,
                  }),
        );
    switch (op) {
        case "line_side_to_side":
            return positionsOf(
                CoordinateActions.alignVertically({ marcherPages: records }),
            );
        case "line_front_to_back":
            return positionsOf(
                CoordinateActions.alignHorizontally({ marcherPages: records }),
            );
        case "space_side_to_side":
            return space("x");
        case "space_front_to_back":
            return space("y");
        case "mirror_side_to_side":
            return positionsOf(
                CoordinateActions.flipHorizontal(records, around),
            );
        case "mirror_front_to_back":
            return positionsOf(CoordinateActions.flipVertical(records, around));
        case "round_to_grid":
            return roundedToGrid(records, field);
        case "rotate":
            return rotateAbout(
                records.map((r) => ({ id: r.marcher_id, x: r.x, y: r.y })),
                anchor,
                degrees ?? 0,
            ).map(({ id, x, y }) => ({ marcher_id: id, x, y }));
    }
}

export const arrangePerformersCommand: CommandDefinition<ArrangeParams> = {
    id: "arrangePerformers",
    params: arrangeParams,
    writes: true,
    forAgents: {
        name: "arrange_performers",
        titleKey: "commands.arrangePerformers.title",
        descriptionKey: "commands.arrangePerformers.description",
        destructive: true,
        idempotent: false,
        required: ["when"],
    },
    fromSelection: () => ({ performers: unlockedSelection() }),
    stepPage: ({ when }) => (when && "page" in when ? when.page : null),
    run: async ({ performers: ids, when, ...how }, ctx) => {
        const field = await fieldProperties();
        const count = ids.length;
        return runPositionEdit(
            {
                marchers: ids,
                when,
                compute: (records) => {
                    // Lining up or spacing one marcher changes nothing worth a step; one can still
                    // turn or mirror about a pivot
                    if (records.length < 2 && how.op.match(/^(line|space)/))
                        return {
                            refusal: refuse(
                                "invalid_params",
                                tolgee.t("commands.arrangePerformers.needTwo"),
                                {
                                    param: "performers",
                                    expected: "at least 2 marchers or props",
                                },
                            ),
                        };
                    return arranged(how, asRecords(records), field);
                },
                param: "performers",
                summary: {
                    done: tolgee.t("commands.arrangePerformers.summary", {
                        count,
                    }),
                    dryRun: tolgee.t(
                        "commands.arrangePerformers.summaryDryRun",
                        { count },
                    ),
                },
            },
            ctx,
        );
    },
};

// ---------------------------------------------------------------------------------------------
// move_performers

const DIRECTIONS = ["front", "back", "side_1", "side_2"] as const;

const moveParams = z
    .object({
        performers,
        toward: z
            .enum(DIRECTIONS)
            .describe(
                "Which way: toward the front sideline, the back sideline, side 1 or side 2.",
            ),
        steps: z
            .number()
            .positive()
            .max(200)
            .describe(
                "How many steps, of the field's step size (at 8 to 5, 8 steps span 5 yards). Fractions are fine.",
            ),
        when,
    })
    .strict();

export type MoveParams = z.infer<typeof moveParams>;

export const movePerformersCommand: CommandDefinition<MoveParams> = {
    id: "movePerformers",
    params: moveParams,
    writes: true,
    forAgents: {
        name: "move_performers",
        titleKey: "commands.movePerformers.title",
        descriptionKey: "commands.movePerformers.description",
        destructive: true,
        idempotent: false,
        required: ["when"],
    },
    stepPage: ({ when }) => (when && "page" in when ? when.page : null),
    run: async ({ performers: ids, toward, steps, when }, ctx) => {
        const field = await fieldProperties();
        const distance = steps * field.pixelsPerStep;
        // Pixels grow toward side 2 (x) and toward the front (y)
        const [dx, dy] =
            toward === "front"
                ? [0, distance]
                : toward === "back"
                  ? [0, -distance]
                  : toward === "side_1"
                    ? [-distance, 0]
                    : [distance, 0];
        return runPositionEdit(
            {
                marchers: ids,
                when,
                compute: (records) =>
                    records.map((r) => ({
                        marcher_id: r.marcher_id,
                        x: r.x + dx,
                        y: r.y + dy,
                    })),
                param: "performers",
                summary: {
                    done: tolgee.t("commands.movePerformers.summary", {
                        count: ids.length,
                        steps,
                    }),
                    dryRun: tolgee.t("commands.movePerformers.summaryDryRun", {
                        count: ids.length,
                        steps,
                    }),
                },
            },
            ctx,
        );
    },
};

// ---------------------------------------------------------------------------------------------
// place_performers

const placeParams = z
    .object({
        positions: z
            .array(
                z
                    .object({
                        performer: idSchema("m"),
                        x_steps: z
                            .number()
                            .describe(
                                "Steps from the center front toward side 2.",
                            ),
                        y_steps: z
                            .number()
                            .describe(
                                "Steps from the front sideline toward the back.",
                            ),
                    })
                    .strict(),
            )
            .min(1)
            .max(1000)
            .refine(
                (list) =>
                    new Set(list.map((p) => p.performer)).size === list.length,
                { message: "each marcher once" },
            )
            .describe(
                "Where each marcher or prop stands, in steps from the field's center front, as get_page_positions reads them.",
            ),
        when,
    })
    .strict();

export type PlaceParams = z.infer<typeof placeParams>;

export const placePerformersCommand: CommandDefinition<PlaceParams> = {
    id: "placePerformers",
    params: placeParams,
    writes: true,
    forAgents: {
        name: "place_performers",
        titleKey: "commands.placePerformers.title",
        descriptionKey: "commands.placePerformers.description",
        destructive: true,
        idempotent: true,
        required: ["when"],
    },
    stepPage: ({ when }) => (when && "page" in when ? when.page : null),
    run: async ({ positions, when }, ctx) => {
        const field = await fieldProperties();
        const spots = new Map(
            positions.map((p) => [p.performer, pixelsOf(field, p)]),
        );
        return runPositionEdit(
            {
                marchers: positions.map((p) => p.performer),
                when,
                compute: (records) =>
                    records.map((r) => ({
                        marcher_id: r.marcher_id,
                        ...spots.get(r.marcher_id)!,
                    })),
                param: "positions.performer",
                summary: {
                    done: tolgee.t("commands.placePerformers.summary", {
                        count: positions.length,
                    }),
                    dryRun: tolgee.t("commands.placePerformers.summaryDryRun", {
                        count: positions.length,
                    }),
                },
            },
            ctx,
        );
    },
};
