import { and, desc, eq, gt, inArray, lte } from "drizzle-orm";
import {
    routeEndsChanged,
    type AdjustProfile,
    type Resolver,
    type RoutePoint,
} from "@openmarch/core";
import { schema } from "@/global/database/db";
import type { DbConnection } from "@/db-functions/types";
import { withTimelineWriteLock } from "@/db-functions/history";
import { readRoutes, type MoveRoute } from "@/db-functions/timelineRoutes";
import { meanOf, readGroupPaths } from "@/db-functions/timelineGroupRoutes";
import { lanesOfTransitions } from "@/db-functions/timelineLanes";
import { assert } from "@/utilities/assert";
import {
    followOrder,
    followTrailRefusal,
    keptLineUpAt,
    readTrails,
    type MoveTrail,
} from "@/db-functions/timelineTrails";
import type { XY } from "@/shapes/types";
import type { TimelineText } from "@/timeline/timelineText";

/**
 * Who a path is drawn for and between which spots (pathways step 1, spec v0.9 R-14): one marcher's
 * move at the playhead, from where it starts (`from`) to its end spot (`to`), and the route it
 * walks there now, if any.
 */

/** A route's last-leg bulge as a target carries it (R-14″) */
const toBulgeOf = (g: { toBulge?: number }): { toBulge?: number } =>
    g.toBulge === undefined ? {} : { toBulge: g.toBulge };

export interface PathTarget {
    timelineId: number;
    transitionId: number;
    marcherId: number;
    /** The move's counts, in beats */
    start: number;
    end: number;
    /** Where the marcher stands at the move's start (R-14's A) */
    from: XY;
    /** Its end spot (R-14's B) */
    to: XY;
    /** The route it walks now, or null for a straight (or arc) move */
    routeId: number | null;
    /** The route's points, in walking order, smooth ones with their tension (none without a route) */
    points: readonly RoutePoint[];
    /** The ends the route was drawn against (its `from` and `to`, R-14's F and G), or null */
    ends: { from: XY; to: XY } | null;
    /** The route's last leg's bulge (`toBulge`, R-14″, step 10a); absent for none */
    toBulge?: number;
    /**
     * An own path walked exactly (ADR 0018: a recorded take, an import): the line the marcher
     * walks, drawn in place of `points`, which an exact path doesn't keep (its route holds only its
     * ends). Absent for a drawn path.
     */
    exactLine?: XY[];
    /**
     * A group path (pathways step 15), or null for one marcher's own path. For a group the
     * target's `from` and `to` are the reference line's ends (F and G), `routeId` the group path
     * (null while a new one is drawn) and `points` its reference points; `marcherId` and
     * `transitionId` are its first member's.
     */
    group: GroupTarget | null;
    /**
     * A path read by its route (`targetOfRoute`): from the earliest start to the latest end of
     * the transitions its lanes are on. A group path's members can be in several transitions of
     * one move (AP-R8), so a selected path stays selected while the playhead is anywhere in them
     * (AP-O4). Absent otherwise: then `start` and `end` are the move's.
     */
    span?: { start: number; end: number };
    /**
     * Where a saved group path's line is drawn from and to: the middle of its members' starts
     * and end spots now, so the line stays on a box that has moved (AP-R5). `from` and `to` stay
     * the stored F and G, which the walk and the curve's end tangents read. Absent for an own
     * path (`from` and `to` are already its real ends) and for a group path being drawn.
     */
    drawnEnds?: { from: XY; to: XY };
    /**
     * A follow-the-leader trail (pathways step 4, spec Appendix K), or absent. Then the target's
     * `from` is where the leader starts, `to` the end spot the line is entered at, `routeId` the
     * trail's route (null while a new trail is drawn) and `points` its drawn points; `marcherId`
     * and `transitionId` are the leader's.
     */
    trail?: TrailTarget | null;
    /**
     * A group path with one lane (a Detached copy, AP-R9, or a group path every other spot left),
     * shown and edited as that lane: `from`, `to`, `ends` and `points` are the route's plus the
     * lane's offset, and its one member's offset is zero, so the editor draws and hands back the
     * copy where its marcher walks it; point edits by the route take them so (`editPathPoints`).
     * Absent for every other path.
     */
    lane?: OneLane;
}

/** A one-lane path's lane (`PathTarget.lane`) */
export interface OneLane {
    /** The lane's offset, added to the route's points to show them */
    offset: XY;
    /** The group path it was Detached from (K6), or null */
    detachedFrom: number | null;
}

/** The line that follows a trail: who, in what order, and where each starts and ends */
export interface TrailTarget {
    /** The line, tail first; the leader is the last */
    members: readonly {
        marcherId: number;
        drill: string;
        /** Where it starts (the line-up runs through these) */
        from: XY;
        /** Its end spot (the line runs on through these, from the entrance to the leader's) */
        to: XY;
        /**
         * Its slot's index on `endLine` (step 6): which end spot is its own, by slot, never by
         * where the spots are (an end line may touch itself). Absent while a new trail is drawn.
         */
        endAt?: number;
        /**
         * The beat its founding span ends when that is before the move's end (taken over, or
         * cut by a higher layer, partway): it turns at no corner after it (TC-2). Absent: the end.
         */
        until?: number;
    }[];
    leaderId: number;
    /** Whether the other end leads (R-12′); false while a new trail is drawn */
    reverse: boolean;
    /** The line it starts along, when that keeps an earlier trail's corner (R-9″), as stored */
    lineUp?: readonly (readonly [number, number])[] | null;
    /**
     * Whether the line ends along the way (R-13″, dragged out, step 4b): Reverse is off then
     * (owner, 2026-11-10: drag the trail out of the other end instead)
     */
    along?: boolean;
    /**
     * The end line every slot's destination makes, in the order the line enters it (slot order,
     * or reversed with R-12′), vacant slots included (R-13′): what corner counts read for a trail
     * that isn't along the way (step 6, TC-1). Absent while a new trail is drawn: then it is the
     * members' end spots, tail first.
     */
    endLine?: readonly XY[];
    /**
     * Nobody founds the move (each taken over at its start): the line is shown by its slots, so
     * it can be reversed or removed, but nobody walks the trail, so no corner counts (TC-2)
     */
    unfounded?: boolean;
}

