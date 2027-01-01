// cspell:words gpos
/**
 * The Horn/Equipment channel's bake rows for the window
 * (performer-behavior.md section 8.3), by name. A hold is a horn state or a
 * guard position (`HoldRef`); the hold's arm pose is the channel's default
 * row, so the Feet clips bake once whatever the marchers carry.
 *
 * | Row                                   | Bakes                                   | Plays                        |
 * | ------------------------------------- | --------------------------------------- | ---------------------------- |
 * | `hold:rifle:rifle.vertical`           | one hold, one sample                    | looping                      |
 * | `trans:trumpet:up>carry`              | two horn states' arm bones slerped      | once, stretched to the event |
 * | `gpos:rifle:up>rifle.vertical`        | `changeSample` per sample: a change to  | once, stretched to the event |
 * |                                       | or from a guard position, hands carried |                              |
 * | `work:rifle:rifle.toss:up>up:L4:h0:n6` | `sampleMove` per sample: a guard move,  | once, a count a count, from  |
 * |                                       | here a 6 in the air 4 counts, its       | its prep before the release  |
 * |                                       | height not nudged,                      |                              |
 * |                                       | from its prep to its catch, out of `up` |                              |
 * |                                       | and caught in `up`                      |                              |
 *
 * A sampled row (`gpos:`, `work:`) poses both arms and places the piece
 * from one `Hold` per sample (`armHoldOf`): the grip puts the prop bone at
 * the hold's instrument frame wherever the right hand is, so the same row
 * carries the piece in the hands and in the air, and the compose pass moves
 * all of it with the chest.
 *
 * A work row's name is everything it depends on: the family, the move, the
 * position the performer is in when it starts and the one it is caught in
 * or settles into (`from>to`: an event's `fromState` and `state`), the
 * length it plays at, its height's nudge step (`:h`, -2 to 2: all the
 * tempo changes about a row beyond its length), and then only when the event
 * has them: `:n` and a toss's number (two tosses of one length turn a
 * different number of times), and `:p` and the counts of prep a move right
 * behind another has time for (`work:rifle:rifle.toss:up>up:L2:h0:n2:p0`
 * leaves from the position itself). Performers who toss alike share a row.
 *
 * A long spin, such as one that keeps on until the next cue, plays the row
 * of a short one (`rowLength`), its middle loop over and over: each time
 * round, what plays is the same row a loop further back (`workBehind`).
 *
 * Any of a guard piece's rows but `trans:` may end in `/` and what the body
 * does under it (`core/guard/lowered.ts`): `hold:flag:up/kneel` is carry in
 * a kneel, and `hold:flag:up/stand~kneel@0+1` carry on the way down into it.
 */
import type * as THREE from "three";
import {
    TRANSITION_FRAMES,
    type ArmHold,
    type HornRowSpec,
} from "@/view3d/render/channelBake";
import { SAMPLES_PER_COUNT } from "@/view3d/render/bakeLayout";
import type { ChannelPlay } from "@/view3d/render/channelState";
import {
    holdId,
    type Hold,
    type HoldFamily,
} from "@/view3d/core/instruments/holds";
import {
    guardMoveById,
    guardMoveIn,
    holdOf,
    isHoldState,
    type HoldRef,
} from "@/view3d/core/guard";
import {
    airCounts,
    moveSpan,
    prepCounts,
    changeSample,
    rowBehind,
    rowLength,
    sampleMove,
    type MoveContext,
} from "@/view3d/core/guard/sample";
import {
    lowered,
    readBody,
    type LoweredSample,
    type Path,
    type UnderBody,
} from "@/view3d/core/guard/lowered";
import { poseOfHold } from "@/view3d/core/guard/pose";
import type { HornEvent } from "@/view3d/core/marchers/hornChannel";
import { isPosture } from "@/view3d/core/marchers/postures";
import { poseArms } from "./armPose";
import { handShapes, handsOfHold, type HandSample } from "./handGrip";
import { gripMatrix } from "./instrumentGeometry";

