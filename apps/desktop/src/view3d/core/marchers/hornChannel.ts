/**
 * Turns one marcher's compiled Position segments into what the Horn/Equipment
 * channel plays over the show (ADR 0015 D-3; performer-behavior.md sections
 * 2.2 and 8.3): a hold, a transition from one hold to another, or a guard
 * move (a toss or spin) over the position underneath it.
 *
 * A hold is a horn state ("up", "carry", "trail") or a guard position by its
 * id ("rifle.vertical"): `HoldRef`.
 *
 * Timing, in the show's count clock (the number `c` is count c's click):
 *
 * - a lasting or momentary value holds from its click, and the value under a
 *   momentary one comes back on the click after it ends;
 * - a transition of L counts runs from the click of `count - L + 1` to the
 *   click of its count, as the compile gives it;
 * - a snap (a zero-length transition) is keyed in fixed time: it runs for
 *   {@link SNAP_SECONDS} before its click, at the tempo of the count before
 *   the click, and never longer than that count;
 * - a toss is thrown by its number (`work.turns`, its cue's `turns`
 *   setting, a whole number from 1 to 10) and its cue's length is its time
 *   in the air: it is released on its cue's click and caught `length`
 *   counts later, on a click. Its event runs from its prep before the
 *   release to the catch;
 * - a move starts from wherever the performer is. Its prep is its `lead`
 *   counts, or as many as there are since the performer came to rest (the
 *   catch of the move before, the click of the change before): then
 *   `work.prep` says how many, and with none the move leaves from the
 *   position itself, on its click. No move's event overlaps the one
 *   before it;
 * - a move with a least prep (`GuardMove.minPrep`) always has it. With
 *   less time than that since the performer came to rest, the room is
 *   taken from what is before: a change of position ends that much sooner
 *   (and, where that would leave it shorter than a snap, starts sooner
 *   too, as far back as the performer was at rest), and a move without an
 *   end position (a spin) settles that much sooner, its length shorter by
 *   it, as long as it still turns one whole loop (`wholeLoopCounts`: a
 *   spin that changes into and out of its first key needs those counts
 *   too, so a cue exactly one loop long has nothing to give). Behind a
 *   catch, a position that arrived from a catch, a spin a position
 *   arrives in, a spin with no loop to spare, or the start of the show
 *   there is nothing to take: the move before plays whole, the move with
 *   the least prep is left out, the hold underneath stays, and the plan
 *   lists it (`HornPlan.unplayed`);
 * - a momentary position's way back gives way the same to any move or
 *   change behind it: it ends by the move's first click, or a snap before
 *   the change's;
 * - a spin that plays for less than one whole loop, whatever the reason
 *   (its cue is shorter than that, or an event cuts it), stands in its
 *   first key without turning, or turns too little to show from a far
 *   position (`GuardMove.wholeLoops`): the plan lists it
 *   (`HornPlan.short`);
 * - a move with an end position (`GuardMove.ends`, a toss's catch position)
 *   is caught in it: the event's `state` is that position, `fromState` the
 *   one the performer was in, and from the catch the performer stays in it
 *   (below);
 * - a move without one (a spin) runs to the end of its settle count
 *   (`moveSpan`), over the position underneath when it starts (`fromState`),
 *   into the position it holds when it ends (`state`). It reaches that
 *   position where it has settled, `length` counts after its first click,
 *   and holds it for one more count. It settles into the position that
 *   arrives at its cue's end: a lasting position (or any other hold) that
 *   takes effect on a click no later than the move settles becomes the
 *   move's `state`, with no change of its own and no cut. Its transition or
 *   snap is absorbed. The move records that click (`work.arrives`): the
 *   look is `fromState` before it and `state` from it, never early;
 * - a change that lands after a move starts no sooner than the move is
 *   caught or has settled.
 *
 * A spin on a lasting cue keeps on until the performer's next lasting
 * Position cue (or the end of the show, or of the piece in hand), as whole
 * loops: it is a spin as long as the counts it has, and settles as one does.
 * It is also what the performer is under. A toss or a position laid over it
 * for some counts plays, and then the spin goes on, from where that left
 * them.
 *
 * Staying in a catch position. The compile reports the value underneath a
 * momentary move again when the move ends: the same lasting segment going
 * on, or the default. After a move with an end position that is not a
 * change back. The planner keeps the cue of the last position segment it
 * saw (`cueId`; null for the default) and, while the performer is in a
 * catch position, skips every position segment of that same cue: the
 * segment underneath continuing. The first position segment of another
 * cue (a lasting or momentary Position cue the designer placed later, or
 * the default coming back when the momentary cue that was underneath
 * ends) is the next position: if its hold is another one, the performer
 * changes to it from the catch position by that segment's own transition,
 * and if it is the same hold nothing moves. A value with no hold (a toss
 * with no move yet) changes nothing and is not that next position.
 *
 * A momentary position (a Position cue with a length, that is not a move)
 * replaces nothing underneath: it does not become the cue the performer is
 * under, and a catch position stays held beneath it. When it ends and no
 * other cue takes over, the performer goes back to the position they were
 * in before it (the catch position, when they were staying in one), from
 * its last click, by a change as long as its own change in took (a snap's
 * length when it came in at once). Between two horn states (winds) the
 * value underneath comes back as a cut on that click, as it always has.
 * Momentary positions one after another, or one cutting another short,
 * cover the same thing: after the last of them the performer goes back to
 * where they were before the first.
 *
 * A position that takes effect on the very count of a catch has no time
 * before it: the toss wins until it is caught, and the change plays from
 * the catch as a snap, {@link SNAP_SECONDS} long (never more than a
 * count), ending after its click. The same goes for any guard position
 * the compile gives no lead-in (one that takes over on the count a
 * momentary cue ends): a guard position never cuts in, it changes over a
 * snap from its click. Horn states cut on their click as they always have,
 * and so does the default the compile brings back where Equipment changes:
 * a change of piece cuts on its count, whatever position the performer was
 * in and also on the count of a catch.
 *
 * The planner doesn't know the performer's piece: it plays every move and
 * position the cues name, and `equipmentSpans.ts` keeps those that fit the
 * piece in hand. There, too, a move cut by a position that is only another
 * name for the hold it ends in on that piece gets its full length back.
 * Values without an animation yet (battery positions, tosses with no move)
 * keep the hold underneath.
 *
 * What draws each event is a bake row the window names from it
 * (`hornRows.ts`): a hold row looping; for a transition, a row of the two
 * holds blended, played once over the event; for a move, a row sampled
 * from the move between its two positions at its `work.length`,
 * `work.nudge`, `work.turns` and `work.prep`, played once, a count a
 * count, phased from `work.release`. Pure: no three.js.
 */
