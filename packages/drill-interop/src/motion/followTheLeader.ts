/**
 * Finds follow-the-leader groups from motion: marchers who walk one shared trail in a move, each
 * through the spots of those ahead of it. The `.3dz` marker record names no marker ahead, so
 * groups come only from the per-count positions and the drawn paths {@link fillPaths} fitted.
 *
 * A marcher is linked to the marcher ahead of it when its track passes that marcher's start,
 * walks on past it along that marcher's route, and the two walk one trail. Links chain tail to leader; a chain is kept as a group when its leader
 * turns (its move has a drawn path that is not a straight line) and every member walks the joined
 * trail forward, within {@link FIT_TOLERANCE_STEPS} at every count.
 */
import { arcCircle } from "@openmarch/schema";
import type {
    DrillFollowGroup,
    DrillGrid,
    DrillPath,
    DrillPoint,
    DrillSet,
    DrillTracks,
    DrillTrailPoint,
} from "../types";
import { FIT_TOLERANCE_STEPS } from "./fitMove";

/** How close, in steps, a follower's track must pass the start spot of the marcher ahead. */
export const FOLLOW_SPOT_TOLERANCE_STEPS = 0.1;

/** Chord sag, in steps, allowed when an arc is checked as a polyline. */
const ARC_CHECK_SAG_STEPS = 0.001;
/** Trail points closer than this, in source units, are one point. */
const SAME_POINT_UNITS = 1e-3;
/** Grid cell, in steps, for finding the start spots a track passes. */
const CELL_STEPS = 4;
/** Start spots tried, nearest along the track first, when linking a marcher to the one ahead. */
const MAX_LINK_TRIES = 4;

/** A position in steps (source units times steps per unit, per axis). */
type V = { x: number; y: number };

/** One stretch of a trail, in source units: a straight leg, or a circular arc when `bend` is set. */
type Piece = { from: DrillPoint; to: DrillPoint; bend?: number };

/** A marcher who could be a member in one move. */
interface Walker {
    id: string;
    /** The marcher's spot at the start of the move: its first sample, as the set records it. */
    start: DrillPoint;
    /** Every count's position over the move, in steps. */
    steps: V[];
    /** Its walk as trail pieces: its drawn path, or one straight leg. */
    pieces: Piece[];
    /** Its drawn path is not a straight line: it rounds a corner or a curve. */
    turns: boolean;
}

const dist = (a: V, b: V) => Math.hypot(a.x - b.x, a.y - b.y);

/** Closest point to `p` on segment `a`–`b`, at parameter `u` no less than `uMin`. */
function onSegment(p: V, a: V, b: V, uMin = 0): { u: number; d: number } {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const raw = len2 === 0 ? 0 : ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
    const u = Math.max(uMin, Math.min(1, raw));
    return { u, d: Math.hypot(p.x - a.x - u * dx, p.y - a.y - u * dy) };
}

/**
 * Fills `set.followTheLeader` on every set after the first. Mutates sets (never a point).
 * Every marker in `tracks` can be a member: pass only performers. Returns the groups found.
 */
export function fillFollowGroups(
    sets: DrillSet[],
    tracks: DrillTracks,
    grid: DrillGrid,
): number {
    const spu = { x: grid.stepsPerUnitX, y: grid.stepsPerUnitY };
    const geo = new Geometry(spu);
    let found = 0;
    for (let i = 1; i < sets.length; i++) {
        const set = sets[i]!;
        // a group needs a leader with a drawn path
        if (set.counts <= 0 || !set.paths) continue;
        const walkers = walkersOf(
            tracks,
            set.paths,
            sets[i - 1]!.startCount,
            set.startCount,
            geo,
        );
        if (![...walkers.values()].some((w) => w.turns)) continue;
        const groups = findGroups(walkers, geo);
        if (groups.length > 0) {
            set.followTheLeader = groups;
            found += groups.length;
        }
    }
    return found;
}

