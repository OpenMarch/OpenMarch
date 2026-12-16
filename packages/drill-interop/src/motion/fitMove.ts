// cspell:ignore Peucker (Douglas–Peucker line simplification)
/**
 * Turns one marker's position at every count of a move into the simplest drawn path that plays
 * back within {@link FIT_TOLERANCE_STEPS} of every count: no path for a still or straight, even
 * walk; otherwise straight legs with holds, circular arcs, a few corners, or one leg per pace run.
 *
 * Every rule is accepted only when the path, played by the exact-path player of
 * `@openmarch/schema`, lands within tolerance of each count's position.
 */
import { exactPlayer, TICKS_PER_BEAT } from "@openmarch/schema";
import type { DrillPath, DrillPathSegment, DrillPoint } from "../types";
import { drillPathToExactPath } from "./exactPath";

/** How far, in steps, a fitted path may play from any count's position: 1/100 of a step. */
export const FIT_TOLERANCE_STEPS = 0.01;

/** Most legs a move may have to count as corners rather than points. */
const MAX_CORNER_LEGS = 8;

export type FitRule =
    | "still"
    | "straight"
    | "paced"
    | "arc"
    | "corners"
    | "points"
    | "absent";

export interface MoveFit {
    rule: FitRule;
    /** Set for paced, arc, corners and points. */
    path?: DrillPath;
    /** The worst distance, in steps, between the fit's playback and a count's position. */
    worstGapSteps: number;
}

/** A position in steps (source units times steps per unit, per axis). */
type V = { x: number; y: number };

/** A circle in steps is one in source units only when both axes share a step ratio. */
const sameRatio = (spu: { x: number; y: number }) =>
    Math.abs(spu.x - spu.y) <= 1e-9 * Math.max(spu.x, spu.y);

const dist = (a: V, b: V) => Math.hypot(a.x - b.x, a.y - b.y);
const lerp = (a: V, b: V, t: number): V => ({
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
});

/**
 * The marker's walk over one move. `samples` holds its position at each count, first to last
 * inclusive (length = counts + 1); `stepsPerUnit` converts source units to steps on each axis.
 * The rules are tried in order (absent, still, straight, paced, arc, corners, points) and the
 * first that plays back within tolerance at every count wins. `path` is set for paced, arc,
 * corners and points, in source units like the samples. The samples are never changed.
 */
export function fitMove(
    samples: readonly (DrillPoint | null)[],
    stepsPerUnit: { x: number; y: number },
): MoveFit {
    if (samples.some((p) => p === null)) {
        return { rule: "absent", worstGapSteps: 0 };
    }
    const src = samples as readonly DrillPoint[];
    const n = src.length - 1;
    if (n < 1) return { rule: "still", worstGapSteps: 0 };
    const pts: V[] = src.map((p) => ({
        x: p.x * stepsPerUnit.x,
        y: p.y * stepsPerUnit.y,
    }));
    const first = pts[0]!;
    const last = pts[n]!;

    const stillGap = Math.max(...pts.map((p) => dist(p, first)));
    if (stillGap <= FIT_TOLERANCE_STEPS) {
        return { rule: "still", worstGapSteps: stillGap };
    }

    const straightGap = Math.max(
        ...pts.map((p, k) => dist(p, lerp(first, last, k / n))),
    );
    if (straightGap <= FIT_TOLERANCE_STEPS) {
        return { rule: "straight", worstGapSteps: straightGap };
    }

    const fit = new Fitter(src, pts, stepsPerUnit);
    const attempts: [FitRule, () => DrillPath | null][] = [
        ["paced", () => fit.paced()],
        ["arc", () => fit.arc()],
        ["corners", () => fit.corners()],
        ["points", () => fit.points()],
    ];
    for (const [rule, make] of attempts) {
        const path = make();
        if (!path) continue;
        const gap = fit.replay(path);
        if (gap <= FIT_TOLERANCE_STEPS) {
            return { rule, path, worstGapSteps: gap };
        }
    }
    // Points always replays exactly at each run end and within tolerance between; reaching here
    // means the player disagreed, so fall back to one leg per count
    const path = fit.perCount();
    return { rule: "points", path, worstGapSteps: fit.replay(path) };
}

class Fitter {
    private readonly n: number;

    constructor(
        private readonly src: readonly DrillPoint[],
        private readonly pts: readonly V[],
        private readonly spu: { x: number; y: number },
    ) {
        this.n = pts.length - 1;
    }

