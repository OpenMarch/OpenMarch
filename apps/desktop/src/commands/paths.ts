import { z } from "zod";
import type { FieldProperties, Resolver } from "@openmarch/core";
import tolgee from "@/global/singletons/Tolgee";
import { queryClient } from "@/global/queryClient";
import { idSchema } from "@/agents/agentIds";
import { getMarcherRowsIncludingItems } from "@/db-functions/marcher";
import { lockedItemMarcherIdsInTransaction } from "@/db-functions/lockedItems";
import { readShapeRecipesOf } from "@/db-functions/shapeRecipes";
import { readTimelineEndBeats } from "@/db-functions/timelines";
import { TimelineWriteError } from "@/db-functions/timelineErrors";
import { lanesOfRoute } from "@/db-functions/timelineLanes";
import {
    drawRouteInTransaction,
    marchersOnLanes,
    removeRouteInTransaction,
    type RoutePointInput,
} from "@/db-functions/timelineRoutes";
import { drawGroupRouteInTransaction } from "@/db-functions/timelineGroupRoutes";
import { writeGroupPathInTransaction } from "@/db-functions/timelineLoosePaths";
import {
    readTrails,
    removeTrailInTransaction,
} from "@/db-functions/timelineTrails";
import type { DbTransaction } from "@/db-functions/types";
import { fieldPropertiesQueryOptions } from "@/hooks/queries/useFieldProperties";
import { SMOOTH } from "@/shapes/line/lineGeometry";
import { boxesAt } from "@/shapes/placed/placedBox";
import type { XY } from "@/shapes/types";
import {
    findGroupDrawTarget,
    findPathTarget,
    PathReads,
    type PathTarget,
} from "@/pathways/pathTarget";
import { editingPositionAt } from "@/timeline/timelineIsolationPlan";
import {
    planCanvasEdit,
    TimelineNotReadyError,
} from "@/timeline/timelineCoordinateWrites";
import {
    timelineResolverSettled,
    useTimelineResolverStore,
} from "@/timeline/timelineStore";
import type { TimelineText } from "@/timeline/timelineText";
import { warningFor } from "./positionEdit";
import { refuse, succeed } from "./runCommand";
import { timelineRefusal } from "./timelineRefusals";
import {
    resolveWhen,
    targetOf,
    whenSchema,
    type ResolvedWhen,
    type When,
} from "./when";
import { NothingChanged, RefusedInWrite, writeStep } from "./writeStep";
import type { CommandRefusal, CommandResult, CommandWarning } from "./result";
import type { CommandContext, CommandDefinition } from "./types";

/**
 * **Paths** for agents (fork #1600, pathways): the way marchers walk a move, written exactly as
 * the person's Paths tab writes it.
 *
 * - `set_path`: the Path pen. One performer gets a path of its own (`drawRouteInTransaction`,
 *   AP-R1); two or more get one group path (`drawGroupRouteInTransaction` through
 *   `writeGroupPathInTransaction`, AP-R8), left on their own copies unless they are a placed
 *   shape, as the pen leaves them (`keepsLiveFor`).
 * - `remove_path`: Remove path and Remove trail (AP-R2, AP-T4): back to the straight move, every
 *   end spot where it was.
 * - `set_follow` (`follow.ts`) and `set_marcher_order` (`marcherOrder.ts`) share the helpers here.
 *
 * Nothing is read from the screen: the move from the show at the `when` the agent names, the
 * marchers from the resolver, and whether a group is a placed shape from the show's recipes in
 * `ctx.db`. Each tool is one undo step, quiet (the person's toasts stay in their pen), and checked
 * against the show's revision from when the call arrived (`writeStep`).
 */

// ---------------------------------------------------------------------------------------------
// Shared parameters and helpers

/** A point of a path in steps from the center front, as agents give positions */
export const pathPointSchema = z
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
                "True: the path curves smoothly through this point, as a double-click makes a point smooth in the app. False or left out: a corner.",
            ),
    })
    .strict();

