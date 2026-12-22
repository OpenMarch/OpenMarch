/**
 * Fits a few smooth route points to a walk sampled one point per count, as the drill reader gives
 * a free curve: a route of a dozen smooth points is easier to edit than one corner per count, and
 * walks the same curve.
 */
import {
    ROUTE_ARC_SAMPLES,
    ROUTE_CUBIC_SAMPLES,
    routePath,
    routePolyline,
} from "@openmarch/core";

/** A canvas point, in pixels. */
export type XY = [number, number];

/** A route point: a corner, or smooth (`tension` 1) along a curve */
export interface PlannedRoutePoint {
    at: XY;
    tension?: number;
}

/** The most inner points a fitted route keeps; a walk that needs more keeps its corners. */
export const SMOOTH_ROUTE_MAX_POINTS = 12;

/**
 * Which samples a smooth route through them must keep, in walk order (indices into `samples`,
 * never the first or last), or null when more than {@link SMOOTH_ROUTE_MAX_POINTS} are needed.
 * Starts with none and adds the sample farthest from the route until every sample is within
 * `tolerancePx` of it.
 */
export function fitSmoothRouteIndices(
    samples: readonly XY[],
    tolerancePx: number,
): number[] | null {
    if (samples.length < 3) return [];
    const A = samples[0]!;
    const B = samples[samples.length - 1]!;
    const kept: number[] = [];
    for (;;) {
        const path = routePath(
            A,
            kept.map((i) => ({ at: samples[i]!, tension: 1 })),
            B,
        );
        const line = routePolyline(path);
        // Where each piece starts in the polyline; a sample between two kept points is measured
        // against their piece and the pieces either side, not the whole route
        const starts = [0];
        for (const piece of path.pieces) {
            starts.push(
                starts[starts.length - 1]! +
                    (piece.kind === "line"
                        ? 1
                        : piece.kind === "arc"
                          ? ROUTE_ARC_SAMPLES
                          : ROUTE_CUBIC_SAMPLES),
            );
        }
        const byPiece = path.V.length === kept.length + 2;
        let worst = 0;
        let worstAt = -1;
        let piece = 0;
        for (let i = 1; i + 1 < samples.length; i++) {
            while (piece < kept.length && kept[piece]! < i) piece++;
            const near = byPiece
                ? line.slice(
                      starts[Math.max(0, piece - 1)]!,
                      starts[Math.min(path.pieces.length, piece + 2)]! + 1,
                  )
                : line;
            const d = distanceToPolyline(samples[i]!, near);
            if (d > worst) {
                worst = d;
                worstAt = i;
            }
        }
        if (worst <= tolerancePx) return kept;
        if (kept.length >= SMOOTH_ROUTE_MAX_POINTS) return null;
        kept.push(worstAt);
        kept.sort((a, b) => a - b);
    }
}

/** The distance from `p` to the nearest point of a polyline. */
export function distanceToPolyline(
    p: Readonly<XY>,
    line: readonly Readonly<XY>[],
): number {
    if (line.length === 1)
        return Math.hypot(p[0] - line[0]![0], p[1] - line[0]![1]);
    let best = Infinity;
    for (let i = 0; i + 1 < line.length; i++) {
        const [ax, ay] = line[i]!;
        const [bx, by] = line[i + 1]!;
        const dx = bx - ax;
        const dy = by - ay;
        const len2 = dx * dx + dy * dy;
        const u =
            len2 === 0
                ? 0
                : Math.max(
                      0,
                      Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / len2),
                  );
        best = Math.min(
            best,
            Math.hypot(p[0] - ax - u * dx, p[1] - ay - u * dy),
        );
    }
    return best;
}