    /** Rule 4: on the first–last line, never moving backward along it; one leg per pace run. */
    paced(): DrillPath | null {
        const { pts, n } = this;
        const a = pts[0]!;
        const b = pts[n]!;
        const len = dist(a, b);
        if (len <= FIT_TOLERANCE_STEPS) return null;
        const ux = (b.x - a.x) / len;
        const uy = (b.y - a.y) / len;
        let along = 0;
        for (const p of pts) {
            const t = (p.x - a.x) * ux + (p.y - a.y) * uy;
            const off = Math.abs(-(p.x - a.x) * uy + (p.y - a.y) * ux);
            if (off > FIT_TOLERANCE_STEPS) return null;
            if (t < along - FIT_TOLERANCE_STEPS) return null;
            along = Math.max(along, t);
        }
        return this.lineRuns([0, n]);
    }

    /**
     * Rule 5: the circle through the first sample, the last and the one furthest from their
     * chord; every sample near it and the angle never turning back. One arc per pace run (by
     * angle), each over a half turn split in two.
     */
    arc(): DrillPath | null {
        const { pts, n, spu } = this;
        if (!sameRatio(spu)) return null;
        const a = pts[0]!;
        const b = pts[n]!;
        const chord = dist(a, b);
        if (chord <= FIT_TOLERANCE_STEPS) return null;
        let far = -1;
        let farOff = 0;
        pts.forEach((p, k) => {
            const off = Math.abs(
                ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / chord,
            );
            if (off > farOff) {
                farOff = off;
                far = k;
            }
        });
        if (far < 0 || farOff <= FIT_TOLERANCE_STEPS) return null;
        const circle = circleThrough(a, pts[far]!, b);
        if (!circle) return null;
        const { c, r } = circle;
        if (pts.some((p) => Math.abs(dist(p, c) - r) > FIT_TOLERANCE_STEPS)) {
            return null;
        }
        // Unwrapped angle at each count
        const phi: number[] = [Math.atan2(a.y - c.y, a.x - c.x)];
        for (let k = 1; k <= n; k++) {
            const p = pts[k]!;
            const raw = Math.atan2(p.y - c.y, p.x - c.x);
            const d = raw - phi[k - 1]!;
            phi.push(phi[k - 1]! + Math.atan2(Math.sin(d), Math.cos(d)));
        }
        const total = phi[n]! - phi[0]!;
        const dir = Math.sign(total);
        if (dir === 0 || Math.abs(total) >= 2 * Math.PI) return null;
        for (let k = 1; k <= n; k++) {
            if ((phi[k]! - phi[k - 1]!) * dir * r < -FIT_TOLERANCE_STEPS) {
                return null;
            }
        }
        const ends = paceRuns(0, n, (i, j) => {
            for (let k = i + 1; k < j; k++) {
                const even =
                    phi[i]! + ((phi[j]! - phi[i]!) * (k - i)) / (j - i);
                if (Math.abs(phi[k]! - even) * r > FIT_TOLERANCE_STEPS) {
                    return false;
                }
            }
            return true;
        });
        const segments: DrillPathSegment[] = [];
        let from = 0;
        for (const to of ends) {
            const sweep = phi[to]! - phi[from]!;
            if (dist(pts[from]!, pts[to]!) < 1e-6) {
                // goes nowhere: a hold
                segments.push({ kind: "line", to: this.copy(to), at: to / n });
            } else if (Math.abs(sweep) > Math.PI + 1e-9) {
                const half = sweep / 2;
                const mid = phi[from]! + half;
                segments.push({
                    kind: "arc",
                    to: {
                        x: (c.x + r * Math.cos(mid)) / spu.x,
                        y: (c.y + r * Math.sin(mid)) / spu.y,
                    },
                    bend: bendOf(half),
                    at: (from + to) / 2 / n,
                });
                segments.push({
                    kind: "arc",
                    to: this.copy(to),
                    bend: bendOf(half),
                    at: to / n,
                });
            } else {
                segments.push({
                    kind: "arc",
                    to: this.copy(to),
                    bend: bendOf(sweep),
                    at: to / n,
                });
            }
            from = to;
        }
        return { from: this.copy(0), segments };
    }

    /**
     * Rule 6: corners from Douglas–Peucker over the samples at half the tolerance, at most
     * {@link MAX_CORNER_LEGS} legs; pace runs along each leg.
     */
    corners(): DrillPath | null {
        const keep = douglasPeucker(this.pts, FIT_TOLERANCE_STEPS / 2);
        if (keep.length - 1 > MAX_CORNER_LEGS) return null;
        return this.lineRuns(keep);
    }

    /** Rule 7: pace runs over the raw samples, at worst one leg per count. */
    points(): DrillPath {
        return this.lineRuns([0, this.n]);
    }

