/**
 * Drawing by hand (a path, a trail or a Line shape): one press-and-drag is one stroke. It stays a
 * straight drag while the hand keeps to a straight line (`strokeBends`), and once it curves the
 * stroke is drawn freehand: the pointer's samples become a few smooth points (`pencilPoints`),
 * kept as if they'd been placed one by one, so the drawing stays editable point by point
 * afterwards. One rule for every drawing, so the feel is the same everywhere: the path pen and the
 * shape tool feed it samples. A click still places a point.
 */
import {
    thresholdsFor,
    type PointerKind,
} from "@/field/editor/pointerThresholds";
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

/**
 * What a stroke's thresholds are measured with: a tool's env satisfies it. A hand's wobble and
 * tremor happen on screen, so the step counts above are floors, and zoomed out, or with a pen or a
 * finger, the pointer kind's drag slop on screen is the threshold instead (#1429).
 */
export interface StrokeScale {
    /** Field units per step */
    readonly stepPx: number;
    /** Screen pixels per field unit; without it the thresholds are the step counts alone */
    readonly zoom?: number;
    /** What made the stroke: a mouse when absent */
    readonly kind?: PointerKind;
}

/** `steps` in field units, never less than the pointer kind's drag slop on screen */
function atLeastSlop(steps: number, scale: StrokeScale): number {
    const inSteps = steps * scale.stepPx;
    if (!scale.zoom) return inSteps;
    const slop = thresholdsFor(scale.kind ?? "mouse").moveThreshold;
    return Math.max(inSteps, slop / scale.zoom);
}

/**
 * The closest two of a stroke's points come, in field units: `PENCIL_MIN_GAP_STEPS`, or the
 * pointer's drag slop on screen when that's more
 */
export function strokeGap(scale: StrokeScale): number {
    return atLeastSlop(PENCIL_MIN_GAP_STEPS, scale);
}

/**
 * A stroke's points before its end, once the end has moved (landed on the grid, or onto the
 * line's start when the stroke closes it): the last of them now closer than `strokeGap` to it are
 * dropped, so no two points end up near enough that dragging one makes a spike (#1419). The
 * points before them are spaced already (`pencilPoints`).
 */
export function clearOfEnd(
    points: readonly PencilPoint[],
    end: XY,
    scale: StrokeScale,
): PencilPoint[] {
    const gap = strokeGap(scale);
    let n = points.length;
    while (
        n > 0 &&
        Math.hypot(points[n - 1]!.at.x - end.x, points[n - 1]!.at.y - end.y) <
            gap
    )
        n--;
    return points.slice(0, n);
}

/**
 * What one move adds to a stroke: every position the browser merged into it (#1430), or the
 * pointer alone. The preview is still laid out once for the move, not once a sample.
 */
export function strokeSamples(pointer: {
    readonly field: XY;
    readonly samples?: readonly XY[];
}): readonly XY[] {
    return pointer.samples?.length ? pointer.samples : [pointer.field];
}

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
 * `STROKE_BEND_STEPS` (or the pointer's drag slop on screen, when that's more) from the straight
 * line between them. Callers keep the answer once it's yes, so a stroke that curved stays freehand
 * to its release.
 */
export function strokeBends(
    samples: readonly XY[],
    scale: StrokeScale,
): boolean {
    if (samples.length < 3) return false;
    const a = samples[0]!;
    const b = samples[samples.length - 1]!;
    const limit = atLeastSlop(STROKE_BEND_STEPS, scale);
    return samples.some((p) => toSegment(p, a, b) > limit);
}

/**
 * The points one stroke adds after `from` (the last point placed, or where the path starts): the
 * samples simplified to within `PENCIL_TOLERANCE_STEPS`, none closer than `strokeGap` to the one
 * before (the stroke's end always kept), every one smooth. Samples still near `from`
 * at the stroke's start are dropped, so a stroke begun on the last point carries on from it.
 * Empty when the stroke never left `from`.
 */
export function pencilPoints(
    from: XY,
    samples: readonly XY[],
    scale: StrokeScale,
): PencilPoint[] {
    const gap = strokeGap(scale);
    const near = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y) < gap;
    const firstAway = samples.findIndex((p) => !near(p, from));
    if (firstAway < 0) return [];
    const kept = simplifyPath(
        [from, ...samples.slice(firstAway)].map(({ x, y }) => ({ x, y })),
        PENCIL_TOLERANCE_STEPS * scale.stepPx,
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
