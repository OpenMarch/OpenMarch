import type { XY } from "../types";
import { cross, dot, sub } from "./vec";

/** A straight walk from `from` to `to` over the same counts as everyone else's */
export interface Walk {
    readonly from: XY;
    readonly to: XY;
}

/** Whether two walks cross strictly inside both (touching at an end doesn't count) */
export function walksCross(p: Walk, q: Walk): boolean {
    const d1 = sub(p.to, p.from);
    const d2 = sub(q.to, q.from);
    const denom = cross(d1, d2);
    if (Math.abs(denom) < 1e-12) return false;
    const w = sub(q.from, p.from);
    const t = cross(w, d2) / denom;
    const u = cross(w, d1) / denom;
    const inside = (v: number) => v > 1e-6 && v < 1 - 1e-6;
    return inside(t) && inside(u);
}

/**
 * Whether two marchers on straight walks over the same counts come within `within` of each other
 * on the way. Standing exactly `within` apart is not a collision, so a line at that interval can
 * move as one.
 */
export function walksCollide(p: Walk, q: Walk, within: number): boolean {
    // The gap between the two is itself a straight walk, from `gap` to `gap + change`
    const gap = sub(p.from, q.from);
    const change = sub(sub(p.to, q.to), gap);
    const speed = dot(change, change);
    const t =
        speed < 1e-12 ? 0 : Math.min(1, Math.max(0, -dot(gap, change) / speed));
    const nearest = Math.hypot(gap.x + change.x * t, gap.y + change.y * t);
    return nearest < within * (1 - 1e-9);
}

/**
 * How many pairs of marchers pass within `within` of each other on straight walks. The readout
 * counts them by one step (as `crossings` in `assign.ts`, a readout); Best fit holds its answers
 * to a limit of them by its own distance, which is less for forms at tight intervals
 * (`collisionDistance` in `bestFit.ts`).
 */
export function collisions(walks: readonly Walk[], within: number): number {
    let count = 0;
    for (let i = 0; i < walks.length; i++)
        for (let j = i + 1; j < walks.length; j++)
            if (walksCollide(walks[i]!, walks[j]!, within)) count++;
    return count;
}
