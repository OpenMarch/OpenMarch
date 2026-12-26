import { z } from "zod";
import {
    createResolver,
    type LaneRow,
    type SpanInfo,
    type TimelineSnapshot,
} from "@openmarch/core";
import tolgee from "@/global/singletons/Tolgee";
import { db } from "@/global/database/db";
import { ReadableCoords } from "@/global/classes/ReadableCoords";
import { refuse } from "@/commands/runCommand";
import { atSchema, momentOfIndex, playheadOfAt } from "@/commands/cueAt";
import { AGENT_HOLD_STYLES } from "@/commands/holds";
import { performerIds } from "@/commands/paths";
import { readMoves } from "@/commands/moveEdits";
import { placedShapesFromSnapshot } from "@/commands/shapeHelpers";
import { withTimelineWriteLock } from "@/db-functions/history";
import { readAllShapeRecipes } from "@/db-functions/shapeRecipes";
import { readTimelineEndBeats } from "@/db-functions/timelines";
import {
    isInsideHeldMark,
    readHeldMarks,
} from "@/db-functions/timelineHeldArrival";
import {
    marcherStateAt,
    marksByMarcher,
    readMarcherState,
} from "@/timeline/marcherState";
import { readShowTiming } from "@/timeline/showTiming";
import { resolverSpans } from "@/timeline/timelineStore";
import { timelineStepSize } from "@/timeline/timelinePaths";
import { pageFlags } from "@/timeline/timelinePlayhead";
import { readTimelineTablesSnapshot } from "@/timeline/timelineRows";
import { encodeId } from "../agentIds";
import { agentRefusal } from "../agentResults";
import {
    checkAgentParams,
    jsonSchemaOf,
    listingOf,
    readResultSchema,
    type AgentToolSpec,
} from "../agentTool";
import { fieldProperties, spotOf } from "./readTools";

/**
 * `get_motion` (agent gap audit R2): where performers stand at any count, and what the timeline
 * says about them there, read the way the person's timeline and Inspector read it: positions from
 * the resolver, Defined / Moving / Held / Not defined from `marcherState.ts` with the Held marks,
 * the hold style from the mark the count is inside (`useSelectionHoldStyle`), the shape from the
 * placed shapes standing there (`list_shapes`), and the step size of the page's move
 * (`timelineStepSize`, the Inspector's). Opens no history step.
 */

/**
 * Rows one call returns when `performers` is left out (the first ones by id); name performers to
 * read the rest. A list the agent names is read whole.
 */
export const MOTION_ROW_CAP = 300;

const params = z
    .object({
        at: atSchema,
        performers: performerIds(
            1,
            "Optional: only these marchers and props, by id like m_41. Left out, everyone (at most 300).",
        ).optional(),
    })
    .strict();

const STATES = {
    defined: "defined",
    moving: "moving",
    held: "held",
    notDefined: "not_defined",
} as const;

const PATHS = ["straight", "arc", "drawn", "group", "exact", "follow"] as const;

const span = { start_beat: z.number(), end_beat: z.number() };

const output = readResultSchema({
    at: z
        .object({
            beat: z.number(),
            page_id: z.string().nullable(),
            page_name: z.string().nullable(),
            count: z.number().nullable(),
        })
        .strict(),
    performers: z.array(
        z
            .object({
                id: z.string(),
                x_steps: z.number(),
                y_steps: z.number(),
                coordinate: z.string(),
                state: z.enum(Object.values(STATES)),
                move: z
                    .object({
                        id: z.string().optional(),
                        ...span,
                        path: z.enum(PATHS),
                    })
                    .strict()
                    .optional(),
                hold: z
                    .object({
                        ...span,
                        style: z.enum(
                            Object.keys(AGENT_HOLD_STYLES) as [
                                keyof typeof AGENT_HOLD_STYLES,
                            ],
                        ),
                    })
                    .strict()
                    .optional(),
                shape: z.string().optional(),
                step_size: z.number().optional(),
            })
            .strict(),
    ),
    more: z.number().int().optional(),
});

