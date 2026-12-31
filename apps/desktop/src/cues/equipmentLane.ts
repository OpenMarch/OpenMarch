/**
 * What the timeline's Equipment lane draws (fork #991's option E, picked by the owner on
 * 2026-11-15): one row per group of performers with the same Equipment history, folding into a
 * stacked summary of how many hold each thing (option C). Only performers with an Equipment cue
 * are in the lane; everyone else is on their section's usual and left out.
 *
 * The Visible lane (fork #1245) draws the same way from Visible cues: a row per group of performers
 * and props with the same on-and-off history, a "Hidden" bar while they're hidden, and a
 * summary of how many are on and off.
 *
 * The Position lane (fork #1297) draws the same way from Position cues: a row per group of
 * performers with the same Position history, a bar for a position, a pill for a spin or a toss,
 * and the counts a change takes before its cue's count drawn apart from the bar (a `transition`
 * piece), since the cue itself sits on its count.
 *
 * Counts are the compile's (`showCues.ts`); `spanBeats` turns them into the timeline's spec beats.
 * Pure, so the lane and its tests read the same answers.
 */
import {
    cueValueLookup,
    VISIBLE_OFF,
    type CompiledCues,
    type CueSegment,
    type CueType,
    type PerformerCarry,
    type SegmentKind,
    type TravelPath,
} from "@openmarch/core";
import type { DatabaseCue } from "@/db-functions/cues";
import { LOWER_BODY_STANDING, marchesThrough } from "./lowerBody";
import { isMove, positionAfter, shortSpins, unpreparedCues } from "./position";

const lookup = cueValueLookup();

/**
 * What a lane piece shows, as its color: what's held (Equipment), on or off the field (Visible),
 * or standing or in a shape (Lower body).
 */
export type LaneTone = PerformerCarry | "on" | "off" | "stand" | "shape";

/** One piece of a row: a value held over `[from, to)` counts. */
export interface LanePiece {
    readonly from: number;
    readonly to: number;
    /**
     * `default` is the section's usual (not a cue); `lasting` and `momentary` are cues. In the
     * Position lane, `transition` is the change leading into a cue's count.
     */
    readonly kind: SegmentKind;
    readonly holds: LaneTone;
    /** The value set: an Equipment catalog item or a section's fallback, or a Visible value. */
    readonly value: string | null;
    /** The cue that set it; null for the default. */
    readonly cueId: number | null;
    /**
     * The Position lane: the position a toss was caught in, where the performer stays until their
     * next lasting cue (`positionAfter`). Not a cue, so `cueId` is null and `kind` is `default`.
     */
    readonly caught?: true;
    /**
     * The Position lane: a cue whose value fits none of its performers on its count (they were
     * given other equipment since), so it does nothing. Drawn so it can be picked, moved or deleted.
     */
    readonly unfit?: true;
    /**
     * The Position lane: a spin or figure the 3D View plays for less than one whole loop
     * (`shortSpins`): the whole counts a loop takes there. It still plays, changing into its grips
     * and out without turning, so it is not `unfit`: a solid bar with a warning's edge. It is
     * not resized.
     */
    readonly short?: number;
    /**
     * The Position lane: a cue the 3D View leaves out because its move has no room to prepare
     * (`unpreparedCues`: a parallel toss right behind a catch): the counts it needs before it.
     * It is placed all the same, and drawn as a cue that doesn't fit (`unfit`), saying so.
     */
    readonly prep?: number;
    /**
     * The Lower body lane: its performers march all through the cue, so the shape never shows
     * (`marchesThrough`). Drawn as a cue that does nothing (`unfit`), saying so.
     */
    readonly marching?: true;
}

export interface LaneRow {
    /** Stable while the row's performers and history stay the same. */
    readonly key: string;
    /** Its performers, ascending. */
    readonly marcherIds: readonly number[];
    /** The label of a cue made for exactly these performers, or null (the caller names them). */
    readonly label: string | null;
    readonly pieces: readonly LanePiece[];
    /** A row for one cue that fits none of its performers (`LanePiece.unfit`) */
    readonly unfit?: true;
}

/** One slice of the folded summary: how many of the lane's performers hold each thing. */
export interface SummarySlice {
    readonly from: number;
    readonly to: number;
    /** In `SUMMARY_ORDER`, only what someone holds. */
    readonly counts: readonly { holds: LaneTone; count: number }[];
}