/** A member of a group path: where it starts and ends, and its lane's offset from the reference */
export interface GroupMember {
    marcherId: number;
    transitionId: number;
    drill: string;
    /** Its lane's offset: its lane is the reference line moved by it */
    offset: XY;
    /** Its real start at the move's start (R-14's A) */
    from: XY;
    /** Its end spot (R-14's B) */
    to: XY;
    /** Its lane's row, slot and Adjust (step 3b); absent while a new group path is drawn */
    laneId?: number;
    slot?: number;
    adjust?: AdjustProfile | null;
}

/** Who walks a group path, and the selected marchers in the move who don't (step 15) */
export interface GroupTarget {
    members: readonly GroupMember[];
    /** Selected marchers in the move off the group path; `ownPath` when they walk one */
    outside: readonly {
        marcherId: number;
        drill: string;
        from: XY;
        ownPath: boolean;
        /** Walks a copy Detached from this group path (AP-R9), which Rejoin brings back */
        detached?: boolean;
    }[];
    /**
     * Everyone on a copy Detached from this group path, selected or not, so the field can mark
     * who is off it whenever it shows (interaction system, rule 5). Absent when none is, and for
     * paths read without it (Paths All's)
     */
    detachedMembers?: readonly { marcherId: number; drill: string; from: XY }[];
    /**
     * A loose path (interaction round 7): the selected marchers each walk their own copy of one
     * path (identical, made together and edited together since), shown as one line to edit
     * together. Every edit is saved as their own copies again (`writeGroupPath`), even when the
     * marchers have since become a placed shape (review of #900: nothing re-links them silently);
     * only drawing it again with exactly a placed shape's members makes a live group path. So it
     * has no Detach, Rejoin or Match group. `routeId` is the first member's copy, which no write
     * edits alone: an edit finds the copies, and is refused when they no longer match. Absent
     * otherwise.
     */
    loose?: boolean;
}

/**
 * `target`, a group path with one lane, as that lane (`PathTarget.lane`): the route's ends and
 * points moved by the lane's offset, and the member's offset zero.
 */
export function onItsLane(
    target: PathTarget,
    offset: XY,
    detachedFrom: number | null,
): PathTarget {
    const add = (p: XY): XY => ({ x: p.x + offset.x, y: p.y + offset.y });
    return {
        ...target,
        from: add(target.from),
        to: add(target.to),
        points: target.points.map((p) => ({
            ...p,
            at: [p.at[0] + offset.x, p.at[1] + offset.y] as [number, number],
        })),
        ends: target.ends
            ? { from: add(target.ends.from), to: add(target.ends.to) }
            : null,
        group: target.group && {
            ...target.group,
            members: target.group.members.map((m) => ({
                ...m,
                offset: { x: 0, y: 0 },
            })),
        },
        lane: { offset, detachedFrom },
    };
}

/** A group path in a move as `readGroupPaths` reads it */
export interface GroupPathRow {
    routeId: number;
    marcherIds: readonly number[];
    detachedFrom: number | null;
    /** How many lanes it has: a copy has one, and is nobody's group path to Rejoin */
    laneCount?: number;
}

/**
 * Where Rejoin puts the selected marchers (AP-R10), or null when it isn't offered:
 *
 * - a group path shown with selected marchers off it: onto it, those marchers;
 * - a Detached copy shown: onto the group path it came from, never onto the copy (review of
 *   #900, S1), its marcher and any other selected marcher off that path;
 * - nothing shown: onto the one group path every selected copy came from (two detached members of
 *   one group, with another group path in the move). With no selected copy, nothing: sim round 3
 *   saw Rejoin offered to marchers who were never on the move's group path.
 *
 * `groups` are the move's group paths (`readGroupPaths`), needed unless a non-copy is shown.
 */
export function rejoinTargetOf(
    shown: PathTarget | null,
    groups: readonly GroupPathRow[] | null,
    timelineId: number,
    selectedIds: readonly number[],
): { timelineId: number; routeId: number; marcherIds: number[] } | null {
    const copyOf = shown?.lane?.detachedFrom ?? null;
    if (shown && copyOf === null) {
        const outside = shown.group?.outside.map((m) => m.marcherId) ?? [];
        return outside.length > 0 && shown.routeId !== null
            ? {
                  timelineId: shown.timelineId,
                  routeId: shown.routeId,
                  marcherIds: outside,
              }
            : null;
    }
    if (!groups) return null;
    const selected = new Set(selectedIds);
    const sources = new Set(
        groups
            .filter(
                (g) =>
                    g.detachedFrom !== null &&
                    g.marcherIds.some((m) => selected.has(m)),
            )
            .map((g) => g.detachedFrom!),
    );
    const source = copyOf ?? (sources.size === 1 ? [...sources][0]! : null);
    const onto =
        source !== null ? groups.find((g) => g.routeId === source) : undefined;
    if (!onto) return null;
    const off = selectedIds.filter((id) => !onto.marcherIds.includes(id));
    return off.length > 0
        ? { timelineId, routeId: onto.routeId, marcherIds: off }
        : null;
}

/**
 * Whether Paths All draws `target` as a group path object, its one line with faint lanes (AP-O7).
 * A one-lane path (a Detached copy) is one marcher's path, so it draws as an own path does: its
 * marcher's start flag positions' path, at the paths level's normal weight.
 */
export const drawnAsGroup = (target: PathTarget): boolean =>
    target.group !== null && !target.lane;

/**
 * Of the group paths `on` that selected marchers walk, the one to show: the only one, or the only
 * one that isn't a copy Detached from another of them (its detached members are then "outside" it,
 * and Rejoin brings them back). Null when that doesn't pick one.
 */
export function groupToShow<
    G extends { routeId: number; detachedFrom: number | null },
>(on: readonly G[]): G | null {
    if (on.length === 1) return on[0]!;
    const ids = new Set(on.map((g) => g.routeId));
    const main = on.filter(
        (g) => g.detachedFrom === null || !ids.has(g.detachedFrom),
    );
    return main.length === 1 ? main[0]! : null;
}

/**
 * With only marchers on copies Detached from one group path selected (two or more copies), that
 * group path, so it stays shown with them off it and Rejoin on its bar (interaction round 2:
 * after Detach the bar stays). Null otherwise.
 */
