import { z } from "zod";
import { createResolver } from "@openmarch/core";
import tolgee from "@/global/singletons/Tolgee";
import { db } from "@/global/database/db";
import { queryClient } from "@/global/queryClient";
import { withTimelineWriteLock } from "@/db-functions/history";
import { readAllShapeRecipes } from "@/db-functions/shapeRecipes";
import { readTimelineEndBeats } from "@/db-functions/timelines";
import { fieldPropertiesQueryOptions } from "@/hooks/queries/useFieldProperties";
import { refuse } from "@/commands/runCommand";
import {
    describePlacedShape,
    placedShapesFromSnapshot,
} from "@/commands/shapeHelpers";
import { contextRefusal } from "@/commands/when";
import { readShowTiming } from "@/timeline/showTiming";
import { pageFlags, type PageFlag } from "@/timeline/timelinePlayhead";
import { readTimelineTablesSnapshot } from "@/timeline/timelineRows";
import { encodeId, idSchema } from "../agentIds";
import { agentRefusal } from "../agentResults";
import { resolveContextToken } from "../contextToken";
import {
    checkAgentParams,
    jsonSchemaOf,
    listingOf,
    readResultSchema,
    type AgentToolSpec,
} from "../agentTool";

/**
 * `list_shapes`: lists the placed shapes standing at a page, count, beat, or the person's time
 * selection. Reads directly from the database under the timeline write lock (with a private
 * resolver), never from UI stores. Opens no history step.
 */

const listShapesParams = z
    .object({
        page: idSchema(
            "pg",
            "The page's id like pg_31 (the shapes standing at the end of that page, or at `count` inside it; Home is the first page). Give one of page, beat or context.",
        ).optional(),
        count: z
            .number()
            .int()
            .min(0)
            .optional()
            .describe(
                "Optional count within `page` (1 to the page's counts; 0 on Home). Defaults to the end of the page. Only used with `page`.",
            ),
        beat: z
            .number()
            .min(0)
            .optional()
            .describe(
                "The beat to inspect (0 is Home, the starting positions). Give one of page, beat or context.",
            ),
        context: z
            .string()
            .min(1)
            .max(200)
            .optional()
            .describe(
                "The `context` token from get_context: lists shapes at the end of the person's time selection. Give one of page, beat or context.",
            ),
    })
    .strict();

const shapeSchema = z
    .object({
        id: z.string(),
        kind: z.enum(["box", "circle", "line", "arc", "group"]),
        members: z.array(z.string()),
        spots: z.number().int(),
        member_spots: z.array(z.number().int()).optional(),
        placed_at_beat: z.number(),
        params: z.record(z.string(), z.unknown()),
    })
    .strict();

const listShapesOutput = readResultSchema({
    at: z
        .object({
            beat: z.number(),
            page_id: z.string().nullable(),
            page_name: z.string().nullable(),
            count: z.number().nullable(),
        })
        .strict(),
    shapes: z.array(shapeSchema),
});

function invalid(param: string, expected: string) {
    return agentRefusal(
        refuse(
            "invalid_params",
            tolgee.t("commands.refusals.invalidParams", { param }),
            { param, expected },
        ),
        listShapesParams,
    );
}

/** Page and count metadata for `beat`, matching `list_cues` / `get_context` */
function momentForBeat(
    beat: number,
    flags: readonly PageFlag<{
        readonly id: number;
        readonly name: string;
        readonly beats: readonly { readonly index: number }[];
    }>[],
): {
    beat: number;
    page_id: string | null;
    page_name: string | null;
    count: number | null;
} {
    const first = flags[0];
    if (beat <= 1e-9 && first)
        return {
            beat: 0,
            page_id: encodeId("pg", first.page.id),
            page_name: first.page.name,
            count: 0,
        };
    const flag = flags.find(
        (f) =>
            f.range &&
            beat >= f.range.start - 1e-9 &&
            beat <= f.range.end + 1e-9,
    );
    if (!flag?.range)
        return { beat, page_id: null, page_name: null, count: null };
    return {
        beat,
        page_id: encodeId("pg", flag.page.id),
        page_name: flag.page.name,
        count: Math.round((beat - flag.range.start) * 1000) / 1000 || 0,
    };
}

