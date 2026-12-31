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
        if (led) {
            took = Math.max(led.to - led.from, LEAST);
            out.push({ from: led.to - took, to: led.to, into });
        } else if (seg.from <= 0)
            // in it since before the show
            out.push({ from: -Infinity, to: 0, into });
        else {
            // a momentary one is over, or its hold starts: from the click on
            const over = into === "stand" ? took : countsOf(into);
            out.push({ from: seg.from, to: seg.from + over, into });
        }
        last = into;
    });
    return out;
}

/** `arrivals` with the back straight for each toss thrown in a bar lunge: nobody throws leaning over. */
function straightened(
    arrivals: Arrival[],
    throws: readonly Throw[],
): Arrival[] {
    const at = (count: number) =>
        arrivals.findLast((a) => a.to <= count)?.into ?? "stand";
    const out = [...arrivals];
    throws.forEach((t, i) => {
        const held = at(t.release);
        const tall = upright(held);
        if (tall === held) return;
        const [before, next] = [throws[i - 1], throws[i + 1]];
        // still up from the toss before
        if (
            !before ||
            at(before.release) !== held ||
            t.prep > before.caught + 1
        )
            out.push({
                from: Math.min(t.prep, t.release - LEAST),
                to: t.release,
                into: tall,
            });
        const again = next && at(next.release) === held;
        if (again && next.prep <= t.caught + 1) return;
        const later = arrivals.some(
            (a) => a.to > t.release && a.from < t.caught + 1,
        );
        if (!later) out.push({ from: t.caught, to: t.caught + 1, into: held });
    });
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
    let now: Posture = "stand";
    let free = start;
    const go = (into: Posture, from: number, to: number, rond?: Rond) => {
        if (rond) {
            // up out of what they are in first, and home before the feet go
            const start = Math.max(from, free);
            const rises = now === STAND ? 0 : Math.min(1, (to - start) / 3);
            if (to > end || to - start - rises < 1) return;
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
        if (
            into !== "stand" &&
            by > end - Math.min(countsOf(into), end - start)
        )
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
        out.push({ from: -1, to: 0, out: "stand", into: (now = first.into) });
    else if (under) go(under.into, start, start + countsOf(under.into));
    for (const a of arrivals)
        if (a.from !== -Infinity && a.to > start && a.from < end)
            go(a.into, a.from, a.to, a.rond);
    if (now === "stand" || end === Infinity) return out;
    const up = Math.max(end - countsOf(now), free);
    out.push({ from: up, to: Math.max(end, up), out: now, into: "stand" });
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