export function sourceOfCopies<
    G extends { routeId: number; detachedFrom: number | null },
>(on: readonly G[], groups: readonly G[]): G | null {
    const source = on[0]?.detachedFrom ?? null;
    if (source === null || on.some((g) => g.detachedFrom !== source))
        return null;
    return groups.find((g) => g.routeId === source) ?? null;
}

const xy = (p: readonly [number, number]): XY => ({ x: p[0], y: p[1] });

type MoveRow = {
    row: typeof schema.timeline_assignments.$inferSelect;
    transition: typeof schema.timeline_transitions.$inferSelect;
};

/** Marchers per `movesAt` query, well under SQLite's bound-parameter limit */
const MOVES_AT_CHUNK = 500;

/**
 * Each of `marcherIds`' move at `beat`, or null: the row holding the beat or arriving on it
 * (`moveIsAt`), the top layer when rows overlap. A row leaving from the beat never is: the
 * playhead on a page flag is that page's, so the next page's move isn't at it even when nothing
 * arrives there (owner, 2026-11-18: a trail showed with the page before it selected).
 *
 * One query per {@link MOVES_AT_CHUNK} marchers, not one per marcher (#1119).
 */
async function movesAt(
    db: DbConnection,
    marcherIds: readonly number[],
    beat: number,
): Promise<Map<number, MoveRow | null>> {
    const A = schema.timeline_assignments;
    const T = schema.timeline_transitions;
    const ids = [...new Set(marcherIds)];
    const moves = new Map<number, MoveRow | null>(ids.map((id) => [id, null]));
    for (let i = 0; i < ids.length; i += MOVES_AT_CHUNK) {
        const rows = await db
            .select({ row: A, transition: T })
            .from(A)
            .innerJoin(T, eq(A.transition_id, T.id))
            .where(
                and(
                    inArray(A.marcher_id, ids.slice(i, i + MOVES_AT_CHUNK)),
                    lte(A.start_beat, beat),
                    gt(A.end_beat, beat - 1e-9),
                ),
            )
            .orderBy(desc(A.layer), desc(A.start_beat))
            .all();
        // In that order, each marcher's first row at the beat is its move
        for (const r of rows)
            if (
                moves.get(r.row.marcher_id) === null &&
                moveIsAt({ start: r.row.start_beat, end: r.row.end_beat }, beat)
            )
                moves.set(r.row.marcher_id, r);
    }
    return moves;
}

/**
 * The rows the path targets at one beat read, each read once and kept (#1119). The path pen asks
 * for the whole selection's targets whenever it or the resolver changes, an undo that selects an
 * ensemble included; one marcher at a time, that was several queries per selected marcher, each a
 * round trip queued ahead of the next edit or undo. Pass one to the target functions asked for
 * together, at the same beat; a new one reads afresh.
 */
export class PathReads {
    private readonly moves = new Map<number, MoveRow | null>();
    private readonly groupPathsOf = new Map<
        number,
        ReturnType<typeof readGroupPaths>
    >();
    private readonly routesOf = new Map<number, Promise<MoveRoute[]>>();
    private readonly lanesOf = new Map<
        number,
        Promise<Awaited<ReturnType<typeof lanesOfTransitions>>>
    >();

    constructor(
        readonly db: DbConnection,
        readonly beat: number,
    ) {}

    /** {@link movesAt}, reading only the marchers not read yet, all in one go */
    async movesAt(
        marcherIds: readonly number[],
    ): Promise<ReadonlyMap<number, MoveRow | null>> {
        const missing = marcherIds.filter((id) => !this.moves.has(id));
        if (missing.length > 0)
            for (const [id, move] of await movesAt(this.db, missing, this.beat))
                this.moves.set(id, move);
        return this.moves;
    }

    async moveAt(marcherId: number): Promise<MoveRow | null> {
        return (await this.movesAt([marcherId])).get(marcherId) ?? null;
    }

    groupPaths(timelineId: number): ReturnType<typeof readGroupPaths> {
        let read = this.groupPathsOf.get(timelineId);
        if (!read) {
            read = readGroupPaths(this.db, timelineId);
            this.groupPathsOf.set(timelineId, read);
        }
        return read;
    }

    routes(timelineId: number): Promise<MoveRoute[]> {
        let read = this.routesOf.get(timelineId);
        if (!read) {
            read = readRoutes(this.db, timelineId);
            this.routesOf.set(timelineId, read);
        }
        return read;
    }

    /**
     * `laneOn`, from every lane of the transition, read once. Read the lanes of several
     * transitions together first with {@link preloadLanes}.
     */
    async laneOn(transitionId: number, slot: number) {
        let read = this.lanesOf.get(transitionId);
        if (!read) {
            read = lanesOfTransitions(this.db, [transitionId]);
            this.lanesOf.set(transitionId, read);
        }
        return (await read).find((lane) => lane.slot_index === slot);
    }

    /** Reads the lanes of the moves of `marcherIds` in one query, for {@link laneOn} */
    async preloadLanes(marcherIds: readonly number[]): Promise<void> {
        const moves = await this.movesAt(marcherIds);
        const ids = [
            ...new Set(
                marcherIds
                    .map((id) => moves.get(id)?.transition.id)
                    .filter((id): id is number => id !== undefined),
            ),
        ].filter((id) => !this.lanesOf.has(id));
        if (ids.length === 0) return;
        const all = lanesOfTransitions(this.db, ids);
        for (const id of ids)
            this.lanesOf.set(
                id,
                all.then((lanes) =>
                    lanes.filter((l) => l.transition_id === id),
                ),
            );
    }
}

/** `reads` when given (it must be for `beat`), else a new one */
const readsAt = (
    db: DbConnection,
    beat: number,
    reads: PathReads | undefined,
): PathReads => {
    if (!reads) return new PathReads(db, beat);
    assert(
        reads.beat === beat,
        `PathReads for beat ${reads.beat} asked about beat ${beat}`,
    );
    return reads;
};

/** Why a group path can't be drawn or shown for a selection, or the move they share */
export type GroupMove =
    | { kind: "move"; timelineId: number; start: number; end: number }
    | { kind: "noMove"; marcherId: number }
    | { kind: "twoMoves" };

