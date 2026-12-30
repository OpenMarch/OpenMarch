/**
 * What a cue lane draws for one kind of cue (docs/timeline/ui.md, UI-30): **one row, about the
 * selection**, and the rows that unfold under it while the kind's tab is open. With nobody
 * selected the row is about everyone who can take that kind of cue.
 *
 * Call who the row is about the _subject_. For each cue of the kind:
 *
 * - **It was made for all of the subject** (its performer list holds every one of them): its bar is
 *   on the main row, for as long as any of them is still under it. Made for exactly them it is
 *   drawn as a cue always was; made for more (Brass, with the Trumpets selected) it is `quiet`.
 * - **It was made for part of the subject:** a thin mark under the main row on its count, and no
 *   bar there. Unfolded, it has a bar on a _part row_: one row per section or saved group (tag)
 *   whose members are exactly the cue's performers, and the cues for hand-picked performers packed
 *   onto as few rows as hold them without two overlapping in time. Position and Posture pack
 *   them by what the performers hold (`RowsByHeld`, UI-38), so each thing held has rows of its
 *   own that the lane names by it ("Flag 12").
 * - **It reaches none of the subject:** not drawn.
 *
 * A bar is its cue's own counts, read from the compile (`showCues.ts`): from where it takes
 * effect for the row's performers to where the last of them moves on. Rows don't depend on
 * performers sharing a history, so a show with 150 performers has one row per kind.
 *
 * The Facing lane's one row is keyframes, not bars, and follows the same rule (`keyRow`, UI-31):
 * a change made for all of the subject is a diamond (quiet when made for more), one for part of
 * them a mark.
 *
 * Pure, so the lanes and their tests read the same answers.
 */
import {
    cueValueLookup,
    VISIBLE_OFF,
    type CompiledCues,
    type CueSegment,
    type CueType,
    type PerformerCarry,
} from "@openmarch/core";
import type { DatabaseCue } from "@/db-functions/cues";
import { poseToneOf } from "./libraryCues";

const lookup = cueValueLookup();

/**
 * A Position or Posture value's color (docs/timeline/ui.md, UI-36): its place in its group of
 * values, `pose0` the group's home value (`poseToneOf`).
 */
export type PoseTone =
    | "pose0"
    | "pose1"
    | "pose2"
    | "pose3"
    | "pose4"
    | "pose5";

/**
 * What a bar shows, as its color: what's held (Equipment), on or off the field (Visible), or
 * which of its group's values it is (Position, Posture).
 */
export type LaneTone = PerformerCarry | "on" | "off" | PoseTone;

/** One bar: a cue in effect over `[from, to)` counts. */
export interface RowPiece {
    readonly from: number;
    readonly to: number;
    /** A lasting cue runs to its performers' next one; a momentary one for its own counts */
    readonly kind: "lasting" | "momentary";
    readonly holds: LaneTone;
    /** The value set: an Equipment catalog item or a show's flag, or a Visible value. */
    readonly value: string | null;
    readonly cueId: number;
    /** Made for more performers than the row is about: drawn quiet, with the owner's name */
    readonly quiet: boolean;
    /**
     * How many counts before `from` the change starts (a Position or Posture cue's transition,
     * UI-36): the lane draws it in front of the bar. Left out for a change that lands at once
     */
    readonly lead?: number;
}

/** A thin mark under the main row: cues for part of the subject start on `count`. */
export interface RowMark {
    readonly count: number;
    /** In the order they were made */
    readonly cueIds: readonly number[];
}

/** Who a part row is: a section, a saved group, or (null) cues for hand-picked performers. */
export type PartGroup =
    | { readonly kind: "section"; readonly name: string }
    | { readonly kind: "tag"; readonly id: number; readonly name: string };