import type { CueSegment, PerformerCarry } from "@openmarch/core";
import type { HoldFamily } from "../instruments/holds";
import { carryForSection } from "../instruments/catalog";
import {
    guardMoveOf,
    guardPositionOf,
    holdOf,
    isHoldState,
    type HoldRef,
} from "../guard";
import type { GuardMove } from "../guard/move";
import {
    airCounts,
    moveSpan,
    nudgeOf,
    playedLength,
    tossNumberOf,
    wholeLoopCounts,
} from "../guard/sample";

/**
 * What a marcher carries, for the cues that fit them: their section's usual
 * equipment. The 3D window fits cues and picks the Horn/Equipment default by
 * it.
 */
export function sectionCueCarry(section: string): PerformerCarry {
    return performerCarryOf(carryForSection(section)?.family ?? null);
}

/** What a performer carrying `family` carries, as the cue compile groups it. */
export function performerCarryOf(family: HoldFamily | null): PerformerCarry {
    switch (family) {
        case null:
            return "none";
        case "snare":
        case "tenors":
        case "bass":
        case "cymbals":
            return "battery";
        case "flag":
            return "flag";
        case "swingFlag":
        case "doubleSwingFlag":
            return "swing";
        case "rifle":
            return "rifle";
        case "sabre":
            return "sabre";
        default:
            return "winds";
    }
}