export type PathPoint = z.infer<typeof pathPointSchema>;

/** Performers as a list of ids, each once */
export const performerIds = (min: number, describe: string) =>
    z
        .array(idSchema("m"))
        .min(min)
        .max(1000)
        .refine((ids) => new Set(ids).size === ids.length, {
            message: "each marcher once",
        })
        .describe(describe);

export async function fieldProperties(): Promise<FieldProperties> {
    return queryClient.fetchQuery(fieldPropertiesQueryOptions());
}

/** Points in steps as the pen stores them: field units, smooth ones with a double-click's roundness */
export function pointsInField(
    points: readonly PathPoint[],
    field: FieldProperties,
): RoutePointInput[] {
    const step = field.pixelsPerStep;
    return points.map((p) => ({
        at: [
            field.centerFrontPoint.xPixels + p.x_steps * step,
            field.centerFrontPoint.yPixels - p.y_steps * step,
        ] as [number, number],
        ...(p.smooth ? { tension: SMOOTH } : {}),
    }));
}

/**
 * Why `ids` can't be named: some aren't in the show (`not_found`), or are locked items, which the
 * person's path tools leave out of the selection (`locked`)
 */
export async function performersRefusal(
    ids: readonly number[],
    ctx: CommandContext,
    param = "performers",
): Promise<CommandRefusal | undefined> {
    const known = new Set(
        (await getMarcherRowsIncludingItems({ db: ctx.db })).map((r) => r.id),
    );
    const unknown = ids.filter((id) => !known.has(id));
    if (unknown.length > 0)
        return refuse(
            "not_found",
            tolgee.t("commands.refusals.notFound", { param }),
            { param, ids: unknown },
        );
    const locked = await lockedItemMarcherIdsInTransaction(
        ctx.db as unknown as DbTransaction,
        ids,
    );
    if (locked.size > 0)
        return refuse("locked", tolgee.t("commands.refusals.locked"), {
            param,
            ids: [...locked],
        });
    return undefined;
}

/** Where a path tool acts: the beat its moves arrive at (the page's end), and its target */
export interface PathWhen {
    readonly resolved: ResolvedWhen;
    readonly beat: number;
    readonly target: ReturnType<typeof targetOf>;
}

/** `when` as the beat a path tool reads moves at, as the person's playhead on the page's end */
export async function resolvePathWhen(
    when: When,
    ctx: CommandContext,
): Promise<PathWhen | { refusal: CommandRefusal }> {
    const resolved = await resolveWhen(when, ctx.db);
    if ("refusal" in resolved) return resolved;
    const plan = planCanvasEdit(resolved.state);
    if (!plan.ok) return { refusal: timelineRefusal(plan.error) };
    return { resolved, beat: plan.beat, target: targetOf(resolved) };
}

/** The resolver once every committed write has reached it, or why there is none */
export async function settledResolver(): Promise<
    { resolver: Resolver } | { refusal: CommandRefusal }
> {
    await timelineResolverSettled();
    const resolver = useTimelineResolverStore.getState().resolver;
    return resolver
        ? { resolver }
        : { refusal: timelineRefusal(new TimelineNotReadyError()) };
}

/**
 * The person's refusal texts that name no marcher, said to an agent in its own words, each with
 * the parameter it comes from; the rest stay the timeline's generic refusal (ADR 0022 §6: show
 * text stays out of reasons). The marchers a refusal is about come in by `performers`; the trail's
 * own refusals by the parameter that shapes them (`leader`, `trail`, `ends`, `when`).
 */