/** The bake row of a hold (`holdId`). */
export const holdRowName = (holdId: string) => `hold:${holdId}`;

/** The bake row of the transition from one hold to another. */
export const transitionRowName = (
    family: HoldFamily,
    from: HoldRef,
    to: HoldRef,
) => `trans:${family}:${from}>${to}`;

/** A number in a row name: to a thousandth, so close lengths share a row. */
const num = (x: number) => String(Math.round(x * 1000) / 1000);

/**
 * The bake row of guard move `move` (its id) played at `length` counts with
 * its height nudged `nudge` steps, out of position `from` and into `to`; a toss
 * thrown by its number at `turns`, and a move with less prep than its lead
 * with `prep` counts of it.
 */
export const workRowName = (
    family: HoldFamily,
    move: string,
    from: HoldRef,
    to: HoldRef,
    length: number,
    nudge: number,
    turns?: number,
    prep?: number,
) =>
    `work:${family}:${move}:${from}>${to}:L${num(length)}:h${Math.round(nudge) + 0}` +
    (turns === undefined ? "" : `:n${num(turns)}`) +
    (prep === undefined ? "" : `:p${num(prep)}`);

/** The bake row of a change from one hold to another where either is a guard position. */
export const changeRowName = (family: HoldFamily, from: HoldRef, to: HoldRef) =>
    `gpos:${family}:${from}>${to}`;

/** Whether a row is sampled pose by pose when it bakes: a work or a change row. */
export const isSampledRow = (name: string) =>
    name.startsWith("work:") || name.startsWith("gpos:");

/**
 * The row that takes `from` to `to`: a transition between two horn states,
 * a change (`changeRowName`) when either is a guard position.
 */
const betweenRowName = (family: HoldFamily, from: HoldRef, to: HoldRef) =>
    isHoldState(from) && isHoldState(to)
        ? transitionRowName(family, from, to)
        : changeRowName(family, from, to);

/** Whether a long spin's row may leave out loops: not where the body moves under it, which every loop would do again (`loweredEvents` cuts those short). */
const loops = ({ body }: HornEvent) => body === undefined || isPosture(body);

/**
 * The row of the move `event` plays, from the position the performer is in
 * at its start (`fromState`) into the one it is caught in or settles into
 * (`state`); `event.work` must be set.
 */
const workRowOf = (family: HoldFamily, event: HornEvent) => {
    const work = event.work!;
    const move = loops(event) ? guardMoveIn(work.move, family) : null;
    return workRowName(
        family,
        work.move,
        event.fromState ?? event.state,
        event.state,
        move ? rowLength(move, work.length) : work.length,
        work.nudge,
        work.turns,
        work.prep,
    );
};

/** How many counts behind `event`'s move its row is at count clock `count` (`rowBehind`): 0 but for a long spin. What {@link hornPlay} plays changes when this does. */
export function workBehind(event: HornEvent, count: number): number {
    const { work } = event;
    const move = work && loops(event) && guardMoveById(work.move);
    return move ? rowBehind(move, work.length, count - work.release) : 0;
}

/** Row `name` for a body that does `body` under it (`HornEvent.body`). */
const under = (name: string, body: string | undefined) =>
    body === undefined ? name : `${name}/${body}`;

/** The row `event` holds its position in: all of it, or a change of posture under it. */
const holdRowOf = (family: HoldFamily, event: HornEvent) =>
    under(holdRowName(holdId(family, event.state)), event.body);

/**
 * The arm pose of `hold` and the grip that puts the prop bone at its
 * instrument frame, wherever its right hand is: on the piece or off it.
 */
export function armHoldOf(skeleton: THREE.Skeleton, hold: Hold): ArmHold {
    const pose = poseArms(skeleton, hold);
    return {
        local: pose.local,
        grip: gripMatrix(skeleton, pose, hold),
        hands: handsOfHold(hold, pose),
    };
}

/** The arm pose and right-hand grip of a hold, for the bake. */
export function armHold(
    skeleton: THREE.Skeleton,
    family: HoldFamily,
    state: HoldRef,
): ArmHold {
    return armHoldOf(skeleton, holdOf(family, state));
}

