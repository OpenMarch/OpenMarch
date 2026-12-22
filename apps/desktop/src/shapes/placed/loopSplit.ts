import { arcTool } from "../arc/arcTool";
import { makePath, type Segment } from "../geometry/path";
import { sameEllipse } from "../arc/arcGeometry";
import { isFilled } from "../line/lineFill";
import {
    isClosed,
    lineSegments,
    linePath,
    lineSpots,
    type LineParams,
    type LinePoint,
    type LineSpacing,
} from "../line/lineGeometry";
import { keptClose, lineBetween } from "../line/lineSplit";
import { lineTool } from "../line/lineTool";
import type { XY } from "../types";
import { intervalGroups } from "./boxSplit";
import type { PlacedBox } from "./placedBox";
import { FAR_REACHES, type Ring, type RingPieceLine } from "./ringSplit";

/**
 * A placed closed Line or Arc as a loop to cut (#1337, `ringSplit.ts`): its marchers in order
 * along its path, its gaps halfway between them along it, and each piece the open line along the
 * loop from its first marcher to its last, its stretches' types kept (an arc's piece turns its
 * share of the sweep) and its marchers where they stood: exactly on straight stretches, corners and
 * arcs, very nearly on a curve (`keptClose`, as an open line's split). Only a closed line in
 * Outline is cut: a filled one's pieces would be no shape. Everything here is pure.
 */

/** How far apart two spots may be and count as the same, in field units (`ON_SPOT`) */
const SAME = 0.01;

const same = (a: XY, b: XY) =>
    Math.abs(a.x - b.x) <= SAME && Math.abs(a.y - b.y) <= SAME;

/** Whether `box` is a closed Line, Curve or Arc */
export const isClosedLineBox = (box: PlacedBox): box is PlacedBox<LineParams> =>
    (box.kind === lineTool || box.kind === arcTool) &&
    isClosed(box.params as LineParams);

/** Whether point `p` is inside the polygon `poly` (even-odd) */
function inside(poly: readonly XY[], p: XY): boolean {
    let isIn = false;
    const isAbove = (q: XY) => q.y > p.y;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const a = poly[i]!;
        const b = poly[j]!;
        if (
            isAbove(a) !== isAbove(b) &&
            p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x
        )
            isIn = !isIn;
    }
    return isIn;
}

/** How many points round the loop its inside is told from */
const OUTLINE_SAMPLES = 128;

/** Placed closed line `box` as a loop to cut, its marchers in order along it; null where it can't be cut */
export function loopRing(box: PlacedBox<LineParams>): Ring | null {
    const p = box.params;
    const n = box.spots;
    if (!isClosed(p) || isFilled(p) || n < 2) return null;
    const path = linePath(p);
    const total = path.length;
    if (!(total > 0)) return null;
    const field = lineSpots(p, n);
    if (field.length !== n) return null;
    const along = field.map((q) => q.s ?? path.project(q));
    const order = field
        .map((_, i) => i)
        .sort((a, b) => along[a]! - along[b]! || a - b);
    const wrap = (s: number) => ((s % total) + total) % total;
    /** Where gap `g` starts along the loop, and how long it is */
    const gapSpan = (g: number) => {
        const a = along[order[g]!]!;
        const b = along[order[(g + 1) % n]!]!;
        const length = wrap(b - a) || total;
        return { a, length };
    };
    const gapMiddle = (g: number) => {
        const { a, length } = gapSpan(g);
        return wrap(a + length / 2);
    };
    /** The gap along-the-loop position `s` falls in: from a marcher up to the next */
    const gapOfAlong = (s: number) => {
        for (let g = 0; g < n; g++) {
            const { a, length } = gapSpan(g);
            if (wrap(s - a) < length) return g;
        }
        return n - 1;
    };
    const outline = Array.from({ length: OUTLINE_SAMPLES }, (_, i) =>
        path.at((total * i) / OUTLINE_SAMPLES),
    );
    const nudge = Math.max(1e-3, total * 1e-3);
    const gapOut = (g: number): XY => {
        const s = gapMiddle(g);
        const before = path.at(wrap(s - nudge));
        const after = path.at(wrap(s + nudge));
        const t = { x: after.x - before.x, y: after.y - before.y };
        const length = Math.hypot(t.x, t.y) || 1;
        const normal = { x: -t.y / length, y: t.x / length };
        const at = path.at(s);
        const test = { x: at.x + normal.x * nudge, y: at.y + normal.y * nudge };
        return inside(outline, test) ? { x: -normal.x, y: -normal.y } : normal;
    };
    return {
        field,
        order,
        gapPoint: (g) => path.at(gapMiddle(g)),
        gapOut,
        offLoop(at) {
            const on = path.at(path.project(at));
            return Math.hypot(at.x - on.x, at.y - on.y);
        },
        gapAt(at, reach) {
            const s = path.project(at);
            const on = path.at(s);
            const g = gapOfAlong(s);
            // Outside, up to a reach and half a gap off it; inside, only a reach in, as a
            // circle's inside is no gap's
            const room = inside(outline, at)
                ? reach
                : reach + gapSpan(g).length / 2;
            return Math.hypot(at.x - on.x, at.y - on.y) <= room + SAME
                ? g
                : null;
        },
        aimAt(at, from, reach) {
            const s = path.project(at);
            const on = path.at(s);
            if (Math.hypot(at.x - on.x, at.y - on.y) > FAR_REACHES * reach)
                return null;
            const g = gapOfAlong(s);
            return g === from ? null : g;
        },
        piece: (at) => loopPiece(p, total, at, path.project),
    };
}