/** The show's lanes by (transition, slot), and how many lanes each route has: read once a call */
export function laneIndex(host: TimelineSnapshot) {
    const bySlot = new Map<string, LaneRow>();
    const perRoute = new Map<number, number>();
    for (const lane of Object.values(host.lanes ?? {})) {
        bySlot.set(`${lane.transition}:${lane.slot}`, lane);
        perRoute.set(lane.route, (perRoute.get(lane.route) ?? 0) + 1);
    }
    return { bySlot, perRoute };
}

/**
 * The move a span belongs to (its transition) and how it walks, as the resolver walks it
 * (`walkedPoint`, R-10, R-11): a lane first, whatever the style; a performer joining or resuming
 * partway walks straight along a follow-the-leader trail or a lane; a lane is a `group` path
 * only while its route has other lanes (a one-lane route is a Detached or loose copy, the
 * performer's own path, as the path editor shows it).
 */
export function moveOf(
    host: TimelineSnapshot,
    lanes: ReturnType<typeof laneIndex>,
    s: SpanInfo,
    timelineByTransition?: ReadonlyMap<number, number>,
) {
    const transition =
        s.transitionId === null ? undefined : host.transitions[s.transitionId];
    if (!transition) return undefined;
    const lane = lanes.bySlot.get(`${transition.id}:${s.slot}`);
    const founding = s.kind === "founding";
    const path: (typeof PATHS)[number] =
        lane && founding
            ? host.routes?.[lane.route]?.exact
                ? "exact"
                : lane.offset !== null &&
                    (lanes.perRoute.get(lane.route) ?? 0) >= 2
                  ? "group"
                  : "drawn"
            : lane
              ? "straight"
              : transition.style === "follow_the_leader"
                ? founding
                    ? "follow"
                    : "straight"
                : transition.style === "arc"
                  ? "arc"
                  : "straight";
    const timelineId = timelineByTransition?.get(transition.id);
    return {
        ...(timelineId === undefined ? {} : { id: encodeId("mv", timelineId) }),
        start_beat: transition.start,
        end_beat: transition.end,
        path,
    };
}

/** A moment as `at` reads back: the page and count `get_motion` takes again */
const atOf = (moment: ReturnType<typeof momentOfIndex>) => ({
    beat: moment.beat,
    page_id: moment.pageId === null ? null : encodeId("pg", moment.pageId),
    page_name: moment.pageName,
    count: moment.count,
});

const styleName = (style: unknown) =>
    (Object.keys(AGENT_HOLD_STYLES) as (keyof typeof AGENT_HOLD_STYLES)[]).find(
        (name) => AGENT_HOLD_STYLES[name] === (style ?? null),
    ) ?? "show_setting";