interface Rows {
    row: number;
    frames: number;
    counts: number;
}

/**
 * What the channel plays for `event` at count clock `count`, which only a
 * long spin needs (`workBehind`):
 *
 * - a move: its work row once, a count of row per count. The row starts
 *   the move's prep before its release (its lead, or the shorter prep the
 *   event has time for), so count clock `c` shows the row
 *   `c - (release - prep)` counts in, whether or not the event runs to the
 *   row's end;
 * - a transition or change of position: its row once, stretched from the
 *   event's start to its click;
 * - else its hold row, looping. A change whose row isn't baked (yet), or
 *   that has no length, plays the hold too; a move then plays the hold it
 *   started from, so a position it settles into never shows early.
 *
 * Null when the hold row isn't baked either: the bones then follow the
 * Feet.
 */
export function hornPlay(
    event: HornEvent,
    family: HoldFamily,
    rows: Readonly<Record<string, Rows>>,
    count: number,
): ChannelPlay | null {
    const once = (r: Rows, rate: number, start: number): ChannelPlay => ({
        row: r.row,
        frames: r.frames,
        counts: r.counts,
        // clip time is count × rate + phase: zero at `start`
        phase: -start * rate,
        rate,
        once: true,
    });
    if (event.work) {
        const r = rows[under(workRowOf(family, event), event.body)];
        const move = guardMoveById(event.work.move);
        // a move cut down to nothing plays the hold
        if (r && move && event.to > event.from)
            return once(
                r,
                1,
                event.work.release -
                    prepCounts(move, event.work.prep) +
                    workBehind(event, count),
            );
    } else if (event.fromState !== null && event.to > event.from) {
        const name = betweenRowName(family, event.fromState, event.state);
        const r = rows[under(name, event.body)];
        if (r) return once(r, r.counts / (event.to - event.from), event.from);
    } else if (event.to > event.from) {
        // held along a change of posture
        const r = rows[holdRowOf(family, event)];
        if (r) return once(r, r.counts / (event.to - event.from), event.from);
    }
    const held = event.work ? (event.fromState ?? event.state) : event.state;
    const still = !event.work && event.to === event.from;
    const r =
        (still ? rows[holdRowOf(family, event)] : undefined) ??
        rows[holdRowName(holdId(family, held))];
    if (!r) return null;
    return {
        row: r.row,
        frames: r.frames,
        counts: r.counts,
        phase: 0,
        rate: 1,
        once: false,
    };
}

/**
 * How far the move of `events[at]` holds its silk in the plane the pole
 * turns in at count clock `count`, 0 to 1 (`GuardMove.silkInPlane`), and on
 * to 2 where it opens out there too (`GuardMove.silkOpens`), from
 * the release on (a move that isn't thrown: from its start). Right
 * behind another such move it goes on from what that one held: the silk is
 * in its plane already. No event before `first` counts (another piece's).
 */
export function silkInPlaneAt(
    events: readonly HornEvent[],
    at: number,
    count: number,
    first = 0,
): number {
    const { work, from } = events[at];
    const move = work && guardMoveById(work.move);
    const over = move?.silkInPlane;
    if (!work || !over) return 0;
    const follows = at > first && events[at - 1].to >= from - 1e-6;
    const held = follows ? silkInPlaneAt(events, at - 1, from, first) : 0;
    const since = Math.max(count - work.release, 0);
    if (!move.silkOpens) return Math.min(Math.min(held, 1) + since / over, 1);
    const flat = Math.max(1 - held, 0) * over;
    if (since < flat) return held + since / over;
    const open = Math.max(held - 1, 0) + (since - flat) / move.silkOpens;
    return 1 + Math.min(open, 1);
}

/**
 * The rows `events` play: hold, transition, change and work row names, in
 * `family`, or in the family an event names (an Equipment cue's piece, `HeldHornEvent`).
 * An event in no family (empty hands) plays no row.
 */
