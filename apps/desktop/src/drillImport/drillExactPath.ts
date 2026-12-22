/**
 * A drill's drawn walk as an exact path (ADR 0018): its straight legs and cubics as shapes, and a
 * timing key at each segment end. Unlike a route, it keeps the walk's curves and its pace,
 * pauses included. The writer stores routes until exact paths have storage; this is the
 * conversion it will switch to.
 */
import {
    EXACT_MIN_LENGTH,
    exactPieces,
    TICKS_PER_BEAT,
    type ExactKey,
    type ExactPath,
    type ExactShape,
} from "@openmarch/core";
import type { DrillPath, DrillPoint } from "@openmarch/drill-interop";

type XY = [number, number];

/**
 * `path` walked over `counts` counts, in canvas coordinates by `toCanvas`. A segment that goes
 * nowhere is a pause: no shape, just a key that stays in place while time passes. Segment ends
 * that fall within one tick of the one before are dropped (ticks must increase). A walk that
 * goes nowhere has no exact path (EP-6): null.
 *
 * An arc's `bend` is signed in the path's own axes, so it is negated when `toCanvas` reverses the
 * y direction (`flipsY`).
 */
export function drillPathToExact(
    path: DrillPath,
    counts: number,
    toCanvas: (p: DrillPoint) => XY,
    flipsY = false,
): ExactPath | null {
    const totalTicks = Math.round(counts * TICKS_PER_BEAT);
    const shapes: ExactShape[] = [];
    const keys: ExactKey[] = [{ tick: 0, u: 0 }];
    let from = toCanvas(path.from);
    let pieces = 0;
    for (const s of path.segments) {
        const to = toCanvas(s.to);
        const goes = Math.hypot(to[0] - from[0], to[1] - from[1]) > 1e-9;
        const bends =
            s.kind === "cubic" &&
            [toCanvas(s.c1), toCanvas(s.c2)].some(
                (c) => Math.hypot(c[0] - from[0], c[1] - from[1]) > 1e-9,
            );
        if (goes || bends) {
            if (s.kind === "line") {
                const last = shapes[shapes.length - 1];
                if (last?.kind === "points") last.points.push(to);
                else shapes.push({ kind: "points", points: [to] });
            } else if (s.kind === "arc") {
                shapes.push({
                    kind: "arc",
                    to,
                    bend: flipsY ? -s.bend : s.bend,
                });
            } else {
                shapes.push({
                    kind: "cubic",
                    c1: toCanvas(s.c1),
                    c2: toCanvas(s.c2),
                    to,
                });
            }
            pieces++;
        }
        const tick = Math.round(s.at * totalTicks);
        const previous = keys[keys.length - 1]!;
        if (tick > previous.tick) keys.push({ tick, u: pieces });
        // the first key stays at the start (EP-5); a later one takes the place reached
        else if (keys.length > 1) previous.u = pieces;
        from = to;
    }
    const last = keys[keys.length - 1]!;
    last.u = pieces;
    if (last.tick !== totalTicks) {
        if (last.tick < totalTicks) keys.push({ tick: totalTicks, u: pieces });
        else last.tick = totalTicks;
    }
    const exact: ExactPath = { v: 1, from: toCanvas(path.from), shapes, keys };
    const walked = shapes.length > 0 ? exactPieces(exact) : null;
    const length = walked?.reduce((n, p) => n + p.length, 0) ?? 0;
    return length >= EXACT_MIN_LENGTH ? exact : null;
}