/** A cue's mark on the folded summary. */
export interface SummaryMark {
    readonly cueId: number;
    readonly count: number;
    readonly holds: LaneTone;
}

export interface EquipmentLane {
    readonly rows: readonly LaneRow[];
    /** Everyone in the lane. */
    readonly marcherIds: readonly number[];
    readonly summary: readonly SummarySlice[];
    readonly marks: readonly SummaryMark[];
}

/** The order the summary stacks values in, top to bottom. */
export const SUMMARY_ORDER: readonly LaneTone[] = [
    "flag",
    "swing",
    "rifle",
    "sabre",
    "winds",
    "battery",
    "none",
];

/** The Visible lane's summary order: off the field on top. */
export const VISIBLE_SUMMARY_ORDER: readonly LaneTone[] = ["off", "on"];

/** The Lower body lane's summary order: who is in a shape on top. */
export const LOWER_BODY_SUMMARY_ORDER: readonly LaneTone[] = ["shape", "stand"];

const holdsOf = (value: string | null, usual: LaneTone): LaneTone =>
    (value !== null ? lookup(value)?.holds : undefined) ?? usual;

const visibleToneOf = (value: string | null): LaneTone =>
    value === VISIBLE_OFF ? "off" : "on";

/** A Position value's color: the equipment it names, or what the performer usually holds. */
const positionToneOf = (value: string | null, usual: LaneTone): LaneTone =>
    (value !== null ? lookup(value)?.fits[0] : undefined) ?? usual;

const lowerBodyToneOf = (value: string | null): LaneTone =>
    value === null || value === LOWER_BODY_STANDING ? "stand" : "shape";

/** A performer's history of one cue type as pieces, neighbors with one value and cue merged. */
function piecesOf(
    segments: readonly CueSegment[],
    usual: LaneTone,
    toneOf: (value: string | null, usual: LaneTone) => LaneTone,
    leads: boolean,
): LanePiece[] {
    const out: LanePiece[] = [];
    for (const seg of segments) {
        if (seg.to <= seg.from) continue;
        const piece: LanePiece = {
            from: seg.from,
            to: seg.to,
            kind: seg.kind === "transition" && !leads ? "lasting" : seg.kind,
            holds: toneOf(seg.value, usual),
            value: seg.value,
            cueId: seg.cueId,
        };
        const last = out[out.length - 1];
        if (
            last &&
            last.to === piece.from &&
            last.cueId === piece.cueId &&
            last.kind === piece.kind &&
            last.value === piece.value
        )
            out[out.length - 1] = { ...last, to: piece.to };
        else out.push(piece);
    }
    return out;
}

const pieceKey = (p: LanePiece) =>
    `${p.from}:${p.to}:${p.kind}:${p.value ?? ""}:${p.cueId ?? ""}:${p.short ?? ""}:${p.prep ?? ""}:${p.marching ?? ""}`;

/**
 * The lane for the show's Equipment cues: a row per group of performers sharing one history, in
 * order of their first cue, then their first performer.
 */
export function equipmentLane({
    compiled,
    cues,
    usual,
}: {
    compiled: CompiledCues;
    cues: readonly DatabaseCue[];
    /** Each performer's section's usual equipment; performers not here are left out. */
    usual: ReadonlyMap<number, PerformerCarry>;
}): EquipmentLane {
    return cueLane({
        type: "equipment",
        compiled,
        cues,
        usual,
        toneOf: holdsOf,
        order: SUMMARY_ORDER,
    });
}

/**
 * The lane for the show's Visible cues (fork #1245): a row per group of performers and props
 * (`takers`) sharing one on-and-off history. Everyone is on the field before their first cue.
 */
export function visibleLane({
    compiled,
    cues,
    takers,
}: {
    compiled: CompiledCues;
    cues: readonly DatabaseCue[];
    /** Who takes Visible cues (performers and props); anyone else is left out. */
    takers: readonly number[];
}): EquipmentLane {
    return cueLane({
        type: "visible",
        compiled,
        cues,
        usual: new Map(takers.map((id) => [id, "on" as const])),
        toneOf: visibleToneOf,
        order: VISIBLE_SUMMARY_ORDER,
    });
}

