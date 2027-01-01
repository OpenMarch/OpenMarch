/**
 * When a performer goes into and out of each posture (`postures.ts`): their
 * Lower body cues, fitted to where they stand still. A cue's change ends on
 * its count, as every change does. A performer who comes to rest under one
 * goes down once they have stopped, and everybody is standing again by the
 * count they step off.
 *
 * Counts are the show's. Pure: no three.js.
 */
import type { CueSegment } from "@openmarch/core";
import {
    postureOf,
    rondOf,
    STAND,
    upright,
    type Posture,
    type Rond,
} from "./postures";

/** One change of posture, over `[from, to]`; between two the performer holds the last one's `into`. */
export interface PostureMove {
    from: number;
    to: number;
    out: Posture;
    into: Posture;
    /** A rond de jambe instead, from standing to standing. */
    rond?: Rond;
}

/** The least of a rond de jambe there must be time for, as a share of its length: less is left out, never hurried. */
export const ROND_LEAST = 0.6;

/** A stretch in which a performer stands still: from coming to rest until stepping off. */
export type Rest = readonly [from: number, to: number];

/** A toss the performer throws: where its prep starts, its release and its catch. */
export interface Throw {
    prep: number;
    release: number;
    caught: number;
}

/** The counts a change takes where no cue says: into the posture, or up out of it. */
const countsOf = (p: Posture): number =>
    p.startsWith("kneel") || p.startsWith("grand")
        ? 2
        : p.startsWith("bar")
          ? 1.5
          : 1;
/** The fastest legs change, counts: what a snap gets. */
const LEAST = 0.5;

interface Arrival {
    from: number;
    to: number;
    into: Posture;
    rond?: Rond;
}

/** Each posture the cues bring in and when, whatever the feet do. */
function arrivalsOf(segments: readonly CueSegment[]): Arrival[] {
    const out: Arrival[] = [];
    let last: Posture = "stand";
    let took = countsOf(STAND);
    segments.forEach((seg, i) => {
        if (seg.kind === "transition") return;
        const rond = rondOf(seg.value, seg.settings);
        if (rond) {
            // a leg goes round once the performer is up on the other
            out.push({ from: seg.from, to: seg.to, into: STAND, rond });
            last = STAND;
            return;
        }
        const into = postureOf(seg.value, seg.settings);
        const before = segments[i - 1];
        const led = before?.kind === "transition" ? before : null;
        if (into === last) return;
        if (seg.from <= 0)
            // in it since before the show
            out.push({ from: -Infinity, to: 0, into });
        else if (led) {
            took = Math.max(led.to - led.from, LEAST);
            out.push({ from: led.to - took, to: led.to, into });
        } else {
            // a momentary one is over, or its hold starts: from the click on
            const over = into === STAND ? took : countsOf(into);
            out.push({ from: seg.from, to: seg.from + over, into });
        }
        last = into;
    });
    // one still on its way when the next starts gives way to it
    return out.filter((a, i) => {
        const next = out[i + 1];
        if (next && !a.rond && a.to > next.from && a.to > 0)
            a.to = Math.max(next.from, 0);
        return a.rond || a.to - a.from >= LEAST - 1e-9;
    });
}

/** The counts, `[from, to]`, a performer's feet stand still for their cues: from the start of the way into a posture or a rond de jambe until they are up again. */
export function postureSpans(
    segments: readonly CueSegment[],
): [from: number, to: number][] {
    const out: [number, number][] = [];
    let low: number | null = null;
    for (const a of arrivalsOf(segments)) {
        low ??= a.from;
        if (a.into !== STAND) continue;
        out.push([low, a.to]);
        low = null;
    }
    if (low !== null) out.push([low, Infinity]);
    return out;
}