// eslint-disable-next-line max-lines-per-function -- one read, top to bottom
async function runGetMotion(args: Record<string, unknown>) {
    const parsed = checkAgentParams(params, args);
    if ("refusal" in parsed) return { result: parsed.refusal };
    const field = await fieldProperties();
    // One moment: every write started before this has committed. Only the reads hold the lock;
    // the resolver and the shapes are worked out after, so the person's writes wait less.
    const { pages, host, marks, recipes, ends, timelineOf } =
        await withTimelineWriteLock(async () => {
            const [{ pages }, { snapshot: host }, marks, recipes, moves] =
                await Promise.all([
                    readShowTiming(db),
                    readTimelineTablesSnapshot(db),
                    readHeldMarks(db, parsed.data.performers),
                    readAllShapeRecipes(db),
                    readMoves(db),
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
            return {
                pages,
                host,
                marks,
                recipes,
                ends,
                timelineOf: moves.timelineOf,
            };
        });
    const flags = pageFlags(pages);
    const head = playheadOfAt(parsed.data.at, flags);
    if ("refusal" in head)
        return { result: agentRefusal(head.refusal, params) };
    const beat = head.playhead;
    const resolver = createResolver(host);
    // The saved show, as every other field here reads it (not an isolated move's plan)
    const shapes = placedShapesFromSnapshot(
        recipes,
        ends,
        beat,
        resolver,
        null,
    );

    const everyone = resolver.marcherIds();
    const known = new Set(everyone);
    const unknown = (parsed.data.performers ?? []).filter(
        (id) => !known.has(id),
    );
    if (unknown.length > 0)
        return {
            result: agentRefusal(
                refuse(
                    "not_found",
                    tolgee.t("commands.refusals.notFound", {
                        param: "performers",
                    }),
                    { param: "performers", ids: unknown },
                ),
                params,
            ),
        };
    const asked = parsed.data.performers ?? everyone;
    const ids = parsed.data.performers ?? everyone.slice(0, MOTION_ROW_CAP);
    const shapeOf = new Map(
        shapes.flatMap((box) =>
            box.recipe.members.map(
                (m) => [m.marcherId, box.recipe.id] as const,
            ),
        ),
    );
    // The page `beat` is a count of, for its move's step size: none on the first page (Home)
    const index = flags.findIndex(
        (f) => f.range && f.range.start < beat && beat <= f.range.end,
    );
    ReadableCoords.setFieldProperties(field);
    const lanes = laneIndex(host);
    const marksOf = marksByMarcher(marks);
    const performers = ids.map((id) => {
        const spans = resolverSpans(resolver, id);
        const own = marksOf.get(id) ?? [];
        const state =
            index < 0 && beat <= 1
                ? "defined" // the starting spots: everyone is Defined there, always
                : marcherStateAt(readMarcherState(spans, own), beat);
        const [x, y] = resolver.positionAt(id, beat);
        const moving = spans.find(
            (s) =>
                s.kind !== "hold" &&
                Number.isFinite(s.end) &&
                s.start < beat &&
                beat <= s.end,
        );
        const move =
            (state === "defined" || state === "moving") && moving
                ? moveOf(host, lanes, moving, timelineOf)
                : undefined;
        const mark =
            state === "held"
                ? own.find((m) => isInsideHeldMark(m, beat))
                : undefined;
        const stepSize =
            index > 0
                ? timelineStepSize({
                      resolver,
                      marcherId: id,
                      page: pages[index]!,
                      previousPage: pages[index - 1],
                      fieldProperties: field,
                  })?.stepsPerFiveYards
                : undefined;
        const shape = shapeOf.get(id);
        return {
            id: encodeId("m", id),
            ...spotOf(field, x, y),
            state: STATES[state],
            ...(move ? { move } : {}),
            ...(mark
                ? {
                      hold: {
                          start_beat: mark.start,
                          end_beat: mark.end,
                          style: styleName(mark.style),
                      },
                  }
                : {}),
            ...(shape === undefined ? {} : { shape: encodeId("sh", shape) }),
            // A hold (no distance) or no counts has no step size
            ...(stepSize !== undefined && Number.isFinite(stepSize)
                ? { step_size: Math.round(stepSize * 10) / 10 }
                : {}),
        };
    });
    const more = asked.length - ids.length;
    return {
        result: {
            ok: true,
            summary: tolgee.t(
                more > 0
                    ? "agents.tools.motion.summaryCapped"
                    : "agents.tools.motion.summary",
                { count: performers.length, more },
            ),
            at: atOf(momentOfIndex(beat, flags)),
            performers,
            ...(more > 0 ? { more } : {}),
        },
    };
}

export function getMotionTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "get_motion",
            titleKey: "agents.tools.motion.title",
            descriptionKey: "agents.tools.motion.description",
            input: jsonSchemaOf(params, "input"),
            output,
            readOnly: true,
            idempotent: true,
        }),
        output,
        takesShow: false,
        run: runGetMotion,
    };
}