/** How long a snap takes, in seconds (glossary: "about 0.2 s"). */
export const SNAP_SECONDS = 0.2;

/**
 * The hold a library value plays: a horn state or a guard position. Null
 * for a move (`guardMoveOf`) or a value with no animation yet.
 */
export function hornHoldOf(value: string | null): HoldRef | null {
    switch (value) {
        case "builtin:horn.up":
            return "up";
        case "builtin:horn.down":
            return "carry";
        case "builtin:horn.trail":
            return "trail";
        default:
            return guardPositionOf(value);
    }
}

/** A guard move an event plays, as its bake row is named. */
export interface HornWork {
    /** The move's id: its cue value without "builtin:", e.g. "rifle.toss". */
    move: string;
    /**
     * Count clock of the move's first click (its cue's count), a toss's
     * release: its row is phased from here.
     */
    release: number;
    /** The counts it plays at: the cue's (a toss: from its release to its catch, a count at least). */
    length: number;
    /**
     * A toss's height nudge, in steps (`nudgeStep`): -2 to 2, how far its
     * time in the air at the tempo of its release moves its rise from its
     * number's, a twentieth a step. 0 for a spin. Beyond its length in
     * counts it is all the tempo changes about a move's row.
     */
    nudge: number;
    /**
     * A toss's number, for a toss thrown by one: its whole turns in the
     * air, from its cue's `turns` setting (1 to 10; 1 when the cue gives
     * none). Absent for a move that doesn't take one.
     */
    turns?: number;
    /**
     * The counts of prep the move has time for, when that is less than its
     * lead (a move right behind another); 0: it leaves from the position
     * itself. Absent: its whole lead.
     */
    prep?: number;
    /**
     * A move without an end position: count clock of the click where the
     * position the move settles into (`state`) takes effect, when it isn't
     * the one underneath at its start (`fromState`): the look changes
     * there. Absent when they are the same, and for a move that ends in a
     * position of its own, whose look changes at its catch (`to`).
     */
    arrives?: number;
}

export interface HornEvent {
    /** Count clock where this event starts. */
    from: number;
    /**
     * A transition's end (its click), or a move's (a toss's catch, a
     * spin's settle's end, or where a later event cuts it); equal to `from`
     * for a hold.
     */
    to: number;
    /** The hold, a transition's target, or the position a move is caught in or settles into. */
    state: HoldRef;
    /** A transition's start hold, or the position the performer is in when a move starts; null for a hold. */
    fromState: HoldRef | null;
    /**
     * A move playing from `from` to `to`, out of `fromState` and into
     * `state`: the move's end position (`GuardMove.ends`), or for a move
     * without one the same position unless one arrives as the move ends
     * (`HornWork.arrives`).
     */
    work?: HornWork;
    /**
     * What the body does under it besides standing: a posture, or the changes
     * between them, as `core/guard/lowered.ts` writes it. The planner never
     * sets it. A hold with one may have an end: it plays once, along a change.
     */
    body?: string;
}

export interface HornPlanOptions {
    /** The hold before any cue: the look's (the window's preview setting). */
    defaultState: HoldRef;
    /** Seconds per count of count index `k` (the count clock's tempo). */
    secondsPerCount: (k: number) => number;
    snapSeconds?: number;
    /** The move a Position value plays; absent: the registry's (`guardMoveOf`). For tests. */
    moveOf?: (value: string | null) => GuardMove | null;
}

/** A move the plan leaves out: the hold underneath stays. */
export interface UnplayedMove {
    /** The cue that asked for it; null for none. */
    cueId: number | null;
    /** The move's id: its cue value without "builtin:". */
    move: string;
    /** Count clock of the click it would have been released on. */
    release: number;
    /** Why: there is less room before its release than its least prep. */
    reason: "prep";
    /** The counts of prep it needs at least (`GuardMove.minPrep`). */
    needs: number;
    /** The counts there are before its release, since the performer came to rest. */
    has: number;
}