export function hornRowsOf(
    events: readonly (HornEvent & { family?: HoldFamily | null })[],
    family: HoldFamily | null,
): string[] {
    const out = new Set<string>();
    for (const e of events) {
        const f = e.family !== undefined ? e.family : family;
        if (!f) continue;
        out.add(holdRowName(holdId(f, e.state)));
        if (e.work) {
            out.add(under(workRowOf(f, e), e.body));
            // what it plays until its row is baked
            if (e.fromState !== null)
                out.add(holdRowName(holdId(f, e.fromState)));
        } else if (e.fromState !== null)
            out.add(under(betweenRowName(f, e.fromState, e.state), e.body));
        else if (e.body) out.add(holdRowOf(f, e));
    }
    return [...out];
}

/**
 * An id's part after its family: letters, digits, hyphens and underscores,
 * with more dots between ("toss.quad", "drop-spin_45"). Never ":" or ">",
 * which the row names split on.
 */
const ID_PART = "(?:\\.[A-Za-z0-9_-]+)";
/** A hold's name in a row name: a horn state ("up") or a guard position ("rifle.vertical"). */
const REF = `([A-Za-z]+${ID_PART}*)`;
const NUM = "([0-9]+(?:\\.[0-9]+)?)";
const HOLD_ROW = new RegExp(`^hold:([A-Za-z]+):${REF}$`);
const TRANSITION_ROW = new RegExp(`^trans:([A-Za-z]+):${REF}>${REF}$`);
const CHANGE_ROW = new RegExp(`^gpos:([A-Za-z]+):${REF}>${REF}$`);
const WORK_ROW = new RegExp(
    `^work:([A-Za-z]+):([A-Za-z]+${ID_PART}+):${REF}>${REF}:L${NUM}:h(-?[0-9]+)(?::n([0-9]+))?(?::p${NUM})?$`,
);

/**
 * A row sampled from `sample`, a pose per point `u` (0 to 1) of the row and
 * which hands have the piece there. How a hand is shaped at a point depends
 * on the points about it (`handShapes`), so the row's samples are all posed
 * when the bake first asks for one past the start.
 */
function sampledRow(
    name: string,
    skeleton: THREE.Skeleton,
    sample: (u: number) => Pick<HandSample, "hold" | "on">,
    ends: readonly [from: Hold, to: Hold],
    frames?: number,
    /** Every sample for what the body does under the row (`lowered`); none leaves them as they are. */
    lower: ((samples: LoweredSample[]) => Hold[]) | null = null,
): HornRowSpec {
    const last = frames ?? TRANSITION_FRAMES;
    let holds: ArmHold[] | null = null;
    const all = () => {
        const samples = Array.from({ length: last + 1 }, (_, i) =>
            sample(i / last),
        );
        const low = lower?.(samples);
        const posed = samples.map(({ hold: own, on }, i) => {
            const hold = low?.[i] ?? own;
            const pose = poseArms(skeleton, hold);
            const grip = gripMatrix(skeleton, pose, hold);
            return { hold, on, pose, grip };
        });
        // a position says more of its palms than a move's sample there
        const hands = handShapes(
            posed.map((p, i) => ({
                ...p,
                hold:
                    low || (i > 0 && i < last) ? p.hold : ends[i === 0 ? 0 : 1],
            })),
        );
        return posed.map(({ pose, grip }, i) => ({
            local: pose.local,
            grip,
            hands: hands[i],
        }));
    };
    const first = lower
        ? (holds = all())[0]
        : {
              ...armHoldOf(skeleton, sample(0).hold),
              hands: armHoldOf(skeleton, ends[0]).hands,
          };
    return {
        name,
        from: first,
        frames,
        at: (u) => (u === 0 ? first : (holds ??= all())[Math.round(u * last)]),
    };
}

