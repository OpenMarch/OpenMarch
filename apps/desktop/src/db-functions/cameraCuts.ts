/**
 * The camera lane's cuts (ADR 0021, fork #1519): shots on the show's camera sequence, each on a
 * beat and naming one of the 3D View's cameras by its id in the venue's camera list
 * (`view3d_cameras`, ADR 0010). One sequence per show for now: the first cut makes it, and the UI
 * doesn't name it.
 *
 * Every write is one undo step in the editor (D-6). An edit that changes nothing throws
 * {@link NothingToDo} inside its transaction, so it rolls back and leaves no undo step. The 3D View
 * only reads. The first cut writes file version 25 (D-10).
 *
 * Cuts are anchored to beats like cues: adding counts or changing tempo leaves them on their
 * counts. Deleting beats carries a cut to the next surviving beat
 * ({@link carryCameraCutsPastDeletedBeatsInTransaction}); replacing every beat moves it to the
 * nearest new beat in time ({@link remapCameraCutsOntoReplacementBeatsInTransaction}). Where two
 * cuts land on one beat, the later one wins.
 */
import { and, asc, eq, inArray, max } from "drizzle-orm";
import { schema } from "@/global/database/db";
import type { DbConnection, DbTransaction } from "./types";
import { transactionWithHistory } from "./history";
import { NothingToDo } from "./timelineErrors";
import { beatsAfterDeletion } from "./cues";
import { storedBeatIdInTransaction } from "./endlessCounts";
import { nearestSurvivingBeatByTime } from "./itemBeatRemap";
import { markCameraShotModelInTransaction } from "./timelineLanes";

/**
 * How a cut changes camera (fork #1524, ADR 0021 D-4): at once (`cut`), gliding from the last
 * camera's spot to the new one (`smooth`, starting on the count), blending the two pictures
 * (`crossfade`) or through black (`dip`), both fully on the new camera by the count.
 */
export const CUT_TRANSITIONS = ["cut", "smooth", "crossfade", "dip"] as const;
export type CutTransition = (typeof CUT_TRANSITIONS)[number];

/** Each transition's length when first chosen, in counts. */
export const DEFAULT_TRANSITION_COUNTS: Readonly<
    Record<Exclude<CutTransition, "cut">, number>
> = { smooth: 4, crossfade: 2, dip: 2 };

/** A stored transition this build knows, else a plain cut (a newer build's kind). */
export function cutTransitionOf(
    stored: string | null | undefined,
): CutTransition {
    return (CUT_TRANSITIONS as readonly string[]).includes(stored ?? "")
        ? (stored as CutTransition)
        : "cut";
}

/** A cut on the camera lane. */
export interface CameraCut {
    readonly id: number;
    readonly beatId: number;
    /** A camera's id in the venue's 3D View camera list; null for a shot with its own rig */
    readonly cameraId: string | null;
    /** How it changes camera; a plain cut when left out */
    readonly transition?: CutTransition;
    /** The transition's length in counts; null for a cut */
    readonly transitionCounts?: number | null;
}

/** The name the camera lane's sequence is stored with; the UI doesn't show it yet. */
export const CAMERA_LANE_SEQUENCE_NAME = "Camera lane";

/** The camera lane's sequence: the first by order, or undefined before the first cut. */
async function laneSequenceId(
    db: DbConnection | DbTransaction,
): Promise<number | undefined> {
    const row = await db
        .select({ id: schema.cinema_sequences.id })
        .from(schema.cinema_sequences)
        .orderBy(
            asc(schema.cinema_sequences.sort),
            asc(schema.cinema_sequences.id),
        )
        .limit(1)
        .get();
    return row?.id;
}

