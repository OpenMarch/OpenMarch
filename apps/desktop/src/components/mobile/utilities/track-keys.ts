/**
 * Tracks in the `.om` export (schema 0.4.0, README "Tracks"): turns a value the app works out
 * at any beat (a Facing angle, a prop's size, whether someone is on the field) into a track's
 * keys, so a reader that plays the keys gets the value the app shows at every tick.
 *
 * Every value the app draws from cues and Outline changes is piecewise linear in beat position,
 * with its corners on whole beats: a cue lands on a count's click and turns over whole counts,
 * an Outline change eases from the click of `beat - L + 1`. So the value is read on every whole
 * beat and between them, and each run at an even speed becomes one key whose `easeTicks` is the
 * run (a key is its result, and its ease ends on its tick). A beat whose middle doesn't sit on
 * the line between its ends (a model's scale, which isn't linear in its size) is read in
 * straight pieces with their ends on the value, as short as it takes to stay within
 * `BENT_TOLERANCE` of it.
 *
 * Pure: no React or database.
 */
import { TICKS_PER_BEAT } from "@openmarch/core";

/**
 * `at` held from `showEndBeat` on: exports end at the show's end (docs/timeline/endless-counts.md
 * rules 4 and 9), so a cue past it changes nothing, and one that runs across it stops where it is
 * there, as the last frame of a video export shows it. `at` itself when the end isn't given.
 */
export function heldFromShowEnd<T>(
    at: (beat: number) => T,
    showEndBeat: number | undefined,
): (beat: number) => T {
    if (showEndBeat === undefined) return at;
    return (beat) => at(Math.min(beat, showEndBeat));
}

/** A track key before its value fields are named: its value as numbers. */
export interface NumericKey {
    tick: number;
    easeTicks: number;
    value: readonly number[];
}

/**
 * How close the straight pieces a beat that isn't straight is read in keep to the value: this
 * share of the value (sizes in steps). Pieces are halved until their quarter points are this
 * close to the line between their ends, down to one tick.
 */
export const BENT_TOLERANCE = 1e-4;

/** Below this, a value is close enough to 0 that its tolerance stops shrinking with it */
const BENT_FLOOR = 1e-3;

/** Values this close are the same (degrees, steps): far below anything drawn */
const SAME = 1e-9;

const same = (a: readonly number[], b: readonly number[]) =>
    a.every((v, i) => Math.abs(v - b[i]!) <= SAME * Math.max(1, Math.abs(v)));

/** One stretch of the value at an even speed, from `from` (just after `t0`) to `to` (just before `t1`) */
interface Piece {
    t0: number;
    t1: number;
    from: readonly number[];
    to: readonly number[];
}

const lerp = (a: readonly number[], b: readonly number[], s: number) =>
    a.map((v, i) => v + (b[i]! - v) * s);

/**
 * The value just before whole beat `b`: a value can change at once on a whole beat, so `at(b)`
 * may already be the new one. Read just before and carried on to `b`; when that is `at(b)`
 * within `close`, the value doesn't jump there and `at(b)` is exact.
 */
function leftOf(
    at: (beat: number) => readonly number[],
    b: number,
    close: (v: readonly number[], w: readonly number[]) => boolean,
): readonly number[] {
    const d = 1e-4;
    const near = at(b - d);
    const nearer = at(b - 2 * d);
    const left = near.map((v, i) => 2 * v - nearer[i]!);
    const onBeat = at(b);
    return close(onBeat, left) ? onBeat : left;
}

/**
 * A beat that isn't straight (`a` to `a + 1`) as straight pieces whose ends are on the value
 * (chords): halved at whole ticks until each piece's quarter points are within
 * `BENT_TOLERANCE` of its line, or the piece is one tick long. Pieces next to each other meet, so the
 * value has no jumps inside the beat.
 */