/** The one move at `beat` that every one of `marcherIds` is in, or why there's none. */
export async function groupMoveAt(
    db: DbConnection,
    marcherIds: readonly number[],
    beat: number,
    reads?: PathReads,
): Promise<GroupMove> {
    let move: GroupMove | null = null;
    const moves = await readsAt(db, beat, reads).movesAt(marcherIds);
    for (const id of marcherIds) {
        const at = moves.get(id) ?? null;
        if (!at) return { kind: "noMove", marcherId: id };
        const t = at.transition;
        if (move === null)
            move = {
                kind: "move",
                timelineId: t.timeline_id,
                start: t.start_beat,
                end: t.end_beat,
            };
        else if (move.kind === "move" && move.timelineId !== t.timeline_id)
            return { kind: "twoMoves" };
    }
    return move ?? { kind: "twoMoves" };
}

/** The selected marchers off a shown group path (`GroupTarget.outside`), in the order given */
async function outsideMarchers(
    reads: PathReads,
    resolver: Pick<Resolver, "explain">,
    ids: readonly number[],
    drills: ReadonlyMap<number, string>,
    moveStart: number,
    detached: ReadonlySet<number>,
): Promise<GroupTarget["outside"][number][]> {
    const outside: GroupTarget["outside"][number][] = [];
    const moves = await reads.movesAt(ids);
    await reads.preloadLanes(ids);
    for (const id of ids) {
        const at = moves.get(id) ?? null;
        const lane = at
            ? await reads.laneOn(at.transition.id, at.row.slot_index)
            : undefined;
        outside.push({
            marcherId: id,
            drill: drills.get(id) ?? `${id}`,
            from: xy(resolver.explain(id, moveStart).origin),
            ownPath: lane !== undefined && lane.offset_x === null,
            ...(detached.has(id) ? { detached: true } : {}),
        });
    }
    return outside;
}

/**
 * The group path to show for the selected `marcherIds` (two or more, or one on a group path) at
 * `beat` (spec Appendix I.8, "What shows"): when they are all in one move, at least one walks a
 * group path there, and every one on a group path walks the same one. Null otherwise.
 */
export async function findGroupTarget(
    db: DbConnection,
    resolver: Pick<Resolver, "explain" | "positionAt">,
    marcherIds: readonly number[],
    drills: ReadonlyMap<number, string>,
    beat: number,
    reads = new PathReads(db, beat),
): Promise<PathTarget | null> {
    const move = await groupMoveAt(db, marcherIds, beat, reads);
    if (move.kind !== "move") return null;
    const groups = await reads.groupPaths(move.timelineId);
    const selected = new Set(marcherIds);
    const on = groups.filter((g) => g.marcherIds.some((m) => selected.has(m)));
    const group = groupToShow(on) ?? sourceOfCopies(on, groups);
    if (!group)
        return await looseTarget(
            db,
            resolver,
            move,
            on,
            marcherIds,
            drills,
            reads,
        );
    // Selected marchers on copies Detached from it are off it, and can Rejoin
    const detached = new Set(
        on
            .filter((g) => g.detachedFrom === group.routeId)
            .flatMap((g) => g.marcherIds),
    );
    const routes = await reads.routes(move.timelineId);
    const route = routes.filter((r) => r.routeId === group.routeId);
    if (route.length === 0) return null;
    const members: GroupMember[] = [];
    const seen = new Set<number>();
    for (const r of [...route].sort((a, b) => a.marcherId - b.marcherId)) {
        if (seen.has(r.marcherId)) continue;
        seen.add(r.marcherId);
        const o = r.offset ?? [0, 0];
        members.push({
            marcherId: r.marcherId,
            transitionId: r.transitionId,
            drill: drills.get(r.marcherId) ?? `${r.marcherId}`,
            offset: { x: o[0], y: o[1] },
            from: xy(resolver.explain(r.marcherId, r.start).origin),
            to: xy(resolver.positionAt(r.marcherId, r.end)),
            laneId: r.laneId,
            slot: r.slot,
            adjust: r.adjust,
        });
    }
    const outside = await outsideMarchers(
        reads,
        resolver,
        [...marcherIds]
            .sort((a, b) => a - b)
            .filter((id) => !group.marcherIds.includes(id)),
        drills,
        move.start,
        detached,
    );
    const detachedMembers = groups
        .filter((g) => g.detachedFrom === group.routeId)
        .flatMap((g) => g.marcherIds)
        .filter((id, i, all) => all.indexOf(id) === i)
        .sort((a, b) => a - b)
        .map((id) => ({
            marcherId: id,
            drill: drills.get(id) ?? `${id}`,
            from: xy(resolver.explain(id, move.start).origin),
        }));
    const g = route[0]!.geometry;
    const target: PathTarget = {
        timelineId: move.timelineId,
        transitionId: members[0]!.transitionId,
        marcherId: members[0]!.marcherId,
        start: move.start,
        end: move.end,
        from: xy(g.from),
        to: xy(g.to),
        routeId: group.routeId,
        points: g.points,
        ends: { from: xy(g.from), to: xy(g.to) },
        ...toBulgeOf(g),
        drawnEnds: drawnEndsOf(
            members,
            copiesOf(routes, group.routeId, resolver),
        ),
        group: {
            members,
            outside,
            ...(detachedMembers.length > 0 ? { detachedMembers } : {}),
        },
    };
    return group.laneCount === 1
        ? onItsLane(target, members[0]!.offset, group.detachedFrom)
        : target;
}

/**
 * The loose path the selected `marcherIds` (two or more) walk (interaction round 7): when each
 * walks its own copy (a route with one lane) and every copy has the same geometry, one target over
 * them, its line the copies' common one and each member on its lane, as a group path's are.
 * Null otherwise: copies edited apart, or a selected marcher on no copy.
 */