/**
 * The closed line `p` as an open line twice round from its first point, so any run along the
 * loop, across where it closes, lies along it from where the run starts; with a point more at
 * either end, so a curve's stretches bend there as the loop's do (an open curve's end stretches
 * bend on their own). `offset` is how far along it the loop's first point is.
 */
function twiceRound(p: LineParams): { line: LineParams; offset: number } {
    const {
        closed: _closed,
        distribution: _distribution,
        rows: _rows,
        ...rest
    } = p;
    const m = p.points.length;
    const { bend: _bend, ellipse: _ellipse, ...after } = p.points[1 % m]!;
    const line: LineParams = {
        ...rest,
        points: [
            p.points[m - 1]!,
            ...p.points,
            ...p.points,
            p.points[0]!,
            after,
        ],
    };
    const offset = makePath(lineSegments(line).slice(0, 1)).length;
    return { line, offset };
}

/** How each interval of a run of spots measures, as `p` measures them, along the path or straight */
function gapsOf(
    p: LineParams,
    at: readonly XY[],
    along: readonly number[],
): number[] | null {
    if (p.measured === undefined)
        return along.slice(1).map((s, i) => s - along[i]!);
    if (p.measured === "straight")
        return at
            .slice(1)
            .map((q, i) => Math.hypot(q.x - at[i]!.x, q.y - at[i]!.y));
    return null;
}

/**
 * The open piece of closed line `p` through its spots `at`, in order along the loop: the loop from
 * the first to the last, laid out with the line's spacing as the run has it. Exact on straight
 * stretches, corners and arcs; a curve's piece is kept close (`keptClose`), its marchers settling
 * on it. Null where no layout lands on the spots of a piece with no curve.
 */
function loopPiece(
    p: LineParams,
    total: number,
    at: readonly XY[],
    project: (q: XY) => number,
): RingPieceLine | null {
    const { line: unrolled, offset } = twiceRound(p);
    const start = project(at[0]!);
    // Each spot's place along the open line, from the start of the run on
    const along = at.map((q) => {
        const s = project(q);
        return s < start - 1e-9 ? s + total : s;
    });
    const end = along.at(-1)!;
    if (!(end > start)) return null;
    const shape = joinedArcs(
        withoutDoubles(lineBetween(unrolled, offset + start, offset + end)),
    );
    const gaps = gapsOf(p, at, along);
    const tries: LineParams[] = [{ ...shape, spacing: { mode: "fit" } }];
    if (gaps) {
        const keep: LineSpacing = {
            mode: "keep",
            groups: intervalGroups(gaps),
        };
        tries.push({ ...shape, spacing: keep });
        // Its marchers where they stand along it, the intervals running round its corners: a
        // piece whose ends fall partway along a side shares the loop's marchers out unevenly
        tries.push({ ...shape, spacing: keep, corners: false });
    }
    const landed = (line: LineParams): RingPieceLine | null => {
        const laid = lineSpots(line, at.length);
        if (laid.length !== at.length) return null;
        const taken = new Set<number>();
        const slots: number[] = [];
        for (const q of at) {
            const slot = laid.findIndex((l, i) => !taken.has(i) && same(l, q));
            if (slot < 0) return null;
            taken.add(slot);
            slots.push(slot);
        }
        return { line, slots, laid };
    };
    for (const line of tries) {
        const found = landed(line);
        if (found) return found;
    }
    // Marchers no spacing shares out as they stand (a side with none in its middle beside sides
    // with one), or on a curve, which a piece can't bend exactly as the loop did at its new ends:
    // a point holding each marcher, where it stands, smooth on a curve
    if (!shape.points.some((q) => q.bend)) {
        const found = landed(everyMarcherHeld(shape, at));
        if (found) return found;
    }
    // A curve's piece can't bend exactly as the loop did at its new ends: kept close, its marchers
    // settling onto it in order, as a cut open line's are
    if (!shape.points.some((q) => q.tension > 0)) return null;
    const piecePath = makePath(
        lineSegments({ ...shape, spacing: { mode: "fit" } }),
    );
    const line = keptClose(
        { ...shape, spacing: { mode: "fit" } },
        at,
        piecePath.project,
    );
    const laid = lineSpots(line, at.length);
    if (laid.length !== at.length) return null;
    return { line, slots: at.map((_, i) => i), laid };
}