    /** One leg per count. */
    perCount(): DrillPath {
        const segments: DrillPathSegment[] = [];
        for (let k = 1; k <= this.n; k++) {
            segments.push({ kind: "line", to: this.copy(k), at: k / this.n });
        }
        return { from: this.copy(0), segments };
    }

    /** The worst distance, in steps, from the path's playback to each count's sample. */
    replay(path: DrillPath): number {
        const { pts, n, spu } = this;
        const exact = drillPathToExactPath(path, n, (p) => [
            p.x * spu.x,
            p.y * spu.y,
        ]);
        if (!exact) return Infinity;
        let player;
        try {
            player = exactPlayer(exact);
        } catch {
            return Infinity;
        }
        let worst = 0;
        for (let k = 0; k <= n; k++) {
            const [x, y] = player.pointAt(k * TICKS_PER_BEAT);
            worst = Math.max(worst, Math.hypot(x - pts[k]!.x, y - pts[k]!.y));
        }
        return worst;
    }

    /**
     * Straight legs from pace runs that never cross a count in `breaks` (sorted, first 0 and
     * last n): each run's middle samples lie within tolerance of an even walk between its ends.
     */
    private lineRuns(breaks: readonly number[]): DrillPath {
        const { pts, n } = this;
        const evenLine = (i: number, j: number) => {
            for (let k = i + 1; k < j; k++) {
                const at = lerp(pts[i]!, pts[j]!, (k - i) / (j - i));
                if (dist(pts[k]!, at) > FIT_TOLERANCE_STEPS) return false;
            }
            return true;
        };
        const segments: DrillPathSegment[] = [];
        for (let b = 0; b + 1 < breaks.length; b++) {
            for (const to of paceRuns(breaks[b]!, breaks[b + 1]!, evenLine)) {
                segments.push({ kind: "line", to: this.copy(to), at: to / n });
            }
        }
        return { from: this.copy(0), segments };
    }

    /** Sample `k` as a new point (track entries are shared and never changed). */
    private copy(k: number): DrillPoint {
        const p = this.src[k]!;
        return { x: p.x, y: p.y };
    }
}

/**
 * Pace runs over counts `lo`..`hi`: from each run's start, the furthest end that `fits`; the
 * next run starts there. Returns each run's end count, the last being `hi`.
 */
function paceRuns(
    lo: number,
    hi: number,
    fits: (from: number, to: number) => boolean,
): number[] {
    const ends: number[] = [];
    let a = lo;
    while (a < hi) {
        let b = hi;
        while (b > a + 1 && !fits(a, b)) b--;
        ends.push(b);
        a = b;
    }
    return ends;
}

/**
 * An arc's bend for a signed sweep (radians, positive counterclockwise): the sagitta over the
 * chord is tan(|sweep| / 4) / 2, and a counterclockwise arc bows to the right of its chord.
 */
function bendOf(sweep: number): number {
    return -Math.sign(sweep) * Math.min(0.5, Math.tan(Math.abs(sweep) / 4) / 2);
}

function circleThrough(a: V, b: V, c: V): { c: V; r: number } | null {
    const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
    if (Math.abs(d) < 1e-12) return null;
    const a2 = a.x * a.x + a.y * a.y;
    const b2 = b.x * b.x + b.y * b.y;
    const c2 = c.x * c.x + c.y * c.y;
    const center = {
        x: (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d,
        y: (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d,
    };
    const r = dist(center, a);
    return Number.isFinite(r) ? { c: center, r } : null;
}

/** Distance from `p` to the segment `a`–`b`. */
function segmentDistance(p: V, a: V, b: V): number {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t =
        len2 === 0
            ? 0
            : Math.max(
                  0,
                  Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2),
              );
    return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** The indices Douglas–Peucker keeps at tolerance `eps`, in order, first and last included. */
function douglasPeucker(pts: readonly V[], eps: number): number[] {
    const keep = new Set<number>([0, pts.length - 1]);
    const stack: [number, number][] = [[0, pts.length - 1]];
    while (stack.length > 0) {
        const [i, j] = stack.pop()!;
        let worst = 0;
        let at = -1;
        for (let k = i + 1; k < j; k++) {
            const d = segmentDistance(pts[k]!, pts[i]!, pts[j]!);
            if (d > worst) {
                worst = d;
                at = k;
            }
        }
        if (at >= 0 && worst > eps) {
            keep.add(at);
            stack.push([i, at], [at, j]);
        }
    }
    return [...keep].sort((x, y) => x - y);
}
