/**
 * Guard equipment while the body isn't standing tall. The arms and the piece
 * ride the chest, so a lunge or a kneel (`core/marchers/postures.ts`) takes
 * them down with it, and two things have to give:
 *
 * - **The ground.** A flag in carry has its butt 4 in off the ground: drop
 *   the hips and the pole goes into the turf. The piece is held as much
 *   higher as keeps it clear ({@link CLEAR}), and the flag's hands slide
 *   down the pole, as real ones do when a performer kneels with one.
 * - **The air.** What has left the hands doesn't know the body moved. A toss
 *   thrown standing and caught in a kneel falls to where the hands will be,
 *   on one arc, instead of dropping as the hips do.
 *
 * An event of the Horn/Equipment channel that plays in a posture carries the
 * path the body takes meanwhile ({@link HornEvent.body}, written by
 * {@link loweredEvents}). It is part of the event's row name, and the row is
 * baked along it ({@link lowered}). Performers standing keep the rows they
 * have. Pure: no three.js.
 */
import type { Hold, HoldFamily } from "../instruments/holds";
import { add, dot, mul, sub, unit } from "../instruments/arm";
import type { Vec3 } from "../instruments/mesh";
import { guardMoveById } from "./index";
import { loopsLeftOut, moveSpan, prepCounts, SPIN_ENDS } from "./sample";
import type { HornEvent } from "../marchers/hornChannel";
import { postureMoveAt, type PostureMove } from "../marchers/posturePlan";
import {
    carriedBy,
    isPosture,
    leanTurn,
    poseBetween,
    poseOf,
    standingPoint,
    type BodyPose,
    type Posture,
} from "../marchers/postures";
import {
    axisAngle,
    compose,
    frameOf,
    instrumentOf,
    toBody,
    toFrame,
} from "./frame";
import type { Frame } from "./frame";
import type { GuardFamilyId, GuardMove } from "./move";
import { SHOULDER, holdOfPose, poseOfHold, type Side } from "./pose";
import { FOREARM, UPPER_ARM } from "../instruments/arm";
import { RIFLE_STATIONS, SWING_FLAG } from "../instruments/guard";

/** How near the ground a piece may come because the body went down, m. */
export const CLEAR = 0.07;

/** Each piece's two ends along its +Z from its origin, m. */
const ENDS: Record<GuardFamilyId, readonly [number, number]> = {
    flag: [-0.6, 1.23],
    rifle: [RIFLE_STATIONS[0].z, RIFLE_STATIONS[RIFLE_STATIONS.length - 1].z],
    sabre: [-0.2, 0.75],
    swingFlag: [-SWING_FLAG.butt, SWING_FLAG.pole - SWING_FLAG.butt],
    doubleSwingFlag: [-SWING_FLAG.butt, SWING_FLAG.pole - SWING_FLAG.butt],
};
const isGuard = (family: string | null): family is GuardFamilyId =>
    family !== null && Object.hasOwn(ENDS, family);

/** A part of a path: a change of posture from `at` of the way through the row, `over` of it long. */
interface Part {
    at: number;
    over: number;
    out: Posture;
    into: Posture;
}
/** The postures a row plays through: one all along, or changes in order. */
export type Path = Posture | readonly Part[];

const num = (x: number) => String(Math.round(x * 1e4) / 1e4);

/** The path from `from` to `to` (counts) as a row name says it; undefined for standing all along. */
function pathOver(
    moves: readonly PostureMove[],
    from: number,
    to: number,
): string | undefined {
    const parts: string[] = [];
    let i = Math.max(postureMoveAt(moves, from), 0);
    const held = moves[i] && moves[i].to <= from ? moves[i].into : "stand";
    for (; i < moves.length && moves[i].from < to - 1e-6; i++) {
        const m = moves[i];
        if (m.to <= from + 1e-6) continue;
        const span = to - from;
        parts.push(
            `${m.out}~${m.into}@${num((m.from - from) / span)}+${num((m.to - m.from) / span)}`,
        );
    }
    if (parts.length > 0) return parts.join(",");
    return held === "stand" ? undefined : held;
}

/**
 * {@link pathOver} for an event that shows only part of its row, a move cut
 * short by the next: the row has to end where the next one starts, so it
 * says which part shows, as shares of its length.
 */