function bentPieces(
    at: (beat: number) => readonly number[],
    a: number,
    from: readonly number[],
): Piece[] {
    const valueAt = (tick: number) => at(tick / TICKS_PER_BEAT);
    const close = (v: readonly number[], line: readonly number[]) =>
        v.every(
            (x, i) =>
                Math.abs(x - line[i]!) <=
                BENT_TOLERANCE * Math.max(Math.abs(x), BENT_FLOOR),
        );
    const pieces: Piece[] = [];
    const split = (
        t0: number,
        v0: readonly number[],
        t1: number,
        v1: readonly number[],
    ) => {
        const straight =
            t1 - t0 <= 1 ||
            [0.25, 0.5, 0.75].every((s) =>
                close(valueAt(t0 + s * (t1 - t0)), lerp(v0, v1, s)),
            );
        if (straight) {
            pieces.push({ t0, t1, from: v0, to: v1 });
            return;
        }
        const m = Math.round((t0 + t1) / 2);
        const vm = valueAt(m);
        split(t0, v0, m, vm);
        split(m, vm, t1, v1);
    };
    split(
        a * TICKS_PER_BEAT,
        from,
        (a + 1) * TICKS_PER_BEAT,
        leftOf(at, a + 1, close),
    );
    return pieces;
}

/**
 * The value as straight pieces between ticks, read from `at` (by beat position) on whole beats
 * 0 to `lastBeat`. Within a beat the value is taken to change at an even speed when its quarter
 * points and its end sit on the line through its start and middle; otherwise the beat is read in as many pieces as keep
 * it within `BENT_TOLERANCE` (`bentPieces`).
 */
function piecesOf(
    at: (beat: number) => readonly number[],
    lastBeat: number,
): { start: readonly number[]; pieces: Piece[] } {
    const pieces: Piece[] = [];
    const start = at(0);
    for (let b = 1; b <= lastBeat; b++) {
        const a = b - 1;
        const from = at(a);
        const q1 = at(a + 0.25);
        const mid = at(a + 0.5);
        const q3 = at(a + 0.75);
        // The value just before b, on the line through the beat's start and middle
        const to = from.map((v, i) => 2 * mid[i]! - v);
        const straight =
            same(q1, lerp(from, to, 0.25)) &&
            same(q3, lerp(from, to, 0.75)) &&
            // a path can turn a corner in the beat's last quarter
            same(at(b - 1e-4), lerp(from, to, 1 - 1e-4));
        if (straight)
            pieces.push({
                t0: a * TICKS_PER_BEAT,
                t1: b * TICKS_PER_BEAT,
                from,
                to,
            });
        else pieces.push(...bentPieces(at, a, from));
    }
    return { start, pieces };
}

/**
 * A linear track's keys (README "Tracks") for a value the app works out at any beat position.
 * `fallback` is the track type's default before its first key (facing: 0), or undefined for a
 * type with none (a prop's size), which always gets a key on tick 0. Returns no keys when the
 * value is the default the whole show, so the track can be left out.
 *
 * The app's value at a whole beat is the value from that beat on; a change at once (an instant
 * turn) is a key with no ease. Where a turn lands on the very beat another snaps, the landing
 * key goes a tick early, since two keys can't share a tick; a run only one tick long (the steep
 * end of a beat read in chords) eases over that tick into the new value instead. Key ticks are
 * strictly increasing.
 */
export function linearKeys(
    at: (beat: number) => readonly number[],
    lastBeat: number,
    fallback: readonly number[] | undefined,
): NumericKey[] {
    const { start, pieces } = piecesOf(at, lastBeat);
    const keys: NumericKey[] = [];
    let current = fallback ?? start;
    if (!fallback || !same(start, fallback)) {
        keys.push({ tick: 0, easeTicks: 0, value: start });
        current = start;
    }
    /** A run at an even speed not written yet */
    let run: Piece | null = null as Piece | null;
    const lastTick = () => keys[keys.length - 1]?.tick ?? -1;
    const flush = () => {
        if (!run) return;
        keys.push({
            tick: run.t1,
            easeTicks: run.t1 - run.t0,
            value: run.to,
        });
        current = run.to;
        run = null;
    };
    /** A change at once to `value` on tick `t`. */
    const jump = (t: number, value: readonly number[]) => {
        if (run && run.t1 === t && run.t1 - run.t0 <= 1) {
            // A one-tick run (the steep end of a beat read in chords) can't land a tick early
            // without sharing the tick of the key before it: ease that tick into the new value
            run = { ...run, to: value };
            flush();
            return;
        }
        if (run && run.t1 === t) {
            // The run lands where the jump is: land it a tick early
            const early = t - 1;
            const share = (early - run.t0) / (run.t1 - run.t0);
            run = { ...run, t1: early, to: lerp(run.from, run.to, share) };
        }
        flush();
        if (t <= lastTick()) return;
        keys.push({ tick: t, easeTicks: 0, value });
        current = value;
    };
    for (const piece of pieces) {
        if (!same(piece.from, run ? run.to : current))
            jump(piece.t0, piece.from);
        if (same(piece.from, piece.to)) {
            flush();
            continue;
        }
        const open = run;
        if (open) {
            const runSlope = open.to.map(
                (v, i) => (v - open.from[i]!) / (open.t1 - open.t0),
            );
            const slope = piece.to.map(
                (v, i) => (v - piece.from[i]!) / (piece.t1 - piece.t0),
            );
            if (same(runSlope, slope) && open.t1 === piece.t0) {
                run = { ...open, t1: piece.t1, to: piece.to };
                continue;
            }
            flush();
        }
        run = { ...piece };
    }
    flush();
    // A value back where it started with nothing left to say: none at all
    if (
        fallback &&
        keys.length > 0 &&
        keys.every((k) => same(k.value, fallback))
    )
        return [];
    return keys;
}