/** How far round an arc or ellipse segment turns; nothing for any other */
const sweepOf = (seg: Segment): number => ("sweep" in seg ? seg.sweep : 0);

/** Whether `a` and then `b` run on the same circle or ellipse, turning the same way */
function oneArc(a: Segment, b: Segment): boolean {
    const near = (x: number, y: number) =>
        Math.abs(x - y) <= 1e-6 * Math.max(1, Math.abs(x));
    const sameCenter = (p: XY, q: XY) =>
        Math.hypot(p.x - q.x, p.y - q.y) <= 1e-6;
    if (a.type === "arc" && b.type === "arc")
        return (
            Math.sign(a.sweep) === Math.sign(b.sweep) &&
            sameCenter(a.center, b.center) &&
            near(a.r, b.r)
        );
    if (a.type === "ellipse" && b.type === "ellipse")
        return (
            Math.sign(a.sweep) === Math.sign(b.sweep) &&
            sameCenter(a.center, b.center) &&
            near(a.rx, b.rx) &&
            near(a.ry, b.ry)
        );
    return false;
}

/**
 * `line` with each run of arcs on one circle or ellipse, turning one way and holding no marcher between them,
 * as one arc: a piece of an Arc closed round to a whole circle is then an Arc again
 */
function joinedArcs(line: LineParams): LineParams {
    const segments = lineSegments(line);
    const points = [...line.points];
    for (let i = points.length - 2; i >= 1; i--) {
        const a = segments[i - 1];
        const b = segments[i];
        const q = points[i]!;
        if (
            !a ||
            !b ||
            q.marcher === true ||
            !oneArc(a, b) ||
            !sameEllipse(points[i - 1]!.ellipse, q.ellipse)
        )
            continue;
        const bend = (points[i - 1]!.bend ?? 0) + (q.bend ?? 0);
        if (Math.abs(bend) >= 360) continue;
        points[i - 1] = { ...points[i - 1]!, bend };
        points.splice(i, 1);
        segments.splice(i - 1, 2, {
            ...a,
            sweep: sweepOf(a) + sweepOf(b),
        } as Segment);
    }
    return points.length === line.points.length ? line : { ...line, points };
}

/**
 * Straight-sided `line` with a point holding a marcher at each of the spots `at` (in order along
 * it) that isn't one of its points already: laid out in Fit, its marchers are exactly there
 */
function everyMarcherHeld(line: LineParams, at: readonly XY[]): LineParams {
    const path = makePath(lineSegments(line));
    const kept = line.points.map((q) => ({
        // Only where a marcher stands: a corner or smooth point between holds none
        q: { ...q, marcher: at.some((spot) => same(q, spot)) },
        s: path.project(q),
    }));
    const added = at
        .filter((spot) => !line.points.some((q) => same(q, spot)))
        .map((spot) => ({ spot, s: path.project(spot) }));
    const sorted = kept.map((entry) => ({ ...entry, added: false }));
    for (const { spot, s } of added)
        sorted.push({
            q: { x: spot.x, y: spot.y, tension: 0, marcher: true },
            s,
            added: true,
        });
    sorted.sort((a, b) => a.s - b.s);
    // An added point is as smooth as the smoother of the points either side of it
    const points = sorted.map((entry, i) => {
        if (!entry.added) return entry.q;
        const before = sorted
            .slice(0, i)
            .reverse()
            .find((e) => !e.added)?.q;
        const after = sorted.slice(i + 1).find((e) => !e.added)?.q;
        return {
            ...entry.q,
            tension: Math.max(before?.tension ?? 0, after?.tension ?? 0),
            marcher: true,
        };
    });
    return { ...line, points, spacing: { mode: "fit" } };
}

/**
 * `line` with no point twice in a row: a piece ending right on a corner of the loop gets that corner
 * once as the corner and once as its end. The second's bend, which turns the stretch after, is kept.
 */
function withoutDoubles(line: LineParams): LineParams {
    const points: LinePoint[] = [];
    for (const q of line.points) {
        const last = points.at(-1);
        if (last && same(last, q)) {
            const { bend: _bend, ellipse: _ellipse, ...rest } = last;
            points[points.length - 1] = {
                ...rest,
                ...(q.bend !== undefined ? { bend: q.bend } : {}),
                ...(q.ellipse ? { ellipse: q.ellipse } : {}),
            };
            continue;
        }
        points.push(q);
    }
    return points.length === line.points.length ? line : { ...line, points };
}