/** A spin the plan plays for less than one whole loop: it changes into its first key and out again without turning, or from a far position turns too little to show (`GuardMove.wholeLoops`). */
export interface ShortMove {
    /** The cue that asked for it; null for none. */
    cueId: number | null;
    /** The move's id: its cue value without "builtin:". */
    move: string;
    /** Count clock of its first click. */
    release: number;
    /** The counts a whole one takes between its two positions (`wholeLoopCounts`). */
    needs: number;
    /** The counts it plays for: its cue's, or fewer where an event cuts it. */
    has: number;
}

/** A channel's events, the moves that didn't fit, and the spins too short to turn. */
export interface HornPlan {
    events: HornEvent[];
    unplayed: UnplayedMove[];
    short: ShortMove[];
}

/**
 * Makes `target`, which takes effect on click `at`, the position move
 * `event` settles into and its closing hold `after` holds: the target's
 * own change is absorbed.
 */
function settleInto(
    event: HornEvent,
    after: HornEvent,
    target: HoldRef,
    at: number,
): void {
    event.state = target;
    event.work = { ...event.work!, arrives: at };
    after.state = target;
}

/**
 * `time` counts in whole quarter counts, rounded down: a prep shorter than
 * a move's lead, so the tempo doesn't make a row of its own.
 */
export const quarterCountsIn = (time: number): number =>
    Math.floor(time * 4 + 1e-9) / 4;

/**
 * The height nudge (`nudgeOf`) of toss `move` thrown out of position `from`
 * at its number `turns` with `prep` counts of prep, `length` counts long at
 * `secondsPerCount`.
 */
export function tossNudge(
    move: GuardMove,
    from: HoldRef,
    turns: number | undefined,
    prep: number | undefined,
    length: number,
    secondsPerCount: number,
): number {
    return nudgeOf(
        move,
        {
            from: holdOf(move.family, from),
            to: holdOf(move.family, (move.ends ?? from) as HoldRef),
            turns,
            prep,
        },
        airCounts(move, length) * secondsPerCount,
    );
}

/**
 * What segment `seg` plays of `move`, with `time` counts since
 * the performer came to rest and `secondsPerCount` at its first click: its
 * length, a toss's number and height nudge out of position `from`, and
 * its prep when there is less time for one than its lead.
 */
function workOf(
    move: GuardMove,
    seg: CueSegment,
    time: number,
    secondsPerCount: number,
    from: HoldRef,
): HornWork {
    const length = playedLength(move, seg.to - seg.from);
    const numbered = move.air?.turns === "setting";
    // as it plays: no higher than the piece's own table goes, so two numbers that play the same name one row
    const turns = numbered ? tossNumberOf(move, seg.settings.turns) : undefined;
    const prep =
        time < move.lead
            ? Math.max(quarterCountsIn(time), move.minPrep ?? 0)
            : undefined;
    const work: HornWork = {
        move: move.id,
        release: seg.from,
        length,
        nudge: move.air
            ? tossNudge(move, from, turns, prep, length, secondsPerCount)
            : 0,
    };
    if (turns !== undefined) work.turns = turns;
    if (prep !== undefined) work.prep = prep;
    return work;
}

/** The counts `move` needs to turn one whole loop between `event`'s two positions (`wholeLoopCounts`). */
const wholeOf = (move: GuardMove, event: HornEvent) =>
    wholeLoopCounts(move, {
        from: holdOf(move.family, event.fromState ?? event.state),
        to: holdOf(move.family, event.state),
    });

/** What the performer was in before a position segment: the position, the cue underneath, and whether a catch position was held. */
interface Before {
    current: HoldRef;
    under: number | null;
    staying: boolean;
}

/** A change of position: its cue, how many counts it took, and what was before it. */
interface Lead {
    cueId: number | null;
    took: number;
    before: Before;
}

