/**
 * Geometry for `.drl` move paths: where a performer is at a moment of a leg,
 * and the piece of a leg walked between two moments. A leg is a chain of nodes,
 * each with the share of the leg's time at which it is reached, joined by
 * straight or cubic links. Between two nodes the performer keeps an even pace
 * along the link (the source writes node times that way; checked against real
 * files, see `FORMAT-DRL.md` §4).
 */
import type { DrlLeg, DrlPathItem, DrlXY } from "./drlDocument";

export type Link =
    | { kind: "line"; from: DrlXY; to: DrlXY; t0: number; t1: number }
    | {
          kind: "cubic";
          from: DrlXY;
          c1: DrlXY;
          c2: DrlXY;
          to: DrlXY;
          t0: number;
          t1: number;
      };

/** A piece of a walk, times re-based to the piece (0 at its start, 1 at its end). */
export type WalkSegment =
    | { kind: "line"; to: DrlXY; at: number }
    | { kind: "cubic"; c1: DrlXY; c2: DrlXY; to: DrlXY; at: number };
export type Walk = { from: DrlXY; segments: WalkSegment[] };

const lerp = (a: DrlXY, b: DrlXY, f: number): DrlXY => ({
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
});
const dist = (a: DrlXY, b: DrlXY) => Math.hypot(a.x - b.x, a.y - b.y);

export function cubicPoint(
    p0: DrlXY,
    c1: DrlXY,
    c2: DrlXY,
    p3: DrlXY,
    u: number,
): DrlXY {
    const v = 1 - u;
    const a = v * v * v;
    const b = 3 * v * v * u;
    const c = 3 * v * u * u;
    const d = u * u * u;
    return {
        x: a * p0.x + b * c1.x + c * c2.x + d * p3.x,
        y: a * p0.y + b * c1.y + c * c2.y + d * p3.y,
    };
}

const CUBIC_SAMPLES = 256;

/** Cumulative chord lengths at evenly spaced parameters: a cubic's length table. */
function cubicTable(l: Extract<Link, { kind: "cubic" }>): number[] {
    const table = [0];
    let prev = l.from;
    for (let i = 1; i <= CUBIC_SAMPLES; i++) {
        const p = cubicPoint(l.from, l.c1, l.c2, l.to, i / CUBIC_SAMPLES);
        table.push(table[i - 1]! + dist(prev, p));
        prev = p;
    }
    return table;
}

const tables = new WeakMap<Link, number[]>();
function lengthTable(l: Extract<Link, { kind: "cubic" }>): number[] {
    let t = tables.get(l);
    if (!t) tables.set(l, (t = cubicTable(l)));
    return t;
}

export function linkLength(l: Link): number {
    if (l.kind === "line") return dist(l.from, l.to);
    const t = lengthTable(l);
    return t[t.length - 1]!;
}

/** The cubic parameter at share `s` (0–1) of its length. */
function cubicParamAt(l: Extract<Link, { kind: "cubic" }>, s: number): number {
    if (s <= 0) return 0;
    if (s >= 1) return 1;
    const t = lengthTable(l);
    const target = s * t[t.length - 1]!;
    let lo = 0;
    let hi = t.length - 1;
    while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (t[mid]! < target) lo = mid;
        else hi = mid;
    }
    const span = t[hi]! - t[lo]!;
    const f = span > 0 ? (target - t[lo]!) / span : 0;
    return (lo + f) / CUBIC_SAMPLES;
}

function pointOnLink(l: Link, s: number): DrlXY {
    if (l.kind === "line") return lerp(l.from, l.to, s);
    return cubicPoint(l.from, l.c1, l.c2, l.to, cubicParamAt(l, s));
}

/** Splits a cubic at parameters `ua` < `ub`, returning the middle piece's handles. */
function cubicPiece(
    l: Extract<Link, { kind: "cubic" }>,
    ua: number,
    ub: number,
): { from: DrlXY; c1: DrlXY; c2: DrlXY; to: DrlXY } {
    // Blossoming: the piece on [ua, ub] has control points B(ua,ua,ua),
    // B(ua,ua,ub), B(ua,ub,ub), B(ub,ub,ub).
    const blossom = (a: number, b: number, c: number): DrlXY => {
        const p = [l.from, l.c1, l.c2, l.to];
        const step = (pts: DrlXY[], u: number) =>
            pts.slice(0, -1).map((q, i) => lerp(q, pts[i + 1]!, u));
        return step(step(step(p, a), b), c)[0]!;
    };
    return {
        from: blossom(ua, ua, ua),
        c1: blossom(ua, ua, ub),
        c2: blossom(ua, ub, ub),
        to: blossom(ub, ub, ub),
    };
}

