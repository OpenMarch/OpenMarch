/**
 * What each performer holds over the show in the 3D View, from their
 * compiled Equipment (ADR 0015 D-3, D-6): which piece is in their hands from
 * which count, and the Horn/Equipment channel's events tagged with the piece
 * each one plays on.
 *
 * - Equipment cuts on its count: the piece swaps on that count's click, with
 *   no animation of the swap.
 * - When Equipment changes, Position returns to the new piece's default
 *   hold until its next event (D-3).
 * - A performer whose Equipment never leaves their section's usual piece
 *   gets nothing here, so a show without Equipment cues draws as before.
 * - The channel's guard moves and positions play only on a piece of their
 *   family: a move plays in the piece in hand at its release, and ends
 *   where an Equipment cue takes that piece away; a move its piece doesn't
 *   play (a flag spin for a swing flag) plays nothing. A swing flag and
 *   double swing flags play the same `swing.*` values, each its own way
 *   (`guardMoveIn`). A position that is one
 *   of the piece's horn states (the rifle's right flat is its "up") is
 *   named by that state, so changing to it changes nothing: a spin plays
 *   on through a hold that only renames the position it ends in
 *   (`throughSameHold`).
 * - A move's two positions, the one the performer is in at its start and
 *   the one it is caught in or settles into (`HornEvent.work`), are both
 *   named as its piece names them (a rifle toss out of "up" is caught in
 *   right flat, which is the rifle's "up": no new hold, and no new look);
 *   when that makes them one hold, nothing arrives. A position that
 *   arrives on the count the piece is swapped holds on the new piece from
 *   the swap.
 * - A toss cut by an Equipment cue while its piece is in the air ends on
 *   the swap; the catch position it would have held is the new piece's
 *   default.
 *
 * Pure: no three.js.
 */
import type { CueSegment, PerformerCarry } from "@openmarch/core";
import { carryForModel, type Carry } from "../instruments/catalog";
import { modelOfValue } from "@/cues/equipmentItems";
import { hold, HOLD_STATES, type HoldFamily } from "../instruments/holds";
import {
    guardMoveById,
    guardMoveIn,
    holdOf,
    isHoldState,
    type HoldRef,
} from "../guard";
import { moveSpan } from "../guard/sample";
import { DEFAULT_SILK_SHAPE, type SilkShapeId } from "../sizes/silkShapes";
import {
    performerCarryOf,
    quarterCountsIn,
    tossNudge,
    type HornEvent,
    type HornWork,
} from "./hornChannel";

/**
 * The piece a performer draws for the Equipment value `value` (fork #992's catalog), given
 * `base`, the piece their look carries (their section's): the item's own model, kept as `base`
 * when it is that model (so a show setting such as the sousaphone or a silk shape stays). Null
 * for nothing. A value without a model (a section without a catalog item, or one this build
 * doesn't know) falls back on what it counts as holding: `base` when that's the same kind.
 */
export function carryForValue(
    value: string | null,
    holds: PerformerCarry,
    base: Carry | null,
    flagOf?: FlagOf,
): Carry | null {
    if (holds === "none") return null;
    // One of the show's flags (fork #985): the 6 ft flag in its own silk shape, painted with its
    // own design
    const showFlag = value !== null ? flagOf?.(value) : undefined;
    if (showFlag !== undefined) {
        const flag = carryForModel("flag6");
        const shaped =
            showFlag.shape === DEFAULT_SILK_SHAPE
                ? flag
                : {
                      ...flag,
                      options: { ...flag.options, silkShape: showFlag.shape },
                  };
        return { ...shaped, artwork: showFlag.artwork };
    }
    const model = modelOfValue(value);
    if (model) {
        if (base && base.model === model) return base;
        // The section's own kind of flag or tuba stays as the show set it
        if (base && sameKind(base.model, model)) return base;
        return carryForModel(model);
    }
    if (base && performerCarryOf(base.family) === holds) return base;
    return null;
}

