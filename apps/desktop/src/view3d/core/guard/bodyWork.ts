// cspell:words plié pliés
/**
 * What a performer's legs do about their tosses (docs/3d/guard/README.md,
 * "Body work"): the knees soften into a plié as the piece dips, push up
 * through the release and a little onto the balls of the feet, and give
 * again as the piece lands in the hands. The higher the toss, the more of
 * it; the lowest tosses are all arms.
 *
 * It is one number, the *give*: 0 standing tall, 1 the deepest plié
 * ({@link PLIE_DROP}), -1 as high on the balls of the feet as it goes
 * ({@link HEEL_RISE}). The Feet channel has one row a height class that runs
 * through all of it (`BODY_WORK_CLIP`, baked by `bodyWorkClip.ts`), so a give
 * is a place in that row. The chest rides the hips, and the arms and the
 * piece ride the chest; while the piece is up the give is next to nothing,
 * since the arc of a toss is the piece's own.
 *
 * Swing flags are heavy and never stop, so their performers go with them:
 * the *sway*, -1 to 1, is how far the hips shift toward the right or left
 * foot as the flag passes that side, the knees soft. It has a row of its own
 * (`SWAY_CLIP`) and never plays at once with a give.
 *
 * Only performers who stand still do it: a performer who marches has their
 * feet in the drill. A function of the count and the show's tempo alone.
 * Pure: no three.js.
 */
import type { HoldFamily } from "../instruments/holds";
import type { HornEvent } from "../marchers/hornChannel";
import {
    airCounts,
    prepCounts,
    rowBehind,
    rowLength,
    sampleMove,
} from "./sample";
import { guardMoveById, guardMoveIn, holdOf } from "./index";

/** The Feet row the give is a place in, by its base name (before the height class suffix). */
export const BODY_WORK_CLIP = "guardGive";

/** The Feet row the sway is a place in, named the same way. */
export const SWAY_CLIP = "guardSway";
/** The two ways the legs work, by their rows' base names. */
export type BodyWorkClip = typeof BODY_WORK_CLIP | typeof SWAY_CLIP;

/** The clip those rows are built from, by its base name. */
const STANDING_CLIP = "attention";

/** Which body work row `name` is, and the clip it is built from, of the same height class; null for any other row. */
export function bodyWorkSource(
    name: string,
): { kind: BodyWorkClip; standing: string } | null {
    for (const kind of [BODY_WORK_CLIP, SWAY_CLIP] as const)
        if (name.startsWith(kind))
            return { kind, standing: STANDING_CLIP + name.slice(kind.length) };
    return null;
}

/** Whether Feet row `name` is the standing clip, of any height class. */
export const isStanding = (name: string): boolean =>
    /^attention(-h\d+)?$/.test(name);

/** How far the hips drop in the deepest plié (m): the heels stay down. */
export const PLIE_DROP = 0.1;
/** How far the heels come up at a give of -1 (m). */
export const HEEL_RISE = 0.05;

/** How far the hips shift to one side at a sway of 1 (m), and how far they drop for the knees to stay soft. */
export const SWAY_SHIFT = 0.075;
export const SWAY_DROP = 0.03;

/** Where give `give` (or a sway) is in its row, 0 to 1; the row's end is left out, where a looping clip starts over. */
export const givePlace = (give: number): number =>
    Math.min(Math.max((give + 1) / 2, 0), 0.9999);

/** The show time of count clock `count`, seconds: legs give and push in seconds, through any change of tempo. */
export type SecondsAt = (count: number) => number;

/** One toss's body work, in seconds of show time. */
export interface TossGive {
    release: number;
    /** The catch; null for a toss cut short before it. */
    caught: number | null;
    /** From the start of the prep to the release. */
    prep: number;
    /** From the catch to the next toss's release at most. */
    room: number;
    /** The give at the bottom of the prep's plié, 0 to 1. */
    push: number;
    /** The give at the bottom of the catch's. */
    absorb: number;
}

const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1);
const smooth = (x: number) => {
    const u = clamp01(x);
    return u * u * (3 - 2 * u);
};

/** Time in the air (s) under which a toss is all arms, and from which the legs do all they can. */
const AIR_NONE = 0.45;
const AIR_FULL = 1.7;

/** How much of a plié a toss `air` seconds up takes, 0 to 1. */
export const effortOf = (air: number): number =>
    Math.sqrt(clamp01((air - AIR_NONE) / (AIR_FULL - AIR_NONE)));

/** The body work of a Horn/Equipment plan's tosses, in order. */
export function tossGives(
    events: readonly HornEvent[],
    secondsAt: SecondsAt,
): TossGive[] {
    const out: TossGive[] = [];
    for (const e of events) {
        const move = e.work && guardMoveById(e.work.move);
        if (!move?.air || !e.work) continue;
        // cut down to nothing, or cut before it's thrown
        if (e.to <= e.work.release) continue;
        const caughtOn = e.work.release + airCounts(move, e.work.length);
        const release = secondsAt(e.work.release);
        const caught = secondsAt(caughtOn);
        const effort = effortOf(caught - release);
        const last = out[out.length - 1];
        if (last && last.caught !== null)
            last.room = Math.min(last.room, release - last.caught);
        if (effort === 0) continue;
        out.push({
            release,
            caught: e.to < caughtOn - 1e-6 ? null : caught,
            prep:
                release -
                secondsAt(e.work.release - prepCounts(move, e.work.prep)),
            room: Infinity,
            push: effort,
            absorb: 0.8 * effort,
        });
    }
    return out;
}