/** Every marker present and moving over counts `from`..`to`. */
function walkersOf(
    tracks: DrillTracks,
    paths: Record<string, DrillPath>,
    from: number,
    to: number,
    geo: Geometry,
): Map<string, Walker> {
    const walkers = new Map<string, Walker>();
    for (const [id, track] of Object.entries(tracks)) {
        const samples: DrillPoint[] = [];
        for (let c = from; c <= to; c++) {
            const p = track[c];
            if (!p) break;
            samples.push(p);
        }
        if (samples.length !== to - from + 1) continue;
        const steps = samples.map((p) => geo.steps(p));
        const start = samples[0]!;
        const end = samples[samples.length - 1]!;
        const first = steps[0]!;
        const last = steps[steps.length - 1]!;
        const path = paths[id];
        if (!path) {
            // straight and even (fillPaths drew nothing), or still
            if (dist(first, last) <= FIT_TOLERANCE_STEPS) continue;
            walkers.set(id, {
                id,
                start,
                steps,
                pieces: [{ from: start, to: end }],
                turns: false,
            });
            continue;
        }
        const pieces = geo.piecesOf(path, start);
        if (!pieces || pieces.length === 0) continue;
        const turns = steps.some(
            (p) => onSegment(p, first, last).d > FIT_TOLERANCE_STEPS,
        );
        walkers.set(id, { id, start, steps, pieces, turns });
    }
    return walkers;
}

/** The groups of one move, each member in at most one; the longest groups win. */
function findGroups(
    walkers: Map<string, Walker>,
    geo: Geometry,
): DrillFollowGroup[] {
    const next = linkAhead(walkers, geo);
    const behind = new Set(next.values());
    const candidates: { chain: Walker[]; pieces: Piece[] }[] = [];
    for (const tail of walkers.values()) {
        if (behind.has(tail.id) || !next.has(tail.id)) continue;
        const chain = [tail];
        const seen = new Set([tail.id]);
        for (
            let id = next.get(tail.id);
            id && !seen.has(id);
            id = next.get(id)
        ) {
            seen.add(id);
            chain.push(walkers.get(id)!);
        }
        collect(chain, geo, candidates);
    }
    candidates.sort((a, b) => b.chain.length - a.chain.length);
    const used = new Set<string>();
    const groups: DrillFollowGroup[] = [];
    for (const { chain, pieces } of candidates) {
        if (chain.some((w) => used.has(w.id))) continue;
        chain.forEach((w) => used.add(w.id));
        groups.push({
            performerIds: chain.map((w) => w.id),
            trail: geo.trailPoints(
                chain[0]!.start,
                pieces,
                new Set(chain.map((w) => w.start)),
            ),
        });
    }
    return groups;
}

/**
 * Keeps the chain (tail to leader) as a candidate group when it holds, else the parts on either
 * side of the first member that fails. The leader is the member nearest the front that turns: members
 * ahead of it walk straight and are left to walk on their own.
 */
function collect(
    chain: Walker[],
    geo: Geometry,
    out: { chain: Walker[]; pieces: Piece[] }[],
): void {
    let head = chain.length - 1;
    while (head >= 0 && !chain[head]!.turns) head--;
    if (head < 1) return;
    const members = chain.slice(0, head + 1);
    const check = geo.check(members);
    if (check.failAt < 0) {
        out.push({ chain: members, pieces: check.pieces });
        return;
    }
    collect(members.slice(0, check.failAt), geo, out);
    collect(members.slice(check.failAt + 1), geo, out);
}

/**
 * For each walker, the walker directly ahead of it: of the start spots its track passes within
 * {@link FOLLOW_SPOT_TOLERANCE_STEPS}, the first it reaches whose owner it follows on one trail.
 * Starts are found through a grid of cells, so each track meets only the starts near it.
 */
