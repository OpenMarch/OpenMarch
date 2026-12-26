/**
 * Direction of travel (Facing): which way a performer's path points at any instant of the show.
 *
 * The path itself says whether they turn smoothly or at once. Along a curve its direction changes
 * a little at a time, and so do they; at a corner it changes at one point, and they snap there.
 * Each count is sampled at `SAMPLES` places, only when it is read, so a long show costs nothing
 * extra until it plays. Between two samples the direction goes evenly, except across a corner:
 * a change that stands out from the changes on either side of it, however small it is.
 *
 * A path dragged by hand and kept exactly also turns back and forth with the hand. On a count that
 * does, performers follow the counts' own directions, evenly from one to the next.
 */

/** Samples per count. An arc is exact at any number; more only places a mid-count corner closer. */
const SAMPLES = 8;
/** A change over this many times its neighbors' is a corner. */
const CORNER_RATIO = 2;
/** Changes up to this (degrees) are the path's own rounding, never a corner. */
const CORNER_MIN = 0.5;
/** How many changes on either side of one say how fast the path bends there. */
const CORNER_REACH = 2;
/** Turning back this much within a count (degrees) is a hand's wobble, not a curve. */
const WOBBLE = 15;

export interface TravelPath {
    /** Each count's direction from its start to its end, in degrees, or null for a hold. */
    readonly steps: readonly (number | null)[];
    /**
     * The path's direction at count clock `count`, in degrees (wrapped); on a corner, the way it
     * leaves. Null on a hold.
     */
    headingAt(count: number): number | null;
    /** The path's direction as count `count` ends: on a corner there, the way it arrives. */
    headingAtEnd(count: number): number | null;
}

const wrap = (degrees: number) => ((((degrees + 180) % 360) + 360) % 360) - 180;

function direction(
    from: readonly [number, number],
    to: readonly [number, number],
    epsilon: number,
): number | null {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    return Math.hypot(dx, dy) > epsilon
        ? (Math.atan2(dx, dy) * 180) / Math.PI
        : null;
}

/** One stretch of the path: the direction it starts in, and how much it turns by its end. */
type Stretch = readonly [from: number, turn: number];

/**
 * Goes evenly between directions measured one after another (`sample`; null while still), each
 * the path's direction halfway through its stretch, without crossing a corner.
 */
function evenly(sample: (i: number) => number | null) {
    /** How much the direction changes going into stretch `i`; 0 beside a stop */
    const change = (i: number): number => {
        const a = sample(i - 1);
        const b = sample(i);
        return a === null || b === null ? 0 : wrap(b - a);
    };
    const isCorner = (i: number): boolean => {
        let bend = 0;
        for (let k = 1; k <= CORNER_REACH; k++)
            bend = Math.max(
                bend,
                Math.abs(change(i - k)),
                Math.abs(change(i + k)),
            );
        return Math.abs(change(i)) > bend * CORNER_RATIO + CORNER_MIN;
    };
    /** Half the change into stretch `i`, which each side of it takes; 0 at a corner */
    const share = (i: number): number => (isCorner(i) ? 0 : change(i) / 2);
    return {
        change,
        /** Stretch `i`, or null while still */
        stretch(i: number): Stretch | null {
            const heading = sample(i);
            if (heading === null) return null;
            // beside a stop, the path bends as it does on the stretch's other side
            const into = share(sample(i - 1) === null ? i + 1 : i);
            const out = share(sample(i + 1) === null ? i : i + 1);
            return [heading - into, out + into];
        },
    };
}

/** The direction as `count` ends, or its whole step's where the path doesn't say. */
export const travelEnd = (travel: TravelPath, count: number): number | null =>
    travel.headingAtEnd(count) ?? travel.steps[count] ?? null;

/**
 * The directions of a path over `counts` counts. `point` is where it is at a count clock,
 * fractions included; moving less than `epsilon` in a count is a hold.
 */
export function travelHeadings(
    counts: number,
    point: (count: number) => readonly [number, number],
    epsilon: number,
): TravelPath {
    const steps: (number | null)[] = [];
    let previous = point(0);
    for (let c = 0; c < counts; c++) {
        const next = point(c + 1);
        steps.push(direction(previous, next, epsilon));
        previous = next;
    }

    const sampled = new Map<number, readonly (number | null)[]>();
    /** The direction between sample `i` and the next; null while still, or off the show */
    const sample = (i: number): number | null => {
        const c = Math.floor(i / SAMPLES);
        if (i < 0 || c >= counts || steps[c] === null) return null;
        let count = sampled.get(c);
        if (!count) {
            const at = Array.from({ length: SAMPLES + 1 }, (_, k) =>
                point(c + k / SAMPLES),
            );
            count = at
                .slice(1)
                .map((p, k) => direction(at[k]!, p, epsilon / SAMPLES));
            sampled.set(c, count);
        }
        return count[i - c * SAMPLES]!;
    };
    const fine = evenly(sample);
    const coarse = evenly((c) => steps[c] ?? null);
    const wobbles = new Map<number, boolean>();
    const isWobbly = (c: number): boolean => {
        let wobbly = wobbles.get(c);
        if (wobbly === undefined) {
            let turned = 0;
            let net = 0;
            for (let k = 1; k < SAMPLES; k++) {
                const change = fine.change(c * SAMPLES + k);
                turned += Math.abs(change);
                net += change;
            }
            wobbly = turned - Math.abs(net) > WOBBLE;
            wobbles.set(c, wobbly);
        }
        return wobbly;
    };
    const byCount = new Map<number, readonly (Stretch | null)[]>();
    /** Count `c` in `SAMPLES` stretches, worked out once: playback reads it every frame */
    const stretchesOf = (c: number): readonly (Stretch | null)[] => {
        let stretches = byCount.get(c);
        if (!stretches) {
            // the counts beside it too, so the hand's last twitch doesn't show
            const whole =
                isWobbly(c) || isWobbly(c - 1) || isWobbly(c + 1)
                    ? coarse.stretch(c)
                    : undefined;
            stretches = Array.from({ length: SAMPLES }, (_, k) => {
                if (whole === undefined) return fine.stretch(c * SAMPLES + k);
                if (whole === null) return null;
                const turn = whole[1] / SAMPLES;
                return [whole[0] + turn * k, turn] as const;
            });
            byCount.set(c, stretches);
        }
        return stretches;
    };
    /** The direction `u` (0 to 1) of the way through sample `i` */
    const within = (i: number, u: number): number | null => {
        const c = Math.floor(i / SAMPLES);
        const stretch = stretchesOf(c)[i - c * SAMPLES];
        return stretch ? wrap(stretch[0] + stretch[1] * u) : null;
    };
    return {
        steps,
        headingAt(count) {
            // a hair of slack, so a clock a rounding short of a corner has reached it
            const s = Math.min(
                Math.max(count, 0) * SAMPLES + 1e-6,
                counts * SAMPLES - 1e-6,
            );
            const i = Math.floor(s);
            const now = within(i, s - i);
            if (now !== null) return now;
            // standing for part of a step: as they stopped, or as they will step off
            const first = Math.floor(i / SAMPLES) * SAMPLES;
            for (let k = i - 1; k >= first; k--) {
                const stopped = within(k, 1);
                if (stopped !== null) return stopped;
            }
            for (let k = i + 1; k < first + SAMPLES; k++) {
                const next = within(k, 0);
                if (next !== null) return next;
            }
            return null;
        },
        headingAtEnd(count) {
            for (let k = SAMPLES - 1; k >= 0; k--) {
                const end = within(count * SAMPLES + k, 1);
                if (end !== null) return end;
            }
            return null;
        },
    };
}