function shownOver(
    moves: readonly PostureMove[],
    [start, end]: readonly [number, number],
    { from, to }: HornEvent,
): string | undefined {
    const path = pathOver(moves, start, end);
    const share = (c: number) =>
        Math.min(Math.max((c - start) / (end - start), 0), 1);
    const [a, b] = [share(from), share(to)];
    if (path === undefined || (a < 1e-3 && b > 1 - 1e-3)) return path;
    return `${path}!${num(a)}!${num(b)}`;
}

/** What a row name says the body does under it: its path, and the part of the row that shows. */
export interface UnderBody {
    path: Path;
    shown: readonly [from: number, to: number];
}

/** The text of `HornEvent.body` read back; null for one that isn't. */
export function readBody(text: string): UnderBody | null {
    const [words, a = "0", b = "1", more] = text.split("!");
    const path = readPath(words);
    const shown = [Number(a), Number(b)] as const;
    return path && more === undefined && shown[0] < shown[1]
        ? { path, shown }
        : null;
}

const PART = /^([A-Za-z\d]+)~([A-Za-z\d]+)@(-?[\d.]+)\+([\d.]+)$/;

/** {@link pathOver}'s text read back; null for one that isn't. */
export function readPath(text: string): Path | null {
    if (isPosture(text)) return text;
    const parts: Part[] = [];
    for (const part of text.split(",")) {
        const m = PART.exec(part);
        if (!m || !isPosture(m[1]) || !isPosture(m[2])) return null;
        parts.push({
            out: m[1],
            into: m[2],
            at: Number(m[3]),
            over: Number(m[4]),
        });
    }
    return parts;
}

/** The body `u` of the way along `path`. */
function bodyAt(path: Path, u: number): BodyPose {
    if (typeof path === "string") return poseOf(path);
    let now = path[0];
    for (const p of path) if (p.at <= u) now = p;
    return poseBetween(now.out, now.into, (u - now.at) / now.over);
}

/** Counts either side of a change in which a row's lifts differ from a held body's (`SPREAD`, there and back). */
const NEAR_CHANGE = 1;

/**
 * A long spin the body moves under, in pieces: where the body holds, the
 * spin with its middle loop over and over; about a change, the same spin
 * with the loops before and after left out, so a spin that keeps on all show
 * never plays a row as long as the show. Loops are alike, so a piece starts
 * that many of them later (`HornWork.release`).
 */
function longSpin<E extends HornEvent>(
    e: E,
    move: GuardMove,
    moves: readonly PostureMove[],
): E[] {
    const work = e.work!;
    const loop = move.loop!;
    const most = loopsLeftOut(move, work.length);
    const windows: { from: number; to: number; moves: PostureMove[] }[] = [];
    for (const m of moves) {
        if (m.to <= e.from + 1e-6 || m.from >= e.to - 1e-6) continue;
        const from = Math.max(m.from - NEAR_CHANGE, e.from);
        const to = Math.min(m.to + NEAR_CHANGE, e.to);
        const last = windows.at(-1);
        if (last && from <= last.to) {
            last.to = Math.max(last.to, to);
            last.moves.push(m);
        } else windows.push({ from, to, moves: [m] });
    }
    const out: E[] = [];
    const still = (from: number, to: number) => {
        if (to - from < 1e-6) return;
        const body = pathOver(moves, from, to);
        out.push({ ...e, from, to, ...(body ? { body } : {}) });
    };
    let at = e.from;
    for (const w of windows) {
        still(at, w.from);
        const left = (counts: number) =>
            Math.max(Math.floor((counts - SPIN_ENDS) / loop + 1e-9), 0);
        const before = Math.min(left(w.from - work.release), most);
        const after = Math.min(
            left(work.release + work.length - w.to),
            most - before,
        );
        const release = work.release + before * loop;
        const length = work.length - (before + after) * loop;
        const { lead, total } = moveSpan(move, length, work.prep);
        out.push({
            ...e,
            from: w.from,
            to: w.to,
            work: { ...work, release, length },
            body: pathOver(w.moves, release - lead, release - lead + total),
        });
        at = w.to;
    }
    still(at, e.to);
    return out;
}

/**
 * `events` with the path the body takes under each, for a performer whose
 * postures change as `moves`: a hold is cut where one starts or ends. The
 * same list for a performer who only stands. An event of another piece names
 * its own family.
 */