async function looseTarget(
    db: DbConnection,
    resolver: Pick<Resolver, "explain" | "positionAt">,
    move: Extract<GroupMove, { kind: "move" }>,
    on: readonly {
        routeId: number;
        marcherIds: readonly number[];
        laneCount: number;
    }[],
    marcherIds: readonly number[],
    drills: ReadonlyMap<number, string>,
    reads: PathReads,
): Promise<PathTarget | null> {
    const ids = [...new Set(marcherIds)].sort((a, b) => a - b);
    if (ids.length < 2 || on.length !== ids.length) return null;
    if (on.some((g) => g.laneCount !== 1 || g.marcherIds.length !== 1))
        return null;
    const walked = new Set(on.map((g) => g.marcherIds[0]!));
    if (ids.some((id) => !walked.has(id))) return null;
    const routeIds = new Set(on.map((g) => g.routeId));
    // The stored geometry text, as a write's `copiesOf` compares it: identical copies only
    const stored = await db
        .select({ geometry: schema.timeline_routes.geometry })
        .from(schema.timeline_routes)
        .where(inArray(schema.timeline_routes.id, [...routeIds]))
        .all();
    if (
        stored.length !== routeIds.size ||
        new Set(stored.map((r) => r.geometry)).size !== 1
    )
        return null;
    const routes = (await reads.routes(move.timelineId)).filter((r) =>
        routeIds.has(r.routeId),
    );
    const members: GroupMember[] = [];
    const seen = new Set<number>();
    for (const r of [...routes].sort((a, b) => a.marcherId - b.marcherId)) {
        if (seen.has(r.marcherId)) continue;
        seen.add(r.marcherId);
        const o = r.offset ?? [0, 0];
        members.push({
            marcherId: r.marcherId,
            transitionId: r.transitionId,
            drill: drills.get(r.marcherId) ?? `${r.marcherId}`,
            offset: { x: o[0], y: o[1] },
            from: xy(resolver.explain(r.marcherId, r.start).origin),
            to: xy(resolver.positionAt(r.marcherId, r.end)),
            laneId: r.laneId,
            slot: r.slot,
            adjust: r.adjust,
        });
    }
    if (members.length < 2) return null;
    const first = routes.find((r) => r.marcherId === members[0]!.marcherId)!;
    const g = first.geometry;
    return {
        timelineId: move.timelineId,
        transitionId: members[0]!.transitionId,
        marcherId: members[0]!.marcherId,
        start: move.start,
        end: move.end,
        from: xy(g.from),
        to: xy(g.to),
        routeId: first.routeId,
        points: g.points,
        ends: { from: xy(g.from), to: xy(g.to) },
        ...toBulgeOf(g),
        drawnEnds: drawnEndsOf(members),
        group: { members, outside: [], loose: true },
    };
}

/** Who walks a group path or a copy Detached from it: by marcher, where it starts and ends */
type Walker = { marcherId: number; from: XY; to: XY };

/**
 * The walkers of the copies Detached from group path `routeId` (K6), from `routes` (`readRoutes`):
 * they count toward where its line is drawn (`drawnEndsOf`)
 */
function copiesOf(
    routes: readonly MoveRoute[],
    routeId: number | null,
    resolver: Pick<Resolver, "explain" | "positionAt">,
): Walker[] {
    if (routeId === null) return [];
    const seen = new Set<number>();
    return routes.flatMap((r) => {
        if (r.detachedFrom !== routeId || seen.has(r.marcherId)) return [];
        seen.add(r.marcherId);
        return [
            {
                marcherId: r.marcherId,
                from: xy(resolver.explain(r.marcherId, r.start).origin),
                to: xy(resolver.positionAt(r.marcherId, r.end)),
            },
        ];
    });
}

/**
 * The ends a saved group path's line is drawn between (AP-R5): the middles now of its members and
 * of the marchers Detached from it, so the line stays on a box that has moved, and doesn't move
 * when marchers Detach or Rejoin (interaction round 2: testers saw it shift, as a Re-fit would)
 */
const drawnEndsOf = (
    members: readonly Walker[],
    detached: readonly Walker[] = [],
) => {
    const all = [...members, ...detached].sort(
        (a, b) => a.marcherId - b.marcherId,
    );
    const middle = (ends: readonly XY[]) =>
        xy(meanOf(ends.map((p) => [p.x, p.y] as [number, number])));
    return {
        from: middle(all.map((m) => m.from)),
        to: middle(all.map((m) => m.to)),
    };
};

/**
 * What the pen draws a new group path for (AP-R8): `marcherIds` (two or more) in their one move
 * at `beat`, from the middle of their starts to the middle of their end spots, each member's
 * offset its start less that middle (the means as AP-R8 writes them, in ascending marcher id).
 * When they are exactly a group path's walkers, it is that path drawn again. Or why not.
 */
export async function findGroupDrawTarget(
    db: DbConnection,
    resolver: Pick<Resolver, "explain" | "positionAt">,
    marcherIds: readonly number[],
    drills: ReadonlyMap<number, string>,
    beat: number,
): Promise<PathTarget | GroupMove> {
    const reads = new PathReads(db, beat);
    const move = await groupMoveAt(db, marcherIds, beat, reads);
    if (move.kind !== "move") return move;
    const ids = [...new Set(marcherIds)].sort((a, b) => a - b);
    const starts = ids.map(
        (m) => resolver.explain(m, move.start).origin as [number, number],
    );
    const ends = ids.map(
        (m) => resolver.positionAt(m, move.end) as [number, number],
    );
    const F = meanOf(starts);
    const G = meanOf(ends);
    const members: GroupMember[] = [];
    const moves = await reads.movesAt(ids);
    for (const [i, m] of ids.entries()) {
        const at = moves.get(m)!;
        members.push({
            marcherId: m,
            transitionId: at.transition.id,
            drill: drills.get(m) ?? `${m}`,
            offset: { x: starts[i]![0] - F[0], y: starts[i]![1] - F[1] },
            from: xy(starts[i]!),
            to: xy(ends[i]!),
        });
    }
    const groups = await reads.groupPaths(move.timelineId);
    const same = groups.find(
        (g) =>
            g.marcherIds.length === ids.length &&
            g.marcherIds.every((m, i) => m === ids[i]),
    );
    const existing = same
        ? (await reads.routes(move.timelineId)).find(
              (r) => r.routeId === same.routeId,
          )
        : undefined;
    return {
        timelineId: move.timelineId,
        transitionId: members[0]!.transitionId,
        marcherId: members[0]!.marcherId,
        start: move.start,
        end: move.end,
        from: xy(F),
        to: xy(G),
        routeId: existing?.routeId ?? null,
        points: existing?.geometry.points ?? [],
        ...(existing ? toBulgeOf(existing.geometry) : {}),
        ends: existing
            ? {
                  from: xy(existing.geometry.from),
                  to: xy(existing.geometry.to),
              }
            : null,
        group: { members, outside: [] },
    };
}