/** `arrivals` with the back straight for each toss thrown in a bar lunge: nobody throws leaning over. */
function straightened(
    arrivals: Arrival[],
    throws: readonly Throw[],
): Arrival[] {
    if (!arrivals.some((a) => upright(a.into) !== a.into)) return arrivals;
    // tosses that follow on are one stretch with the back straight
    const stretches: Throw[] = [];
    for (const t of throws) {
        const before = stretches.at(-1);
        if (before && t.prep <= before.caught + 1) before.caught = t.caught;
        else stretches.push({ ...t });
    }
    const out = arrivals.map((a) => ({ ...a }));
    for (const { prep, release, caught } of stretches) {
        // up by the release, the change taking what the fastest legs do
        const by = release - LEAST;
        const before = arrivals.findLast((a) => a.to <= by);
        const moving = arrivals.some((a) => a.to > by && a.from < release);
        const held = before?.into ?? STAND;
        if (!moving && upright(held) !== held)
            out.push({
                from: Math.min(Math.max(prep, before!.to), by),
                to: release,
                into: upright(held),
            });
        // those that would lean over meanwhile stay up
        for (const a of out)
            if (a.to > by && a.from < caught) a.into = upright(a.into);
        const last = arrivals.findLast((a) => a.from < caught)?.into ?? STAND;
        const from = Math.max(
            caught,
            ...arrivals.filter((a) => a.from < caught).map((a) => a.to),
        );
        const soon = arrivals.some(
            (a) => a.from >= caught && a.from < from + 1,
        );
        if (upright(last) !== last && !soon)
            out.push({ from, to: from + 1, into: last });
    }
    return out.sort((a, b) => a.to - b.to);
}

/** A performer's changes of posture over the show, in order and none over another. */
export function planPostures(
    segments: readonly CueSegment[],
    rests: readonly Rest[],
    throws: readonly Throw[] = [],
): PostureMove[] {
    const arrivals = straightened(arrivalsOf(segments), throws);
    if (arrivals.every((a) => a.into === STAND && !a.rond)) return [];
    return rests.flatMap((rest) => movesIn(arrivals, rest));
}

/** The changes made while standing through one rest, from standing to standing. */
function movesIn(
    arrivals: readonly Arrival[],
    [start, end]: Rest,
): PostureMove[] {
    const out: PostureMove[] = [];
    let now: Posture = STAND;
    let free = start;
    const go = (into: Posture, from: number, to: number, rond?: Rond) => {
        if (rond) {
            // up out of what they are in first, and home before the feet go
            const start = Math.max(from, free);
            const rises = now === STAND ? 0 : Math.min(1, (to - start) / 3);
            const least = Math.max(1, ROND_LEAST * (to - from));
            if (to > end || to - start - rises < least) {
                go(STAND, start, start + 1);
                return;
            }
            go(STAND, start, start + rises);
            const at = Math.max(start, free);
            out.push({ from: at, to, out: STAND, into: STAND, rond });
            free = to;
            return;
        }
        if (into === now) return;
        // the feet go before a cue has them up: up by then instead
        if (into === STAND && to > end) {
            from = Math.min(from, end - countsOf(now));
            to = end;
        }
        const at = Math.max(from, free);
        const by = Math.max(to, at + LEAST);
        // no time to be in it before the feet go
        if (into !== STAND && by > end - Math.min(countsOf(into), end - start))
            return;
        out.push({ from: at, to: by, out: now, into });
        now = into;
        free = by;
    };
    // what they come to rest under
    const under = arrivals.findLast((a) => a.to <= start && a.to > -Infinity);
    const first = arrivals.filter((a) => a.from === -Infinity)[0];
    if (start === -Infinity && first)
        // in it from the start: no change to see
        out.push({ from: -1, to: 0, out: STAND, into: (now = first.into) });
    // (unless they are on their way to the next already)
    else if (under && !arrivals.some((a) => a.from <= start && a.to > start))
        go(under.into, start, start + countsOf(under.into));
    for (const a of arrivals)
        if (a.from !== -Infinity && a.to > start && a.from < end)
            go(a.into, a.from, a.to, a.rond);
    if (now === STAND || end === Infinity) return out;
    const up = Math.max(end - countsOf(now), free);
    out.push({ from: up, to: Math.max(end, up), out: now, into: STAND });
    return out;
}

/** The change under way at `count`, or the last before it (`into` is held since); -1 before the first. */
export function postureMoveAt(
    moves: readonly PostureMove[],
    count: number,
): number {
    let lo = 0;
    let hi = moves.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (moves[mid].from <= count) lo = mid + 1;
        else hi = mid;
    }
    return lo - 1;
}