const AGENT_REASONS: Record<string, { reason: string; param: string }> = {
    "timeline.refusals.route.followsTheLeader": {
        reason: "commands.paths.refusals.followsTheLeader",
        param: "performers",
    },
    "timeline.refusals.route.takenOverAtStart": {
        reason: "commands.paths.refusals.takenOver",
        param: "performers",
    },
    "timeline.refusals.route.notInMove": {
        reason: "commands.paths.refusals.noMove",
        param: "performers",
    },
    "timeline.refusals.route.spotShared": {
        reason: "commands.paths.refusals.spotShared",
        param: "performers",
    },
    "timeline.refusals.trail.hasPath": {
        reason: "commands.paths.refusals.hasPath",
        param: "performers",
    },
    "timeline.refusals.trail.alreadyFollows": {
        reason: "commands.paths.refusals.alreadyFollows",
        param: "performers",
    },
    "timeline.refusals.trail.partWay": {
        reason: "commands.paths.refusals.partWay",
        param: "performers",
    },
    "timeline.refusals.trail.sharedShape": {
        reason: "commands.paths.refusals.sharedShape",
        param: "performers",
    },
    "timeline.refusals.trail.notFitted": {
        reason: "commands.paths.refusals.notFitted",
        param: "performers",
    },
    "timeline.refusals.trail.notAnEnd": {
        reason: "commands.paths.refusals.notAnEnd",
        param: "leader",
    },
    "timeline.refusals.trail.tooShort": {
        reason: "commands.paths.refusals.tooShort",
        param: "trail",
    },
    "timeline.refusals.trail.noSpots": {
        reason: "commands.paths.refusals.noSpots",
        param: "ends",
    },
    "timeline.refusals.trail.notOneMove": {
        reason: "commands.paths.refusals.notOneMove",
        param: "performers",
    },
    "timeline.refusals.trail.noWindow": {
        reason: "commands.paths.refusals.noWindow",
        param: "when",
    },
};

/** The refusal for a path write's own refusal (`E-ARGS` with the person's text), or undefined */
export function pathRefusalOf(error: unknown): CommandRefusal | undefined {
    if (!(error instanceof TimelineWriteError) || !error.text) return undefined;
    return pathRefusalOfText(error.text);
}

/** `pathRefusalOf` for the person's refusal text itself (a check asked before writing) */
export function pathRefusalOfText({
    key,
    params,
}: TimelineText): CommandRefusal | undefined {
    // Even spacing's limit is a number, said as the person reads it
    if (key === "timeline.refusals.trail.evenTooWide")
        return refuse(
            "invalid_params",
            tolgee.t("commands.paths.refusals.evenTooWide", {
                limit: Number(params?.limit ?? 0),
            }),
            { param: "spacing_steps" },
        );
    const known = AGENT_REASONS[key];
    if (!known) return undefined;
    return refuse("edit_refused", tolgee.t(known.reason), {
        param: known.param,
    });
}

/** Runs `write`, turning the path write's own refusals into the agent's ones (rolled back) */
export const withPathRefusals =
    <R>(write: (tx: DbTransaction) => Promise<R>) =>
    async (tx: DbTransaction): Promise<R> => {
        try {
            return await write(tx);
        } catch (error) {
            const refusal = pathRefusalOf(error);
            if (refusal) throw new RefusedInWrite(refusal);
            throw error;
        }
    };

/** Whether two point lists are the same corners and curves in the same places */
function samePoints(
    stored: PathTarget["points"],
    given: readonly RoutePointInput[],
): boolean {
    return (
        stored.length === given.length &&
        stored.every(
            (p, i) =>
                Math.abs(p.at[0] - given[i]!.at[0]) < 1e-9 &&
                Math.abs(p.at[1] - given[i]!.at[1]) < 1e-9 &&
                (p.tension ?? 0) === (given[i]!.tension ?? 0) &&
                (p.bulge ?? 0) === 0,
        )
    );
}

const near = (a: XY, b: XY) =>
    Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9;

/** Whether `target` already walks `points` between the ends it has now: drawing it again changes nothing */
const alreadyWalks = (
    target: PathTarget,
    points: readonly RoutePointInput[],
): boolean =>
    target.routeId !== null &&
    target.exactLine === undefined &&
    target.toBulge === undefined &&
    target.ends !== null &&
    near(target.ends.from, target.from) &&
    near(target.ends.to, target.to) &&
    samePoints(target.points, points);