/** The camera lane's cuts, in show order. */
export async function getCameraCuts({
    db,
}: {
    db: DbConnection | DbTransaction;
}): Promise<CameraCut[]> {
    const sequenceId = await laneSequenceId(db);
    if (sequenceId === undefined) return [];
    const rows = await db
        .select({
            id: schema.cinema_shots.id,
            beatId: schema.cinema_shots.beat_id,
            cameraId: schema.cinema_shots.camera_id,
            transition: schema.cinema_shots.transition,
            transitionCounts: schema.cinema_shots.transition_counts,
        })
        .from(schema.cinema_shots)
        .innerJoin(
            schema.beats,
            eq(schema.cinema_shots.beat_id, schema.beats.id),
        )
        .where(eq(schema.cinema_shots.sequence_id, sequenceId))
        .orderBy(asc(schema.beats.position), asc(schema.cinema_shots.id))
        .all();
    return rows.map((row) => {
        const transition = cutTransitionOf(row.transition);
        return {
            ...row,
            transition,
            transitionCounts:
                transition === "cut"
                    ? null
                    : (row.transitionCounts ??
                      DEFAULT_TRANSITION_COUNTS[transition]),
        };
    });
}

/** Cut `cutId`, or throws {@link NothingToDo} when it isn't there (undone elsewhere). */
async function mustGetCut(
    tx: DbTransaction,
    cutId: number,
): Promise<{ sequenceId: number; beatId: number; cameraId: string | null }> {
    const row = await tx
        .select({
            sequenceId: schema.cinema_shots.sequence_id,
            beatId: schema.cinema_shots.beat_id,
            cameraId: schema.cinema_shots.camera_id,
        })
        .from(schema.cinema_shots)
        .where(eq(schema.cinema_shots.id, cutId))
        .get();
    if (!row) throw new NothingToDo(undefined);
    return row;
}

/** The cut already on `beatId` in `sequenceId`, if any. */
async function cutOnBeat(
    tx: DbTransaction,
    sequenceId: number,
    beatId: number,
) {
    return await tx
        .select({
            id: schema.cinema_shots.id,
            cameraId: schema.cinema_shots.camera_id,
        })
        .from(schema.cinema_shots)
        .where(
            and(
                eq(schema.cinema_shots.sequence_id, sequenceId),
                eq(schema.cinema_shots.beat_id, beatId),
            ),
        )
        .get();
}

/** Runs `edit` as one undo step; an edit that changes nothing leaves none and returns `fallback`. */
async function asOneStep<T>(
    db: DbConnection,
    name: string,
    fallback: T,
    edit: (tx: DbTransaction) => Promise<T>,
): Promise<T> {
    try {
        return await transactionWithHistory(db, name, edit);
    } catch (error) {
        if (error instanceof NothingToDo) return fallback;
        throw error;
    }
}

/**
 * Cuts to `cameraId` on `beatId`, making the show's camera sequence with its first cut. A cut
 * already on that beat changes camera instead. A cut on an endless beat (`endlessIdOf`, set at the
 * playhead past the stored counts) has the counts up to it stored first, in the same edit, as a cue
 * does. Returns the cut's id. Writes file version 25.
 */
export async function addCameraCutInTransaction({
    tx,
    beatId: at,
    cameraId,
}: {
    tx: DbTransaction;
    beatId: number;
    cameraId: string;
}): Promise<number> {
    // First, so a second click made before the app has read the stored counts finds the first's cut
    const beatId = await storedBeatIdInTransaction({ tx, beatId: at });
    let sequenceId = await laneSequenceId(tx);
    if (sequenceId === undefined) {
        const row = await tx
            .insert(schema.cinema_sequences)
            .values({ name: CAMERA_LANE_SEQUENCE_NAME })
            .returning({ id: schema.cinema_sequences.id })
            .get();
        sequenceId = row.id;
    }
    const there = await cutOnBeat(tx, sequenceId, beatId);
    if (there) {
        if (there.cameraId === cameraId) throw new NothingToDo(there.id);
        await tx
            .update(schema.cinema_shots)
            .set({ camera_id: cameraId })
            .where(eq(schema.cinema_shots.id, there.id))
            .run();
        return there.id;
    }
    const row = await tx
        .insert(schema.cinema_shots)
        .values({
            sequence_id: sequenceId,
            beat_id: beatId,
            camera_id: cameraId,
            transition: "cut",
            shot_json: "{}",
        })
        .returning({ id: schema.cinema_shots.id })
        .get();
    await markCameraShotModelInTransaction(tx);
    return row.id;
}