export function loweredEvents<E extends HornEvent>(
    events: readonly E[],
    family: HoldFamily | null,
    changes: readonly PostureMove[],
): readonly E[] {
    // (a rond de jambe leaves the body over the standing leg)
    const moves = changes.filter((m) => !m.rond);
    if (moves.length === 0) return events;
    return events.flatMap((e, i): E[] => {
        const own = (e as { family?: HoldFamily | null }).family;
        if (!isGuard(own === undefined ? family : own)) return [e];
        const move = e.work && guardMoveById(e.work.move);
        if (e.work && move) {
            const { total } = moveSpan(move, e.work.length, e.work.prep);
            const start = e.work.release - prepCounts(move, e.work.prep);
            if (
                loopsLeftOut(move, e.work.length) > 0 &&
                e.from <= start + 1e-6 &&
                e.to >= start + total - 1e-6
            )
                return longSpin(e, move, moves);
            const body = shownOver(moves, [start, start + total], e);
            return [body ? { ...e, body } : e];
        }
        if (e.to > e.from) {
            const body = pathOver(moves, e.from, e.to);
            return [body ? { ...e, body } : e];
        }
        const end = events[i + 1]?.from ?? Infinity;
        const out: E[] = [];
        const still = (from: number, body: string | undefined) => {
            if (from < end || out.length === 0)
                out.push({ ...e, from, to: from, ...(body ? { body } : {}) });
        };
        let at = e.from;
        let m = Math.max(postureMoveAt(moves, at), 0);
        const before = moves[m].to <= at ? moves[m].into : "stand";
        if (moves[m].to <= at) m++;
        if (!moves[m] || moves[m].from > at)
            still(at, before === "stand" ? undefined : before);
        for (; m < moves.length && moves[m].from < end; m++) {
            const from = Math.max(moves[m].from, at);
            const to = Math.min(moves[m].to, end);
            if (to <= from) continue;
            out.push({ ...e, from, to, body: pathOver(moves, from, to) });
            at = to;
            // held until the next, unless that follows at once
            if (moves[m + 1] && moves[m + 1].from <= at) continue;
            const { into } = moves[m];
            still(at, into === "stand" ? undefined : into);
        }
        return out;
    });
}

/** One point of a row before the body's path is applied. */
export interface LoweredSample {
    hold: Hold;
    on: Record<Side, boolean>;
}

/** Samples either side a lift is spread over: in a move, so a pole tip passing the ground doesn't jerk the hands; held, only as the hips go. */
const SPREAD = { works: 12, held: 2 } as const;
/** Samples the flag's hands take to go from sliding on the pole to working it, in a move. */
const GRIPS = 12;
/** A wrist this near the piece's line goes with it, and one this far doesn't, m. */
const NEAR = [0.2, 0.4] as const;
/** The most of its length an arm is reached out, m. */
const ARM = (UPPER_ARM + FOREARM) * 0.985;

const smooth = (x: number) => {
    const u = Math.min(Math.max(x, 0), 1);
    return u * u * (3 - 2 * u);
};

/** The lowest either end of a piece of `family` at `frame` is, m. */
const lowest = (family: GuardFamilyId, frame: Frame): number =>
    Math.min(...ENDS[family].map((z) => toBody(frame, [0, 0, z])[1]));

/** `frame` as the body carries it in `pose`, or `back` in the standing body's space. */
function carried(frame: Frame, pose: BodyPose, back = false): Frame {
    const { axis, angle } = leanTurn(pose.lean);
    const turn = axisAngle(axis, back ? -angle : angle);
    return {
        o: back ? standingPoint(pose, frame.o) : carriedBy(pose, frame.o),
        q: compose(turn, frame.q),
    };
}

/** Each sample's lift, `needs` spread over its neighbors: never less than it needs, and each end's own at the ends of what shows, samples `first` to `end`. */
function liftsOf(
    needs: readonly number[],
    spread: number,
    [first, end]: readonly [number, number],
): number[] {
    if (needs.length === 1) return [...needs];
    const at = (i: number) => {
        const k = Math.min(Math.floor(i), needs.length - 2);
        return needs[k] + (needs[k + 1] - needs[k]) * (i - k);
    };
    const [own, next] = [at(first), at(end)];
    const over = (list: readonly number[], i: number) =>
        list.slice(Math.max(i - spread, 0), i + spread + 1);
    const most = needs.map((_, i) => Math.max(...over(needs, i)));
    const even = most.map((_, i) => {
        const near = over(most, i);
        return near.reduce((a, b) => a + b, 0) / near.length;
    });
    const edge = Math.min(0.8 * spread, (end - first) / 2);
    return even.map((lift, i) => {
        const k = smooth((i - first) / edge);
        const l = smooth((end - i) / edge);
        const from = own + (lift - own) * k;
        return Math.max(needs[i], next + (from - next) * l);
    });
}