/**
 * Whether a loose group `target` (each member on its own identical copy, as the pen leaves a group
 * path that isn't a placed shape) already walks `points`: drawing it again would write the same
 * copies, so it changes nothing. Each member's copy is alone on its route, the copies are the same
 * geometry, drawn between the group's ends now, through `points`, with each member's offset now.
 */
async function looseCopiesWalk(
    target: PathTarget,
    points: readonly RoutePointInput[],
    reads: PathReads,
): Promise<boolean> {
    const group = target.group;
    if (!group || group.members.length < 2) return false;
    const routes = await reads.routes(target.timelineId);
    const lanes = group.members.map((m) =>
        routes.find(
            (r) =>
                r.marcherId === m.marcherId &&
                r.transitionId === m.transitionId &&
                r.offset !== null,
        ),
    );
    if (lanes.some((l) => l === undefined)) return false;
    const copies = lanes as NonNullable<(typeof lanes)[number]>[];
    if (new Set(copies.map((l) => l.routeId)).size !== copies.length)
        return false;
    if (copies.some((l) => l.laneCount !== 1 || l.exact)) return false;
    const geometry = copies[0]!.geometry;
    const text = JSON.stringify(geometry);
    if (copies.some((l) => JSON.stringify(l.geometry) !== text)) return false;
    const xy = ([x, y]: readonly [number, number]): XY => ({ x, y });
    return (
        geometry.toBulge === undefined &&
        near(xy(geometry.from), target.from) &&
        near(xy(geometry.to), target.to) &&
        samePoints(geometry.points, points) &&
        group.members.every((m, i) => near(xy(copies[i]!.offset!), m.offset))
    );
}

/**
 * The walkers whose span at their move's start is a join (taken over there), who would never walk
 * a path drawn for that move: the write refuses them (`takenOverAtStart`), so a dry run does too
 */
async function takenOverRefusal(
    ids: readonly number[],
    resolver: Resolver,
    reads: PathReads,
): Promise<CommandRefusal | undefined> {
    const moves = await reads.movesAt(ids);
    const taken = ids.filter((id) => {
        const move = moves.get(id);
        if (!move) return false;
        return !resolver
            .spanInfos(id)
            .some(
                (s) =>
                    s.assignmentId === move.row.id &&
                    s.start === move.transition.start_beat &&
                    s.kind === "founding",
            );
    });
    return taken.length > 0
        ? refuse(
              "edit_refused",
              tolgee.t("commands.paths.refusals.takenOver"),
              { param: "performers", ids: taken },
          )
        : undefined;
}

/**
 * Whether `ids` are exactly one placed shape's members at any of `beats` (the pen's `formsShape`),
 * read from the show the command writes to rather than the person's field: only then does a group
 * path the pen draws stay one live group path
 */
export async function formsPlacedShape(
    ids: readonly number[],
    beats: readonly number[],
    resolver: Pick<Resolver, "positionAt">,
    ctx: CommandContext,
): Promise<boolean> {
    const recipes = await readShapeRecipesOf({ db: ctx.db, marcherIds: ids });
    if (recipes.length === 0) return false;
    const ends = await readTimelineEndBeats(
        ctx.db,
        recipes.flatMap((r) => (r.timelineId === null ? [] : [r.timelineId])),
    );
    const members = new Set(ids);
    return beats.some((beat) =>
        boxesAt({
            recipes,
            endBeatOf: (id) => (id === null ? 0 : ends.get(id)),
            beat,
            positionOf: (id) => {
                try {
                    const [x, y] = editingPositionAt(resolver, id, beat);
                    return { x, y };
                } catch {
                    return undefined;
                }
            },
        }).some(
            (box) =>
                box.recipe.members.length === members.size &&
                box.recipe.members.every((m) => members.has(m.marcherId)),
        ),
    );
}