/** A momentary position the performer is in: its cue, where they were before it, how long its change in took, and the count it ends on. */
interface Visit {
    cueId: number | null;
    before: HoldRef;
    took: number;
    end: number;
}

/**
 * `planHorn`'s state as it reads the segments one by one: the events so
 * far, and what the performer is in and since when.
 */
class HornPlanner {
    readonly out: HornEvent[];
    readonly unplayed: UnplayedMove[] = [];
    /** Each spin's event, with its move and cue, for `short`. */
    private readonly spins: {
        event: HornEvent;
        move: GuardMove;
        cueId: number | null;
    }[] = [];
    /** Whether the last event is the hold a move settles into, at the move's end. */
    private settling = false;
    /**
     * The move without an end position before that hold, while nothing
     * has come after it: its event, and the count clock where it has
     * settled into its `state`.
     */
    private open: {
        event: HornEvent;
        settled: number;
        move: GuardMove;
    } | null = null;
    /**
     * The change of position before the last hold, while nothing has come
     * after it: its event, and the count clock it could not have started
     * before (where the performer came to rest before it), and the lead it
     * is, for a position a cue sets.
     */
    private changed: {
        event: HornEvent;
        floor: number;
        lead: Lead | null;
    } | null = null;
    /** Count clock from which the performer is at rest in `current`: the last catch, settle or change's click. */
    private rest = 0;
    /** Count clock of the catch the performer has done nothing since, or null. */
    private caught: number | null = null;
    /** The cue of the last position segment (null: the default), and whether a catch position has replaced what it set. */
    private under: number | null = null;
    private staying = false;
    private current: HoldRef;
    /** The last change of position. */
    private lead: Lead | null = null;
    private visit: Visit | null = null;
    private readonly defaultState: HoldRef;
    private readonly secondsPerCount: (k: number) => number;
    private readonly snapSeconds: number;
    private readonly moveOf: (value: string | null) => GuardMove | null;

    constructor({
        defaultState,
        secondsPerCount,
        snapSeconds = SNAP_SECONDS,
        moveOf = guardMoveOf,
    }: HornPlanOptions) {
        this.defaultState = defaultState;
        this.secondsPerCount = secondsPerCount;
        this.snapSeconds = snapSeconds;
        this.moveOf = moveOf;
        this.out = [{ from: 0, to: 0, state: defaultState, fromState: null }];
        this.current = defaultState;
    }

    /** Plays segment `seg`: a move, or the position it sets. */
    add(seg: CueSegment): void {
        const move =
            seg.kind === "momentary" || seg.kind === "lasting"
                ? this.moveOf(seg.value)
                : null;
        if (move && seg.kind === "momentary") this.addMove(seg, move);
        else if (move?.kind === "spin") this.addKept(seg, move);
        else this.addPosition(seg);
    }

    /**
     * Plays lasting segment `seg`, a spin that keeps on until the next
     * lasting cue. It is what the performer is under from here, so it goes
     * on again after a momentary cue laid over it (the header).
     */
    private addKept(seg: CueSegment, move: GuardMove): void {
        const back = this.visit;
        // a momentary position over the spin is done: the spin ends where it would have without it
        const into =
            back && seg.cueId === this.under ? back.before : this.current;
        this.addMove(seg, move, into);
        this.under = seg.cueId;
        this.staying = false;
    }

    /** The plan: the events, the moves left out, and the spins too short to turn. */
    plan(): HornPlan {
        const { out } = this;
        const short = this.spins.flatMap(
            ({ event, move, cueId }): ShortMove[] => {
                const work = event.work;
                if (!work) return [];
                const needs = wholeOf(move, event);
                // an event that starts where it does replaced it: nothing of it plays
                const has = out.includes(event)
                    ? Math.min(work.length, event.to - work.release)
                    : 0;
                return has < needs - 1e-9
                    ? [
                          {
                              cueId,
                              move: move.id,
                              release: work.release,
                              needs,
                              has,
                          },
                      ]
                    : [];
            },
        );
        return { events: out, unplayed: this.unplayed, short };
    }