function linkAhead(
    walkers: Map<string, Walker>,
    geo: Geometry,
): Map<string, string> {
    const cells = new Map<string, Walker[]>();
    const cellOf = (x: number, y: number) =>
        `${Math.floor(x / CELL_STEPS)},${Math.floor(y / CELL_STEPS)}`;
    for (const w of walkers.values()) {
        const s = w.steps[0]!;
        const key = cellOf(s.x, s.y);
        cells.set(key, [...(cells.get(key) ?? []), w]);
    }
    const tol = FOLLOW_SPOT_TOLERANCE_STEPS;
    const next = new Map<string, string>();
    for (const a of walkers.values()) {
        const passed = new Map<Walker, number>();
        for (let k = 0; k + 1 < a.steps.length; k++) {
            const p = a.steps[k]!;
            const q = a.steps[k + 1]!;
            const consider = (b: Walker) => {
                if (b === a || passed.has(b)) return;
                const spot = b.steps[0]!;
                if (dist(spot, a.steps[0]!) <= tol) return;
                const { u, d } = onSegment(spot, p, q);
                if (d <= tol) passed.set(b, k + u);
            };
            const x0 = Math.floor((Math.min(p.x, q.x) - tol) / CELL_STEPS);
            const x1 = Math.floor((Math.max(p.x, q.x) + tol) / CELL_STEPS);
            const y0 = Math.floor((Math.min(p.y, q.y) - tol) / CELL_STEPS);
            const y1 = Math.floor((Math.max(p.y, q.y) + tol) / CELL_STEPS);
            // A segment covering more cells than there are walkers (a long jump, or a damaged
            // file's huge coordinates) checks every walker instead: never more work than that.
            if ((x1 - x0 + 1) * (y1 - y0 + 1) > walkers.size) {
                for (const b of walkers.values()) consider(b);
                continue;
            }
            for (let cx = x0; cx <= x1; cx++) {
                for (let cy = y0; cy <= y1; cy++) {
                    for (const b of cells.get(`${cx},${cy}`) ?? []) consider(b);
                }
            }
        }
        const ahead = [...passed.entries()]
            .sort((x, y) => x[1] - y[1])
            .slice(0, MAX_LINK_TRIES);
        for (const [b] of ahead) {
            if (geo.check([a, b]).failAt < 0) {
                next.set(a.id, b.id);
                break;
            }
        }
    }
    return next;
}

/** Trail geometry for one grid's steps per unit. */
class Geometry {
    constructor(private readonly spu: { x: number; y: number }) {}

    steps(p: DrillPoint): V {
        return { x: p.x * this.spu.x, y: p.y * this.spu.y };
    }

    /**
     * A drawn path as trail pieces starting at `start`: holds dropped, and straight legs that
     * run on in one line (a change of pace) joined. Null for a path with a cubic.
     */
    piecesOf(path: DrillPath, start: DrillPoint): Piece[] | null {
        const out: Piece[] = [];
        /** Inner points of the last straight run, which a joined leg must still pass. */
        let run: DrillPoint[] = [];
        let from = start;
        for (const s of path.segments) {
            if (s.kind === "cubic") return null;
            if (dist(this.steps(from), this.steps(s.to)) <= 1e-9) continue;
            const last = out[out.length - 1];
            if (s.kind === "arc") {
                out.push({ from, to: s.to, bend: s.bend });
                run = [];
            } else if (
                last &&
                last.bend === undefined &&
                [...run, from].every(
                    (p) =>
                        onSegment(
                            this.steps(p),
                            this.steps(last.from),
                            this.steps(s.to),
                        ).d <=
                        FIT_TOLERANCE_STEPS / 2,
                )
            ) {
                run.push(from);
                last.to = s.to;
            } else {
                out.push({ from, to: s.to });
                run = [];
            }
            from = s.to;
        }
        return out;
    }

