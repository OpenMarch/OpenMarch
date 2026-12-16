import type { CarrySpan } from "./timelineCarryForward";

/**
 * **A marcher's state**, the one calculation the timeline's diamonds, the field's look and the
 * info panel's line all read (ADR 0012 §8.3; fork #1457). For one marcher on one count:
 *
 * | State           | Meaning                                                    |
 * | --------------- | ---------------------------------------------------------- |
 * | **Defined**     | A move of its own lands here: the keyframe, the diamond    |
 * | **Moving**      | It is traveling to a later landing. Not a keyframe        |
 * | **Held**        | A saved hold (a Held mark) covers the count, and no move   |
 * |                 | of its own does                                            |
 * | **Not defined** | Nothing has been said yet; it shows its last spot          |
 *
 * Every reader of a state reads it here (fork #1507): the info panel's Held count and the hold
 * style under it (`heldAt`), and the timeline's hold bars (`MarcherStateRead.held`), as well.
 *
 * The state comes from the marcher's own moves (its resolver spans) and its saved holds (its Held
 * marks, `timeline_held_marks`), and from nothing else. A shape's mark is never read: a shape that
 * is only carried onto a page leaves its members Not defined there, until they are held or the
 * shape is edited there.
 *
 * - A **keyframe** is a count where one of the marcher's own moves ends while that move is in
 *   charge, moved or not (a stored move that goes nowhere is designer intent, holds decision 13).
 *   A span that stops because a later move takes the marcher over partway (spec R-2) is a point
 *   along the way: the marcher is Moving there, and no row ends on it for Remove keyframe to take.
 * - The first page (count 0) is Defined for everyone, always.
 * - A hold starts where the marcher last landed (`holdReachBack`, kept true after every edit by
 *   `timelineHeldUpkeep`), so its mark's start is the landing it grows out of. This module reads
 *   the saved marks and doesn't work that out again.
 * - The count a move starts on belongs to whatever came before it (a landing, a hold, or nothing):
 *   the move hasn't moved the marcher yet.
 * - **A move wins over a saved hold.** A saved file never has a hold over a move of the same
 *   marcher: a move written over a hold is refused at commit (`E-H1`,
 *   `timeline_held_violations`), and a move re-timed into one trims it (`timelineHeldUpkeep`).
 *   The renderer can still see the two overlap for a moment, since the marks are read after the
 *   resolver takes an edit, undo or redo (`useHeldMarksStore`). There the marcher is Moving
 *   (Defined where the move lands), and `held` leaves those counts out, so no reader calls it
 *   Held, and a hold after the move is since the page the move lands on.
 *
 * **On a page** (`marcherStateOnPage`) a marcher is Defined when it has a keyframe anywhere in the
 * page's counts; otherwise its state is the one at the page's flag.
 *
 * Each marcher's read is worked out once per resolver version and set of marks
 * (`readMarcherState`) and looked up per count (`marcherStateAt`), so a playhead move only looks
 * up.
 */
export type MarcherState = "defined" | "moving" | "held" | "notDefined";

/**
 * A resolver span, with its row's end for telling a move's own end from the count a later move
 * cuts in (`SpanInfo.assignmentEnd`).
 */
export type StateSpan = CarrySpan & {
    readonly assignmentEnd?: number | null;
};

/** The part of a Held mark this reads (`HoldMark`). */
export interface StateMark {
    readonly marcherId: number;
    readonly start: number;
    readonly end: number;
}

/** A stretch of counts `(start, end]`. */
export interface StateStretch {
    readonly start: number;
    readonly end: number;
}

/** What one marcher's state is read from (`readMarcherState`). */
export interface MarcherStateRead {
    /** Its keyframes, ascending, without the first page's (always Defined) */
    readonly keyframes: readonly number[];
    /** Where it is in a move of its own, `(start, end]`, ascending and merged */
    readonly moving: readonly StateStretch[];
    /**
     * Where it is Held: a saved hold covers the count and no move of its own does. `(start, end]`,
     * ascending and merged. The hold bars draw these as the ranges `[start, end)`.
     */
    readonly held: readonly StateStretch[];
}