/** {@link addCameraCutInTransaction} as one undo step. Returns the cut's id. */
export async function addCameraCut({
    db,
    beatId,
    cameraId,
}: {
    db: DbConnection;
    beatId: number;
    cameraId: string;
}): Promise<number | null> {
    return await asOneStep(db, "addCameraCut", null, (tx) =>
        addCameraCutInTransaction({ tx, beatId, cameraId }),
    );
}

/**
 * Moves cut `cutId` to `beatId` (a drag on the lane), as one undo step. A cut already on that
 * beat is replaced: the one moved there wins, as a cue does where it lands. An endless beat
 * (`endlessIdOf`) has the counts up to it stored first, in the same step, as `addCameraCut` does.
 */
export async function moveCameraCut({
    db,
    cutId,
    beatId: to,
}: {
    db: DbConnection;
    cutId: number;
    beatId: number;
}): Promise<void> {
    await asOneStep(db, "moveCameraCut", undefined, async (tx) => {
        const cut = await mustGetCut(tx, cutId);
        const beatId = await storedBeatIdInTransaction({ tx, beatId: to });
        if (cut.beatId === beatId) throw new NothingToDo(undefined);
        const there = await cutOnBeat(tx, cut.sequenceId, beatId);
        if (there)
            await tx
                .delete(schema.cinema_shots)
                .where(eq(schema.cinema_shots.id, there.id))
                .run();
        await tx
            .update(schema.cinema_shots)
            .set({ beat_id: beatId })
            .where(eq(schema.cinema_shots.id, cutId))
            .run();
    });
}

/** Points cut `cutId` at camera `cameraId`, as one undo step. */
export async function setCameraCutCamera({
    db,
    cutId,
    cameraId,
}: {
    db: DbConnection;
    cutId: number;
    cameraId: string;
}): Promise<void> {
    await asOneStep(db, "setCameraCutCamera", undefined, async (tx) => {
        const cut = await mustGetCut(tx, cutId);
        if (cut.cameraId === cameraId) throw new NothingToDo(undefined);
        await tx
            .update(schema.cinema_shots)
            .set({ camera_id: cameraId })
            .where(eq(schema.cinema_shots.id, cutId))
            .run();
    });
}

/**
 * Sets how cut `cutId` changes camera and over how many counts, as one undo step. A plain cut
 * stores no length; another transition without one takes its default.
 */
export async function setCameraCutTransition({
    db,
    cutId,
    transition,
    counts,
}: {
    db: DbConnection;
    cutId: number;
    transition: CutTransition;
    counts?: number;
}): Promise<void> {
    const length =
        transition === "cut"
            ? null
            : Math.max(
                  1,
                  Math.round(counts ?? DEFAULT_TRANSITION_COUNTS[transition]),
              );
    await asOneStep(db, "setCameraCutTransition", undefined, async (tx) => {
        await mustGetCut(tx, cutId);
        const row = await tx
            .select({
                transition: schema.cinema_shots.transition,
                counts: schema.cinema_shots.transition_counts,
            })
            .from(schema.cinema_shots)
            .where(eq(schema.cinema_shots.id, cutId))
            .get();
        if (row?.transition === transition && (row.counts ?? null) === length)
            throw new NothingToDo(undefined);
        await tx
            .update(schema.cinema_shots)
            .set({ transition, transition_counts: length })
            .where(eq(schema.cinema_shots.id, cutId))
            .run();
    });
}