/** A row under the main one: the cues made for one part of the subject. */
export interface PartRow {
    /** Stable while the row is the same group, or the same packed row */
    readonly key: string;
    readonly group: PartGroup | null;
    /** The group's performers; for a hand-picked row, everyone its cues were made for. Ascending. */
    readonly marcherIds: readonly number[];
    /** How many of the subject are in it */
    readonly inSubject: number;
    readonly pieces: readonly RowPiece[];
    /**
     * What everyone its cues are for holds, each on its cue's count: a hand-picked row of a lane
     * that packs them by it (`RowsByHeld`). Left out where the row isn't one of those.
     */
    readonly held?: string;
}

/**
 * Packing hand-picked cues by what their performers hold (Position and Posture, UI-38): cues for
 * people who all hold the same thing share rows of their own, which a lane can name by it
 * ("Flag 12"), and the rest pack together as before.
 */
export interface RowsByHeld {
    /** The things held, in the order their rows are listed */
    readonly order: readonly string[];
    /** What everyone in `ids` (the cue's performers who take the kind) holds on the cue's count; null when they differ */
    readonly of: (cue: DatabaseCue, ids: readonly number[]) => string | null;
}

export interface KindRows {
    /** Who the main row is about: the selected performers, or everyone. Ascending. */
    readonly subject: readonly number[];
    /** Whether the subject is a selection (false: everyone, with nobody selected) */
    readonly selected: boolean;
    readonly main: readonly RowPiece[];
    readonly marks: readonly RowMark[];
    readonly parts: readonly PartRow[];
}

/** A section or a saved group (tag), by who is in it, for naming part rows. */
export interface RowGroup {
    readonly name: string;
    readonly ids: readonly number[];
}
export interface RowTag extends RowGroup {
    readonly id: number;
}

/** One performer's cues of a kind, as pieces: neighbors with one cue and value merged. */
type PerformerPiece = Omit<RowPiece, "quiet">;

/** Every taker's cue pieces of one kind. Built once per compile (`cueHistory`). */
export type CueHistory = ReadonlyMap<number, readonly PerformerPiece[]>;

/**
 * An Equipment value's tone: what kind of thing it is (a flag, a rifle, a horn), or `usual`, the
 * performer's own, for a value without one. The lanes' bars, the cue tab's legend dots and the
 * field's pips all color by it (docs/timeline/ui.md, UI-35).
 */
export const equipmentToneOf = (
    value: string | null,
    usual: LaneTone,
): LaneTone => valueTone(value) ?? usual;

/** An Equipment value's own tone, or undefined for one without (a show's flag, a fallback) */
export const valueTone = (value: string | null): LaneTone | undefined =>
    value !== null ? lookup(value)?.holds : undefined;

const visibleToneOf = (value: string | null): LaneTone =>
    value === VISIBLE_OFF ? "off" : "on";

