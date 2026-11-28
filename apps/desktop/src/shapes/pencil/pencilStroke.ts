/**
 * The Pencil (drawing a path, a trail or a Line shape freehand): the pointer's samples during one
 * press-and-drag become a few smooth points, kept as if they'd been placed with the Pen, so the
 * drawing stays editable point by point afterwards. One rule for every drawing, so the feel is the
 * same everywhere: the path pen and the shape tool feed it samples.
 */
import { simplifyPath } from "@/items/itemOutlines";
import { SMOOTH } from "@/shapes/line/lineGeometry";
import type { XY } from "@/shapes/types";

/** A point a stroke places: where, and its roundness (smooth) */
export interface PencilPoint {
    readonly at: XY;
    readonly tension: number;
}

/**
 * How far the drawn line may stray from the stroke, in steps: small enough to keep a wiggle a
 * designer drew on purpose, large enough that a hand's tremor doesn't become points
 */
export const PENCIL_TOLERANCE_STEPS = 0.35;
/** The closest two of a stroke's points come, in steps: closer ones are a hand's jitter */
export const PENCIL_MIN_GAP_STEPS = 1;

/**
 * The points one stroke adds after `from` (the last point placed, or where the path starts): the
 * samples simplified to within `PENCIL_TOLERANCE_STEPS`, none closer than `PENCIL_MIN_GAP_STEPS`
 * to the one before (the stroke's end always kept), every one smooth. Samples still near `from`
 * at the stroke's start are dropped, so a stroke begun on the last point carries on from it.
 * `step` is one step in field units. Empty when the stroke never left `from`.
 */
export function pencilPoints(
    from: XY,
    samples: readonly XY[],
    step: number,
): PencilPoint[] {
    const gap = PENCIL_MIN_GAP_STEPS * step;
    const near = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y) < gap;
    const firstAway = samples.findIndex((p) => !near(p, from));
    if (firstAway < 0) return [];
    const kept = simplifyPath(
        [from, ...samples.slice(firstAway)].map(({ x, y }) => ({ x, y })),
        PENCIL_TOLERANCE_STEPS * step,
    ).slice(1);
    const end = kept[kept.length - 1]!;
    const spaced: XY[] = [];
    let prev = from;
    for (const p of kept) {
        if (p !== end && (near(p, prev) || near(p, end))) continue;
        spaced.push(p);
        prev = p;
    }
    return spaced.map((at) => ({ at, tension: SMOOTH }));
}
