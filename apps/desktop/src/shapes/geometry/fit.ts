// cspell:words Kåsa suuu svvv suvv svuu
import type { XY } from "../types";
import { centroid, dot, sub, xy } from "./vec";

/**
 * The two points at the extremes of `points` along their principal axis: a line through a rough
 * row of marchers. Steadier than the farthest pair on noisy input.
 */
export function principalExtremes(points: readonly XY[]): [XY, XY] | undefined {
    if (points.length < 2) return undefined;
    const c = centroid(points);
    let sxx = 0;
    let sxy = 0;
    let syy = 0;
    for (const p of points) {
        const dx = p.x - c.x;
        const dy = p.y - c.y;
        sxx += dx * dx;
        sxy += dx * dy;
        syy += dy * dy;
    }
    if (sxx + syy === 0) return undefined;
    const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    const axis = xy(Math.cos(angle), Math.sin(angle));
    let lo = Infinity;
    let hi = -Infinity;
    for (const p of points) {
        const t = dot(sub(p, c), axis);
        lo = Math.min(lo, t);
        hi = Math.max(hi, t);
    }
    const a = xy(c.x + axis.x * lo, c.y + axis.y * lo);
    const b = xy(c.x + axis.x * hi, c.y + axis.y * hi);
    // Read left to right (then top to bottom), the way drill is usually written.
    if (a.x > b.x + 1e-9 || (Math.abs(a.x - b.x) <= 1e-9 && a.y > b.y))
        return [b, a];
    return [a, b];
}

/**
 * Least-squares circle through `points` (Kåsa's algebraic fit). Undefined for fewer than three
 * points or points on a line.
 */
export function fitCircle(
    points: readonly XY[],
): { center: XY; r: number } | undefined {
    if (points.length < 3) return undefined;
    const c = centroid(points);
    let suu = 0;
    let suv = 0;
    let svv = 0;
    let suuu = 0;
    let svvv = 0;
    let suvv = 0;
    let svuu = 0;
    for (const p of points) {
        const u = p.x - c.x;
        const v = p.y - c.y;
        suu += u * u;
        suv += u * v;
        svv += v * v;
        suuu += u * u * u;
        svvv += v * v * v;
        suvv += u * v * v;
        svuu += v * u * u;
    }
    const det = suu * svv - suv * suv;
    const scaleSq = suu + svv;
    if (scaleSq === 0 || Math.abs(det) < 1e-12 * scaleSq * scaleSq)
        return undefined;
    const bu = 0.5 * (suuu + suvv);
    const bv = 0.5 * (svvv + svuu);
    const uc = (bu * svv - bv * suv) / det;
    const vc = (suu * bv - suv * bu) / det;
    const r = Math.sqrt(uc * uc + vc * vc + scaleSq / points.length);
    if (!Number.isFinite(r)) return undefined;
    return { center: xy(c.x + uc, c.y + vc), r };
}

/** How round a group must be (largest gap from its circle, over the radius) to count as a ring */
const RING_TOLERANCE = 0.15;

/**
 * The circle the points stand on, when they do: 5 or more, all near one circle. It says nothing of
 * how far round they go, so an arc has one too.
 */
export function fitRing(
    points: readonly XY[],
): { center: XY; r: number } | undefined {
    if (points.length < 5) return undefined;
    const circle = fitCircle(points);
    if (!circle || !(circle.r > 0)) return undefined;
    const off = Math.max(
        ...points.map((p) =>
            Math.abs(
                Math.hypot(p.x - circle.center.x, p.y - circle.center.y) -
                    circle.r,
            ),
        ),
    );
    return off > RING_TOLERANCE * circle.r ? undefined : circle;
}

/**
 * The marchers' usual distance to their nearest neighbor, rounded to the quarter step: the
 * interval a shape fitted to them starts with when it can't keep their footprint. Two steps for
 * one marcher.
 */
export function typicalSpacing(points: readonly XY[], stepPx: number): number {
    if (points.length < 2) return 2 * stepPx;
    const nearest = points
        .map((p, i) =>
            Math.min(
                ...points.map((q, j) =>
                    i === j ? Infinity : Math.hypot(p.x - q.x, p.y - q.y),
                ),
            ),
        )
        .sort((a, b) => a - b);
    const median = nearest[Math.floor(nearest.length / 2)]!;
    const quarters = Math.max(1, Math.round((median / stepPx) * 4));
    return (quarters / 4) * stepPx;
}

/**
 * How line-like the points are: 0 for points on a line, 1 for points spread evenly every way
 * (the spread across the principal axis over the spread along it).
 */
export function flatness(points: readonly XY[]): number {
    if (points.length < 2) return 0;
    const c = centroid(points);
    let sxx = 0;
    let sxy = 0;
    let syy = 0;
    for (const p of points) {
        const dx = p.x - c.x;
        const dy = p.y - c.y;
        sxx += dx * dx;
        sxy += dx * dy;
        syy += dy * dy;
    }
    const mean = (sxx + syy) / 2;
    const spread = Math.sqrt(((sxx - syy) / 2) ** 2 + sxy * sxy);
    const major = mean + spread;
    const minor = mean - spread;
    return major <= 0 ? 0 : Math.sqrt(Math.max(minor, 0) / major);
}