/**
 * One marcher's keyframes, ascending, without the first page's: where each of its own moves ends
 * while in charge, moved or not.
 *
 * @param spans the marcher's spans (`resolverSpans`)
 */
export function marcherKeyframes(spans: readonly StateSpan[]): number[] {
    const beats = new Set<number>();
    for (const span of spans) {
        if (span.kind === "hold" || !Number.isFinite(span.end)) continue;
        if (span.assignmentEnd != null && span.assignmentEnd !== span.end)
            continue;
        beats.add(span.end);
    }
    return [...beats].sort((a, b) => a - b);
}

/** The index of the first of `sorted` at or after `beat`. */
function firstAtOrAfter(sorted: readonly number[], beat: number): number {
    let low = 0;
    let high = sorted.length;
    while (low < high) {
        const mid = (low + high) >> 1;
        if (sorted[mid]! < beat) low = mid + 1;
        else high = mid;
    }
    return low;
}

/** Whether a marcher with these keyframes (`marcherKeyframes`) has one at `beat`. */
export function isKeyframeAt(
    keyframes: readonly number[],
    beat: number,
): boolean {
    if (beat === 0) return true;
    return keyframes[firstAtOrAfter(keyframes, beat)] === beat;
}

/** `(start, end]` stretches, ascending, with those that touch or overlap joined. */
function mergeStretches(stretches: readonly StateStretch[]): StateStretch[] {
    const sorted = stretches
        .filter((s) => s.end > s.start)
        .map(({ start, end }) => ({ start, end }))
        .sort((a, b) => a.start - b.start || a.end - b.end);
    const merged: StateStretch[] = [];
    for (const stretch of sorted) {
        const last = merged[merged.length - 1];
        if (last && stretch.start <= last.end)
            merged[merged.length - 1] = {
                start: last.start,
                end: Math.max(last.end, stretch.end),
            };
        else merged.push(stretch);
    }
    return merged;
}

/** `stretches` without `cuts` (both ascending and merged), as the stretches left. */
function withoutStretches(
    stretches: readonly StateStretch[],
    cuts: readonly StateStretch[],
): StateStretch[] {
    const out: StateStretch[] = [];
    let next = 0;
    for (const stretch of stretches) {
        let from = stretch.start;
        while (next < cuts.length && cuts[next]!.end <= from) next++;
        for (let i = next; i < cuts.length; i++) {
            const cut = cuts[i]!;
            if (cut.start >= stretch.end) break;
            if (cut.start > from) out.push({ start: from, end: cut.start });
            from = Math.max(from, cut.end);
        }
        if (from < stretch.end) out.push({ start: from, end: stretch.end });
    }
    return out;
}

/** The stretch of `stretches` (ascending, merged) that covers `beat`, if any. */
function stretchOver(
    stretches: readonly StateStretch[],
    beat: number,
): StateStretch | undefined {
    // The first stretch that ends at or after the beat
    let low = 0;
    let high = stretches.length;
    while (low < high) {
        const mid = (low + high) >> 1;
        if (stretches[mid]!.end < beat) low = mid + 1;
        else high = mid;
    }
    const stretch = stretches[low];
    return stretch !== undefined && stretch.start < beat ? stretch : undefined;
}

/**
 * What one marcher's state is read from, worked out once.
 *
 * @param spans the marcher's resolver spans (`resolverSpans`)
 * @param marks the marcher's Held marks
 */
export function readMarcherState(
    spans: readonly StateSpan[],
    marks: readonly StateStretch[],
): MarcherStateRead {
    const moving = mergeStretches(
        spans.filter(
            (s) =>
                s.kind !== "hold" &&
                Number.isFinite(s.start) &&
                Number.isFinite(s.end),
        ),
    );
    return {
        keyframes: marcherKeyframes(spans),
        moving,
        // A move wins over a saved hold (see the module comment)
        held: withoutStretches(mergeStretches(marks), moving),
    };
}