/** A leg's links in walking order, with their node times. */
export function legLinks(items: DrlPathItem[]): Link[] {
    const links: Link[] = [];
    let last: { at: DrlXY; t: number } | undefined;
    let pending: DrlPathItem | undefined;
    for (const item of items) {
        if (item.kind === "node") {
            if (last && pending) {
                if (pending.kind === "cubic") {
                    links.push({
                        kind: "cubic",
                        from: last.at,
                        c1: pending.c1,
                        c2: pending.c2,
                        to: item.at,
                        t0: last.t,
                        t1: item.t,
                    });
                } else if (pending.kind === "line") {
                    links.push({
                        kind: "line",
                        from: last.at,
                        to: item.at,
                        t0: last.t,
                        t1: item.t,
                    });
                }
            }
            last = { at: item.at, t: item.t };
            pending = undefined;
        } else {
            pending = item;
        }
    }
    return links;
}

/** Where the walker is at leg time `t` (0–1). */
export function positionAt(items: DrlPathItem[], t: number): DrlXY {
    const nodes = items.filter((i) => i.kind === "node");
    if (nodes.length === 0) throw new Error("A path has no nodes");
    const links = legLinks(items);
    if (t <= nodes[0]!.t) return nodes[0]!.at;
    for (const l of links) {
        if (t <= l.t1) {
            const dt = l.t1 - l.t0;
            return pointOnLink(l, dt > 0 ? (t - l.t0) / dt : 1);
        }
    }
    return nodes[nodes.length - 1]!.at;
}

/**
 * The part of a leg walked between leg times `ta` and `tb`, with segment times
 * re-based so `ta` is 0 and `tb` is 1. Zero-length segments are dropped (their
 * time folds into the next one).
 */
export function walkBetween(
    items: DrlPathItem[],
    ta: number,
    tb: number,
): Walk {
    const from = positionAt(items, ta);
    const span = tb - ta;
    const segments: WalkSegment[] = [];
    for (const l of legLinks(items)) {
        if (l.t1 <= ta || l.t0 >= tb) continue;
        const dt = l.t1 - l.t0;
        if (dt <= 0) continue;
        const sa = Math.max(0, (ta - l.t0) / dt);
        const sb = Math.min(1, (tb - l.t0) / dt);
        const at = span > 0 ? (Math.min(l.t1, tb) - ta) / span : 1;
        if (l.kind === "line") {
            const to = lerp(l.from, l.to, sb);
            segments.push({ kind: "line", to, at });
        } else {
            const piece = cubicPiece(
                l,
                cubicParamAt(l, sa),
                cubicParamAt(l, sb),
            );
            segments.push({
                kind: "cubic",
                c1: piece.c1,
                c2: piece.c2,
                to: piece.to,
                at,
            });
        }
    }
    return { from, segments: tidy(from, segments) };
}

const EPS = 1e-6;

/** Drops zero-length segments and joins straight runs walked at one pace. */
function tidy(from: DrlXY, segments: WalkSegment[]): WalkSegment[] {
    const out: WalkSegment[] = [];
    let prev = from;
    let prevAt = 0;
    for (const s of segments) {
        const len =
            s.kind === "line"
                ? dist(prev, s.to)
                : linkLength({ ...s, from: prev, t0: 0, t1: 1 });
        if (len < EPS) {
            // Standing still: keep the time by stretching nothing; the next
            // segment starts later. Recorded as a zero-length line only if it
            // takes time, so pace changes stay visible.
            if (s.at - prevAt > EPS)
                out.push({ kind: "line", to: s.to, at: s.at });
            prev = s.to;
            prevAt = s.at;
            continue;
        }
        const last = out[out.length - 1];
        const lastFrom = out.length >= 2 ? out[out.length - 2]!.to : from;
        const lastAtStart = out.length >= 2 ? out[out.length - 2]!.at : 0;
        if (
            last &&
            last.kind === "line" &&
            s.kind === "line" &&
            collinearSamePace(
                lastFrom,
                last.to,
                s.to,
                lastAtStart,
                last.at,
                s.at,
            )
        ) {
            out[out.length - 1] = { kind: "line", to: s.to, at: s.at };
        } else {
            out.push(s);
        }
        prev = s.to;
        prevAt = s.at;
    }
    return out;
}

function collinearSamePace(
    a: DrlXY,
    b: DrlXY,
    c: DrlXY,
    ta: number,
    tb: number,
    tc: number,
): boolean {
    const ab = dist(a, b);
    const bc = dist(b, c);
    if (ab < EPS || bc < EPS) return false;
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    const dot = (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y);
    if (Math.abs(cross) / (ab * bc) > 1e-4 || dot <= 0) return false;
    const pace1 = ab / Math.max(tb - ta, EPS);
    const pace2 = bc / Math.max(tc - tb, EPS);
    return Math.abs(pace1 - pace2) <= 1e-3 * Math.max(pace1, pace2);
}

/** True when a walk is one straight segment at an even pace (nothing to keep). */
export function isPlainWalk(w: Walk): boolean {
    if (w.segments.length === 0) return true;
    return w.segments.length === 1 && w.segments[0]!.kind === "line";
}

/** A leg's time window within its set's move, as shares (0–1) of the move. */
export function legWindows(legs: DrlLeg[]): { start: number; end: number }[] {
    let start = 0;
    return legs.map((l) => {
        const w = { start, end: l.endFraction };
        start = l.endFraction;
        return w;
    });
}
