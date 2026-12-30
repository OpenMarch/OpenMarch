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

/** The smallest turn kept, in radians (1°): below it, a chord and the way are the same */
const KEPT_MIN_TURN = Math.PI / 180;

/**
 * How much longer than straight the way between two marchers may be when others of the earlier
 * trail stood between them. A right angle is at most √2, so a line with a marcher left out still
 * keeps its corners, and a row picked across the arms of a snake doesn't walk back along them.
 */
const SKIP_DETOUR = 1.5;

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
        corners: wayCorners(trail, origins, endLine, KEPT_MIN_TURN),
        place: new Map(
            entry.members.map((m, q) => [
                m,
                {
                    q,
                    d: entry.endDist[q]!,
                    onWay: (entry.along?.straight[q] ?? 0) <= LINE_UP_TOLERANCE,
                },
            ]),
        ),
    };
}

/** `points` without those that lie on the straight line through their neighbours */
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
        out.push([p[0], p[1]]);
    });
    return out;
}

/**
 * The `path_params.lineUp` for a trail that `line` (marchers in line order, from either end)
 * starts at `beat`: the line they stand along, with the corners of the last trail that brought
 * them all there. Null when no corner lies between two of them, or they didn't come along one
 * trail in this order, so most trails store nothing. A marcher on a corner, or within
 * `LINE_UP_TOLERANCE` of it, already takes the line round it.
 */
export function lineUpToKeep(
    host: TimelineSnapshot,
    resolver: Reads,
    line: readonly number[],
    beat: Beat,
): XY[] | null {
    if (line.length < 2) return null;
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
        const points: XY[] = [stood[0]!.at];
        let kept = 0;
        for (let i = 1; i < stood.length; i++) {
            const a = stood[i - 1]!;
            const b = stood[i]!;
            const pa = a.place!;
            const pb = b.place!;
            // another order than the trail's: they stand in some other line now
            if (pb.q <= pa.q) return null;
            const corners =
                pa.onWay && pb.onWay
                    ? way.corners.filter(
                          (c) =>
                              c.d > pa.d + LINE_UP_TOLERANCE &&
                              c.d < pb.d - LINE_UP_TOLERANCE,
                      )
                    : [];
            if (
                corners.length > 0 &&
                pb.q - pa.q > 1 &&
                pb.d - pa.d > SKIP_DETOUR * dist(a.at, b.at)
            )
                return null;
            kept += corners.length;
            points.push(...corners.map((c) => c.at), b.at);
        }
        if (kept === 0) return null;
        // a slight corner close to its marchers may be straight enough to store nothing
        const simple = withoutStraight(points);
        return simple.length > 2 ? simple : null;
    }
    return null;
}