// eslint-disable-next-line complexity, max-lines-per-function
async function runListShapes(args: Record<string, unknown>) {
    const parsed = checkAgentParams(listShapesParams, args);
    if ("refusal" in parsed) return { result: parsed.refusal };
    const { page, count, beat, context } = parsed.data;
    const sources = [
        page !== undefined,
        beat !== undefined,
        context !== undefined,
    ].filter(Boolean).length;
    if (sources === 0)
        return {
            result: invalid("page", "one of page, beat or context"),
        };
    if (sources > 1)
        return {
            result: invalid(
                beat !== undefined ? "beat" : "context",
                "only one of page, beat or context",
            ),
        };
    if (count !== undefined && page === undefined)
        return {
            result: invalid("count", "only valid together with page"),
        };

    let targetBeat: number | undefined;
    if (context !== undefined) {
        const resolved = resolveContextToken(context);
        if (!resolved.ok)
            return {
                result: agentRefusal(
                    { ...contextRefusal(resolved), param: "context" },
                    listShapesParams,
                ),
            };
        const time = resolved.snapshot.time;
        if (time.kind === "home") targetBeat = 0;
        else if (time.kind === "range") targetBeat = time.end;
        else
            return {
                result: agentRefusal(
                    refuse(
                        "edit_refused",
                        tolgee.t("agents.tools.listShapes.noTimeSelection"),
                        { param: "context" },
                    ),
                    listShapesParams,
                ),
            };
    } else if (beat !== undefined) {
        targetBeat = beat;
    }

    const field = await queryClient.fetchQuery(fieldPropertiesQueryOptions());
    // Hold the write lock only for the consistent DB reads; build the resolver and describe
    // shapes afterwards so the person's writes wait less on big shows.
    const snapshot = await withTimelineWriteLock(async () => {
        const [{ pages }, { snapshot: host }, recipes] = await Promise.all([
            readShowTiming(db),
            readTimelineTablesSnapshot(db),
            readAllShapeRecipes(db),
        ]);
        const ends =
            recipes.length === 0
                ? new Map<number, number>()
                : await readTimelineEndBeats(
                      db,
                      recipes.flatMap((r) =>
                          r.timelineId === null ? [] : [r.timelineId],
                      ),
                  );
        return { pages, host, recipes, ends };
    });

    const flags = pageFlags(snapshot.pages);
    if (page !== undefined) {
        const flag = flags.find((f) => f.page.id === page);
        if (!flag)
            return {
                result: agentRefusal(
                    refuse(
                        "not_found",
                        tolgee.t("commands.refusals.notFound", {
                            param: "page",
                        }),
                        { param: "page", ids: [page] },
                    ),
                    listShapesParams,
                ),
            };
        if (!flag.range) {
            if (count !== undefined && count !== 0)
                return {
                    result: invalid("count", "0 for the starting page (Home)"),
                };
            targetBeat = 0;
        } else {
            const pageCounts = flag.range.end - flag.range.start;
            if (count !== undefined && (count < 1 || count > pageCounts))
                return {
                    result: invalid(
                        "count",
                        `between 1 and ${pageCounts} for this page`,
                    ),
                };
            targetBeat =
                count !== undefined ? flag.range.start + count : flag.range.end;
        }
    }
    const resolver = createResolver(snapshot.host);
    const boxes = placedShapesFromSnapshot(
        snapshot.recipes,
        snapshot.ends,
        targetBeat!,
        resolver,
    );
    const shapes = boxes.map((box) => describePlacedShape(box, field));
    return {
        result: {
            ok: true,
            summary: tolgee.t("agents.tools.listShapes.summary", {
                count: shapes.length,
            }),
            at: momentForBeat(targetBeat!, flags),
            shapes,
        },
    };
}

export function listShapesTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "list_shapes",
            titleKey: "agents.tools.listShapes.title",
            descriptionKey: "agents.tools.listShapes.description",
            input: jsonSchemaOf(listShapesParams, "input"),
            output: listShapesOutput,
            readOnly: true,
            idempotent: true,
        }),
        output: listShapesOutput,
        takesShow: false,
        run: runListShapes,
    };
}