/** The state at `beat` of a marcher with this read (`readMarcherState`). */
export function marcherStateAt(
    read: MarcherStateRead,
    beat: number,
): MarcherState {
    if (isKeyframeAt(read.keyframes, beat)) return "defined";
    if (stretchOver(read.moving, beat)) return "moving";
    if (stretchOver(read.held, beat)) return "held";
    return "notDefined";
}

/** Each marcher's Held marks, by id. */
export function marksByMarcher<M extends StateMark>(
    marks: readonly M[],
): Map<number, M[]> {
    const byMarcher = new Map<number, M[]>();
    for (const mark of marks) {
        const own = byMarcher.get(mark.marcherId);
        if (own) own.push(mark);
        else byMarcher.set(mark.marcherId, [mark]);
    }
    return byMarcher;
}

/**
 * Each of `marcherIds`' state read, by id.
 *
 * @param spansOf a marcher's resolver spans (`resolverSpans`)
 * @param marks every Held mark, or at least these marchers'
 */
export function readMarcherStates(
    marcherIds: Iterable<number>,
    spansOf: (marcherId: number) => readonly StateSpan[],
    marks: readonly StateMark[],
): Map<number, MarcherStateRead> {
    const held = marksByMarcher(marks);
    const reads = new Map<number, MarcherStateRead>();
    for (const id of marcherIds)
        reads.set(id, readMarcherState(spansOf(id), held.get(id) ?? []));
    return reads;
}

/** The marchers in one of `states` at `beat`, from each one's read by id. */
export function marchersInStateAt(
    reads: ReadonlyMap<number, MarcherStateRead>,
    beat: number,
    states: readonly MarcherState[],
): Set<number> {
    const out = new Set<number>();
    for (const [id, read] of reads)
        if (states.includes(marcherStateAt(read, beat))) out.add(id);
    return out;
}

/** The marchers Not defined at `beat` (the field draws them dashed). */
export const notDefinedAt = (
    reads: ReadonlyMap<number, MarcherStateRead>,
    beat: number,
): Set<number> => marchersInStateAt(reads, beat, ["notDefined"]);

/** The marchers Held at `beat` (the info panel counts them, and their holds take a style). */
export const heldAt = (
    reads: ReadonlyMap<number, MarcherStateRead>,
    beat: number,
): Set<number> => marchersInStateAt(reads, beat, ["held"]);

/** The marchers with no keyframe at `beat`: Moving, Held or Not defined there. */
export const offKeyframeAt = (
    reads: ReadonlyMap<number, MarcherStateRead>,
    beat: number,
): Set<number> =>
    marchersInStateAt(reads, beat, ["moving", "held", "notDefined"]);

/** A page flag a state can name and jump to. */
export interface NamedFlag {
    /** The page's flag: its end beat, or 0 for the first page */
    readonly beat: number;
    readonly name: string;
}

/** A page a state points back at; `fromStart` when it is the first page's (the starting spot). */
export interface SincePage {
    readonly page: NamedFlag;
    readonly fromStart: boolean;
}

/** One marcher's state on a page, with the page its line names and jumps to. */
export type PageState =
    /** It has a keyframe in the page's counts */
    | { readonly kind: "defined" }
    /** It walks through the page's flag; `landing` is the page its move lands on, where there is one */
    | { readonly kind: "moving"; readonly landing: NamedFlag | null }
    /** A saved hold covers the flag, since `page` (where the hold starts) */
    | ({ readonly kind: "held" } & SincePage)
    /** Nothing said; it shows where it landed on `page` */
    | ({ readonly kind: "notDefined" } & SincePage);

/** The page a stretch starting at `start` is since: the first flag at or after it. */
function sincePage(
    start: number,
    flags: readonly NamedFlag[],
): SincePage | null {
    const since = flags.findIndex((f) => f.beat >= start);
    return since < 0 ? null : { page: flags[since]!, fromStart: since === 0 };
}

/**
 * One marcher's state on the page whose flag is `current`: Defined when it has a keyframe in the
 * page's counts (after the previous flag, up to this one), otherwise its state at the flag. The
 * first page is Defined. `null` when `current` isn't a flag.
 *
 * @param flags every page flag, ascending, the first page's (beat 0) first
 */