    /** Appends `e`; an event starting where the last one does replaces it. */
    private push(e: HornEvent): void {
        const { out } = this;
        // an event inside a move's settle comes before the hold it ends in
        if (this.settling && e.from < out[out.length - 1].from) out.pop();
        this.settling = false;
        this.open = null;
        this.changed = null;
        this.caught = null;
        const last = out[out.length - 1];
        const from = Math.max(e.from, last.from);
        if (from === last.from) out.pop();
        else if (last.work && from < last.to) last.to = from;
        out.push({ ...e, from, to: Math.max(e.to, from) });
    }

    private hold(at: number, state: HoldRef): void {
        this.push({ from: at, to: at, state, fromState: null });
    }

    /** The hold segment `seg`'s value plays; null keeps the hold underneath. */
    private targetOf(seg: CueSegment): HoldRef | null {
        return seg.kind === "default"
            ? this.defaultState
            : hornHoldOf(seg.value);
    }

    /** A snap's length in counts at the tempo of count index `k`. */
    private snapCounts(k: number): number {
        return Math.min(
            this.snapSeconds / this.secondsPerCount(Math.max(k, 0)),
            1,
        );
    }

    /**
     * Momentary position segment `seg` has taken effect: it doesn't
     * replace what is underneath (`was`, or what was before its own
     * lead-in), which comes back when it ends.
     */
    private visitFrom(seg: CueSegment, was: Before): void {
        const { lead } = this;
        const cameIn = lead !== null && lead.cueId === seg.cueId ? lead : null;
        const before = cameIn?.before ?? was;
        this.visit = {
            cueId: seg.cueId,
            before: before.current,
            took: cameIn?.took ?? 0,
            end: seg.to,
        };
        this.under = before.under;
        this.staying = before.staying;
    }

    /**
     * The momentary position `v` is over and nothing new replaces it: back
     * to the position before it. Between guard positions that is a change
     * from its last click, as long as its own change in took (a snap's
     * length when it came in at once); between two horn states it is the
     * cut on that click it has always been.
     */
    private comeBack(v: Visit): void {
        const { current } = this;
        if (v.before === current) return;
        if (isHoldState(v.before) && isHoldState(current)) {
            this.hold(v.end, v.before);
            this.rest = Math.max(this.rest, v.end);
        } else {
            const from = Math.max(v.end, this.rest);
            const to =
                from +
                (v.took > 0 ? v.took : this.snapCounts(Math.floor(from)));
            this.push({ from, to, state: v.before, fromState: current });
            const event = this.out[this.out.length - 1];
            this.hold(to, v.before);
            this.changed = { event, floor: from, lead: null };
            this.rest = to;
        }
        this.current = v.before;
    }

    /**
     * Makes the performer come to rest by count clock `by`, out of what
     * is before (the header has what gives way): whether there was room.
     */
    private restBy(by: number): boolean {
        if (this.rest <= by) return true;
        const { out } = this;
        const after = out[out.length - 1];
        const spin = this.open;
        if (spin && spin.settled === this.rest) {
            const { event, move } = spin;
            const length = event.work!.length - (this.rest - by);
            // It gives way only while it still turns a whole loop: below
            // that it would change in, stand, and change out. Then it
            // plays whole and the move behind it is the one left out.
            if (length < wholeOf(move, event) - 1e-9) return false;
            event.work = { ...event.work!, length };
            event.to =
                event.from + moveSpan(move, length, event.work.prep).total;
            after.from = after.to = event.to;
            spin.settled = this.rest = by;
            return true;
        }
        const change = this.changed;
        if (!change || by < 0) return false;
        const { event, floor } = change;
        // as long as it was, or a snap: no change is quicker than that
        const least = Math.min(
            event.to - event.from,
            this.snapCounts(Math.ceil(by) - 1),
        );
        const from = Math.min(event.from, by - least);
        if (from < floor - 1e-9) return false;
        event.from = from;
        event.to = by;
        after.from = after.to = by;
        // a hold the change now starts on gives way to it
        const before = out[out.length - 3];
        if (before && before.from >= from) out.splice(out.length - 3, 1);
        if (change.lead) change.lead.took = by - from;
        this.rest = by;
        return true;
    }

