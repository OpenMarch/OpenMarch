/**
 * The line-up a new trail keeps (spec R-9″, ADR 0030; #1400). A line that stops part way round a
 * corner leaves the corner between two marchers. Followers walk the line-up, and a line-up drawn
 * straight from marcher to marcher would cut it, so a trail drawn from there stores the line the
 * marchers stand along (`path_params.lineUp`), read here from the trail that brought them.
 */
import {
    destinationsOf,
    dist,
    ftlDestination,
    ftlDestPath,
    LINE_UP_TOLERANCE,
    lineUpThrough,
    makeAlongTrail,
    makeTrail,
} from "./geom";
import { polylineCorners } from "./walkedPath";
import { wayCorners } from "./trailCorners";
import type {
    Beat,
    Resolver,
    TimelineSnapshot,
    TransitionRow,
    XY,
} from "./types";

/**
 * How far a corner between two marchers must be from the straight leg between them to be kept, in
 * field units: half a unit is about an inch, and cutting less than that can't be seen. A show with
 * a kept corner no longer opens in older versions, so it's only for a corner someone would cut.
 */
const KEPT_MIN_CUT = 0.5;

/** How far a line-up read back may be from the way it was read from, between two marchers */
const READ_BACK = 0.05;

/**
 * How much longer than straight the way between two marchers may be when others of the earlier
 * trail stood between them. A right angle is at most √2, so a line with a marcher left out still
 * keeps its corners, and a row picked across the arms of a snake doesn't walk back along them.
 */
const SKIP_DETOUR = 1.5;

/**
 * How far off the earlier trail's way someone left out may stand and still count as standing on it
 * but nudged, in field units: about a step
 */
const NUDGED = 12;

/** How far off straight a marcher's spot may be and not be stored as a bend, in field units */
const STRAIGHT = 0.01;

type Reads = Pick<Resolver, "ftlEntry" | "positionAt">;

const near = (a: XY, b: XY) => dist(a, b) <= LINE_UP_TOLERANCE;

/** The corners of trail `t`'s way, and each of its members' place on it (null: off it) */
function wayOf(host: TimelineSnapshot, resolver: Reads, t: TransitionRow) {
    const entry = resolver.ftlEntry(t.id);
    const origins = entry.members.map((m) => resolver.positionAt(m, t.start));
    const route =
        t.route == null ? null : (host.routes?.[t.route]?.geometry ?? null);
    const reverse = t.params?.reverse === true;
    const shape = t.dest == null ? undefined : host.shapes[t.dest];
    let endLine: XY[] | null = null;
    let trail;
    if (entry.along) trail = makeAlongTrail(origins, route, t.params?.lineUp);
    else {
        const path = ftlDestPath(t, host.shapes);
        trail = makeTrail(
            origins,
            t.params?.waypoints ?? [],
            ftlDestination(path, t.slots, reverse).walked,
            route,
            t.params?.lineUp,
        );
        const line = shape
            ? polylineCorners(shape)
            : destinationsOf(t, host.shapes);
        endLine = line && (reverse ? [...line].reverse() : line);
    }
    return {
        corners: wayCorners(trail, origins, endLine),
        place: new Map(
            entry.members.map((m, q) => [
                m,
                {
                    q,
                    d: entry.endDist[q]!,
                    /** How far from the way it ends */
                    off: entry.along?.straight[q] ?? 0,
                },
            ]),
        ),
    };
}

/** How far `p` is from the straight leg `a` to `b` */
function offLeg(p: XY, a: XY, b: XY): number {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l2 = dx * dx + dy * dy;
    const f =
        l2 > 0
            ? Math.max(
                  0,
                  Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2),
              )
            : 0;
    return dist(p, [a[0] + dx * f, a[1] + dy * f]);
}

const lengthOf = (points: readonly XY[]): number =>
    points.slice(1).reduce((d, p, i) => d + dist(points[i]!, p), 0);

/**
 * Whether a line standing at `spots` walks `legs` between its marchers with `kept` stored. It
 * doesn't when someone could stand on two parts of the way at once: just past a very sharp turn,
 * where it turns back along itself, or where it crosses itself.
 */
function readsBack(
    spots: readonly XY[],
    kept: readonly XY[],
    legs: readonly number[],
): boolean {
    const { points, at } = lineUpThrough(spots, kept);
    return legs.every(
        (want, i) =>
            Math.abs(lengthOf(points.slice(at[i]!, at[i + 1]! + 1)) - want) <=
            READ_BACK,
    );
}

/** `points`, the same ones, without those on the straight line through their neighbours */
function withoutStraight(points: readonly XY[]): XY[] {
    const out: XY[] = [];
    points.forEach((p, i) => {
        const a = out.at(-1);
        const b = points[i + 1];
        if (a && b) {
            const len = dist(a, b);
            const off =
                len > 0
                    ? Math.abs(
                          (b[0] - a[0]) * (p[1] - a[1]) -
                              (b[1] - a[1]) * (p[0] - a[0]),
                      ) / len
                    : Infinity;
            const between =
                (p[0] - a[0]) * (b[0] - p[0]) + (p[1] - a[1]) * (b[1] - p[1]);
            if (off <= STRAIGHT && between >= 0) return;
        }
        out.push(p);
    });
    return out;
}

/**
 * The line to store: `corners`, and from each the straight line on to the last of `points` along
 * it. The other spots of a bent line aren't stored: nobody would stand there once their marcher
 * leaves the move, and the rest would still go by them.
 */
function besideCorners(points: readonly XY[], corners: ReadonlySet<XY>): XY[] {
    return withoutStraight(points)
        .filter((_, i, line) =>
            [i - 1, i, i + 1].some((j) => line[j] && corners.has(line[j])),
        )
        .map(([x, y]) => [x, y]);
}