/**
 * The lane for the show's Position cues (fork #1297): a row per group of performers sharing one
 * Position history, colored by the equipment each value names.
 */
export function positionLane({
    compiled,
    cues,
    usual,
    countOfBeat,
}: {
    compiled: CompiledCues;
    cues: readonly DatabaseCue[];
    /** Each performer's section's usual equipment; performers not here are left out. */
    usual: ReadonlyMap<number, PerformerCarry>;
    /** Each timed beat's count, to place a cue that fits nobody (it has no segment) */
    countOfBeat: ReadonlyMap<number, number>;
}): EquipmentLane {
    return cueLane({
        type: "position",
        compiled,
        cues,
        usual,
        toneOf: positionToneOf,
        order: SUMMARY_ORDER,
        leads: true,
        countOfBeat,
    });
}

/**
 * The lane for the show's Lower body cues: a row per group of performers sharing one history.
 * With `paths`, a cue whose performers march all through it is marked.
 */
export function lowerBodyLane({
    compiled,
    cues,
    usual,
    paths,
}: {
    compiled: CompiledCues;
    cues: readonly DatabaseCue[];
    /** The show's performers; anyone else is left out. */
    usual: ReadonlyMap<number, unknown>;
    paths?: (marcherId: number) => TravelPath | undefined;
}): EquipmentLane {
    return cueLane({
        type: "posture",
        compiled,
        cues,
        usual: new Map([...usual.keys()].map((id) => [id, "stand" as const])),
        toneOf: lowerBodyToneOf,
        order: LOWER_BODY_SUMMARY_ORDER,
        leads: true,
        paths,
    });
}

const NO_COUNTS: ReadonlyMap<number, number> = new Map();

function cueLane({
    type,
    compiled,
    cues,
    usual,
    toneOf,
    order,
    leads = false,
    countOfBeat = NO_COUNTS,
    paths,
}: {
    type: CueType;
    compiled: CompiledCues;
    cues: readonly DatabaseCue[];
    usual: ReadonlyMap<number, LaneTone>;
    toneOf: (value: string | null, usual: LaneTone) => LaneTone;
    order: readonly LaneTone[];
    /** Whether a change leading into a cue is a piece of its own (`transition`), not its bar's start */
    leads?: boolean;
    countOfBeat?: ReadonlyMap<number, number>;
    /** Each performer's path, to mark what they march through (Lower body) */
    paths?: (marcherId: number) => TravelPath | undefined;
}): EquipmentLane {
    const equipment = cues.filter((c) => c.type === type);
    const inLane = [...new Set(equipment.flatMap((c) => c.marcherIds))]
        .filter((id) => usual.has(id))
        .sort((a, b) => a - b);
    const groups = new Map<string, { ids: number[]; pieces: LanePiece[] }>();
    for (const id of inLane) {
        const pieces = piecesOf(
            compiled.segments(id, type),
            usual.get(id)!,
            toneOf,
            leads,
        );
        // A Position cue skips a performer it doesn't fit: with no cue showing, they have no row
        if (leads && pieces.every((p) => p.cueId === null)) continue;
        if (type === "position") {
            caughtPieces(pieces, compiled, id, usual.get(id)!, toneOf);
            shortPieces(pieces, compiled, id);
            unpreparedPieces(pieces, compiled, id);
        }
        if (paths) marchingPieces(pieces, paths(id));
        const key = pieces.map(pieceKey).join("|");
        const group = groups.get(key);
        if (group) group.ids.push(id);
        else groups.set(key, { ids: [id], pieces });
    }
    const firstCue = (pieces: readonly LanePiece[]) =>
        pieces.find((p) => p.cueId !== null && p.kind !== "transition")?.from ??
        Infinity;
    const rows = [...groups.values()]
        .sort(
            (a, b) =>
                firstCue(a.pieces) - firstCue(b.pieces) || a.ids[0] - b.ids[0],
        )
        .map(({ ids, pieces }): LaneRow => {
            const set = new Set(ids);
            const named = equipment.find(
                (c) =>
                    c.label &&
                    c.marcherIds.length === ids.length &&
                    c.marcherIds.every((id) => set.has(id)),
            );
            return {
                key: ids.join(","),
                marcherIds: ids,
                label: named?.label ?? null,
                pieces,
            };
        });
    if (!leads)
        return {
            rows,
            marcherIds: inLane,
            summary: summaryOf(rows, order),
            marks: marksOf(equipment, rows),
        };
    const listed = new Map([...usual.keys()].map((id, i) => [id, i]));
    // A Position cue that fits none of its performers shows nowhere above: a row of its own
    const shown = new Set(
        rows.flatMap((r) => r.pieces.flatMap((p) => p.cueId ?? [])),
    );
    const all = [
        ...rows,
        ...(type === "position" ? equipment : []).flatMap((cue): LaneRow[] => {
            const ids = cue.marcherIds.filter((id) => usual.has(id));
            if (shown.has(cue.id) || ids.length === 0) return [];
            const piece = unfitPiece(
                cue,
                compiled,
                countOfBeat,
                ids,
                usual,
                toneOf,
            );
            return piece
                ? [
                      {
                          key: `unfit:${cue.id}`,
                          marcherIds: ids,
                          label: cue.label,
                          pieces: [piece],
                          unfit: true,
                      },
                  ]
                : [];
        }),
    ].sort(
        // In the performers' own order, as the performer list has them, not the Equipment
        // lane's by first cue: most of the guard has a row here, and by first cue the rows
        // would trade places as cues go in. A cue that fits nobody comes after their row
        (a, b) =>
            listed.get(a.marcherIds[0])! - listed.get(b.marcherIds[0])! ||
            Number(a.unfit ?? false) - Number(b.unfit ?? false) ||
            firstCue(a.pieces) - firstCue(b.pieces),
    );
    return {
        rows: all,
        marcherIds: [...new Set(all.flatMap((r) => r.marcherIds))].sort(
            (a, b) => a - b,
        ),
        // a cue that does nothing holds nothing: it's a mark, not a slice
        summary: summaryOf(
            all.filter((r) => !r.unfit),
            order,
        ),
        marks: marksOf(equipment, all),
    };
}