    /** Plays segment `seg`, a guard move, from where the performer is and, without an end position, into `into`. */
    private addMove(
        seg: CueSegment,
        move: GuardMove,
        into: HoldRef = this.current,
    ): void {
        if (!(seg.to > seg.from)) return;
        const needs = move.minPrep ?? 0;
        // a way back still going on ends by its first click
        if (needs === 0 && this.changed) this.restBy(seg.from);
        if (needs > 0 && !this.restBy(seg.from - needs)) {
            // no room for its prep: the hold underneath stays
            this.unplayed.push({
                cueId: seg.cueId,
                move: move.id,
                release: seg.from,
                reason: "prep",
                needs,
                has: Math.max(0, seg.from - this.rest),
            });
            return;
        }
        // a move out of a momentary position leaves it for good
        this.visit = null;
        const { current } = this;
        // the prep there is time for since the performer came to rest
        const work = workOf(
            move,
            seg,
            Math.max(0, seg.from - this.rest),
            this.secondsPerCount(seg.from),
            current,
        );
        const { length } = work;
        const { lead, total } = moveSpan(move, length, work.prep);
        const from = seg.from - lead;
        const ends = (move.ends ?? into) as HoldRef;
        this.push({
            from,
            to: from + total,
            state: ends,
            fromState: current,
            work,
        });
        const event = this.out[this.out.length - 1];
        if (move.kind === "spin")
            this.spins.push({ event, move, cueId: seg.cueId });
        this.rest = seg.from + length;
        if (move.ends !== undefined) {
            // caught in its own position, where the performer stays
            this.hold(from + total, ends);
            this.caught = from + total;
            this.current = ends;
            this.staying = true;
            return;
        }
        // the position it holds from its end, unless another arrives first
        this.hold(from + total, into);
        this.current = into;
        this.settling = true;
        // a move another event clipped to nothing settles into nothing
        if (event.work && event.to === from + total)
            this.open = { event, settled: this.rest, move };
    }

    /** Plays segment `seg`, a position (or the default), as the header says. */
    private addPosition(seg: CueSegment): void {
        // The default is the look's hold: the first event, and what comes
        // back after a momentary value. A value with no animation yet keeps
        // the hold underneath.
        const target = this.targetOf(seg);
        if (target === null) return;
        // a momentary position is over: back to where the performer was before it
        const back = this.visit;
        if (back && seg.cueId !== back.cueId) {
            this.visit = null;
            if (seg.cueId === this.under) {
                this.comeBack(back);
                return;
            }
        }
        // in a catch position, the segment that was underneath going on is no change back
        if (this.staying && seg.cueId === this.under) return;
        // What the performer was in, and under, before this segment. A
        // position that takes over from a momentary one inherits what that
        // one was covering: a second momentary position comes back to the
        // place the first would have, not to the first.
        const before = {
            current: back?.before ?? this.current,
            under: this.under,
            staying: this.staying,
        };
        this.staying = false;
        this.under = seg.cueId;
        if (target === this.current) {
            // its lead-in keeps what it covers, for its way back
            if (seg.kind === "momentary") this.visitFrom(seg, before);
            else this.lead = { cueId: seg.cueId, took: 0, before };
            return;
        }
        /** The click where the value takes effect. */
        const at = seg.kind === "transition" ? seg.to : seg.from;
        const moving = this.open;
        if (moving && at <= moving.settled && at > moving.event.from) {
            settleInto(moving.event, this.out[this.out.length - 1], target, at);
            this.open = null;
            this.current = target;
            // absorbed: it took no counts of its own, and a momentary position
            // still goes back to what was before it
            this.lead = { cueId: seg.cueId, took: 0, before };
            if (seg.kind === "momentary") this.visitFrom(seg, before);
            return;
        }
        const took = this.changeTo(seg, target, at);
        this.current = target;
        // how this change came in, for a momentary position's way back
        this.lead = { cueId: seg.cueId, took, before };
        if (this.changed) this.changed.lead = this.lead;
        if (seg.kind === "momentary") this.visitFrom(seg, before);
    }