/**
 * How far the written facing of a performer who follows their path may be from the app's, in
 * degrees. A path that isn't a line or an arc bends a little at every sample, and a key for each
 * would make the file many times larger for turns nobody can see.
 */
export const TRAVEL_TOLERANCE = 0.5;

/**
 * Whether `snap`, a key with no ease, is where the turn from `before` to `landed` was going
 * anyway: on its tick or the next (`linearKeys` lands a turn a tick before a snap), and within a
 * thousandth of a degree, which is rounding.
 */
const goesOn = (
    before: NumericKey,
    landed: NumericKey,
    snap: NumericKey,
): boolean => {
    const ticks = snap.tick - landed.tick;
    return (
        landed.easeTicks > 0 &&
        ticks <= 1 &&
        snap.value.every((v, k) => {
            const at = landed.value[k]!;
            const slope = (at - before.value[k]!) / landed.easeTicks;
            return Math.abs(v - (at + slope * ticks)) < 0.001;
        })
    );
};

/**
 * `keys` with each run of turns joined end to end written in as few as stay within `tolerance` of
 * it. Holds, instant changes and where each run starts and ends are kept exactly.
 */
export function joinedKeys(
    keys: readonly NumericKey[],
    tolerance: number,
): NumericKey[] {
    const out: NumericKey[] = [];
    let i = 0;
    while (i < keys.length) {
        const first = keys[i]!;
        const before = keys[i - 1];
        const t0 = first.tick - first.easeTicks;
        // It eases from the key before it, or from the default, which isn't given here
        if (first.easeTicks === 0 || !before) {
            out.push(first);
            i++;
            continue;
        }
        let last = i;
        // The slopes from the start that pass within `tolerance` of every key so far
        const low = before.value.map(() => -Infinity);
        const high = before.value.map(() => Infinity);
        for (let j = i; j < keys.length; j++) {
            const key = keys[j]!;
            if (
                j > i &&
                (key.easeTicks === 0
                    ? !goesOn(keys[j - 2]!, keys[j - 1]!, key)
                    : key.tick - key.easeTicks !== keys[j - 1]!.tick)
            )
                break;
            // A rounding's worth of a snap isn't one: the run goes on through it
            if (key.easeTicks === 0) continue;
            const ticks = key.tick - t0;
            const slopes = key.value.map(
                (v, k) => (v - before.value[k]!) / ticks,
            );
            if (slopes.every((s, k) => s >= low[k]! && s <= high[k]!)) last = j;
            key.value.forEach((_, k) => {
                low[k] = Math.max(low[k]!, slopes[k]! - tolerance / ticks);
                high[k] = Math.min(high[k]!, slopes[k]! + tolerance / ticks);
            });
            if (low.some((l, k) => l > high[k]!)) break;
        }
        const end = keys[last]!;
        out.push({ ...end, easeTicks: end.tick - t0 });
        i = last + 1;
    }
    return out;
}

/**
 * A step track's keys (README "Tracks") for a value that changes only on whole beats, such as
 * whether someone is on the field: one key, with no ease, on each beat where it changes.
 * `fallback` is the type's default before the first key. No keys when it never leaves it.
 */
export function stepKeys<T>(
    at: (beat: number) => T,
    lastBeat: number,
    fallback: T,
): { tick: number; easeTicks: number; value: T }[] {
    const keys: { tick: number; easeTicks: number; value: T }[] = [];
    let current = fallback;
    for (let b = 0; b <= lastBeat; b++) {
        const value = at(b);
        if (value === current) continue;
        keys.push({ tick: b * TICKS_PER_BEAT, easeTicks: 0, value });
        current = value;
    }
    return keys;
}
