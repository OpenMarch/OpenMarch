/**
 * Lanes, pathways step 24 (ADR 0017, spec v0.10 J.1 and J.8): a lane binds one slot of one
 * transition to a route, so a path no longer moves marchers out of their move. This module holds
 * what every procedure that touches slots shares:
 *
 * - reads: the lane on a slot, the lanes of transitions or of a route;
 * - **AP-H2** (`refuseLanedRows`): a procedure that would move a laned row to another transition,
 *   or renumber, peel or copy its slot, and can't carry the lane yet, refuses with a reason;
 * - **AP-H3** (`sweepOrphanRoutesInTransaction`): at the end of a procedure that deletes or
 *   re-points lanes or rows, a route none of whose lanes has a marcher goes, with its lanes;
 * - **AP-R3** (`deleteLanesOfTransitionsInTransaction`): a deleted transition's lanes go first;
 * - **AP-R20** (`deleteLanesFromSlotInTransaction`): lanes above a lowered slot count go first;
 * - K6 links (`timeline_route_sources`, spec J.1): the group path a Detached copy came from, and
 *   deleting the links that name routes about to go (AP-H3 step 3, AP-R2);
 * - the file version (11) written with a file's first lane (ADR 0017 §9), and the later ones;
 * - EP-T retime (`retimeExactPathsInTransaction`): an exact path keeps its move's length in ticks.
 *
 * Standalone on purpose (schema and drizzle only), so the transition and membership procedures
 * can use it without importing the route procedures. The schema comes from the migrations module,
 * not `@/global/database/db`: the in-transaction transition writes import this module, and the
 * main process and the convert-on-open worker (P9.8) must load no renderer module.
 */
import { and, asc, eq, gte, inArray, isNotNull, or, sql } from "drizzle-orm";
import {
    retimeExactPath,
    TICKS_PER_BEAT,
    type ExactPath,
    type XY,
} from "@openmarch/core";
import {
    ADJUST_MODEL_USER_VERSION,
    LANE_MODEL_USER_VERSION,
    TRAIL_MODEL_USER_VERSION,
    ARC_MODEL_USER_VERSION,
    EXACT_PATH_USER_VERSION,
    ORDER_MODEL_USER_VERSION,
    PROP_FACING_USER_VERSION,
    VISIBLE_USER_VERSION,
    CAMERA_SHOT_USER_VERSION,
    KEPT_CORNER_USER_VERSION,
} from "@om-electron/database/fileVersion";
import * as schema from "@om-electron/database/migrations/schema";
import type { DbConnection, DbTransaction } from "./types";

/** A row of `timeline_lanes`. */
export type DatabaseTimelineLane = typeof schema.timeline_lanes.$inferSelect;

/** A lane's start offset `o_s`, or null for an own lane (I-LN4). */
export const laneOffset = (lane: DatabaseTimelineLane): XY | null =>
    lane.offset_x === null || lane.offset_y === null
        ? null
        : [lane.offset_x, lane.offset_y];

/** Whether `lane` is a group path's lane (it has an offset). */
export const isGroupLane = (lane: DatabaseTimelineLane): boolean =>
    lane.offset_x !== null;

/** The lane on slot `slot` of transition `transitionId`, if any (I-LN3: at most one). */
export async function laneOn(
    db: DbConnection | DbTransaction,
    transitionId: number,
    slot: number,
): Promise<DatabaseTimelineLane | undefined> {
    const L = schema.timeline_lanes;
    return await db
        .select()
        .from(L)
        .where(and(eq(L.transition_id, transitionId), eq(L.slot_index, slot)))
        .get();
}

/** Every lane on `transitionIds`, by transition then slot. */
export async function lanesOfTransitions(
    db: DbConnection | DbTransaction,
    transitionIds: Iterable<number>,
): Promise<DatabaseTimelineLane[]> {
    const ids = [...new Set(transitionIds)];
    if (ids.length === 0) return [];
    const L = schema.timeline_lanes;
    return await db
        .select()
        .from(L)
        .where(inArray(L.transition_id, ids))
        .orderBy(asc(L.transition_id), asc(L.slot_index))
        .all();
}

/** Every lane of route `routeId`, by id. */
export async function lanesOfRoute(
    db: DbConnection | DbTransaction,
    routeId: number,
): Promise<DatabaseTimelineLane[]> {
    const L = schema.timeline_lanes;
    return await db
        .select()
        .from(L)
        .where(eq(L.route_id, routeId))
        .orderBy(asc(L.id))
        .all();
}

/** `(transition, slot)` as a key. */
export const slotKey = (transitionId: number, slot: number) =>
    `${transitionId}:${slot}`;