    /**
     * The change to `target`, which segment `seg` sets on click `at`: a
     * snap from a catch or from a guard position's click, a cut, or the
     * segment's own transition. The counts it took.
     */
    private changeTo(seg: CueSegment, target: HoldRef, at: number): number {
        const { current, caught } = this;
        // On the count of a catch there is no time before it: a snap from
        // the catch. And a guard position a cue brings in never cuts in:
        // one the compile gives no lead-in (it takes over on the count
        // another cue ends) changes over a snap from its click. The
        // default is not a cue's position: the compile brings it back where
        // Equipment changes, and a change of piece cuts on its count, also
        // on the count of a catch.
        const guard = !(isHoldState(target) && isHoldState(current));
        const cued = seg.kind !== "default";
        const late = !cued
            ? null
            : caught !== null && at <= caught
              ? caught
              : seg.kind !== "transition" && guard
                ? Math.max(seg.from, this.rest)
                : null;
        if (late !== null) {
            const to = late + this.snapCounts(Math.floor(late));
            this.push({ from: late, to, state: target, fromState: current });
            this.hold(to, target);
            this.rest = to;
            return to - late;
        }
        if (seg.kind !== "transition") {
            this.hold(seg.from, target);
            this.rest = Math.max(this.rest, seg.from);
            return 0;
        }
        let from = seg.from;
        if (seg.snap || !(seg.to > seg.from))
            from = seg.to - this.snapCounts(Math.ceil(seg.to) - 1);
        // a way back still going on gives it a snap's room
        const room = seg.to - this.snapCounts(Math.ceil(seg.to) - 1);
        if (this.changed && this.rest > room) this.restBy(room);
        // a change doesn't start until the move before it is caught or has settled
        const floor = this.rest;
        from = Math.min(Math.max(from, this.rest), seg.to);
        this.push({ from, to: seg.to, state: target, fromState: current });
        const event = this.out[this.out.length - 1];
        this.hold(seg.to, target);
        if (seg.to > from && this.out[this.out.length - 2] === event)
            this.changed = { event, floor, lead: null };
        this.rest = seg.to;
        return seg.to - from;
    }
}

/**
 * The channel's events in order, each running until the next one's `from`
 * (the header has the rules). A move starts from where the performer is,
 * with what prep there is time for; a move with an end position is caught
 * in it and the performer stays there until a position segment of another
 * cue; a hold that takes effect by the time a move without one has settled
 * is the position that move settles into; a change after a move starts no
 * sooner than the move is caught or has settled.
 */
export function planHornChannel(
    segments: readonly CueSegment[],
    options: HornPlanOptions,
): HornEvent[] {
    return planHorn(segments, options).events;
}

/**
 * `planHornChannel`'s events with the moves it left out (those with a
 * least prep, `GuardMove.minPrep`, and no room for it) and the spins too
 * short to turn.
 */
export function planHorn(
    segments: readonly CueSegment[],
    options: HornPlanOptions,
): HornPlan {
    const planner = new HornPlanner(options);
    for (const seg of segments) planner.add(seg);
    return planner.plan();
}

/**
 * The event playing at count clock `c`: the last one starting at or
 * before it. `hint`, the last answer, makes a forward scan cheap.
 */
export function hornEventAt(
    events: readonly HornEvent[],
    c: number,
    hint = 0,
): number {
    let i =
        hint >= 0 && hint < events.length && events[hint].from <= c ? hint : 0;
    while (i + 1 < events.length && events[i + 1].from <= c) i++;
    return i;
}