export function marcherStateOnPage(
    read: MarcherStateRead,
    current: number,
    flags: readonly NamedFlag[],
): PageState | null {
    const index = flags.findIndex((f) => f.beat === current);
    if (index < 0) return null;
    if (index === 0) return { kind: "defined" };
    const previous = flags[index - 1]!.beat;
    const { keyframes } = read;
    const at = firstAtOrAfter(keyframes, current);
    const next = keyframes[at];
    // A keyframe in (previous, current]
    if (next === current || (at > 0 && keyframes[at - 1]! > previous))
        return { kind: "defined" };
    const state = marcherStateAt(read, current);
    if (state === "moving")
        return {
            kind: "moving",
            landing:
                next === undefined
                    ? null
                    : (flags.find((f) => f.beat >= next) ?? null),
        };
    if (state === "held") {
        const since = sincePage(stretchOver(read.held, current)!.start, flags);
        if (since) return { kind: "held", ...since };
    }
    // Where it last landed: its latest keyframe before the flag, or the starting spot
    const landed = keyframes[at - 1] ?? 0;
    const since = sincePage(landed, flags);
    return since ? { kind: "notDefined", ...since } : null;
}

/** What a selection's line shows (`sharedPageState`). */
export type SharedPageState =
    | PageState
    /** Held and Not defined marchers standing since the same page: the line names neither */
    | ({ readonly kind: "standing" } & SincePage);

/**
 * What the selection shows: the state every marcher shares, or `null` when they differ. Marchers
 * Moving to different pages differ. Held and Not defined marchers standing since the same page
 * share a line that names neither state.
 */
export function sharedPageState(
    states: readonly (PageState | null)[],
): SharedPageState | null {
    const [first] = states;
    if (!first || states.some((s) => s === null)) return null;
    const all = states as readonly PageState[];
    if (first.kind === "defined")
        return all.every((s) => s.kind === "defined") ? first : null;
    if (first.kind === "moving")
        return all.every(
            (s) =>
                s.kind === "moving" && s.landing?.beat === first.landing?.beat,
        )
            ? first
            : null;
    const standing = all.every(
        (s) =>
            (s.kind === "held" || s.kind === "notDefined") &&
            s.page.beat === first.page.beat,
    );
    if (!standing) return null;
    if (all.every((s) => s.kind === first.kind)) return first;
    return { kind: "standing", page: first.page, fromStart: first.fromStart };
}

/**
 * A count where a selected marcher is Defined: a keyframe on the timeline. Filled when all the
 * selected marchers have one there (`defined === total`), hollow when only some do.
 */
export interface SelectionKeyframe {
    readonly beat: number;
    /** How many selected marchers have a keyframe on the count */
    readonly defined: number;
    /** How many marchers are selected */
    readonly total: number;
    /** The selected marchers with a keyframe on the count, in selection order (the diamond names them) */
    readonly marcherIds: readonly number[];
}

/**
 * The selection's keyframes, ascending: every count after the first page where a selected marcher
 * is Defined. The first page has none: everyone is Defined there, always.
 *
 * @param keyframes each selected marcher's keyframes (`marcherKeyframes`)
 * @param marcherIds the selected marchers, in the same order as `keyframes`
 */
export function selectionKeyframes(
    keyframes: readonly (readonly number[])[],
    marcherIds: readonly number[],
): SelectionKeyframe[] {
    const definedOn = new Map<number, number[]>();
    keyframes.forEach((beats, index) => {
        for (const beat of beats) {
            if (beat === 0) continue;
            const ids = definedOn.get(beat);
            if (ids) ids.push(marcherIds[index]!);
            else definedOn.set(beat, [marcherIds[index]!]);
        }
    });
    const total = keyframes.length;
    return [...definedOn]
        .sort(([a], [b]) => a - b)
        .map(([beat, ids]) => ({
            beat,
            defined: ids.length,
            total,
            marcherIds: ids,
        }));
}