/** The longest a prep's plié takes from standing to the release (s). */
const PREP_MAX = 0.95;
/** The push from the bottom of the plié to the release (s), and its most of a short prep. */
const PUSH_S = 0.3;
const PUSH_SHARE = 0.5;
/** A prep shorter than this (s) has no time for all of its plié. */
const PREP_WHOLE = 0.55;
/** How far the push goes on past standing, as a share of the plié, and when it is highest (s after the release). */
const FOLLOW = 0.5;
const FOLLOW_PEAK = 0.13;
/** When a catch's give is deepest (s after it), and how long until the performer stands tall again. */
const ABSORB_PEAK = 0.2;
const ABSORB_S = 1.15;

/** Rises from 0 to 1 at `peak`, softly from the first, and falls away: a knock and its recovery. */
const knock = (t: number, peak: number) => {
    if (t <= 0) return 0;
    const x = (t / peak) * Math.exp(1 - t / peak);
    return t < peak ? x * x : x;
};

/** What toss `g` asks of the legs before and just after its release, `t` seconds from it. */
function pushAt(g: TossGive, t: number): number {
    const prep = Math.min(g.prep, PREP_MAX);
    const depth = g.push * smooth(prep / PREP_WHOLE);
    if (depth === 0 || t <= -prep) return 0;
    if (t >= 0) {
        // gone well before the catch
        if (t >= AIR_NONE) return 0;
        const left = 1 - smooth(t / AIR_NONE);
        return -FOLLOW * depth * knock(t, FOLLOW_PEAK) * left;
    }
    const push = Math.min(PUSH_S, prep * PUSH_SHARE);
    if (t < -push) return depth * smooth((t + prep) / (prep - push));
    return depth * Math.cos(((t + push) / push) * (Math.PI / 2));
}

/** What it asks of them as the piece lands, `t` seconds after the catch. */
function absorbAt(g: TossGive, t: number): number {
    const over = Math.min(ABSORB_S, g.room);
    if (t <= 0 || t >= over) return 0;
    // less of it when the next toss leaves too soon to give and stand again
    const depth = g.absorb * smooth(over / ABSORB_S);
    return depth * knock(t, ABSORB_PEAK) * (1 - smooth((t / over - 0.4) / 0.6));
}

/** The give at show time `now` (s), -1 to 1, for a performer who stands through all of `gives`. */
export function giveAt(gives: readonly TossGive[], now: number): number {
    let down = 0;
    let up = 0;
    for (const g of gives) {
        const t = now - g.release;
        if (t < -PREP_MAX) break;
        const push = pushAt(g, t);
        const absorb = g.caught === null ? 0 : absorbAt(g, now - g.caught);
        // two at once (a catch into the next prep) go no deeper than the deepest
        for (const d of [Math.max(push, 0), absorb])
            down = 1 - (1 - down) * (1 - d);
        up = Math.min(up, push);
    }
    return Math.min(Math.max(down + up, -1), 1);
}

/** A stretch of swing flag work the hips go with. */
export interface Sway {
    from: number;
    to: number;
    /** Count clock of the first of `at`. */
    start: number;
    /** The sway every {@link SWAY_STEP} of a count, for the length of the move's row (`rowLength`). */
    at: Float32Array;
    /** How many counts behind the move its row is, `t` counts in (`rowBehind`): 0 but for a long spin. */
    behind: (t: number) => number;
}

/** What a performer's legs do over the show: their tosses' gives and their swing flags' sways. */
export interface BodyWork {
    gives: readonly TossGive[];
    sways: readonly Sway[];
    secondsAt: SecondsAt;
}

export const NO_BODY_WORK: BodyWork = {
    gives: [],
    sways: [],
    secondsAt: (count) => count,
};

/** Counts between a sway's samples. */
const SWAY_STEP = 1 / 16;
/** Counts either side a sway's sample averages: the hips follow the flag, they don't copy it. */
const SWAY_SMOOTH = 0.375;
/** The place along the pole (m from the grip) whose side the weight follows, and how far out it takes all of it. */
const POLE_OUT = 0.7;
const SWAY_FULL = 1;

/** The sways of moves played so far, by what they depend on. */
const swayCache = new Map<string, Float32Array>();
const SWAY_CACHE = 200;