/** A trail read from the show as the target the pen shows, its line in the order it walks now */
function targetOfTrail(
    trail: MoveTrail,
    resolver: Pick<Resolver, "explain" | "positionAt" | "ftlEntry">,
    drills: ReadonlyMap<number, string>,
    { line: endLine, endAt }: TrailEndLine,
): PathTarget | null {
    const entrance = endLine[0] ?? null;
    const entry = resolver.ftlEntry(trail.transitionId);
    // With nobody founding the move (each taken over at its start) the trail still shows, by
    // its line's slots, so it can be reversed or removed
    const line =
        entry.members.length > 0
            ? entry.members
            : trail.reverse
              ? [...trail.marcherIds].reverse()
              : [...trail.marcherIds];
    if (line.length === 0) return null;
    const ends = new Map(entry.targets);
    const members = line.map((m) => {
        const explained = resolver.explain(m, trail.start);
        const until = explained.span.end;
        const at = endAt.get(m);
        return {
            marcherId: m,
            drill: drills.get(m) ?? `${m}`,
            from: xy(explained.origin),
            to: xy(ends.get(m) ?? resolver.positionAt(m, trail.end)),
            ...(at === undefined ? {} : { endAt: at }),
            ...(until < trail.end - 1e-9 ? { until } : {}),
        };
    });
    const leader = members.at(-1)!;
    return {
        timelineId: trail.timelineId,
        transitionId: trail.transitionId,
        marcherId: leader.marcherId,
        start: trail.start,
        end: trail.end,
        from: leader.from,
        // A trail its marchers end along runs to its own last point, as it was drawn (R-13″):
        // no leg back to the tail's end spot (owner: "the leader and caboose are connected")
        to: trail.along ? xy(trail.geometry.to) : (entrance ?? members[0]!.to),
        routeId: trail.routeId,
        points: trail.geometry.points,
        ...toBulgeOf(trail.geometry),
        ends: { from: xy(trail.geometry.from), to: xy(trail.geometry.to) },
        group: null,
        trail: {
            members,
            leaderId: leader.marcherId,
            reverse: trail.reverse,
            lineUp: trail.lineUp,
            along: trail.along,
            endLine,
            ...(entry.members.length === 0 ? { unfounded: true } : {}),
        },
    };
}

/** A trail's end line, and each marcher's index on it by its slot */
interface TrailEndLine {
    line: XY[];
    endAt: Map<number, number>;
}

/**
 * A trail's end line: every slot's destination in the order the line enters it, the first slot's
 * first, or the last's when reversed (R-13′). Its first is the end spot the line is entered at.
 * With it, each of the line's marchers' index on it, read from its slot (step 6).
 */
async function trailEndLine(
    db: DbConnection,
    trail: MoveTrail,
): Promise<TrailEndLine> {
    const D = schema.timeline_slot_destinations;
    const A = schema.timeline_assignments;
    const spots = await db
        .select()
        .from(D)
        .where(eq(D.transition_id, trail.transitionId))
        .orderBy(D.slot_index)
        .all();
    const rows = await db
        .select({ marcher: A.marcher_id, slot: A.slot_index })
        .from(A)
        .where(eq(A.transition_id, trail.transitionId))
        .all();
    const indexOfSlot = new Map(spots.map((spot, i) => [spot.slot_index, i]));
    const n = spots.length;
    const endAt = new Map<number, number>();
    for (const r of rows) {
        const i = indexOfSlot.get(r.slot);
        if (i !== undefined && r.marcher !== null)
            endAt.set(r.marcher, trail.reverse ? n - 1 - i : i);
    }
    const line = spots.map((spot) => ({ x: spot.x, y: spot.y }));
    return { line: trail.reverse ? line.reverse() : line, endAt };
}

/**
 * The trail to show for the selected `marcherIds` at `beat` (pathways step 4): when they are all
 * in one move and every one of them is in the same follow move's line. Null otherwise.
 */
export async function findTrailTarget(
    db: DbConnection,
    resolver: Pick<Resolver, "explain" | "positionAt" | "ftlEntry">,
    marcherIds: readonly number[],
    drills: ReadonlyMap<number, string>,
    beat: number,
    reads?: PathReads,
): Promise<PathTarget | null> {
    const move = await groupMoveAt(db, marcherIds, beat, reads);
    if (move.kind !== "move") return null;
    const trails = (await readTrails(db, move.timelineId)).filter((t) =>
        marcherIds.every((m) => t.marcherIds.includes(m)),
    );
    if (trails.length !== 1) return null;
    const trail = trails[0]!;
    return targetOfTrail(
        trail,
        resolver,
        drills,
        await trailEndLine(db, trail),
    );
}

/**
 * The trail `routeId` as a target, read by its route (a trail selected as a path object, AP-O1).
 * Null when it is gone (removed, or undone).
 */
export async function findTrailRouteTarget(
    db: DbConnection,
    resolver: Pick<Resolver, "explain" | "positionAt" | "ftlEntry">,
    routeId: number,
    drills: ReadonlyMap<number, string>,
): Promise<PathTarget | null> {
    const trail = (await readTrails(db)).find((t) => t.routeId === routeId);
    if (!trail) return null;
    return targetOfTrail(
        trail,
        resolver,
        drills,
        await trailEndLine(db, trail),
    );
}

/** Follow refused for the chosen marchers (AP-T1), said before drawing starts */
export type FollowRefused = { kind: "refused"; reason: TimelineText };

/**
 * What Follow draws a trail for (AP-T1): `marcherIds` (two or more) in their one move at `beat`,
 * in the order Follow will give them (`followOrder`), from the leader's start to the tail's end
 * spot. When they are exactly a follow move's line, it is that trail, drawn again. Or why not.
 */
