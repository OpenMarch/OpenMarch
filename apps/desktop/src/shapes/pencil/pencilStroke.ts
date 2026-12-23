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
import { lineSegments, SMOOTH } from "@/shapes/line/lineGeometry";
import type { Segment } from "@/shapes/geometry/path";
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

/** The most points a stroke adds: a guard, a hand never needs near this many */
const MOST_STROKE_POINTS = 200;

/** A drawn segment (a line or a cubic) as a fine polyline, its chords about `chord` long */
function flatten(seg: Segment, chord: number): XY[] {
    if (seg.type === "line") return [seg.a, seg.b];
    if (seg.type !== "cubic") return [];
    const { a, c1, c2, b } = seg;
    const reach =
        Math.hypot(c1.x - a.x, c1.y - a.y) +
        Math.hypot(c2.x - c1.x, c2.y - c1.y) +
        Math.hypot(b.x - c2.x, b.y - c2.y);
    const n = Math.min(48, Math.max(4, Math.ceil(reach / chord)));
    const out: XY[] = [a];
    for (let i = 1; i <= n; i++) {
        const t = i / n;
        const u = 1 - t;
        const w0 = u * u * u;
        const w1 = 3 * u * u * t;
        const w2 = 3 * u * t * t;
        const w3 = t * t * t;
        out.push({
            x: w0 * a.x + w1 * c1.x + w2 * c2.x + w3 * b.x,
            y: w0 * a.y + w1 * c1.y + w2 * c2.y + w3 * b.y,
        });
    }
    return out;
}

/**
 * How far `p` is from a polyline, looking outward from the chord at `guess` (0 to 1 along it) and
 * giving up, with a distance that's no use, once one is within `enough`: the caller only wants
 * distances past that
 */
function offPolyline(
    p: XY,
    line: readonly XY[],
    guess: number,
    enough: number,
): number {
    const chords = line.length - 1;
    const mid = Math.min(chords - 1, Math.floor(guess * chords));
    let best = Infinity;
    for (let k = 0; k < chords; k++) {
        for (const i of k === 0 ? [mid] : [mid - k, mid + k]) {
            if (i < 0 || i >= chords) continue;
            best = Math.min(best, toSegment(p, line[i]!, line[i + 1]!));
            if (best <= enough) return best;
        }
    }
    return best;
}

/** The samples, none closer than `spacing` to the one before (a pointer gives a few a pixel); the end stays */
function thinned(samples: readonly XY[], spacing: number): XY[] {
    const run: XY[] = [];
    samples.forEach(({ x, y }, i) => {
        const last = run[run.length - 1];
        if (
            i === samples.length - 1 ||
            !last ||
            Math.hypot(x - last.x, y - last.y) >= spacing
        )
            run.push({ x, y });
    });
    return run;
}

/**
 * The points one stroke adds after `from` (the last point placed, or where the path starts): the
 * samples' own points, chosen by how far the curve actually drawn through them strays (#1419), not
 * by the polyline between them. Starting from `from` and the stroke's end, the sample furthest off
 * the drawn curve is added until every sample is within `PENCIL_TOLERANCE_STEPS` (corners are the
 * furthest off, so they stay). No point is closer than `strokeGap` to its neighbors, so dragging
 * one never makes a spike; the stroke's end is always kept and every point is smooth. Samples
 * still near `from` at the stroke's start are dropped, so a stroke begun on the last point carries
 * on from it. Empty when the stroke never left `from`.
 *
 * It runs on every frame of a stroke, so each sample is measured only against the stretch of the
 * curve between its two neighbors, and only the stretches an added point changes (it and the
 * Catmull-Rom neighbors on each side) are measured again.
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
    const tolerance = PENCIL_TOLERANCE_STEPS * scale.stepPx;
    const run = thinned(samples.slice(firstAway), tolerance / 3);
    const chord = scale.stepPx / 4;
    // Indexes into `run` of the points kept, in order; the end first, always
    const kept = [run.length - 1];
    /** The point `j` along the drawn line: `from`, then the kept ones */
    const pointAt = (j: number): XY => (j === 0 ? from : run[kept[j - 1]!]!);
    /** Per stretch (the samples between point j and j + 1), its sample furthest off, or none */
    const worstOf: { off: number; index: number }[] = [];
    const measure = (j: number, seg: Segment) => {
        const before = pointAt(j);
        const after = pointAt(j + 1);
        const line = flatten(seg, chord);
        let off = tolerance;
        let index = -1;
        const lo = j === 0 ? 0 : kept[j - 1]! + 1;
        for (let i = lo; i < kept[j]!; i++) {
            const p = run[i]!;
            if (near(p, before) || near(p, after)) continue;
            const d = offPolyline(p, line, (i - lo) / (kept[j]! - lo), off);
            if (d > off) {
                off = d;
                index = i;
            }
        }
        worstOf[j] = { off, index };
    };
    const segmentsNow = () =>
        lineSegments({
            points: Array.from({ length: kept.length + 1 }, (_, j) => ({
                ...pointAt(j),
                tension: SMOOTH,
            })),
            spacing: { mode: "fit" },
        });
    let segments = segmentsNow();
    measure(0, segments[0]!);
    for (let n = 0; n < MOST_STROKE_POINTS; n++) {
        let at = -1;
        let off = tolerance;
        worstOf.forEach((w, j) => {
            if (w.index >= 0 && w.off > off) {
                off = w.off;
                at = j;
            }
        });
        if (at < 0) break;
        const index = worstOf[at]!.index;
        kept.splice(at, 0, index);
        // The stretch splits in two; the segments from two before it to one after it have new
        // neighbors, the rest are as they were
        worstOf.splice(
            at,
            1,
            { off: tolerance, index: -1 },
            {
                off: tolerance,
                index: -1,
            },
        );
        segments = segmentsNow();
        for (
            let j = Math.max(0, at - 2);
            j <= Math.min(at + 2, kept.length - 1);
            j++
        )
            measure(j, segments[j]!);
    }
    return kept.map((k) => ({ at: run[k]!, tension: SMOOTH }));
}