/**
 * The Position lane: where a performer stays in a toss's catch position (`positionAfter`), the
 * piece after the toss shows that position, not the cue that was underneath. Changed in place.
 */
function caughtPieces(
    pieces: LanePiece[],
    compiled: CompiledCues,
    marcherId: number,
    usual: LaneTone,
    toneOf: (value: string | null, usual: LaneTone) => LaneTone,
): void {
    pieces.forEach((piece, i) => {
        if (piece.kind !== "lasting" && piece.kind !== "default") return;
        // a spin that keeps going picks up again after a catch
        if (piece.value !== null && isMove(piece.value)) return;
        const value = positionAfter(compiled, marcherId, piece.from);
        if (value === null || value === piece.value) return;
        pieces[i] = {
            from: piece.from,
            to: piece.to,
            kind: "default",
            holds: toneOf(value, usual),
            value,
            cueId: null,
            caught: true,
        };
    });
}

/** The Lower body lane: a cue its performer marches all through is flagged. Changed in place. */
function marchingPieces(pieces: LanePiece[], path: TravelPath | undefined) {
    pieces.forEach((piece, i) => {
        if (
            piece.cueId !== null &&
            piece.kind !== "transition" &&
            marchesThrough(path, piece)
        )
            pieces[i] = { ...piece, unfit: true, marching: true };
    });
}

/** The Position lane: a piece whose cue the 3D View leaves out for want of prep is flagged. */
function unpreparedPieces(
    pieces: LanePiece[],
    compiled: CompiledCues,
    marcherId: number,
): void {
    const left = unpreparedCues(compiled, marcherId);
    if (left.size === 0) return;
    pieces.forEach((piece, i) => {
        const needs = piece.cueId === null ? undefined : left.get(piece.cueId);
        if (needs !== undefined && piece.kind === "momentary")
            pieces[i] = { ...piece, unfit: true, prep: needs };
    });
}

/**
 * The Position lane: a spin's piece that plays for less than one whole loop (`shortSpins`, the
 * planner's own list) is flagged, with the counts it needs. Changed in place.
 */