/** The marchers with no move arriving at `beat`, refused by the parameter that named them */
async function noMoveRefusal(
    reads: PathReads,
    ids: readonly number[],
): Promise<CommandRefusal | undefined> {
    const moves = await reads.movesAt(ids);
    const none = ids.filter((id) => !moves.get(id));
    if (none.length > 0)
        return refuse(
            "edit_refused",
            tolgee.t("commands.paths.refusals.noMove"),
            { param: "performers", ids: none },
        );
    const following = ids.filter(
        (id) => moves.get(id)!.transition.path_style === "follow_the_leader",
    );
    if (following.length > 0)
        return refuse(
            "edit_refused",
            tolgee.t("commands.paths.refusals.followsTheLeader"),
            { param: "performers", ids: following },
        );
    return undefined;
}

// ---------------------------------------------------------------------------------------------
// set_path

const setPathParams = z
    .object({
        performers: performerIds(
            1,
            "Who walks the path, by id like m_41. One performer gets a path of its own; two or more walk one group path together, each keeping its place in the group (its offset from the group's middle).",
        ),
        when: whenSchema.describe(
            "Where: a page (by id), or the person's time selection as you read it with get_context (its `context` token). The path is for the move that arrives at the end of that page.",
        ),
        points: z
            .array(pathPointSchema)
            .min(1)
            .max(200)
            .describe(
                "The points the path passes through, in walking order, in steps from the field's center front. The path runs from where they start the move, through these, to their end spots, which stay where they are. For a group, the points are for the group's middle.",
            ),
    })
    .strict();

export type SetPathParams = z.infer<typeof setPathParams>;

/** Each group member's transition on the path drawn, as the pen's `transitionsOf` gives them */
const transitionsOf = (target: PathTarget): Record<number, number> =>
    Object.fromEntries(
        target.group!.members.map((m) => [m.marcherId, m.transitionId]),
    );

/** What the pen would draw: one performer's own path, or a group path, or why not */
async function setPathTarget(
    ids: readonly number[],
    beat: number,
    resolver: Resolver,
    ctx: CommandContext,
    reads: PathReads,
): Promise<PathTarget | CommandRefusal> {
    const refused =
        (await noMoveRefusal(reads, ids)) ??
        (await takenOverRefusal(ids, resolver, reads));
    if (refused) return refused;
    if (ids.length === 1) {
        const target = await findPathTarget(
            ctx.db,
            resolver,
            ids[0]!,
            beat,
            reads,
        );
        return (
            target ??
            refuse("edit_refused", tolgee.t("commands.paths.refusals.noMove"), {
                param: "performers",
                ids: [...ids],
            })
        );
    }
    const target = await findGroupDrawTarget(
        ctx.db,
        resolver,
        ids,
        new Map(),
        beat,
    );
    if (!("kind" in target)) return target;
    if (target.kind === "noMove")
        return refuse(
            "edit_refused",
            tolgee.t("commands.paths.refusals.noMove"),
            { param: "performers", ids: [target.marcherId] },
        );
    return refuse("edit_refused", tolgee.t("commands.setPath.twoMoves"), {
        param: "performers",
    });
}