/**
 * The spec of a work row: `sampleMove` at each sample, out of the name's
 * `from` position and into its `to`, at its number and prep when it has
 * them, a sample every 1 / `SAMPLES_PER_COUNT` of a count from the start
 * of the move's prep to its end (a toss's catch, the end of a spin's settle
 * count), the body doing `body` meanwhile. Null for a move that isn't
 * the family's, or a length that isn't one.
 */
function workRowSpec(
    name: string,
    skeleton: THREE.Skeleton,
    [, family, id, from, to, length, nudge, turns, prep]: RegExpExecArray,
    body: UnderBody | null,
): HornRowSpec | null {
    const move = guardMoveIn(id, family);
    if (!move || !(Number(length) > 0)) return null;
    // what is fixed for the row is looked up once, not per sample
    const ctx: MoveContext = {
        length: Number(length),
        nudge: Number(nudge),
        from: holdOf(move.family, from as HoldRef),
        to: holdOf(move.family, to as HoldRef),
    };
    if (turns !== undefined) ctx.turns = Number(turns);
    if (prep !== undefined) ctx.prep = Number(prep);
    const { lead, total } = moveSpan(move, ctx.length, ctx.prep);
    // whole samples: a length that isn't a whole count holds its last pose a moment longer
    const frames = Math.ceil(total * SAMPLES_PER_COUNT - 1e-6);
    return sampledRow(
        name,
        skeleton,
        (u) => sampleMove(move, ctx, (u * frames) / SAMPLES_PER_COUNT - lead),
        [ctx.from, ctx.to],
        frames,
        body
            ? (samples) =>
                  lowered(
                      move.family,
                      samples,
                      body.path,
                      move.air
                          ? [
                                lead * SAMPLES_PER_COUNT,
                                (lead + airCounts(move, ctx.length)) *
                                    SAMPLES_PER_COUNT,
                            ]
                          : null,
                      true,
                      body.shown,
                  )
            : null,
    );
}

/** The spec of a position held while the body does `path`: one sample in a posture, a row of them along a change. */
function loweredHoldSpec(
    name: string,
    skeleton: THREE.Skeleton,
    hold: Hold,
    path: Path,
): HornRowSpec {
    const { on } = poseOfHold(hold);
    if (typeof path === "string") {
        const [low] = lowered(hold.family, [{ hold, on }], path);
        return { name, from: armHoldOf(skeleton, low) };
    }
    return sampledRow(
        name,
        skeleton,
        () => ({ hold, on }),
        [hold, hold],
        undefined,
        (samples) => lowered(hold.family, samples, path),
    );
}

/** The bake spec of a row named as above, or null for another name. */
export function hornRowSpec(
    name: string,
    skeleton: THREE.Skeleton,
): HornRowSpec | null {
    const [plain, text] = name.split("/");
    const body = text === undefined ? null : readBody(text);
    if (text !== undefined && !body) return null;
    const path = body && body.path;
    const hold = HOLD_ROW.exec(plain);
    if (hold && path)
        return loweredHoldSpec(
            name,
            skeleton,
            holdOf(hold[1] as HoldFamily, hold[2] as HoldRef),
            path,
        );
    if (hold)
        return {
            name,
            from: armHold(skeleton, hold[1] as HoldFamily, hold[2] as HoldRef),
        };
    const tr = TRANSITION_ROW.exec(name);
    if (tr)
        return {
            name,
            from: armHold(skeleton, tr[1] as HoldFamily, tr[2] as HoldRef),
            to: armHold(skeleton, tr[1] as HoldFamily, tr[3] as HoldRef),
        };
    const change = CHANGE_ROW.exec(plain);
    if (change) {
        const family = change[1] as HoldFamily;
        const from = holdOf(family, change[2] as HoldRef);
        const to = holdOf(family, change[3] as HoldRef);
        // `changeSample` eases, so the row is sampled at an even pace
        return sampledRow(
            name,
            skeleton,
            (u) => changeSample(from, to, u),
            [from, to],
            undefined,
            path ? (samples) => lowered(family, samples, path) : null,
        );
    }
    const work = WORK_ROW.exec(plain);
    return work ? workRowSpec(name, skeleton, work, body) : null;
}