/** The sway through the row `e`'s move plays, from its release: how far to a side its flag is, smoothed. */
function swayOf(e: HornEvent, family: HoldFamily): Float32Array | null {
    const work = e.work!;
    const move = guardMoveIn(work.move, family);
    if (!move) return null;
    const from = e.fromState ?? e.state;
    const length = rowLength(move, work.length);
    const key = [family, work.move, from, e.state, length].join("|");
    const have = swayCache.get(key);
    if (have) return have;
    const ctx = {
        length,
        from: holdOf(family, from),
        to: holdOf(family, e.state),
    };
    const side = (t: number) => {
        const { origin, bellAxis } = sampleMove(move, ctx, t).hold.instrument;
        return origin[0] + POLE_OUT * bellAxis[0];
    };
    const n = Math.ceil(length / SWAY_STEP) + 1;
    const raw = Array.from({ length: n }, (_, i) => side(i * SWAY_STEP));
    const w = Math.round(SWAY_SMOOTH / SWAY_STEP);
    const out = Float32Array.from(raw, (_, i) => {
        let sum = 0;
        for (let j = i - w; j <= i + w; j++)
            sum += raw[Math.min(Math.max(j, 0), n - 1)];
        return Math.min(Math.max(sum / (2 * w + 1) / SWAY_FULL, -1), 1);
    });
    if (swayCache.size >= SWAY_CACHE) swayCache.clear();
    swayCache.set(key, out);
    return out;
}

/** The count from `from` to `to` that comes at show time `seconds`; the nearer end when none does. */
function countBy(
    secondsAt: SecondsAt,
    from: number,
    to: number,
    seconds: number,
): number {
    let [a, b] = [from, Math.max(from, to)];
    for (let i = 0; i < 24; i++) {
        const mid = (a + b) / 2;
        if (secondsAt(mid) < seconds) a = mid;
        else b = mid;
    }
    return b;
}

/** The body work of a Horn/Equipment plan played with a piece of `family`; an event of another piece names its own. */
export function bodyWorkOf(
    events: readonly (HornEvent & { family?: HoldFamily | null })[],
    family: HoldFamily | null,
    secondsAt: SecondsAt,
): BodyWork {
    const gives = tossGives(events, secondsAt);
    const sways: Sway[] = [];
    for (const e of events) {
        const f = e.family !== undefined ? e.family : family;
        if (f !== "swingFlag" && f !== "doubleSwingFlag") continue;
        const move = e.work && guardMoveIn(e.work.move, f);
        if (!e.work || !move || move.air) continue;
        let from = Math.max(e.from, e.work.release);
        let to = Math.min(e.to, e.work.release + e.work.length);
        // the legs do one thing at a time: a toss's give before it and after it comes first
        for (const g of gives) {
            // in order: the rest begin after the flag's work is over
            if (g.release - PREP_MAX >= secondsAt(to)) break;
            const done =
                g.caught === null
                    ? g.release + AIR_NONE
                    : g.caught + Math.min(ABSORB_S, g.room);
            // over before it begins
            if (done <= secondsAt(from)) continue;
            if (g.release <= secondsAt(from) + 1e-9)
                from = Math.max(from, countBy(secondsAt, from, to, done));
            else
                to = Math.min(
                    to,
                    countBy(secondsAt, from, to, g.release - PREP_MAX),
                );
        }
        if (to <= from) continue;
        const at = swayOf(e, f);
        const { length, release: start } = e.work;
        if (at)
            sways.push({
                from,
                to,
                start,
                at,
                behind: (t) => rowBehind(move, length, t),
            });
    }
    return { gives, sways, secondsAt };
}

/** The sway at count clock `count`, -1 (to the right foot) to 1. */
export function swayAt(sways: readonly Sway[], count: number): number {
    for (let i = 0; i < sways.length; i++) {
        const s = sways[i];
        if (count < s.from) break;
        if (count >= s.to) continue;
        const t = count - s.start;
        const x = (t - s.behind(t)) / SWAY_STEP;
        const k = Math.min(Math.max(Math.floor(x), 0), s.at.length - 1);
        const next = Math.min(k + 1, s.at.length - 1);
        const here = s.at[k] + (s.at[next] - s.at[k]) * Math.min(x - k, 1);
        return here * standingShare(count, s.from, s.to);
    }
    return 0;
}

/** Whether there is any. */
export const hasBodyWork = (w: BodyWork): boolean =>
    w.gives.length > 0 || w.sways.length > 0;

/** What the legs do at `count`: which row, and the place in it, -1 to 1. 0 is standing in either. */
export function bodyWorkAt(
    work: BodyWork,
    count: number,
): { kind: BodyWorkClip; at: number } {
    const give = giveAt(work.gives, work.secondsAt(count));
    return give !== 0 || work.sways.length === 0
        ? { kind: BODY_WORK_CLIP, at: give }
        : { kind: SWAY_CLIP, at: swayAt(work.sways, count) };
}

/** Counts over which a performer eases into and out of body work where they come to rest or step off. */
const EDGE = 0.5;

/**
 * How much of their body work a performer does at `count` when they stand
 * from `from` to `to` (the same clock): all of it, but none as they come to
 * rest and as they step off.
 */
export const standingShare = (
    count: number,
    from: number,
    to: number,
): number => smooth((count - from) / EDGE) * smooth((to - count) / EDGE);
