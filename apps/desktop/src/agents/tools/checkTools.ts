import { z } from "zod";
import { createResolver, type FieldProperties } from "@openmarch/core";
import tolgee from "@/global/singletons/Tolgee";
import { db } from "@/global/database/db";
import { queryClient } from "@/global/queryClient";
import { refuse } from "@/commands/runCommand";
import { withTimelineWriteLock } from "@/db-functions/history";
import { getMarchers } from "@/db-functions/marcher";
import { detectCollisions } from "@/global/classes/CollisionDetection";
import { fieldPropertiesQueryOptions } from "@/hooks/queries/useFieldProperties";
import { pageEndBeat } from "@/timeline/timelineCanvas";
import { readShowTiming } from "@/timeline/showTiming";
import { readTimelineTablesSnapshot } from "@/timeline/timelineRows";
import { timelineStepSize } from "@/timeline/timelinePaths";
import { pageFlags } from "@/timeline/timelinePlayhead";
import type { PositionSource } from "@/timeline/positionBuffer";
import { encodeId, encodeIds, idSchema } from "../agentIds";
import { agentRefusal } from "../agentResults";
import {
    checkAgentParams,
    jsonSchemaOf,
    listingOf,
    readResultSchema,
    type AgentToolSpec,
} from "../agentTool";

/**
 * `run_checks` (council plan 2026-12-11, Structure and checks): the app's own checks, read only,
 * for pages an agent names. The app has two:
 *
 * - **Collisions** (fork #226, `detectCollisions`): performers who come within the collision
 *   radius of each other, as the Collisions tab and the field's markers find them. Props aren't
 *   counted, as there: a performer on a platform isn't colliding with it.
 * - **Step size** (the inspector's warning and the red paths, `StepSize.exceedsThreshold`):
 *   performers whose move into a page takes steps bigger than the field's step size limit
 *   (Field settings). A limit of 0 turns the check off, as in the app.
 *
 * Each page is checked over its own counts: from the page before's flag to its own, both
 * included, so checking every page covers the whole show once. Opens no history step.
 */

const CHECKS = ["collisions", "step_size"] as const;

const params = z
    .object({
        pages: z
            .array(idSchema("pg"))
            .min(1)
            .max(1000)
            .optional()
            .describe(
                "The pages to check, by id like pg_31. Each page is checked over its own counts, from the page before's positions to its own. Leave out to check every page.",
            ),
        checks: z
            .array(z.enum(CHECKS))
            .min(1)
            .optional()
            .describe(
                "Which checks to run: collisions (performers too close together), step_size (steps bigger than the field's step size limit). Leave out to run both.",
            ),
    })
    .strict();

const output = readResultSchema({
    /** The field's step size limit in inches per step; null when the check is off */
    step_size_limit_inches: z.number().nullable(),
    pages: z.array(
        z
            .object({
                page_id: z.string(),
                page_name: z.string(),
                start_beat: z.number(),
                end_beat: z.number(),
                collisions: z.array(
                    z
                        .object({
                            performers: z.array(z.string()),
                            x_steps: z.number(),
                            y_steps: z.number(),
                            distance_steps: z.number(),
                        })
                        .strict(),
                ),
                big_steps: z.array(
                    z
                        .object({
                            performer: z.string(),
                            steps_per_five_yards: z.number(),
                            inches_per_step: z.number(),
                        })
                        .strict(),
                ),
            })
            .strict(),
    ),
});

const round = (value: number) => Math.round(value * 100) / 100;

/** A position in steps from the field's center front, as get_page_positions gives them */
const stepsFrom = (field: FieldProperties, x: number, y: number) => ({
    x_steps: round((x - field.centerFrontPoint.xPixels) / field.pixelsPerStep),
    y_steps: round((field.centerFrontPoint.yPixels - y) / field.pixelsPerStep),
});