/** Deletes cut `cutId`, as one undo step. The sequence stays, empty. */
export async function deleteCameraCut({
    db,
    cutId,
}: {
    db: DbConnection;
    cutId: number;
}): Promise<void> {
    await asOneStep(db, "deleteCameraCut", undefined, async (tx) => {
        await mustGetCut(tx, cutId);
        await tx
            .delete(schema.cinema_shots)
            .where(eq(schema.cinema_shots.id, cutId))
            .run();
    });
}

/* ==================== Carrying cuts past beat edits ==================== */

/** What a carry did: the shots moved to another beat and the shots deleted. */
export interface CameraCutCarry {
    moved: { cutId: number; toBeatId: number }[];
    dropped: number[];
}

const NOTHING_CARRIED: CameraCutCarry = { moved: [], dropped: [] };

/** Every shot on `beatIds`, any sequence. */
async function shotsOn(tx: DbTransaction, beatIds: ReadonlySet<number>) {
    if (beatIds.size === 0) return [];
    return await tx
        .select({
            id: schema.cinema_shots.id,
            sequenceId: schema.cinema_shots.sequence_id,
            beatId: schema.cinema_shots.beat_id,
        })
        .from(schema.cinema_shots)
        .where(inArray(schema.cinema_shots.beat_id, [...beatIds]))
        .all();
}

/**
 * Where each shot on a deleted beat goes, given `landing` (its new beat and its old place in time,
 * or null when it has nowhere to go). Per sequence and new beat the latest shot wins: a shot that
 * stays on that beat is later than any carried onto it, and of carried shots the one from the
 * latest old place wins (then the higher id). Pure, for tests.
 */
export function planCameraCutCarry(
    shots: readonly { id: number; sequenceId: number; beatId: number }[],
    staying: readonly { sequenceId: number; beatId: number }[],
    landing: (beatId: number) => { to: number; at: number } | null,
): CameraCutCarry {
    const taken = new Set(staying.map((s) => `${s.sequenceId}:${s.beatId}`));
    const winners = new Map<string, { id: number; at: number }>();
    const dropped: number[] = [];
    for (const shot of shots) {
        const land = landing(shot.beatId);
        const key = land ? `${shot.sequenceId}:${land.to}` : null;
        if (!land || !key || taken.has(key)) {
            dropped.push(shot.id);
            continue;
        }
        const best = winners.get(key);
        if (!best) winners.set(key, { id: shot.id, at: land.at });
        else if (
            land.at > best.at ||
            (land.at === best.at && shot.id > best.id)
        ) {
            dropped.push(best.id);
            winners.set(key, { id: shot.id, at: land.at });
        } else dropped.push(shot.id);
    }
    const moved = [...winners].map(([key, { id }]) => ({
        cutId: id,
        toBeatId: Number(key.split(":")[1]),
    }));
    return {
        moved: moved.sort((a, b) => a.cutId - b.cutId),
        dropped: dropped.sort((a, b) => a - b),
    };
}

/** The shots on beats that stay, in the sequences `shots` are in. */
async function stayingShots(
    tx: DbTransaction,
    shots: readonly { sequenceId: number }[],
    beatIds: ReadonlySet<number>,
) {
    const sequences = [...new Set(shots.map((s) => s.sequenceId))];
    const rows = await tx
        .select({
            sequenceId: schema.cinema_shots.sequence_id,
            beatId: schema.cinema_shots.beat_id,
        })
        .from(schema.cinema_shots)
        .where(inArray(schema.cinema_shots.sequence_id, sequences))
        .all();
    return rows.filter((r) => !beatIds.has(r.beatId));
}

/** Writes a carry: the losers go first, so no two shots share a beat at any point. */
async function applyCarry(tx: DbTransaction, carry: CameraCutCarry) {
    if (carry.dropped.length > 0)
        await tx
            .delete(schema.cinema_shots)
            .where(inArray(schema.cinema_shots.id, carry.dropped))
            .run();
    for (const { cutId, toBeatId } of carry.moved)
        await tx
            .update(schema.cinema_shots)
            .set({ beat_id: toBeatId })
            .where(eq(schema.cinema_shots.id, cutId))
            .run();
}