/**
 * The `path_params.lineUp` for a trail that `line` (marchers in line order, from either end)
 * starts at `beat`: the line they stand along, with the corners of the last trail that brought
 * them all there. Null when no corner lies between two of them, or they didn't come along one
 * trail in this order, so most trails store nothing. A marcher on a corner, or within
 * `LINE_UP_TOLERANCE` of it, already takes the line round it.
 */
export const lineUpToKeep = (
    host: TimelineSnapshot,
    resolver: Reads,
    line: readonly number[],
    beat: Beat,
): XY[] | null => readLineUp(host, resolver, line, beat).lineUp;

/**
 * `lineUpToKeep`, and whether it is `sure`: that the last trail that brought `line` there says it
 * all. It isn't when no trail can say (it was removed, someone has moved since, or they stand in
 * another order) or when it has a corner and one of them stands off its way, who may have stood
 * beside that corner.
 */
function readLineUp(
    host: TimelineSnapshot,
    resolver: Reads,
    line: readonly number[],
    beat: Beat,
): { lineUp: XY[] | null; sure: boolean } {
    const unknown = { lineUp: null, sure: false };
    if (line.length < 2) return unknown;
    const spots = line.map((m) => resolver.positionAt(m, beat));
    const earlier = Object.values(host.transitions)
        .filter((t) => t.style === "follow_the_leader" && t.end <= beat + 1e-9)
        .sort((a, b) => b.end - a.end || b.start - a.start || b.id - a.id);
    for (const t of earlier) {
        const targets = new Map(resolver.ftlEntry(t.id).targets);
        const stillThere = line.every((m, i) => {
            const spot = targets.get(m);
            return spot !== undefined && near(spot, spots[i]!);
        });
        if (!stillThere) continue;
        const way = wayOf(host, resolver, t);
        const stood = line.map((m, i) => ({
            place: way.place.get(m),
            at: spots[i]!,
        }));
        // someone in the move who didn't walk its trail
        if (stood.some((s) => !s.place)) continue;
        if (stood[0]!.place!.q > stood[1]!.place!.q) stood.reverse();
        const onWay = (s: (typeof stood)[number]) =>
            s.place!.off <= LINE_UP_TOLERANCE;
        const sure = way.corners.length === 0 || stood.every(onWay);
        // someone off the way isn't on the line kept: the others would go by their spot without them
        const points: XY[] = onWay(stood[0]!) ? [stood[0]!.at] : [];
        const legs: number[] = [];
        const kept = new Set<XY>();
        for (let i = 1; i < stood.length; i++) {
            const a = stood[i - 1]!;
            const b = stood[i]!;
            const pa = a.place!;
            const pb = b.place!;
            // another order than the trail's: they stand in some other line now
            if (pb.q <= pa.q) return unknown;
            const together = onWay(a) && onWay(b);
            // where someone between them, left out of the line, stands or was nudged from: a row
            // of a staggered form goes straight past the other row's spots
            const passed = [...way.place.values()].filter(
                (p) => p.q > pa.q && p.q < pb.q && p.off <= NUDGED,
            );
            let corners = way.corners
                .filter(
                    (c) =>
                        together &&
                        c.d > pa.d + LINE_UP_TOLERANCE &&
                        c.d < pb.d - LINE_UP_TOLERANCE &&
                        !passed.some(
                            (p) =>
                                Math.abs(p.d - c.d) <=
                                LINE_UP_TOLERANCE + p.off,
                        ),
                )
                .map((c) => c.at);
            if (
                corners.length > 0 &&
                pb.q - pa.q > 1 &&
                pb.d - pa.d > SKIP_DETOUR * dist(a.at, b.at)
            )
                return unknown;
            if (corners.every((c) => offLeg(c, a.at, b.at) <= KEPT_MIN_CUT))
                corners = [];
            legs.push(lengthOf([a.at, ...corners, b.at]));
            corners.forEach((c) => kept.add(c));
            points.push(...corners);
            if (onWay(b)) points.push(b.at);
        }
        if (kept.size === 0) return { lineUp: null, sure };
        const lineUp = besideCorners(points, kept);
        if (lineUp.length < 3) return { lineUp: null, sure };
        // only what reads back as it is, whichever end leads
        const at = stood.map((p) => p.at);
        return readsBack(at, lineUp, legs) &&
            readsBack([...at].reverse(), lineUp, [...legs].reverse())
            ? { lineUp, sure }
            : unknown;
    }
    return unknown;
}

/**
 * What a trail that stores `stored` keeps when it's drawn again: the line read afresh. When that
 * isn't sure, the stored one stays unless the fresh one takes the line, where it stands now, round
 * more corners, so drawing again never loses a corner that can still be kept.
 */
export function lineUpToRedraw(
    host: TimelineSnapshot,
    resolver: Reads,
    line: readonly number[],
    beat: Beat,
    stored: readonly XY[] | null,
): XY[] | null {
    const { lineUp, sure } = readLineUp(host, resolver, line, beat);
    if (sure || !stored) return lineUp;
    const spots = line.map((m) => resolver.positionAt(m, beat));
    const corners = (kept: readonly XY[] | null) =>
        lineUpThrough(spots, kept).points.length;
    return corners(lineUp) > corners(stored) ? lineUp : [...stored];
}

/** Whether a line standing at `spots` walks the same way with `a` kept as with `b` */
export function sameLineUpWalk(
    spots: readonly XY[],
    a: readonly XY[] | null,
    b: readonly XY[] | null,
): boolean {
    const p = lineUpThrough(spots, a).points;
    const q = lineUpThrough(spots, b).points;
    return (
        p.length === q.length && p.every((v, i) => dist(v, q[i]!) <= STRAIGHT)
    );
}