/** The keys of the laned slots among `rows`' transitions. */
export async function lanedSlots(
    db: DbConnection | DbTransaction,
    rows: readonly { transition_id: number }[],
): Promise<Set<string>> {
    const lanes = await lanesOfTransitions(
        db,
        rows.map((r) => r.transition_id),
    );
    return new Set(lanes.map((l) => slotKey(l.transition_id, l.slot_index)));
}

/**
 * AP-H2 (refuse half): the first of `rows` whose slot has a lane, or undefined. Callers that can't
 * carry the lane yet refuse with it, naming its marcher (`E-ARGS`, "walks a drawn path").
 */
export async function firstLanedRow<
    R extends { transition_id: number; slot_index: number },
>(
    db: DbConnection | DbTransaction,
    rows: readonly R[],
): Promise<R | undefined> {
    if (rows.length === 0) return undefined;
    const laned = await lanedSlots(db, rows);
    return rows.find((r) => laned.has(slotKey(r.transition_id, r.slot_index)));
}

/**
 * AP-R3: deletes the lanes on `transitionIds`, before the transitions themselves (the lanes'
 * foreign key is RESTRICT). Routes left without a walker go in the sweep (AP-H3).
 */
export async function deleteLanesOfTransitionsInTransaction(
    tx: DbTransaction,
    transitionIds: readonly number[],
): Promise<void> {
    if (transitionIds.length === 0) return;
    const L = schema.timeline_lanes;
    await tx.delete(L).where(inArray(L.transition_id, transitionIds));
}

/**
 * AP-R20: deletes the lanes of `transitionId` on slots `fromSlot` and above, before its slot
 * count drops below them (I-LN1). Returns how many went.
 */
export async function deleteLanesFromSlotInTransaction(
    tx: DbTransaction,
    transitionId: number,
    fromSlot: number,
): Promise<number> {
    const L = schema.timeline_lanes;
    const gone = await tx
        .delete(L)
        .where(
            and(eq(L.transition_id, transitionId), gte(L.slot_index, fromSlot)),
        )
        .returning();
    return gone.length;
}

/**
 * AP-H3 (spec v0.10 J.8), run at the end of every procedure that deletes or re-points lanes or
 * rows: a route none of whose lanes has a marcher at any beat goes, lanes first (the vacancy
 * default, owner Q1: an emptied spot keeps its lane while another lane of the route still has an
 * occupant), and so does a route with no lane that isn't a follow-the-leader trail. Returns the
 * deleted routes' ids.
 */
export async function sweepOrphanRoutesInTransaction(
    tx: DbTransaction,
): Promise<number[]> {
    const rows = (await tx.all(sql`
        SELECT r.id AS id FROM timeline_routes r
         WHERE NOT EXISTS (SELECT 1 FROM timeline_lanes l
                             JOIN timeline_assignments a
                               ON a.transition_id = l.transition_id AND a.slot_index = l.slot_index
                            WHERE l.route_id = r.id)
           AND NOT EXISTS (SELECT 1 FROM timeline_transitions t WHERE t.route_id = r.id)
         ORDER BY r.id`)) as unknown[];
    const orphans = rows.map((row) =>
        Number(Array.isArray(row) ? row[0] : (row as { id: number }).id),
    );
    if (orphans.length === 0) return [];
    const L = schema.timeline_lanes;
    await tx.delete(L).where(inArray(L.route_id, orphans));
    await deleteRouteSourcesInTransaction(tx, orphans);
    await tx
        .delete(schema.timeline_routes)
        .where(inArray(schema.timeline_routes.id, orphans));
    return orphans;
}

/**
 * K6 (spec J.1): the group path route `routeId` was Detached from (AP-R9), or null when it isn't a
 * Detached copy or that group path is gone.
 */
export async function detachedSourceOf(
    db: DbConnection | DbTransaction,
    routeId: number,
): Promise<number | null> {
    const S = schema.timeline_route_sources;
    const row = await db
        .select({ source: S.source_route_id })
        .from(S)
        .where(and(eq(S.route_id, routeId), eq(S.kind, "detached_from")))
        .orderBy(asc(S.id))
        .get();
    return row?.source ?? null;
}

/**
 * AP-H3 step 3 and AP-R2: deletes the K6 links naming any of `routeIds` (as the route or as its
 * source), before the routes go. The columns cascade too, but a delete written here is in the
 * edit's undo step by the history triggers, whatever the foreign-key setting.
 */
export async function deleteRouteSourcesInTransaction(
    tx: DbTransaction,
    routeIds: readonly number[],
): Promise<void> {
    if (routeIds.length === 0) return;
    const S = schema.timeline_route_sources;
    await tx
        .delete(S)
        .where(
            or(
                inArray(S.route_id, [...routeIds]),
                inArray(S.source_route_id, [...routeIds]),
            ),
        );
}