// eslint-disable-next-line max-lines-per-function
export function runChecksTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "run_checks",
            titleKey: "agents.tools.runChecks.title",
            descriptionKey: "agents.tools.runChecks.description",
            input: jsonSchemaOf(params, "input"),
            output,
            readOnly: true,
            idempotent: true,
        }),
        output,
        takesShow: false,
        // eslint-disable-next-line max-lines-per-function
        run: async (args) => {
            const parsed = checkAgentParams(params, args);
            if ("refusal" in parsed) return { result: parsed.refusal };
            const checks = new Set(parsed.data.checks ?? CHECKS);
            const field = await queryClient.fetchQuery(
                fieldPropertiesQueryOptions(),
            );
            // One moment: every write started before this has committed
            const { host, timing, performers } = await withTimelineWriteLock(
                async () => ({
                    host: (await readTimelineTablesSnapshot(db)).snapshot,
                    timing: await readShowTiming(db),
                    performers: await getMarchers({ db }),
                }),
            );
            // A private resolver, as the exports build one: later edits can't change it
            const resolver = createResolver(host);
            const flags = pageFlags(timing.pages);
            const wanted = parsed.data.pages;
            if (wanted) {
                const known = new Set(flags.map((f) => f.page.id));
                const missing = wanted.filter((id) => !known.has(id));
                if (missing.length > 0)
                    return {
                        result: agentRefusal(
                            refuse(
                                "not_found",
                                tolgee.t("commands.refusals.notFound", {
                                    param: "pages",
                                }),
                                { param: "pages", ids: missing },
                            ),
                            params,
                        ),
                    };
            }
            const performerIds = new Set(performers.map((m) => m.id));
            // Collisions between performers only: props are left out of what the check sees
            const ids = resolver
                .marcherIds()
                .filter((id) => performerIds.has(id));
            const all = resolver.marcherIds();
            const scratch = new Float64Array(2 * all.length);
            const indexes = ids.map((id) => all.indexOf(id));
            const source: PositionSource = {
                marcherIds: () => ids,
                positionsAt(beat, out) {
                    resolver.positionsAt(beat, scratch);
                    indexes.forEach((index, i) => {
                        out[2 * i] = scratch[2 * index]!;
                        out[2 * i + 1] = scratch[2 * index + 1]!;
                    });
                    return true;
                },
            };
            const threshold = field.stepSizeWarningThresholdInches;
            const stepsOn = threshold !== undefined && threshold > 0;
            let collisionCount = 0;
            let bigStepCount = 0;
            const pages = flags
                .map((flag, index) => ({ flag, index }))
                .filter(({ flag }) => !wanted || wanted.includes(flag.page.id))
                .map(({ flag, index }) => {
                    const end = pageEndBeat(flag.page);
                    const start = flag.range?.start ?? end;
                    const collisions = checks.has("collisions")
                        ? detectCollisions(source, start, end, new Map()).map(
                              (c) => ({
                                  performers: encodeIds("m", [
                                      c.marcher1Id,
                                      c.marcher2Id,
                                  ]),
                                  ...stepsFrom(field, c.x, c.y),
                                  distance_steps: round(
                                      c.distance / field.pixelsPerStep,
                                  ),
                              }),
                          )
                        : [];
                    const previous = flags[index - 1]?.page;
                    const bigSteps =
                        checks.has("step_size") && stepsOn && previous
                            ? ids.flatMap((id) => {
                                  const step = timelineStepSize({
                                      resolver,
                                      marcherId: id,
                                      page: flag.page,
                                      previousPage: previous,
                                      fieldProperties: field,
                                  });
                                  if (!step?.exceedsThreshold(threshold))
                                      return [];
                                  return [
                                      {
                                          performer: encodeId("m", id),
                                          steps_per_five_yards: round(
                                              step.stepsPerFiveYards,
                                          ),
                                          inches_per_step: round(
                                              step.inchesPerStep,
                                          ),
                                      },
                                  ];
                              })
                            : [];
                    collisionCount += collisions.length;
                    bigStepCount += bigSteps.length;
                    return {
                        page_id: encodeId("pg", flag.page.id),
                        page_name: flag.page.name,
                        start_beat: start,
                        end_beat: end,
                        collisions,
                        big_steps: bigSteps,
                    };
                });
            return {
                result: {
                    ok: true,
                    summary: tolgee.t("agents.tools.runChecks.summary", {
                        pages: pages.length,
                        collisions: collisionCount,
                        steps: bigStepCount,
                    }),
                    step_size_limit_inches: stepsOn ? threshold : null,
                    pages,
                },
            };
        },
    };
}
