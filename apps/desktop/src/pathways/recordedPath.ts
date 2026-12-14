/**
 * Record path (2026-11-25): a take recorded by dragging marchers while a move plays,
 * stored as each marcher's exact path (ADR 0018). Pure: the samples in, the path out.
 *
 * Exact: the pointer's own motion, with no easing or smoothing: straight legs through the samples
 * kept, a timing key on each, so at every sample the marcher is within `tolerance` of where it was
 * dragged at that moment. A stretch held still is a hold (two keys at one place). Smooth
 * (`smoothPathFromSamples`) keeps only where the drag went, smoothed and walked evenly.
 */
import type { ExactKey, ExactPath, XY } from "@openmarch/core";

/** Where a marcher was dragged at one moment: `tick` counts from the move's start, 480 a beat */
export interface RecordedSample {
    tick: number;
    x: number;
    y: number;
}

/** Below this two kept samples are the same place (field units): a hold, not a leg */
const SAME_PLACE = 1e-6;

/**
 * The samples as one marcher's exact path over a move `ticks` long, or null when it goes nowhere
 * (EP-6). Samples are put in order, on whole ticks inside the move, one per tick; the first is
 * stretched back to tick 0 and the last on to `ticks`. `tolerance` (field units) is how far the
 * path may stray from a sample at that sample's moment: 1/100 of a step keeps the drag as drawn.
 */
export function exactPathFromSamples(
    samples: readonly RecordedSample[],
    ticks: number,
    tolerance: number,
): ExactPath | null {
    const take = cleanSamples(samples, ticks);
    if (take.length < 2) return null;
    const kept = keptSamples(take, tolerance);
    const first = take[kept[0]!]!;
    const from: XY = [first.x, first.y];
    const points: XY[] = [];
    const keys: ExactKey[] = [{ tick: 0, u: 0 }];
    let at = from;
    for (const i of kept.slice(1)) {
        const s = take[i]!;
        if (Math.hypot(s.x - at[0], s.y - at[1]) > SAME_PLACE) {
            at = [s.x, s.y];
            points.push(at);
        }
        keys.push({ tick: s.tick, u: points.length });
    }
    if (points.length === 0) return null;
    return { v: 1, from, shapes: [{ kind: "points", points }], keys };
}

/**
 * Smooth (owner, 2026-12-03; Record mode's default): the take's line with the hand's wobble taken
 * out, walked at one steady speed from its start to its end, as a curve drawn with the Path pen
 * would be. The timing of the drag is dropped; only where it went is kept. The ends stay exactly
 * where the take started and ended. `step` is a step in field units: the wobble smoothed away is
 * about `SMOOTH_STEPS` steps across. Null when the take goes nowhere.
 */
export function smoothPathFromSamples(
    samples: readonly RecordedSample[],
    ticks: number,
    step: number,
): ExactPath | null {
    const take = cleanSamples(samples, ticks);
    if (take.length < 2) return null;
    const line = resampled(
        take.map((s) => [s.x, s.y] as XY),
        step * RESAMPLE_STEPS,
    );
    if (line.length < 2) return null;
    const smooth = smoothed(line, SMOOTH_STEPS / RESAMPLE_STEPS);
    const kept = simplified(smooth, step * SIMPLIFY_STEPS);
    const from = kept[0]!;
    const points = kept.slice(1);
    if (points.length === 0) return null;
    return {
        v: 1,
        from,
        shapes: [{ kind: "points", points }],
        keys: [
            { tick: 0, u: 0 },
            { tick: ticks, u: points.length },
        ],
    };
}

/** Points along a smoothed take, this many steps apart */
const RESAMPLE_STEPS = 0.25;
/** The smoothing's reach (a Gaussian's sigma), in steps */
const SMOOTH_STEPS = 3;
/** How far a smoothed take's line may stray from the curve to save points, in steps */
const SIMPLIFY_STEPS = 0.02;

/** The line through `points`, as points `spacing` apart along it (its ends kept) */
function resampled(points: readonly XY[], spacing: number): XY[] {
    const out: XY[] = [points[0]!];
    let carry = 0;
    for (let i = 1; i < points.length; i++) {
        const [ax, ay] = points[i - 1]!;
        const [bx, by] = points[i]!;
        const len = Math.hypot(bx - ax, by - ay);
        if (len <= SAME_PLACE) continue;
        let d = spacing - carry;
        while (d <= len) {
            out.push([ax + ((bx - ax) * d) / len, ay + ((by - ay) * d) / len]);
            d += spacing;
        }
        carry = len - (d - spacing);
    }
    const last = points[points.length - 1]!;
    const tail = out[out.length - 1]!;
    if (Math.hypot(last[0] - tail[0], last[1] - tail[1]) > SAME_PLACE)
        out.push(last);
    return out;
}