function shortPieces(
    pieces: LanePiece[],
    compiled: CompiledCues,
    marcherId: number,
): void {
    for (const { cueId, from, needs } of shortSpins(compiled, marcherId)) {
        const i = pieces.findIndex(
            (p) =>
                p.cueId === cueId &&
                (p.kind === "momentary" ||
                    (p.kind === "lasting" && p.from === from)),
        );
        if (i >= 0) pieces[i] = { ...pieces[i]!, short: needs };
    }
}

/** How many counts of a lasting cue that fits nobody the lane draws: enough to press */
const UNFIT_LASTING_COUNTS = 4;

/** The one piece of a Position cue that fits none of its performers: from its count, for its length. */
function unfitPiece(
    cue: DatabaseCue,
    compiled: CompiledCues,
    countOfBeat: ReadonlyMap<number, number>,
    marcherIds: readonly number[],
    usual: ReadonlyMap<number, LaneTone>,
    toneOf: (value: string | null, usual: LaneTone) => LaneTone,
): LanePiece | null {
    // The show's end, from the history the compile gives every performer
    const segments = compiled.segments(marcherIds[0]!, "position");
    const end = segments[segments.length - 1]?.to;
    const from = countOfBeat.get(cue.beatId);
    if (end === undefined || from === undefined) return null;
    return {
        from,
        to: Math.min(end, from + (cue.length ?? UNFIT_LASTING_COUNTS)),
        kind: cue.length === null ? "lasting" : "momentary",
        holds: toneOf(cue.value, usual.get(marcherIds[0]!)!),
        value: cue.value,
        cueId: cue.id,
        unfit: true,
    };
}

/** How many of the lane hold each thing, slice by slice between the rows' piece edges. */
function summaryOf(
    rows: readonly LaneRow[],
    order: readonly LaneTone[],
): SummarySlice[] {
    const edges = [
        ...new Set(
            rows.flatMap((r) => r.pieces.flatMap((p) => [p.from, p.to])),
        ),
    ].sort((a, b) => a - b);
    const out: SummarySlice[] = [];
    for (let i = 0; i + 1 < edges.length; i++) {
        const from = edges[i];
        const to = edges[i + 1];
        const tally = new Map<LaneTone, number>();
        for (const row of rows) {
            const piece = row.pieces.find((p) => p.from <= from && from < p.to);
            if (!piece) continue;
            tally.set(
                piece.holds,
                (tally.get(piece.holds) ?? 0) + row.marcherIds.length,
            );
        }
        const counts = order.flatMap((holds) =>
            tally.has(holds) ? [{ holds, count: tally.get(holds)! }] : [],
        );
        const last = out[out.length - 1];
        if (last && sameCounts(last.counts, counts))
            out[out.length - 1] = { ...last, to };
        else out.push({ from, to, counts });
    }
    return out;
}

const sameCounts = (
    a: SummarySlice["counts"],
    b: SummarySlice["counts"],
): boolean =>
    a.length === b.length &&
    a.every((c, i) => c.holds === b[i].holds && c.count === b[i].count);

/** A mark per cue that shows in some row, at the count it starts. */
function marksOf(
    equipment: readonly DatabaseCue[],
    rows: readonly LaneRow[],
): SummaryMark[] {
    const out = new Map<number, SummaryMark>();
    for (const row of rows)
        for (const p of row.pieces)
            if (
                p.cueId !== null &&
                p.kind !== "transition" &&
                !out.has(p.cueId)
            )
                out.set(p.cueId, {
                    cueId: p.cueId,
                    count: p.from,
                    holds: p.holds,
                });
    // Keep the cues' own order (newest last) for marks on one count
    return equipment.flatMap((c) => (out.has(c.id) ? [out.get(c.id)!] : []));
}

/**
 * The spec beat a compile count starts on (`beats` is the timeline's beats in order, `beatIds`
 * the compile's): count `c` is `beatIds[c]`'s click, and the count after the last ends one beat
 * after it.
 */
export function countToSpecBeat(
    count: number,
    beatIds: readonly number[],
    specOf: ReadonlyMap<number, number>,
): number {
    if (beatIds.length === 0) return 0;
    const whole = Math.floor(count);
    const at = (c: number) =>
        c < beatIds.length
            ? (specOf.get(beatIds[c]) ?? 0)
            : (specOf.get(beatIds[beatIds.length - 1]) ?? 0) +
              (c - beatIds.length + 1);
    return at(whole) + (count - whole) * (at(whole + 1) - at(whole));
}