/** One of the show's flags as both views draw it: its silk shape and its design */
export interface ShowFlagCarry {
    readonly shape: SilkShapeId;
    /** Its Artwork's blob hash: the design, whatever else the show holds */
    readonly artwork: string;
}

/** The show's flag an Equipment value names, or undefined for another value */
export type FlagOf = (value: string) => ShowFlagCarry | undefined;

/** The show's flags by the Equipment value that hands each out, for `performerLook`. */
export function showFlagOf(
    flags: readonly { value: string; shape: SilkShapeId; artwork: string }[],
): FlagOf {
    const byValue = new Map(
        flags.map((f) => [f.value, { shape: f.shape, artwork: f.artwork }]),
    );
    return (value) => byValue.get(value);
}

/** The 6 ft flag and the tuba are the section default, which a show setting may swap. */
const sameKind = (a: string, b: string) =>
    (a === "contra" || a === "sousaphone") && b === "contra";

/** From count `from` on, the performer holds `carries[held]`. */
export interface HeldSpan {
    from: number;
    held: number;
}

/** Every piece one performer holds over the show, and when. */
export interface SlotEquipment {
    /** Each piece once (null: empty hands); the first is the look's own. */
    carries: (Carry | null)[];
    /** From count 0, a span per change of piece, in order. */
    spans: HeldSpan[];
}

/**
 * One performer's pieces over the show, from their compiled Equipment
 * `segments` and `holdsAt`, what Equipment gives them on a count's click
 * (`heldAt`). `base` is the piece their look carries. Null when they hold
 * `base` the whole show.
 */
export function slotEquipment(
    segments: readonly CueSegment[],
    holdsAt: (count: number) => PerformerCarry,
    base: Carry | null,
    flagOf?: FlagOf,
): SlotEquipment | null {
    const carries: (Carry | null)[] = [base];
    const keys = [JSON.stringify(base)];
    const spans: HeldSpan[] = [];
    for (const seg of segments) {
        if (!(seg.to > seg.from)) continue;
        const carry = carryForValue(seg.value, holdsAt(seg.from), base, flagOf);
        const key = JSON.stringify(carry);
        let held = keys.indexOf(key);
        if (held < 0) {
            held = carries.length;
            carries.push(carry);
            keys.push(key);
        }
        if (spans.length > 0 && spans[spans.length - 1].held === held) continue;
        spans.push({ from: spans.length === 0 ? 0 : seg.from, held });
    }
    if (spans.every((s) => s.held === 0)) return null;
    return { carries, spans };
}

/** A Horn/Equipment event with the piece it plays on. */
export interface HeldHornEvent extends HornEvent {
    /** The hold family it plays in; null for empty hands (the arms follow the Feet). */
    family: HoldFamily | null;
    /** Which of the performer's pieces draws (`SlotEquipment.carries`). */
    held: number;
}

/**
 * `ref` by the horn state that is the same hold in `family`, if one is
 * (the rifle's right flat is its "up"; another family's position is the
 * family's "up", as `holdOf` plays it), else `ref`.
 */
export function familyRef(family: HoldFamily, ref: HoldRef): HoldRef {
    if (isHoldState(ref)) return ref;
    const h = holdOf(family, ref);
    return HOLD_STATES.find((s) => hold(family, s) === h) ?? ref;
}

/** The guard move a work event plays (`HornEvent.work`). */
const moveOf = (e: HornEvent) => (e.work ? guardMoveById(e.work.move) : null);

/**
 * `e` as it plays in `family`: null for a move of another family (or for
 * empty hands), its holds named as `familyRef` names them (a move's two
 * positions both), a transition between two names of one hold a hold, and
 * a move between two names of one hold a move over that hold, with nothing
 * arriving.
 */