/**
 * Evenly spaced points blurred along the line (a Gaussian `sigma` points wide), the ends held:
 * past an end the line is mirrored through it, so it still heads the way the take did
 */
function smoothed(line: readonly XY[], sigma: number): XY[] {
    const n = line.length;
    const reach = Math.ceil(sigma * 3);
    const weights = Array.from({ length: reach * 2 + 1 }, (_, k) =>
        Math.exp(-((k - reach) ** 2) / (2 * sigma * sigma)),
    );
    const first = line[0]!;
    const last = line[n - 1]!;
    const at = (i: number): XY => {
        if (i < 0) {
            const p = line[Math.min(n - 1, -i)]!;
            return [2 * first[0] - p[0], 2 * first[1] - p[1]];
        }
        if (i >= n) {
            const p = line[Math.max(0, 2 * (n - 1) - i)]!;
            return [2 * last[0] - p[0], 2 * last[1] - p[1]];
        }
        return line[i]!;
    };
    const out: XY[] = [first];
    for (let i = 1; i < n - 1; i++) {
        let x = 0;
        let y = 0;
        let w = 0;
        for (let k = -reach; k <= reach; k++) {
            const p = at(i + k);
            const wk = weights[k + reach]!;
            x += p[0] * wk;
            y += p[1] * wk;
            w += wk;
        }
        out.push([x / w, y / w]);
    }
    out.push(last);
    return out;
}

/** Line simplification: the points to keep so the line stays within `tolerance` of `line` */
function simplified(line: readonly XY[], tolerance: number): XY[] {
    const keep = new Uint8Array(line.length);
    keep[0] = 1;
    keep[line.length - 1] = 1;
    const stack: [number, number][] = [[0, line.length - 1]];
    while (stack.length > 0) {
        const [a, b] = stack.pop()!;
        const [ax, ay] = line[a]!;
        const [bx, by] = line[b]!;
        const len = Math.hypot(bx - ax, by - ay);
        let worst = -1;
        let at = -1;
        for (let k = a + 1; k < b; k++) {
            const [px, py] = line[k]!;
            const d =
                len <= SAME_PLACE
                    ? Math.hypot(px - ax, py - ay)
                    : Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) /
                      len;
            if (d > worst) {
                worst = d;
                at = k;
            }
        }
        if (worst > tolerance) {
            keep[at] = 1;
            stack.push([a, at], [at, b]);
        }
    }
    return line.filter((_, i) => keep[i]);
}

/** In order, whole ticks from 0 to `ticks`, one sample per tick (the last one there wins). */
function cleanSamples(
    samples: readonly RecordedSample[],
    ticks: number,
): RecordedSample[] {
    const byTick = new Map<number, RecordedSample>();
    for (const s of samples) {
        if (!Number.isFinite(s.x) || !Number.isFinite(s.y)) continue;
        const tick = Math.min(ticks, Math.max(0, Math.round(s.tick)));
        byTick.set(tick, { tick, x: s.x, y: s.y });
    }
    const out = [...byTick.values()].sort((a, b) => a.tick - b.tick);
    if (out.length === 0) return out;
    if (out[0]!.tick > 0) out.unshift({ ...out[0]!, tick: 0 });
    const last = out[out.length - 1]!;
    if (last.tick < ticks) out.push({ ...last, tick: ticks });
    return out;
}

/**
 * The samples to keep (indexes, first and last always): line simplification in time, measuring each
 * dropped sample against where steady speed between the kept ones would put it at its own tick,
 * so both the shape and the timing stay within `tolerance`.
 */
function keptSamples(
    take: readonly RecordedSample[],
    tolerance: number,
): number[] {
    const keep = new Uint8Array(take.length);
    keep[0] = 1;
    keep[take.length - 1] = 1;
    const stack: [number, number][] = [[0, take.length - 1]];
    while (stack.length > 0) {
        const [a, b] = stack.pop()!;
        const A = take[a]!;
        const B = take[b]!;
        let worst = -1;
        let at = -1;
        for (let k = a + 1; k < b; k++) {
            const S = take[k]!;
            const f = (S.tick - A.tick) / (B.tick - A.tick);
            const d = Math.hypot(
                S.x - (A.x + (B.x - A.x) * f),
                S.y - (A.y + (B.y - A.y) * f),
            );
            if (d > worst) {
                worst = d;
                at = k;
            }
        }
        if (worst > tolerance) {
            keep[at] = 1;
            stack.push([a, at], [at, b]);
        }
    }
    const kept: number[] = [];
    keep.forEach((v, i) => v && kept.push(i));
    return kept;
}