/** Raises the file's version to `version`; never lowers it. */
async function raiseFileVersion(
    tx: DbTransaction,
    version: number,
): Promise<void> {
    const row = await tx
        .select({ version: sql<number>`user_version` })
        .from(sql`pragma_user_version`)
        .get();
    if ((row?.version ?? 0) < version)
        await tx.run(sql.raw(`PRAGMA user_version = ${version}`));
}

/** Writes the lane-model file version (11) with a file's first lane (ADR 0017 §9). */
export const markLaneModelInTransaction = (tx: DbTransaction) =>
    raiseFileVersion(tx, LANE_MODEL_USER_VERSION);

/** Writes the Adjust file version (12) with a file's first Adjust (ADR 0017 §9, step 3b). */
export const markAdjustModelInTransaction = (tx: DbTransaction) =>
    raiseFileVersion(tx, ADJUST_MODEL_USER_VERSION);

/** Writes the trail file version (13) with a file's first Follow (pathways step 4, Appendix K). */
export const markTrailModelInTransaction = (tx: DbTransaction) =>
    raiseFileVersion(tx, TRAIL_MODEL_USER_VERSION);

/** Writes the arc file version (14) with a file's first arc leg (pathways step 10a, Appendix L). */
export const markArcModelInTransaction = (tx: DbTransaction) =>
    raiseFileVersion(tx, ARC_MODEL_USER_VERSION);

/** Writes the exact-path file version (19) with a file's first exact path (ADR 0018 step 3). */
export const markExactPathModelInTransaction = (tx: DbTransaction) =>
    raiseFileVersion(tx, EXACT_PATH_USER_VERSION);

/**
 * Writes the order-mark file version (21) with a file's first order mark: a line's order set or
 * cleared by hand (pathways step 4g, #1099)
 */
export const markOrderModelInTransaction = (tx: DbTransaction) =>
    raiseFileVersion(tx, ORDER_MODEL_USER_VERSION);

/**
 * Writes the prop-Facing file version (22) with a file's first cue on a prop: a prop turns by its
 * Facing cues (ADR 0015, 2026-12-05 amendment; fork #1094)
 */
export const markPropFacingModelInTransaction = (tx: DbTransaction) =>
    raiseFileVersion(tx, PROP_FACING_USER_VERSION);

/** Writes the Visible file version (24) with a file's first Visible cue (fork #1245) */
export const markVisibleModelInTransaction = (tx: DbTransaction) =>
    raiseFileVersion(tx, VISIBLE_USER_VERSION);

/** Writes the camera-shot file version (25) with a file's first camera lane cut (ADR 0021 D-10) */
export const markCameraShotModelInTransaction = (tx: DbTransaction) =>
    raiseFileVersion(tx, CAMERA_SHOT_USER_VERSION);

/** Writes version 28 with a file's first trail that keeps an earlier corner (ADR 0030, #1400) */
export const markKeptCornerInTransaction = (tx: DbTransaction) =>
    raiseFileVersion(tx, KEPT_CORNER_USER_VERSION);

/**
 * EP-T retime (ADR 0018 §5, spec M.4a) after a range edit: every exact path walked through a lane
 * of `transitionIds` (every one when omitted) whose last key isn't its move's length in ticks is
 * stretched or squeezed to it (`retimeExactPath`: ticks scaled and rounded, a key that lands on the
 * tick before it dropped). Shifting a move in time changes no key. Returns the routes rewritten.
 * The resolver plays a path stretched to its move anyway, so this keeps the file's keys in ticks
 * from the move's start (EP-5) rather than changing what plays, apart from the rounding.
 */
export async function retimeExactPathsInTransaction(
    tx: DbTransaction,
    transitionIds?: Iterable<number>,
): Promise<number[]> {
    const ids =
        transitionIds === undefined ? null : [...new Set(transitionIds)];
    if (ids !== null && ids.length === 0) return [];
    const R = schema.timeline_routes;
    const L = schema.timeline_lanes;
    const T = schema.timeline_transitions;
    const rows = await tx
        .select({
            routeId: R.id,
            exact: R.exact_path,
            start: T.start_beat,
            end: T.end_beat,
        })
        .from(R)
        .innerJoin(L, eq(L.route_id, R.id))
        .innerJoin(T, eq(T.id, L.transition_id))
        .where(
            ids === null
                ? isNotNull(R.exact_path)
                : and(isNotNull(R.exact_path), inArray(T.id, ids)),
        )
        .orderBy(asc(R.id))
        .all();
    const rewritten: number[] = [];
    for (const row of rows) {
        const path = JSON.parse(row.exact!) as ExactPath;
        const ticks = (row.end - row.start) * TICKS_PER_BEAT;
        if (path.keys[path.keys.length - 1]!.tick === ticks || !(ticks >= 1))
            continue;
        await tx
            .update(R)
            .set({ exact_path: JSON.stringify(retimeExactPath(path, ticks)) })
            .where(eq(R.id, row.routeId));
        rewritten.push(row.routeId);
    }
    return rewritten;
}