/**
 * The holds of `samples` for a body that goes along `path` (`readPath`)
 * meanwhile, still in the standing body's space: the row they make rides the
 * chest as every row does. `air` is where a toss leaves the hands and is
 * caught, as indexes into the samples; `works` a move, whose hands work the
 * piece in the middle rather than sliding on it; `shown` the part of the row
 * that plays (`UnderBody`).
 */
export function lowered(
    family: HoldFamily,
    samples: readonly LoweredSample[],
    path: Path,
    air: readonly [number, number] | null = null,
    works = false,
    shown: UnderBody["shown"] = [0, 1],
): Hold[] {
    if (!isGuard(family)) return samples.map((s) => s.hold);
    const last = Math.max(samples.length - 1, 1);
    const bodies = samples.map((_, i) => bodyAt(path, i / last));
    const frames = samples.map((s) => frameOf(s.hold.instrument));
    const world = frames.map((f, i) => carried(f, bodies[i]));
    if (air) {
        // on one arc from the hands it leaves to the hands it lands in: what the body took
        // it by at either end, shared out evenly in time, leaves a parabola a parabola
        const [a, b] = air;
        const [p, q] = [bodyAt(path, a / last), bodyAt(path, b / last)];
        for (
            let i = Math.max(Math.ceil(a), 0);
            i <= Math.min(b, samples.length - 1);
            i++
        ) {
            const u = (i - a) / (b - a);
            const by = (pose: BodyPose) =>
                sub(carriedBy(pose, frames[i].o), frames[i].o);
            const { axis, angle } = leanTurn([
                p.lean[0] + (q.lean[0] - p.lean[0]) * u,
                p.lean[1] + (q.lean[1] - p.lean[1]) * u,
            ]);
            world[i] = {
                o: add(frames[i].o, add(mul(by(p), 1 - u), mul(by(q), u))),
                q: compose(axisAngle(axis, angle), frames[i].q),
            };
        }
    }
    const ends = [shown[0] * last, shown[1] * last] as const;
    const over = Math.min(GRIPS, (ends[1] - ends[0]) / 2);
    const lifts = liftsOf(
        world.map((f) => Math.max(CLEAR - lowest(family, f), 0)),
        works ? SPREAD.works : SPREAD.held,
        ends,
    );
    return samples.map((s, i) => {
        const up: Vec3 = [0, lifts[i], 0];
        const frame = carried(
            { o: add(world[i].o, up), q: world[i].q },
            bodies[i],
            true,
        );
        const grips = works
            ? smooth(Math.min(i - ends[0], ends[1] - i) / over)
            : 0;
        return held(family, s, frames[i], frame, grips);
    });
}

/** `sample`'s hold with its piece at `to` instead of `from`: `grips`, 0 to 1, is how firmly the flag's hands keep their places on the pole. */
function held(
    family: GuardFamilyId,
    { hold, on }: LoweredSample,
    from: Frame,
    to: Frame,
    grips: number,
): Hold {
    const moved = sub(to.o, from.o);
    if (Math.hypot(...moved) < 1e-6) return hold;
    const pose = poseOfHold(hold);
    const along = unit(sub(toBody(to, [0, 0, 1]), to.o));
    const slide =
        family === "flag" ? mul(along, -dot(moved, along) * (1 - grips)) : null;
    for (const side of ["right", "left"] as const) {
        const { wrist } = pose[side];
        const [x, y] = toFrame(from, wrist);
        // a pair's left hand has a pole of its own, which goes as the right's does
        const pair = family === "doubleSwingFlag" && side === "left";
        const share =
            on[side] || pair
                ? 1
                : pose.free?.[side]
                  ? 0
                  : 1 -
                    smooth((Math.hypot(x, y) - NEAR[0]) / (NEAR[1] - NEAR[0]));
        const by = slide ? add(moved, slide) : moved;
        const shoulder = SHOULDER[side];
        const reach = sub(add(wrist, mul(by, share)), shoulder);
        const far = Math.hypot(...reach);
        // no further than the arm goes, nor than it was
        const most = Math.max(ARM, Math.hypot(...sub(wrist, shoulder)));
        pose[side] = {
            ...pose[side],
            wrist: add(shoulder, mul(reach, Math.min(most / far, 1))),
        };
    }
    const out = holdOfPose({ ...pose, frame: to }, hold);
    return { ...hold, ...out, instrument: instrumentOf(to) };
}