function inFamily<E extends HornEvent>(
    e: E,
    family: HoldFamily | null,
): E | null {
    if (e.work && (family === null || !guardMoveIn(e.work.move, family)))
        return null;
    if (family === null) return e;
    const state = familyRef(family, e.state);
    const fromState =
        e.fromState === null ? null : familyRef(family, e.fromState);
    if (!e.work && fromState !== null && fromState === state)
        return { ...e, to: e.from, state, fromState: null };
    if (e.work?.arrives !== undefined && fromState === state) {
        const { arrives: _, ...work } = e.work;
        return { ...e, state, fromState, work };
    }
    if (state === e.state && fromState === e.fromState) return e;
    return { ...e, state, fromState };
}

/** Count clock where a move's row ends: a toss's catch, the end of a spin's settle count. */
function workEnd(work: HornWork): number {
    const move = guardMoveById(work.move);
    if (!move) return work.release + work.length;
    const { lead, total } = moveSpan(move, work.length, work.prep);
    return work.release - lead + total;
}

/**
 * `events` (in a family's names, `inFamily`) with each move played through
 * the holds inside it that change nothing. The planner, which doesn't know
 * the piece, ends a move where a change to another position starts; when
 * that position is another name for the hold the move ends in (the piece's
 * "up" by its own id, after a spin over "up"), the move keeps its row to the end, or to
 * the next event that does change something, and the hold starts there.
 */
function throughSameHold<E extends HornEvent & { held?: number }>(
    events: readonly E[],
): E[] {
    const out: E[] = [];
    /** A hold the last move plays through, to start where the move ends. */
    let waiting: E | null = null;
    for (const e of events) {
        const last = out[out.length - 1];
        if (last?.work) {
            const end = workEnd(last.work);
            const same =
                !e.work &&
                e.fromState === null &&
                e.state === last.state &&
                e.held === last.held;
            if (same && e.from < end && (waiting || e.from === last.to)) {
                out[out.length - 1] = { ...last, to: end };
                waiting = { ...e, from: end, to: end };
                continue;
            }
            if (waiting) {
                // an event that changes something still ends the move
                if (e.from < end) out[out.length - 1] = { ...last, to: e.from };
                else if (e.from > end) out.push(waiting);
                waiting = null;
            }
        }
        out.push(e);
    }
    if (waiting) out.push(waiting);
    return out;
}

/**
 * The channel's `events` (from `planHornChannel`) for a performer who holds
 * one piece, of `family`, all show: what fits it, as `heldHornEvents` plays
 * each piece's events.
 */
export function familyHornEvents(
    events: readonly HornEvent[],
    family: HoldFamily | null,
): HornEvent[] {
    return throughSameHold(events.flatMap((e) => inFamily(e, family) ?? []));
}

/**
 * Move event `e`, whose piece comes into the hands on count clock `from`
 * inside its prep, tagged with that piece (`family`, `held`) and cut at
 * `to`: it has the prep there is left, out of the new piece's default hold
 * `defaultState`, as a move right behind another has (`HornWork.prep`).
 * Null when that is less than its least prep: it can't be thrown, and the
 * swap's hold stays.
 */
function fromSwap(
    e: HornEvent,
    work: HornWork,
    from: number,
    to: number,
    family: HoldFamily | null,
    held: number,
    defaultState: HoldRef,
    secondsPerCount?: (k: number) => number,
): HeldHornEvent | null {
    // in quarter counts, rounded down, as the planner gives a prep
    const prep = quarterCountsIn(Math.max(0, work.release - from));
    // The height nudge is the planner's, for the prep and the position it
    // planned: with this prep, out of the default hold, the toss leaves
    // from another height, so its natural time and its step may be others
    // (`workOf` in hornChannel.ts).
    const move = moveOf(e);
    if (move && prep < (move.minPrep ?? 0)) return null;
    const nudge =
        move?.air && secondsPerCount
            ? tossNudge(
                  move,
                  defaultState,
                  work.turns,
                  prep,
                  work.length,
                  secondsPerCount(work.release),
              )
            : work.nudge;
    return inFamily(
        {
            ...e,
            from: work.release - prep,
            to,
            family,
            held,
            fromState: defaultState,
            work: { ...work, prep, nudge },
        },
        family,
    );
}