/** A performer's cue segments as pieces; their section's usual (no cue) is left out. */
function piecesOf(
    segments: readonly CueSegment[],
    usual: LaneTone,
    toneOf: (value: string | null, usual: LaneTone) => LaneTone,
): PerformerPiece[] {
    const out: PerformerPiece[] = [];
    // A change under way (a transition) isn't a bar of its own: it is the lead-in of the bar it
    // lands in, the same cue's, which starts where it ends
    let leading: { cueId: number; from: number; to: number } | null = null;
    for (const seg of segments) {
        if (seg.to <= seg.from || seg.cueId === null || seg.kind === "default")
            continue;
        if (seg.kind === "transition") {
            leading = { cueId: seg.cueId, from: seg.from, to: seg.to };
            continue;
        }
        const lead =
            leading && leading.cueId === seg.cueId && leading.to === seg.from
                ? seg.from - leading.from
                : 0;
        leading = null;
        const piece: PerformerPiece = {
            from: seg.from,
            to: seg.to,
            kind: seg.kind === "momentary" ? "momentary" : "lasting",
            holds: toneOf(seg.value, usual),
            value: seg.value,
            cueId: seg.cueId,
            ...(lead > 0 && { lead }),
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

/**
 * Each taker's pieces of cue type `type`, from the compile. `usual` is a taker's tone with no
 * cue (their section's instrument; "on" for Visible), which a value without a tone of its own
 * falls back to. Whoever isn't in `usual` takes no cue of this kind and is left out.
 */
export function cueHistory({
    type,
    compiled,
    usual,
}: {
    type: CueType;
    compiled: CompiledCues;
    usual: ReadonlyMap<number, LaneTone>;
}): CueHistory {
    const toneOf =
        type === "visible"
            ? visibleToneOf
            : type === "position" || type === "posture"
              ? poseToneOf
              : equipmentToneOf;
    const history = new Map<number, readonly PerformerPiece[]>();
    for (const [id, tone] of usual)
        history.set(id, piecesOf(compiled.segments(id, type), tone, toneOf));
    return history;
}

/** By where they start; of two that start together, the longer lead-in first, so a bar keeps it */
const byStart = (a: PerformerPiece, b: PerformerPiece) =>
    a.from - b.from || (b.lead ?? 0) - (a.lead ?? 0) || a.to - b.to;

/**
 * The bars of `cueIds` for the performers `ids`: each cue's pieces over all of them joined, so a
 * bar runs from where the cue takes effect for any of them to where the last one moves on.
 */
function barsOf(
    history: CueHistory,
    ids: readonly number[],
    cueIds: ReadonlySet<number>,
    quiet: (cueId: number) => boolean,
): RowPiece[] {
    const byKey = new Map<string, PerformerPiece[]>();
    for (const id of ids)
        for (const piece of history.get(id) ?? []) {
            if (!cueIds.has(piece.cueId)) continue;
            const key = `${piece.cueId}|${piece.kind}|${piece.value ?? ""}`;
            const list = byKey.get(key);
            if (list) list.push(piece);
            else byKey.set(key, [piece]);
        }
    const out: RowPiece[] = [];
    for (const list of byKey.values()) {
        list.sort(byStart);
        const joined: PerformerPiece[] = [];
        for (const piece of list) {
            const last = joined[joined.length - 1];
            if (!last || piece.from > last.to) joined.push(piece);
            else if (piece.to > last.to)
                joined[joined.length - 1] = { ...last, to: piece.to };
        }
        for (const piece of joined)
            out.push({ ...piece, quiet: quiet(piece.cueId) });
    }
    return out.sort(
        (a, b) => a.from - b.from || a.to - b.to || a.cueId - b.cueId,
    );
}

/** Each cue's pieces over everyone it reaches, built once per history */
const CUE_PIECES = new WeakMap<
    CueHistory,
    ReadonlyMap<number, readonly PerformerPiece[]>
>();
function piecesByCue(
    history: CueHistory,
): ReadonlyMap<number, readonly PerformerPiece[]> {
    const known = CUE_PIECES.get(history);
    if (known) return known;
    const byCue = new Map<number, PerformerPiece[]>();
    for (const pieces of history.values())
        for (const piece of pieces) {
            const list = byCue.get(piece.cueId);
            if (list) list.push(piece);
            else byCue.set(piece.cueId, [piece]);
        }
    CUE_PIECES.set(history, byCue);
    return byCue;
}

/**
 * The bars of `cueIds` over everyone they reach (`barsOf` for a part row, whose performers are
 * exactly its cues'): read from each cue's own pieces, so a row costs what its cues hold and not
 * what its performers' whole histories do.
 */
function barsOfCues(
    byCue: ReadonlyMap<number, readonly PerformerPiece[]>,
    cueIds: Iterable<number>,
): RowPiece[] {
    const out: RowPiece[] = [];
    for (const cueId of cueIds) {
        const pieces = byCue.get(cueId);
        if (!pieces) continue;
        // A cue's pieces differ only by kind and value where a momentary cue cuts it
        const byKey = new Map<string, PerformerPiece[]>();
        for (const piece of pieces) {
            const key = `${piece.kind}|${piece.value ?? ""}`;
            const list = byKey.get(key);
            if (list) list.push(piece);
            else byKey.set(key, [piece]);
        }
        for (const list of byKey.values()) {
            list.sort(byStart);
            let open = list[0]!;
            for (const piece of list) {
                if (piece.from > open.to) {
                    out.push({ ...open, quiet: false });
                    open = piece;
                } else if (piece.to > open.to) open = { ...open, to: piece.to };
            }
            out.push({ ...open, quiet: false });
        }
    }
    return out.sort(
        (a, b) => a.from - b.from || a.to - b.to || a.cueId - b.cueId,
    );
}

const keyOf = (ids: readonly number[]) =>
    [...ids].sort((a, b) => a - b).join(",");

/** A cue of the kind that reaches part of the subject, with its performers who take the kind */
interface PartialCue {
    readonly cue: DatabaseCue;
    readonly ids: number[];
}

/** The marks: each cue in `cues` with no bar on the main row (`drawn`), on its count */
function marksOf(
    cues: readonly DatabaseCue[],
    drawn: ReadonlySet<number>,
    countOfBeat: ReadonlyMap<number, number>,
): RowMark[] {
    const atCount = new Map<number, number[]>();
    for (const cue of cues) {
        if (drawn.has(cue.id)) continue;
        const count = countOfBeat.get(cue.beatId);
        if (count === undefined) continue;
        const list = atCount.get(count);
        if (list) list.push(cue.id);
        else atCount.set(count, [cue.id]);
    }
    return [...atCount]
        .sort(([a], [b]) => a - b)
        .map(([count, cueIds]) => ({
            count,
            cueIds: cueIds.sort((a, b) => a - b),
        }));
}

/**
 * The rows of the sections and saved groups whose members are exactly a partial cue's performers,
 * in the order the groups were given (sections, then saved groups; a section wins over a saved
 * group with the same members), and the cues left over: made for performers picked by hand.
 */
function groupRows(
    partial: readonly PartialCue[],
    history: CueHistory,
    sections: readonly RowGroup[],
    tags: readonly RowTag[],
    hitsOf: (ids: readonly number[]) => number,
): { rows: PartRow[]; handPicked: PartialCue[] } {
    const groupOf = new Map<string, { key: string; group: PartGroup }>();
    for (const section of sections) {
        const key = keyOf(section.ids.filter((id) => history.has(id)));
        if (key !== "" && !groupOf.has(key))
            groupOf.set(key, {
                key: `section:${section.name}`,
                group: { kind: "section", name: section.name },
            });
    }
    for (const tag of tags) {
        const key = keyOf(tag.ids.filter((id) => history.has(id)));
        if (key !== "" && !groupOf.has(key))
            groupOf.set(key, {
                key: `tag:${tag.id}`,
                group: { kind: "tag", id: tag.id, name: tag.name },
            });
    }
    const grouped = new Map<
        string,
        { group: PartGroup; ids: number[]; cueIds: Set<number> }
    >();
    const handPicked: PartialCue[] = [];
    for (const item of partial) {
        const match = groupOf.get(item.ids.join(","));
        if (!match) {
            handPicked.push(item);
            continue;
        }
        const row = grouped.get(match.key);
        if (row) row.cueIds.add(item.cue.id);
        else
            grouped.set(match.key, {
                group: match.group,
                ids: item.ids,
                cueIds: new Set([item.cue.id]),
            });
    }
    const rows: PartRow[] = [];
    for (const { key } of groupOf.values()) {
        const row = grouped.get(key);
        if (!row) continue;
        const pieces = barsOfCues(piecesByCue(history), row.cueIds);
        if (pieces.length === 0) continue;
        rows.push({
            key,
            group: row.group,
            marcherIds: row.ids,
            inSubject: hitsOf(row.ids),
            pieces,
        });
    }
    return { rows, handPicked };
}

/** A binary heap: `pop` gives the least by `before` */
class Heap<T> {
    private readonly items: T[] = [];
    constructor(private readonly before: (a: T, b: T) => boolean) {}
    get top(): T | undefined {
        return this.items[0];
    }
    push(item: T) {
        const items = this.items;
        let i = items.length;
        items.push(item);
        while (i > 0) {
            const parent = (i - 1) >> 1;
            if (!this.before(items[i]!, items[parent]!)) break;
            [items[i], items[parent]] = [items[parent]!, items[i]!];
            i = parent;
        }
    }
    pop(): T | undefined {
        const items = this.items;
        const top = items[0];
        const last = items.pop();
        if (items.length > 0 && last !== undefined) {
            items[0] = last;
            let i = 0;
            for (;;) {
                const left = 2 * i + 1;
                const right = left + 1;
                let least = i;
                if (
                    left < items.length &&
                    this.before(items[left]!, items[least]!)
                )
                    least = left;
                if (
                    right < items.length &&
                    this.before(items[right]!, items[least]!)
                )
                    least = right;
                if (least === i) break;
                [items[i], items[least]] = [items[least]!, items[i]!];
                i = least;
            }
        }
        return top;
    }
}

/**
 * Hand-picked cues, each whole, on the first packed row where it overlaps none in time. The rows
 * that have ended by a cue's start are kept in a heap, so packing many cues costs each a look at
 * the heap rather than at every row.
 */
function packedRows(
    handPicked: readonly PartialCue[],
    history: CueHistory,
    hitsOf: (ids: readonly number[]) => number,
    /** What all of them hold, when these are the cues of one thing held (`RowsByHeld`) */
    held?: string,
): PartRow[] {
    const byCue = piecesByCue(history);
    const packed: { ids: Set<number>; pieces: RowPiece[] }[] = [];
    const items = handPicked
        .map(({ cue, ids }) => ({
            cue,
            ids,
            pieces: barsOfCues(byCue, [cue.id]),
        }))
        .filter((item) => item.pieces.length > 0)
        .sort(
            (a, b) =>
                a.pieces[0]!.from - b.pieces[0]!.from || a.cue.id - b.cue.id,
        );
    // Rows whose last cue has ended (by index, the first of them is the one to use), and rows
    // still under a cue (by where it ends)
    const free = new Heap<number>((a, b) => a < b);
    const busy = new Heap<{ end: number; row: number }>(
        (a, b) => a.end < b.end,
    );
    for (const item of items) {
        const from = item.pieces[0]!.from;
        let end = -Infinity;
        for (const piece of item.pieces) if (piece.to > end) end = piece.to;
        while (busy.top && busy.top.end <= from) free.push(busy.pop()!.row);
        let index = free.pop();
        if (index === undefined) {
            index = packed.length;
            packed.push({ ids: new Set(), pieces: [] });
        }
        const row = packed[index]!;
        busy.push({ end, row: index });
        for (const piece of item.pieces) row.pieces.push(piece);
        for (const id of item.ids) row.ids.add(id);
    }
    return packed.map((row, i) => {
        const ids = [...row.ids].sort((a, b) => a - b);
        return {
            key: held === undefined ? `picked:${i}` : `picked:${held}:${i}`,
            group: null,
            marcherIds: ids,
            inSubject: hitsOf(ids),
            pieces: row.pieces,
            ...(held !== undefined && { held }),
        };
    });
}

/**
 * The hand-picked rows: packed as one lot, or with `by` each thing held on rows of its own (in
 * `by.order`), then the cues whose performers hold different things, or nothing it lists.
 */
function handPickedRows(
    handPicked: readonly PartialCue[],
    history: CueHistory,
    hitsOf: (ids: readonly number[]) => number,
    by: RowsByHeld | undefined,
): PartRow[] {
    if (!by) return packedRows(handPicked, history, hitsOf);
    const byHeld = new Map<string, PartialCue[]>(
        by.order.map((held) => [held, []]),
    );
    const mixed: PartialCue[] = [];
    for (const item of handPicked) {
        const held = by.of(item.cue, item.ids);
        (held === null ? mixed : (byHeld.get(held) ?? mixed)).push(item);
    }
    return [
        ...[...byHeld].flatMap(([held, items]) =>
            packedRows(items, history, hitsOf, held),
        ),
        ...packedRows(mixed, history, hitsOf),
    ];
}

/**
 * How a cue's performers meet the subject: made for exactly them (`exact`), for all of them and
 * others too (`wider`), for only some of them (`part`), or for none of them (null). `ids` are the
 * cue's performers who take the kind, each once.
 */
export type CueReach = "exact" | "wider" | "part";
export function cueReach(
    ids: readonly number[],
    subject: ReadonlySet<number>,
): CueReach | null {
    let hits = 0;
    for (const id of ids) if (subject.has(id)) hits++;
    if (hits === 0) return null;
    if (hits < subject.size) return "part";
    return ids.length === subject.size ? "exact" : "wider";
}

/**
 * One kind's rows: the main row's bars and marks for the subject, and the part rows that unfold
 * under it.
 */
export function kindRows({
    type,
    cues,
    history,
    countOfBeat,
    selectedIds,
    sections,
    tags,
    byHeld,
}: {
    type: CueType;
    /** The show's cues; other types are left out */
    cues: readonly DatabaseCue[];
    /** Everyone who can take this kind of cue, and their pieces (`cueHistory`) */
    history: CueHistory;
    /** Each timed beat's count (`ShowCues.countOfBeat`): where a cue's mark goes */
    countOfBeat: ReadonlyMap<number, number>;
    /** Who is selected; those who take no cue of this kind are left out. None: everyone */
    selectedIds: readonly number[];
    /** The show's sections, in the order their rows are listed */
    sections: readonly RowGroup[];
    /** The show's saved groups (tags), in the order their rows are listed, after the sections */
    tags: readonly RowTag[];
    /** Left out, the hand-picked cues pack together whatever their performers hold */
    byHeld?: RowsByHeld;
}): KindRows {
    const takers = [...history.keys()].sort((a, b) => a - b);
    const picked = [...new Set(selectedIds)]
        .filter((id) => history.has(id))
        .sort((a, b) => a - b);
    const selected = picked.length > 0;
    const subject = selected ? picked : takers;
    const inSubject = new Set(subject);
    const hitsOf = (ids: readonly number[]) =>
        ids.reduce((n, id) => n + (inSubject.has(id) ? 1 : 0), 0);

    // Each cue of the kind by how its performers meet the subject
    const covering: { cue: DatabaseCue; exact: boolean }[] = [];
    const partial: PartialCue[] = [];
    for (const cue of cues) {
        if (cue.type !== type) continue;
        const ids = [...new Set(cue.marcherIds)].filter((id) =>
            history.has(id),
        );
        const reach = cueReach(ids, inSubject);
        if (reach === null) continue;
        if (reach === "part")
            partial.push({ cue, ids: ids.sort((a, b) => a - b) });
        else covering.push({ cue, exact: reach === "exact" });
    }

    const exactIds = new Set(
        covering.filter((c) => c.exact).map((c) => c.cue.id),
    );
    const main = barsOf(
        history,
        subject,
        new Set(covering.map((c) => c.cue.id)),
        (cueId) => !exactIds.has(cueId),
    );
    // A cue that reaches the subject and has no bar on the main row is a mark on its count
    const marks = marksOf(
        [...covering, ...partial].map((c) => c.cue),
        new Set(main.map((p) => p.cueId)),
        countOfBeat,
    );
    const { rows, handPicked } = groupRows(
        partial,
        history,
        sections,
        tags,
        hitsOf,
    );
    const parts = [
        ...rows,
        ...handPickedRows(handPicked, history, hitsOf, byHeld),
    ];
    return { subject, selected, main, marks, parts };
}

/** The most rows a lane unfolds under its one row (UI-33): past it the last row sums up the rest */
export const MAX_PART_ROWS = 8;

/** A count where cues start, and how many */
export interface RowChange {
    readonly count: number;
    readonly cues: number;
}

/** The rows past the ones a lane draws, as one: how many, and where their cues start */
export interface MoreRows {
    readonly rows: number;
    /** In count order */
    readonly changes: readonly RowChange[];
}

/**
 * The rows a lane unfolds (UI-33): all of them up to `max`; with more, the first `max - 1` and
 * the rest summed into one (`more`), so a lane is never taller than `max` rows whatever the show
 * holds. `startsOf` gives the counts a row's cues start on.
 */
export function foldRows<T>(
    rows: readonly T[],
    startsOf: (row: T) => Iterable<number>,
    max: number = MAX_PART_ROWS,
): { readonly shown: readonly T[]; readonly more: MoreRows | null } {
    if (rows.length <= max) return { shown: rows, more: null };
    const shown = rows.slice(0, max - 1);
    const cues = new Map<number, number>();
    for (let i = max - 1; i < rows.length; i++)
        for (const count of startsOf(rows[i]!))
            cues.set(count, (cues.get(count) ?? 0) + 1);
    return {
        shown,
        more: {
            rows: rows.length - shown.length,
            changes: [...cues]
                .sort(([a], [b]) => a - b)
                .map(([count, n]) => ({ count, cues: n })),
        },
    };
}

/**
 * How the cues `cueIds` split who a row is about (a busy band's words, UI-33): `parts` is how
 * many different sets of them the cues were made for, and `each` whether every one of them has
 * cues of their own. `idsOf` gives a cue's performers.
 */
export function partsOf(
    cueIds: Iterable<number>,
    idsOf: (cueId: number) => readonly number[] | undefined,
    subject: ReadonlySet<number>,
): { readonly parts: number; readonly each: boolean } {
    const parts = new Set<string>();
    const alone = new Set<number>();
    let onlyAlone = true;
    for (const cueId of cueIds) {
        const ids = (idsOf(cueId) ?? []).filter((id) => subject.has(id));
        // A cue for everyone the row is about splits nobody off
        if (ids.length === 0 || ids.length === subject.size) continue;
        if (ids.length === 1) {
            alone.add(ids[0]!);
            parts.add(String(ids[0]));
            continue;
        }
        onlyAlone = false;
        parts.add(keyOf(ids));
    }
    return {
        parts: parts.size,
        each: onlyAlone && alone.size > 1 && alone.size === subject.size,
    };
}

/**
 * A keyframe on a lane's one row: the cues on one count that together change everyone the row is
 * about.
 */
export interface RowKey {
    readonly count: number;
    /** In the order they were made */
    readonly cueIds: readonly number[];
    /** Who those cues change, in id order */
    readonly marcherIds: readonly number[];
    /** They change more performers than the row is about: drawn outlined, with the owner's name */
    readonly quiet: boolean;
}

export interface KeyRow {
    /** Who the row is about: the selected performers, or with nobody selected everyone who changes */
    readonly subject: readonly number[];
    /** Whether the subject is a selection */
    readonly selected: boolean;
    readonly keys: readonly RowKey[];
    /** The counts where only part of the subject changes */
    readonly marks: readonly RowMark[];
}

/**
 * A lane's one row as keyframes (the Facing lane, UI-31): `keys` are the kind's keyframes, each
 * the cues that land on one count, whoever they are for. The rule is `kindRows`', asked of a
 * count instead of a cue, since the cues on one count share one diamond:
 *
 * - **Someone selected.** A count where everyone selected changes keeps a keyframe, of the cues
 *   there that reach them: quiet when those cues change others too. A count where only part of
 *   them changes is a mark, and the cues for nobody selected aren't drawn.
 * - **Nobody selected.** The subject is everyone who changes, and each keyframe is about who
 *   changes on its count: every one is kept as it is, none quiet, with no marks. A mark can't be
 *   pressed, so read as "part of everyone" the row would leave no way to reach those cues.
 */
export function keyRow({
    keys,
    cues,
    takers,
    selectedIds,
}: {
    /** The kind's keyframes, in count order (`facingLane`'s) */
    keys: readonly {
        readonly count: number;
        readonly cueIds: readonly number[];
    }[];
    /** The show's cues, for who each keyframe's cues were made for */
    cues: readonly Pick<DatabaseCue, "id" | "marcherIds">[];
    /** Everyone who can take this kind of cue */
    takers: Iterable<number>;
    /** Who is selected; those who take no cue of this kind are left out. None: everyone */
    selectedIds: readonly number[];
}): KeyRow {
    const takes = new Set(takers);
    const idsOf = new Map(
        cues.map((cue) => [
            cue.id,
            [...new Set(cue.marcherIds)].filter((id) => takes.has(id)),
        ]),
    );
    const whoOf = (cueIds: readonly number[]) =>
        [...new Set(cueIds.flatMap((id) => idsOf.get(id) ?? []))].sort(
            (a, b) => a - b,
        );
    const picked = [...new Set(selectedIds)]
        .filter((id) => takes.has(id))
        .sort((a, b) => a - b);
    if (picked.length === 0)
        return {
            subject: whoOf(keys.flatMap((key) => key.cueIds)),
            selected: false,
            keys: keys.map((key) => ({
                count: key.count,
                cueIds: key.cueIds,
                marcherIds: whoOf(key.cueIds),
                quiet: false,
            })),
            marks: [],
        };
    const subject = new Set(picked);
    const shown: RowKey[] = [];
    const marks: RowMark[] = [];
    for (const key of keys) {
        const reaching = key.cueIds.filter(
            (cueId) => cueReach(idsOf.get(cueId) ?? [], subject) !== null,
        );
        if (reaching.length === 0) continue;
        const who = whoOf(reaching);
        // The cues on a count, taken together, as one cue's reach
        const reach = cueReach(who, subject);
        if (reach === "part")
            marks.push({ count: key.count, cueIds: reaching });
        else
            shown.push({
                count: key.count,
                cueIds: reaching,
                marcherIds: who,
                quiet: reach === "wider",
            });
    }
    return { subject: picked, selected: true, keys: shown, marks };
}

/**
 * The counts where the subject's cues start, in order, each once (Previous change and Next change,
 * UI-31): every cue that reaches anyone selected, of any kind; with nobody selected, every cue.
 */
export function changeCounts({
    cues,
    countOfBeat,
    selectedIds,
}: {
    cues: readonly Pick<DatabaseCue, "beatId" | "marcherIds">[];
    countOfBeat: ReadonlyMap<number, number>;
    selectedIds: readonly number[];
}): number[] {
    const selected = new Set(selectedIds);
    const counts = new Set<number>();
    for (const cue of cues) {
        if (selected.size > 0 && !cue.marcherIds.some((id) => selected.has(id)))
            continue;
        const count = countOfBeat.get(cue.beatId);
        if (count !== undefined) counts.add(count);
    }
    return [...counts].sort((a, b) => a - b);
}

/**
 * The change before (`-1`) or after (`1`) count `from` among `counts` (`changeCounts`), or null
 * at that end: the first change has none before it, the last none after.
 */
export function changeFrom(
    counts: readonly number[],
    from: number,
    direction: -1 | 1,
): number | null {
    if (direction === 1) return counts.find((count) => count > from) ?? null;
    for (let i = counts.length - 1; i >= 0; i--)
        if (counts[i]! < from) return counts[i]!;
    return null;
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
            ? (specOf.get(beatIds[c]!) ?? 0)
            : (specOf.get(beatIds[beatIds.length - 1]!) ?? 0) +
              (c - beatIds.length + 1);
    return at(whole) + (count - whole) * (at(whole + 1) - at(whole));
}
