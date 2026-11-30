/**
 * Drawing by hand (a path, a trail or a Line shape): one press-and-drag is one stroke. It stays a
 * straight drag while the hand keeps to a straight line (`strokeBends`), and once it curves the
 * stroke is drawn freehand: the pointer's samples become a few smooth points (`pencilPoints`),
 * kept as if they'd been placed one by one, so the drawing stays editable point by point
 * afterwards. One rule for every drawing, so the feel is the same everywhere: the path pen and the
 * shape tool feed it samples. A click still places a point.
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
 * How far a stroke strays from the straight line between its press and the pointer, in steps,
 * before it's drawn freehand rather than straight: past a hand's wobble on a straight drag, short
 * of a curve drawn on purpose
 */
export const STROKE_BEND_STEPS = 1;

/** How near the line's start, in steps, a stroke ends to close the line round */
export const STROKE_CLOSE_STEPS = 2;

/** How far `p` is from the segment `a`–`b` */
function toSegment(p: XY, a: XY, b: XY): number {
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
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * Whether a stroke's samples so far (the press first, the pointer last) have strayed more than
 * `STROKE_BEND_STEPS` from the straight line between them. Callers keep the answer once it's yes,
 * so a stroke that curved stays freehand to its release. `step` is one step in field units.
 */
export function strokeBends(samples: readonly XY[], step: number): boolean {
    if (samples.length < 3) return false;
    const a = samples[0]!;
    const b = samples[samples.length - 1]!;
    const limit = STROKE_BEND_STEPS * step;
    return samples.some((p) => toSegment(p, a, b) > limit);
}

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
