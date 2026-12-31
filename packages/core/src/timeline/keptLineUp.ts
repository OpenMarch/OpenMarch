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

/** The smallest turn kept, in radians (1°): below it, a chord and the way are the same */
const KEPT_MIN_TURN = Math.PI / 180;

/**
 * A bend this sharp (65°) where marchers stood is a corner, also right beside another one, as in a
 * box. Below it, bends side by side that turn the same way are a line that stood in a curve: six in
 * a circle turn 60° each.
 */
const KEPT_SHARP_TURN = (65 * Math.PI) / 180;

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
        corners: wayCorners(
            trail,
            origins,
            endLine,
            KEPT_MIN_TURN,
            KEPT_SHARP_TURN,
        ),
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

/**
 * Whether the way turns back along itself at `p` (within 10° of a half turn): the spots after it
 * are then on both arms at once, and which one a marcher stands on can't be told
 */
function turnsBack(a: XY | undefined, p: XY, b: XY | undefined): boolean {
    if (!a || !b) return false;
    const ahead = (b[0] - p[0]) * (p[0] - a[0]) + (b[1] - p[1]) * (p[1] - a[1]);
    return ahead < -Math.cos(Math.PI / 18) * dist(a, p) * dist(p, b);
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
export const lineUpToKeep = (
    host: TimelineSnapshot,
    resolver: Reads,
    line: readonly number[],
    beat: Beat,
): XY[] | null => readLineUp(host, resolver, line, beat).lineUp;

/**
 * `lineUpToKeep`, and whether it is `sure`: that the last trail that brought `line` there says it
 * all. It isn't when no trail can say (it was removed, someone has moved since, or they stand in
 * another order) or when someone off that trail stands next to one of its corners.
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
        const points: XY[] = [stood[0]!.at];
        let kept = 0;
        let sure = true;
        for (let i = 1; i < stood.length; i++) {
            const a = stood[i - 1]!;
            const b = stood[i]!;
            const pa = a.place!;
            const pb = b.place!;
            // another order than the trail's: they stand in some other line now
            if (pb.q <= pa.q) return unknown;
            const onWay = pa.onWay && pb.onWay;
            // off the way, a corner right where someone would stand along it counts too
            const reach = onWay ? LINE_UP_TOLERANCE : -LINE_UP_TOLERANCE;
            const between = way.corners.filter(
                (c) => c.d > pa.d + reach && c.d < pb.d - reach,
            );
            if (!onWay && between.length > 0) sure = false;
            const corners = onWay ? between : [];
            if (
                corners.length > 0 &&
                pb.q - pa.q > 1 &&
                pb.d - pa.d > SKIP_DETOUR * dist(a.at, b.at)
            )
                return unknown;
            kept += corners.length;
            points.push(...corners.map((c) => c.at), b.at);
        }
        if (kept === 0) return { lineUp: null, sure };
        // a slight corner close to its marchers may be straight enough to store nothing
        const simple = withoutStraight(points);
        // two marchers on one spot, but for rounding, are no arm of a turn
        const apart: XY[] = [];
        for (const p of simple)
            if (!apart.length || !near(apart.at(-1)!, p)) apart.push(p);
        if (apart.some((p, i) => turnsBack(apart[i - 1], p, apart[i + 1])))
            return unknown;
        if (simple.length < 3) return { lineUp: null, sure };
        // a marcher where the way crosses itself may read on another pass, and no corner is walked
        if (lineUpThrough(spots, simple).points.length === spots.length)
            return unknown;
        return { lineUp: simple, sure };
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