    /**
     * Joins a chain's walks into one trail and checks it: each member's pieces up to the start
     * of the member ahead, then the leader's whole walk. `failAt` is the first member that
     * doesn't reach the start ahead, whose positions leave the trail or go back along it, or
     * that doesn't walk on past the start ahead by more than {@link FOLLOW_SPOT_TOLERANCE_STEPS}
     * (a marcher that stops on a spot another vacated is not following); -1 when all hold.
     */
    check(chain: Walker[]): { pieces: Piece[]; failAt: number } {
        const pieces: Piece[] = [];
        const trail = new CheckLine(this.steps(chain[0]!.start));
        /** How far along the trail, in steps, each member's spot ahead lies. */
        const spotAlong: number[] = [];
        for (let k = 0; k + 1 < chain.length; k++) {
            const cut = this.cutAt(chain[k]!.pieces, chain[k + 1]!.start);
            if (!cut) return { pieces, failAt: k };
            pieces.push(...cut);
            this.extend(trail, cut);
            spotAlong.push(trail.length);
        }
        const leader = chain[chain.length - 1]!.pieces;
        pieces.push(...leader);
        this.extend(trail, leader);
        const failAt = chain.findIndex((w, k) => {
            const reach = trail.walkForward(w.steps);
            if (reach === null) return true;
            return (
                k < spotAlong.length &&
                reach <= spotAlong[k]! + FOLLOW_SPOT_TOLERANCE_STEPS
            );
        });
        return { pieces, failAt };
    }

    /**
     * `pieces` up to the first place they pass `spot` (within the spot tolerance), the last
     * piece ending exactly on `spot`. Null when they never pass it.
     */
    private cutAt(pieces: Piece[], spot: DrillPoint): Piece[] | null {
        const tol = FOLLOW_SPOT_TOLERANCE_STEPS + FIT_TOLERANCE_STEPS;
        const p = this.steps(spot);
        for (let i = 0; i < pieces.length; i++) {
            const piece = pieces[i]!;
            const circle = this.circle(piece);
            let u: number;
            let d: number;
            if (!circle) {
                ({ u, d } = onSegment(
                    p,
                    this.steps(piece.from),
                    this.steps(piece.to),
                ));
            } else {
                ({ u, d } = this.onArc(p, piece, circle));
            }
            if (d > tol) continue;
            const head = pieces.slice(0, i);
            if (dist(this.steps(piece.from), p) <= 1e-9) return head;
            if (!circle) return [...head, { from: piece.from, to: spot }];
            const sweep = Math.abs(circle.sweep * u);
            const bend = Math.sign(piece.bend!) * (Math.tan(sweep / 4) / 2);
            return [
                ...head,
                Math.abs(bend) > 1e-9
                    ? { from: piece.from, to: spot, bend }
                    : { from: piece.from, to: spot },
            ];
        }
        return null;
    }

    private circle(piece: Piece) {
        if (piece.bend === undefined) return null;
        return arcCircle(
            [piece.from.x, piece.from.y],
            [piece.to.x, piece.to.y],
            piece.bend,
        );
    }

    /** The point at share `u` of an arc's sweep, in source units. */
    private arcAt(
        circle: NonNullable<ReturnType<typeof arcCircle>>,
        u: number,
    ): DrillPoint {
        const angle = circle.startAngle + circle.sweep * u;
        return {
            x: circle.center[0] + circle.radius * Math.cos(angle),
            y: circle.center[1] + circle.radius * Math.sin(angle),
        };
    }

    /** Closest point to `p` (steps) on an arc: its share of the sweep and distance in steps. */
    private onArc(
        p: V,
        piece: Piece,
        circle: NonNullable<ReturnType<typeof arcCircle>>,
    ): { u: number; d: number } {
        const c = { x: p.x / this.spu.x, y: p.y / this.spu.y };
        const raw = Math.atan2(c.y - circle.center[1], c.x - circle.center[0]);
        // angle from the start in the sweep's direction, 0 to 2π
        const turn = 2 * Math.PI;
        const rel =
            ((((raw - circle.startAngle) * Math.sign(circle.sweep)) % turn) +
                turn) %
            turn;
        const candidates = [
            { u: 0, at: piece.from },
            { u: 1, at: piece.to },
        ];
        if (rel <= Math.abs(circle.sweep)) {
            const u = rel / Math.abs(circle.sweep);
            candidates.push({ u, at: this.arcAt(circle, u) });
        }
        let best = { u: 0, d: Infinity };
        for (const { u, at } of candidates) {
            const d = dist(p, this.steps(at));
            if (d < best.d) best = { u, d };
        }
        return best;
    }