export async function findTrailDrawTarget(
    db: DbConnection,
    resolver: Pick<Resolver, "explain" | "positionAt" | "ftlEntry">,
    marcherIds: readonly number[],
    drills: ReadonlyMap<number, string>,
    beat: number,
): Promise<PathTarget | GroupMove | FollowRefused> {
    const reads = new PathReads(db, beat);
    const move = await groupMoveAt(db, marcherIds, beat, reads);
    if (move.kind !== "move") return move;
    const ids = [...new Set(marcherIds)].sort((a, b) => a - b);
    // Asked before drawing starts, so a trail that can't be kept is never drawn
    const refusal = await withTimelineWriteLock(() =>
        followTrailRefusal(db, move.timelineId, ids),
    );
    if (refusal) return { kind: "refused", reason: refusal };
    const lineUpOf = (line: readonly { marcherId: number }[]) =>
        withTimelineWriteLock(() =>
            keptLineUpAt(
                db,
                line.map((m) => m.marcherId),
                move.start,
            ),
        );
    const existing = (await readTrails(db, move.timelineId)).find(
        (t) =>
            t.marcherIds.length === ids.length &&
            ids.every((m) => t.marcherIds.includes(m)),
    );
    if (existing) {
        const target = targetOfTrail(
            existing,
            resolver,
            drills,
            await trailEndLine(db, existing),
        );
        // Drawn again, it keeps the corners the line stands round now
        if (target)
            return {
                ...target,
                trail: {
                    ...target.trail!,
                    lineUp: await lineUpOf(target.trail!.members),
                },
            };
    }
    const starts = ids.map(
        (m) => resolver.explain(m, move.start).origin as [number, number],
    );
    const ends = ids.map(
        (m) => resolver.positionAt(m, move.end) as [number, number],
    );
    const order = followOrder(starts, ends);
    const members = order.map((i) => ({
        marcherId: ids[i]!,
        drill: drills.get(ids[i]!) ?? `${ids[i]}`,
        from: xy(starts[i]!),
        to: xy(ends[i]!),
    }));
    const leader = members.at(-1)!;
    const at = (await reads.moveAt(leader.marcherId))!;
    return {
        timelineId: move.timelineId,
        transitionId: at.transition.id,
        marcherId: leader.marcherId,
        start: move.start,
        end: move.end,
        from: leader.from,
        to: members[0]!.to,
        routeId: null,
        points: [],
        ends: null,
        group: null,
        trail: {
            members,
            leaderId: leader.marcherId,
            reverse: false,
            lineUp: await lineUpOf(members),
        },
    };
}

/** An exact route's line as walked, for `PathTarget.exactLine`; nothing for a drawn route */
const exactLineOf = (
    resolver: Pick<Resolver, "positionAt">,
    r: Pick<MoveRoute, "exact" | "marcherId" | "start" | "end">,
): { exactLine?: XY[] } =>
    r.exact
        ? { exactLine: walkedLine(resolver, r.marcherId, r.start, r.end) }
        : {};

/** Points a sixteenth of a count apart along where `marcherId` walks from `start` to `end` */
function walkedLine(
    resolver: Pick<Resolver, "positionAt">,
    marcherId: number,
    start: number,
    end: number,
): XY[] {
    const out: XY[] = [];
    const n = Math.max(1, Math.ceil((end - start) * 16));
    for (let i = 0; i <= n; i++)
        out.push(
            xy(resolver.positionAt(marcherId, start + ((end - start) * i) / n)),
        );
    return out;
}

/**
 * The move of `marcherId` at `beat` that a path is drawn on (`moveAt`): the row that holds the
 * beat, or arrives there when the beat is on its end (a page flag shows where the page arrives),
 * the top layer when rows overlap. Null when the marcher has no move there, a move leaving from
 * the beat included.
 */
export async function findPathTarget(
    db: DbConnection,
    resolver: Pick<Resolver, "explain" | "positionAt">,
    marcherId: number,
    beat: number,
    reads = new PathReads(db, beat),
): Promise<PathTarget | null> {
    assert(reads.beat === beat, "PathReads asked about another beat");
    const pick = await reads.moveAt(marcherId);
    if (!pick) return null;
    const { transition } = pick;
    // A member of a group path has no path of its own (step 15): drawing gives it one (AP-R1)
    const lane = await reads.laneOn(transition.id, pick.row.slot_index);
    const ownRouteId =
        lane !== undefined && lane.offset_x === null ? lane.route_id : null;
    const route =
        ownRouteId === null
            ? undefined
            : (await reads.routes(transition.timeline_id)).find(
                  (r) => r.routeId === ownRouteId,
              );
    return {
        timelineId: transition.timeline_id,
        transitionId: transition.id,
        marcherId,
        start: transition.start_beat,
        end: transition.end_beat,
        from: xy(resolver.explain(marcherId, transition.start_beat).origin),
        to: xy(resolver.positionAt(marcherId, transition.end_beat)),
        routeId: ownRouteId,
        points: route?.geometry.points ?? [],
        ...(route ? toBulgeOf(route.geometry) : {}),
        ...(route ? exactLineOf(resolver, { ...route, marcherId }) : {}),
        ends: route
            ? { from: xy(route.geometry.from), to: xy(route.geometry.to) }
            : null,
        group: null,
    };
}

/**
 * The path `routeId` as a target, read by the path and not by who is selected (spec I.10, AP-O1):
 * a group path with every walker of its lanes as members, or an own path with the marcher on its
 * lane. A selected or open path object is read again this way after each edit, so after spots
 * change hands it still shows the same path, walked by whoever holds its spots now. Null when the
 * route is gone (deleted, or undone) or nobody walks it.
 */
export async function findRouteTarget(
    db: DbConnection,
    resolver: Pick<Resolver, "explain" | "positionAt">,
    routeId: number,
    drills: ReadonlyMap<number, string>,
): Promise<PathTarget | null> {
    const routes = await readRoutes(db);
    const entries = routes.filter((r) => r.routeId === routeId);
    return targetOfRoute(entries, resolver, drills, routes);
}