/**
 * Carries the shots on beats about to be deleted forward to the first surviving beat after them
 * (ADR 0021 D-3). Call it in the deletion's transaction, before the beats go, so one undo restores
 * both. A shot with no beat after it is deleted. `cinema_shots.beat_id`'s cascade is the backstop.
 */
export async function carryCameraCutsPastDeletedBeatsInTransaction({
    tx,
    beatIds,
}: {
    tx: DbTransaction;
    beatIds: ReadonlySet<number>;
}): Promise<CameraCutCarry> {
    const shots = await shotsOn(tx, beatIds);
    if (shots.length === 0) return NOTHING_CARRIED;
    const { order, nextBeat } = await beatsAfterDeletion(tx, beatIds);
    const carry = planCameraCutCarry(
        shots,
        await stayingShots(tx, shots, beatIds),
        (beatId) => {
            const to = nextBeat.get(beatId) ?? null;
            return to === null ? null : { to, at: order.get(beatId)! };
        },
    );
    await applyCarry(tx, carry);
    return carry;
}

/**
 * Moves the shots on `beatIds` to the surviving beat nearest each one's time, before a caller
 * deletes those beats as part of replacing them all (a tempo edit in the audio editor, a MusicXML
 * import), as cues move. Call it after the new beats exist, in the deletion's transaction.
 */
export async function remapCameraCutsOntoReplacementBeatsInTransaction({
    tx,
    beatIds,
}: {
    tx: DbTransaction;
    beatIds: ReadonlySet<number>;
}): Promise<CameraCutCarry> {
    const shots = await shotsOn(tx, beatIds);
    if (shots.length === 0) return NOTHING_CARRIED;
    const nearest = nearestSurvivingBeatByTime(
        await tx
            .select({
                id: schema.beats.id,
                position: schema.beats.position,
                duration: schema.beats.duration,
            })
            .from(schema.beats)
            .orderBy(asc(schema.beats.position))
            .all(),
        beatIds,
    );
    const carry = planCameraCutCarry(
        shots,
        await stayingShots(tx, shots, beatIds),
        (beatId) => nearest.get(beatId) ?? null,
    );
    await applyCarry(tx, carry);
    return carry;
}

/** A history row that puts back a row of the camera lane's tables, as the history triggers write it */
const CAMERA_LANE_ROW =
    /^(?:DELETE FROM|UPDATE|INSERT INTO) "cinema_(?:sequences|shots)"/;

/**
 * A history row of the counts a cut past the stored ones adds with it (`appendCountsInTransaction`):
 * undo takes the beats and measures away again, redo adds them. The other way round is a drill edit
 * that carried cuts, deleting counts for one. `utility` keeps the last page as long as it is drawn.
 */
const STORED_COUNTS_ROW = {
    undo: /^(?:DELETE FROM "(?:beats|measures)"|UPDATE "utility")/,
    redo: /^(?:INSERT INTO "(?:beats|measures)"|UPDATE "utility")/,
} as const;

/**
 * Whether the top step of the undo or redo stack only changes the camera lane, the counts stored
 * for a cut past the last one included.
 */
export async function topStepIsCameraLaneOnly(
    conn: DbConnection,
    type: "undo" | "redo",
): Promise<boolean> {
    const table = type === "undo" ? schema.history_undo : schema.history_redo;
    const top = await conn
        .select({ group: max(table.history_group) })
        .from(table)
        .get();
    if (top?.group == null) return false;
    const rows = await conn
        .select({ sql: table.sql })
        .from(table)
        .where(eq(table.history_group, top.group));
    return (
        rows.some((row) => CAMERA_LANE_ROW.test(row.sql)) &&
        rows.every(
            (row) =>
                CAMERA_LANE_ROW.test(row.sql) ||
                STORED_COUNTS_ROW[type].test(row.sql),
        )
    );
}