// eslint-disable-next-line max-lines-per-function
async function runSetPath(
    { performers: ids, when, points }: SetPathParams,
    ctx: CommandContext,
): Promise<CommandResult> {
    const where = await resolvePathWhen(when, ctx);
    if ("refusal" in where) return where.refusal;
    const { beat, target: at } = where;
    const named = await performersRefusal(ids, ctx);
    if (named) return named;
    const stored = pointsInField(points, await fieldProperties());
    const settled = await settledResolver();
    if ("refusal" in settled) return settled.refusal;
    const { resolver } = settled;
    const reads = new PathReads(ctx.db, beat);
    const target = await setPathTarget(ids, beat, resolver, ctx, reads);
    if ("ok" in target) return target;
    const walkers = [...ids].sort((a, b) => a - b);
    const group = target.group;
    // Kept one live group path only when they are a placed shape, as the pen keeps it
    const keepLive = group
        ? await formsPlacedShape(
              walkers,
              [beat, target.start, target.end],
              resolver,
              ctx,
          )
        : false;
    const unchanged = () =>
        succeed(tolgee.t("commands.setPath.unchanged"), {
            target: at,
            changed: { marchers: [] },
            ...(ctx.dryRun ? { dryRun: true } : {}),
        });
    // Drawn again exactly as it is: nothing to write. A live group path is the route itself; a
    // loose one is the members' identical copies, which drawing again would write the same
    if ((!group || keepLive) && alreadyWalks(target, stored))
        return unchanged();
    if (group && !keepLive && (await looseCopiesWalk(target, stored, reads)))
        return unchanged();
    if (ctx.dryRun)
        return succeed(
            tolgee.t("commands.setPath.summaryDryRun", {
                count: walkers.length,
            }),
            { target: at, changed: { marchers: walkers }, dryRun: true },
        );

    const written = await writeStep(
        ctx,
        group ? "drawGroupRoute" : "drawRoute",
        withPathRefusals(async (tx) => {
            if (!group) {
                await drawRouteInTransaction({
                    tx,
                    timelineId: target.timelineId,
                    marcherId: target.marcherId,
                    points: stored,
                });
                return { sharedIds: [] as number[] };
            }
            const memberIds = group.members.map((m) => m.marcherId);
            return await writeGroupPathInTransaction(tx, {
                timelineId: target.timelineId,
                marcherIds: memberIds,
                keepLive,
                transitions: transitionsOf(target),
                draw: true,
                edit: (inner) =>
                    drawGroupRouteInTransaction({
                        tx: inner,
                        timelineId: target.timelineId,
                        marcherIds: memberIds,
                        points: stored,
                    }),
                routeOf: (r) => r.routeId,
            });
        }),
        { marcherParam: "performers" },
    );
    if ("refusal" in written) return written.refusal;
    if (!written.committed) return unchanged();
    // Left one live group path (D-22): who shares a spot, as the pen's toast names them
    const warnings = warningFor(
        "kept_as_group_path",
        "commands.setPath.warnings.keptLive",
        written.result.sharedIds,
    );
    return succeed(
        tolgee.t(
            group
                ? "commands.setPath.summaryGroup"
                : "commands.setPath.summary",
            { count: walkers.length },
        ),
        {
            target: at,
            changed: { marchers: walkers },
            ...(warnings.length > 0 ? { warnings } : {}),
        },
    );
}

export const setPathCommand: CommandDefinition<SetPathParams> = {
    id: "setPath",
    params: setPathParams,
    writes: true,
    forAgents: {
        name: "set_path",
        titleKey: "commands.setPath.title",
        descriptionKey: "commands.setPath.description",
        destructive: true,
        idempotent: true,
    },
    stepLabel: () => tolgee.t("commands.setPath.step"),
    stepPage: ({ when }) => ("page" in when ? when.page : null),
    run: runSetPath,
};

// ---------------------------------------------------------------------------------------------
// remove_path

const removePathParams = z
    .object({
        performers: performerIds(
            1,
            "Whose path to remove, by id like m_41. A group path or a follow-the-leader trail goes for everyone who walks it, as Remove path does in the app.",
        ),
        when: whenSchema.describe(
            "Where: a page (by id), or the person's time selection as you read it with get_context (its `context` token). The path of the move that arrives at the end of that page goes.",
        ),
    })
    .strict();

export type RemovePathParams = z.infer<typeof removePathParams>;

/** The paths `ids` walk in their moves at `beat`: trails by route, and drawn routes */
async function pathsWalked(
    ids: readonly number[],
    reads: PathReads,
): Promise<{ trails: Set<number>; routes: Set<number> }> {
    const trails = new Set<number>();
    const routes = new Set<number>();
    const moves = await reads.movesAt(ids);
    await reads.preloadLanes(ids);
    for (const id of ids) {
        const move = moves.get(id);
        if (!move) continue;
        const { transition, row } = move;
        if (
            transition.path_style === "follow_the_leader" &&
            transition.route_id !== null
        ) {
            trails.add(transition.route_id);
            continue;
        }
        const lane = await reads.laneOn(transition.id, row.slot_index);
        if (lane) routes.add(lane.route_id);
    }
    return { trails, routes };
}