/** A route's lanes and walkers (`readRoutes`, one route) as the target the pen shows */
export function targetOfRoute(
    entries: readonly MoveRoute[],
    resolver: Pick<Resolver, "explain" | "positionAt">,
    drills: ReadonlyMap<number, string>,
    /** Other routes, whose copies Detached from this one count toward where its line is drawn */
    others: readonly MoveRoute[] = [],
): PathTarget | null {
    const first = entries[0];
    if (!first) return null;
    const g = first.geometry;
    const span = {
        start: Math.min(...entries.map((r) => r.start)),
        end: Math.max(...entries.map((r) => r.end)),
    };
    const byMarcher = [...entries].sort(
        (a, b) => a.marcherId - b.marcherId || a.start - b.start,
    );
    if (entries.every((r) => r.offset === null)) {
        const r = byMarcher[0]!;
        return {
            timelineId: r.timelineId,
            transitionId: r.transitionId,
            marcherId: r.marcherId,
            start: r.start,
            end: r.end,
            from: xy(resolver.explain(r.marcherId, r.start).origin),
            to: xy(resolver.positionAt(r.marcherId, r.end)),
            routeId: r.routeId,
            points: g.points,
            ends: { from: xy(g.from), to: xy(g.to) },
            ...toBulgeOf(g),
            ...exactLineOf(resolver, r),
            group: null,
            span,
        };
    }
    const members: GroupMember[] = [];
    const seen = new Set<number>();
    for (const r of byMarcher) {
        if (seen.has(r.marcherId)) continue;
        seen.add(r.marcherId);
        const o = r.offset ?? [0, 0];
        members.push({
            marcherId: r.marcherId,
            transitionId: r.transitionId,
            drill: drills.get(r.marcherId) ?? `${r.marcherId}`,
            offset: { x: o[0], y: o[1] },
            from: xy(resolver.explain(r.marcherId, r.start).origin),
            to: xy(resolver.positionAt(r.marcherId, r.end)),
            laneId: r.laneId,
            slot: r.slot,
            adjust: r.adjust,
        });
    }
    const target: PathTarget = {
        timelineId: first.timelineId,
        transitionId: members[0]!.transitionId,
        marcherId: members[0]!.marcherId,
        start: first.start,
        end: first.end,
        from: xy(g.from),
        to: xy(g.to),
        routeId: first.routeId,
        points: g.points,
        ends: { from: xy(g.from), to: xy(g.to) },
        ...toBulgeOf(g),
        drawnEnds: drawnEndsOf(
            members,
            copiesOf(others, first.routeId, resolver),
        ),
        group: { members, outside: [] },
        span,
    };
    return first.laneCount === 1
        ? onItsLane(target, members[0]!.offset, first.detachedFrom)
        : target;
}

/**
 * Whether Re-fit has anything to do (decision A, spec J.8): a saved path whose ends now differ from
 * the stored ones by more than the app's geometry tolerance.
 */
export function refitNeeded(target: PathTarget): boolean {
    // A trail's drawn part always runs from the leader to the entrance as they are now (R-9′)
    if (target.trail) return false;
    if (target.routeId === null || !target.ends) return false;
    const now = target.drawnEnds ?? { from: target.from, to: target.to };
    const pair = (p: XY): [number, number] => [p.x, p.y];
    return routeEndsChanged(
        { from: pair(target.ends.from), to: pair(target.ends.to) },
        // A one-lane path keeps the group's `to`: its end side follows its end spot (AP-R5), so
        // only a start that moved asks for Re-fit
        {
            from: pair(now.from),
            to: pair(target.lane ? target.ends.to : now.to),
        },
    );
}

/**
 * Whether a move `[start, end]` is at `beat`: it holds the beat, or arrives on it when the beat is
 * its end. One leaving from the beat isn't, even with nothing arriving there: the playhead on a
 * page flag is that page's, so only that page's move shows (owner, 2026-11-18). Every path
 * (own, group, trail, Paths All) and every visual of one is found by this rule.
 */
export function moveIsAt(
    span: { start: number; end: number },
    beat: number,
): boolean {
    return span.start < beat && beat <= span.end;
}

/**
 * Every route's lanes and walkers, read once per timeline version so a
 * playhead step only filters them (`pathObjectsAt`). Targets are built the first time a route is
 * at the playhead and kept, so the same route gives the same target (and drawing) until the next
 * version.
 */
export interface PathObjectIndex {
    /** Each route's entries (`readRoutes`), by route id in id order */
    readonly routes: ReadonlyMap<number, readonly MoveRoute[]>;
    /** Targets built so far, for `drills` */
    targets: Map<number, PathTarget | null>;
    drills: ReadonlyMap<number, string> | null;
}

/** Reads the routes for `pathObjectsAt` (spec I.10, AP-O2). */
export async function readPathObjectIndex(
    db: DbConnection,
): Promise<PathObjectIndex> {
    const all = await readRoutes(db);
    const routes = new Map<number, MoveRoute[]>();
    for (const r of all) {
        const list = routes.get(r.routeId) ?? [];
        list.push(r);
        routes.set(r.routeId, list);
    }
    return { routes, targets: new Map(), drills: null };
}

/**
 * Every path in a move at `beat` (spec I.10, AP-O2), from `index`: the paths Paths **All** draws
 * and lets a click select with nothing selected. A route is at the beat when one of its walkers'
 * rows on its lanes holds the beat or arrives on it (`moveIsAt`). By route id. No database read: the
 * same route gives the same target while `index` and `drills` are the same.
 */
export function pathObjectsAt(
    index: PathObjectIndex,
    resolver: Pick<Resolver, "explain" | "positionAt">,
    beat: number,
    drills: ReadonlyMap<number, string>,
): PathTarget[] {
    if (index.drills !== drills) {
        index.targets = new Map();
        index.drills = drills;
    }
    const out: PathTarget[] = [];
    let all: MoveRoute[] | undefined;
    for (const [routeId, entries] of index.routes) {
        const at = entries.some((r) => moveIsAt(r, beat));
        if (!at) continue;
        let target = index.targets.get(routeId);
        if (target === undefined) {
            all ??= [...index.routes.values()].flat();
            target = targetOfRoute(entries, resolver, drills, all);
            index.targets.set(routeId, target);
        }
        if (target) out.push(target);
    }
    return out;
}

/** `pathObjectsAt` with the index read now: every path in a move at `beat` (AP-O2) */
export async function findPathObjects(
    db: DbConnection,
    resolver: Pick<Resolver, "explain" | "positionAt">,
    beat: number,
    drills: ReadonlyMap<number, string>,
): Promise<PathTarget[]> {
    return pathObjectsAt(await readPathObjectIndex(db), resolver, beat, drills);
}