    /** Adds pieces to a check line, arcs split finely enough to check against. */
    private extend(line: CheckLine, pieces: Piece[]): void {
        for (const piece of pieces) {
            const circle = this.circle(piece);
            if (circle) {
                const radius = circle.radius * Math.max(this.spu.x, this.spu.y);
                const step = Math.sqrt((8 * ARC_CHECK_SAG_STEPS) / radius);
                const n = Math.min(
                    4096,
                    Math.max(1, Math.ceil(Math.abs(circle.sweep) / step)),
                );
                for (let k = 1; k < n; k++) {
                    line.add(this.steps(this.arcAt(circle, k / n)));
                }
            }
            line.add(this.steps(piece.to));
        }
    }

    /**
     * The trail as the model stores it: its start, then each piece's end, with points sampled
     * along each arc marked smooth (more on longer arcs, as the importer draws routes). A
     * piece's end is smooth where an arc runs into another arc. `pinned` points (member starts)
     * are kept exactly when a neighbor lands on the same spot.
     */
    trailPoints(
        start: DrillPoint,
        pieces: Piece[],
        pinned: Set<DrillPoint>,
    ): DrillTrailPoint[] {
        const out: DrillTrailPoint[] = [];
        const outPinned: boolean[] = [];
        const push = (p: DrillPoint, smooth: boolean, pin: boolean) => {
            const point: DrillTrailPoint = smooth
                ? { x: p.x, y: p.y, smooth: true }
                : { x: p.x, y: p.y };
            const last = out[out.length - 1];
            if (
                last &&
                Math.hypot(last.x - p.x, last.y - p.y) <= SAME_POINT_UNITS
            ) {
                if (pin && !outPinned[out.length - 1]) {
                    out[out.length - 1] = point;
                    outPinned[out.length - 1] = true;
                }
                return;
            }
            out.push(point);
            outPinned.push(pin);
        };
        push(start, false, true);
        pieces.forEach((piece, i) => {
            const circle = this.circle(piece);
            if (circle) {
                const length =
                    circle.radius *
                    Math.abs(circle.sweep) *
                    Math.max(this.spu.x, this.spu.y);
                const count = Math.max(2, Math.min(16, Math.ceil(length / 2)));
                for (let k = 1; k < count; k++) {
                    push(this.arcAt(circle, k / count), true, false);
                }
            }
            const joinsArc =
                circle !== null && pieces[i + 1]?.bend !== undefined;
            push(piece.to, joinsArc, pinned.has(piece.to));
        });
        return out;
    }
}

/** A trail as a polyline in steps, with the length along it at each vertex. */
class CheckLine {
    private readonly points: V[];
    private readonly along: number[] = [0];

    constructor(start: V) {
        this.points = [start];
    }

    add(p: V): void {
        const last = this.points[this.points.length - 1]!;
        this.along.push(this.length + dist(last, p));
        this.points.push(p);
    }

    /** Length of the line so far, in steps. */
    get length(): number {
        return this.along[this.along.length - 1]!;
    }

    /**
     * How far along the line the last position lies, in steps, when every position lies within
     * {@link FIT_TOLERANCE_STEPS} of the line and none goes back along it (each is matched to
     * the nearest point at or after the one before); null otherwise.
     */
    walkForward(positions: V[]): number | null {
        const line = this.points;
        let j = 0;
        let uMin = 0;
        let reach = 0;
        for (const p of positions) {
            let matched = false;
            if (line.length === 1) {
                matched = dist(p, line[0]!) <= FIT_TOLERANCE_STEPS;
            }
            for (; !matched && j + 1 < line.length; j++, uMin = 0) {
                const { u, d } = onSegment(p, line[j]!, line[j + 1]!, uMin);
                if (d <= FIT_TOLERANCE_STEPS) {
                    uMin = u;
                    reach =
                        this.along[j]! +
                        u * (this.along[j + 1]! - this.along[j]!);
                    matched = true;
                    break;
                }
            }
            if (!matched) return null;
        }
        return reach;
    }
}