/** Everyone who walks those paths now: each trail's line and each route's lanes */
async function walkersOfPaths(
    paths: { trails: Set<number>; routes: Set<number> },
    ctx: CommandContext,
): Promise<number[]> {
    const out = new Set<number>();
    for (const routeId of paths.routes)
        for (const id of await marchersOnLanes(
            ctx.db,
            await lanesOfRoute(ctx.db, routeId),
        ))
            out.add(id);
    if (paths.trails.size > 0) {
        for (const trail of await readTrails(ctx.db))
            if (paths.trails.has(trail.routeId))
                for (const id of trail.marcherIds) out.add(id);
    }
    return [...out].sort((a, b) => a - b);
}

async function runRemovePath(
    { performers: ids, when }: RemovePathParams,
    ctx: CommandContext,
): Promise<CommandResult> {
    const where = await resolvePathWhen(when, ctx);
    if ("refusal" in where) return where.refusal;
    const { beat, target: at } = where;
    const named = await performersRefusal(ids, ctx);
    if (named) return named;
    const reads = new PathReads(ctx.db, beat);
    const moves = await reads.movesAt(ids);
    const none = ids.filter((id) => !moves.get(id));
    if (none.length > 0)
        return refuse(
            "edit_refused",
            tolgee.t("commands.paths.refusals.noMove"),
            { param: "performers", ids: none },
        );
    const paths = await pathsWalked(ids, reads);
    const unchanged = () =>
        succeed(tolgee.t("commands.removePath.unchanged"), {
            target: at,
            changed: { marchers: [] },
            ...(ctx.dryRun ? { dryRun: true } : {}),
        });
    if (paths.trails.size === 0 && paths.routes.size === 0) return unchanged();
    const walkers = await walkersOfPaths(paths, ctx);
    const others = (all: readonly number[]) =>
        warningFor(
            "others_on_path",
            "commands.removePath.warnings.others",
            all.filter((id) => !ids.includes(id)),
        );
    if (ctx.dryRun)
        return succeed(
            tolgee.t("commands.removePath.summaryDryRun", {
                count: walkers.length,
            }),
            {
                target: at,
                changed: { marchers: walkers },
                dryRun: true,
                ...withWarnings(others(walkers)),
            },
        );
    const written = await writeStep(
        ctx,
        paths.trails.size > 0 && paths.routes.size === 0
            ? "removeTrail"
            : "removeRoute",
        withPathRefusals(async (tx) => {
            const gone = new Set<number>();
            for (const routeId of paths.trails)
                for (const id of (
                    await removeTrailInTransaction({ tx, routeId })
                ).marcherIds)
                    gone.add(id);
            for (const routeId of paths.routes)
                for (const id of (
                    await removeRouteInTransaction({ tx, routeId })
                ).marcherIds)
                    gone.add(id);
            if (gone.size === 0) throw new NothingChanged<number[]>([]);
            return [...gone].sort((a, b) => a - b);
        }),
        { marcherParam: "performers" },
    );
    if ("refusal" in written) return written.refusal;
    if (!written.committed) return unchanged();
    return succeed(
        tolgee.t("commands.removePath.summary", {
            count: written.result.length,
        }),
        {
            target: at,
            changed: { marchers: written.result },
            ...withWarnings(others(written.result)),
        },
    );
}

const withWarnings = (warnings: CommandWarning[]) =>
    warnings.length > 0 ? { warnings } : {};

export const removePathCommand: CommandDefinition<RemovePathParams> = {
    id: "removePath",
    params: removePathParams,
    writes: true,
    forAgents: {
        name: "remove_path",
        titleKey: "commands.removePath.title",
        descriptionKey: "commands.removePath.description",
        destructive: true,
        idempotent: true,
    },
    stepLabel: () => tolgee.t("commands.removePath.step"),
    stepPage: ({ when }) => ("page" in when ? when.page : null),
    run: runRemovePath,
};