/**
 * `e` on span `k` of `equipment`: in the family of the piece held there,
 * from no sooner than the piece is in hand, and for a move ending where the
 * piece is taken away (`heldHornEvents`). Null for what plays nothing.
 */
function onSpan(
    e: HornEvent,
    k: number,
    { carries, spans }: SlotEquipment,
    defaultState: HoldRef,
    secondsPerCount?: (k: number) => number,
): HeldHornEvent | null {
    const { held } = spans[k];
    const family = carries[held]?.family ?? null;
    const from = Math.max(e.from, spans[k].from);
    // a move ends where its piece is taken away
    const end = e.work ? (spans[k + 1]?.from ?? Infinity) : Infinity;
    const to = Math.max(Math.min(e.to, end), from);
    if (e.work && from > e.from)
        return fromSwap(
            e,
            e.work,
            from,
            to,
            family,
            held,
            defaultState,
            secondsPerCount,
        );
    return inFamily({ ...e, from, to, family, held }, family);
}

/**
 * The channel's `events` (from `planHornChannel`) over the performer's
 * pieces: each event plays in the family of the piece held when it lands
 * (a move, when it releases), and each change of piece starts on
 * `defaultState`, the new piece's default hold, until the next event. A
 * transition or move that would start before its piece is in hand starts
 * on the swap (a move with the prep there is left before its release, out
 * of the default hold, however long its lead is; one left with less than
 * its least prep, `GuardMove.minPrep`, plays nothing), and a move ends at
 * the next one. A move of another family than the piece's plays nothing,
 * and a move plays through a hold that changes nothing
 * (`throughSameHold`). The position a move settles into, when it arrives
 * on the count the move's piece is taken away, holds on the new piece from
 * that count: the planner starts its hold at the move's end, which the
 * swap cuts off.
 *
 * `secondsPerCount` is the count clock's tempo, as the planner has it
 * (`HornPlanOptions`). A toss whose prep a swap cuts leaves from another
 * height than the planner reckoned its height nudge for, so the nudge is
 * reckoned again here; without the tempo the planner's is kept.
 */
export function heldHornEvents(
    events: readonly HornEvent[],
    equipment: SlotEquipment,
    defaultState: HoldRef,
    secondsPerCount?: (k: number) => number,
): HeldHornEvent[] {
    const { spans } = equipment;
    const spanAt = (c: number) => {
        let k = 0;
        while (k + 1 < spans.length && spans[k + 1].from <= c) k++;
        return k;
    };
    const tag = (e: HornEvent, k: number) =>
        onSpan(e, k, equipment, defaultState, secondsPerCount);
    /** Where `e` lands: a move's release, a transition's click. */
    const landsAt = (e: HornEvent) => e.work?.release ?? e.to;
    // each swap first, so an event of its own on the same count wins
    const all = [
        ...spans.slice(1).map((s, n) => ({
            e: tag(
                {
                    from: s.from,
                    to: s.from,
                    state: defaultState,
                    fromState: null,
                },
                n + 1,
            ),
            order: 0,
        })),
        ...events.flatMap((e) => {
            const k = spanAt(landsAt(e));
            const tagged = [{ e: tag(e, k), order: 1 }];
            const swap = spans[k + 1]?.from;
            // arriving with the next piece: it holds from the swap
            if (e.work?.arrives !== undefined && e.work.arrives === swap)
                tagged.push({
                    e: tag(
                        {
                            from: swap,
                            to: swap,
                            state: e.state,
                            fromState: null,
                        },
                        k + 1,
                    ),
                    order: 1,
                });
            return tagged;
        }),
    ]
        .filter((x): x is { e: HeldHornEvent; order: number } => x.e !== null)
        .sort((a, b) => a.e.from - b.e.from || a.order - b.order);
    const out: HeldHornEvent[] = [];
    for (const { e } of all) {
        if (out.length > 0 && out[out.length - 1].from === e.from) out.pop();
        out.push(e);
    }
    return throughSameHold(out);
}
