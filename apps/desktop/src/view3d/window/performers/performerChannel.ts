/**
 * What a performer looks like at every moment of the show, worked out once from their cues
 * (ADR 0015) for every view: the 3D View draws it, and the 2D field's figures (ADR 0019) bake it
 * seen from above. Views read `performerLook` and never a cue type, so a new cue that changes
 * how a performer looks is added here, once, and both views follow (ADR 0019 rule 4):
 *
 * 1. Its value joins `Dress` (what they wear or carry: a new mesh when it changes) or
 *    `LookState` (how they're posed: animated between).
 * 2. `performerLook` works out when it changes, from the compiled cues.
 * 3. `dressOptions` says what a dress changes of the uniform `sectionUniform` builds.
 *
 * A pose is a hold: a horn state or a guard position (`HoldRef`). A guard move (a toss or spin)
 * is in the poses, for the 3D View to play, but it is not a look: while it plays, the look is
 * the position the performer was in when it started, so the 2D figures show a position and
 * nothing new for the move. A toss is caught in a position of its own (right flat, the rifle's
 * default look) and the performer stays in it: the look is that position from the catch, the
 * move's end. A move without one (a spin) that settles into a position arriving as it ends shows
 * the one underneath until the click where the new one takes effect (`HornWork.arrives`), and
 * the new one from there.
 *
 * Only what changes the performer's own look belongs here. Where they stand, which way they face
 * and how they're lit move or tint the whole figure, and each view draws those live.
 *
 * Pure: no three.js or React.
 */
import { heldAt, type CompiledCues } from "@openmarch/core";
import type { Carry } from "@/view3d/core/instruments/catalog";
import type { HoldRef } from "@/view3d/core/guard";
import type { HornEvent } from "@/view3d/core/marchers/hornChannel";
import {
    familyHornEvents,
    heldHornEvents,
    slotEquipment,
    type FlagOf,
    type HeldHornEvent,
} from "@/view3d/core/marchers/equipmentSpans";
import { DEFAULT_HOLD, windowHornEvents } from "./windowHorn";

/** What a performer wears or carries: each different one is its own mesh. */
export interface Dress {
    /** The piece in hand; null for empty hands */
    readonly carry: Carry | null;
}

/** A performer's whole look at one moment: their dress, posed. */
export interface LookState extends Dress {
    /** How the piece is held: a horn state or guard position; the default hold for empty hands */
    readonly hold: HoldRef;
}

/**
 * From count-clock `from`, the performer looks like `looks[look]`; a transition comes from
 * `looks[fromLook]` until `to`, its click.
 */
export interface LookEvent {
    readonly from: number;
    readonly to: number;
    readonly look: number;
    readonly fromLook: number | null;
}

/** One performer's look over the show. */
export interface PerformerLook {
    /** Each dress they wear once; the first is their own (their section's piece) */
    readonly dresses: readonly Dress[];
    /**
     * Their pose over the show, each event on a dress (`held`, an index into `dresses`) when
     * they wear more than one: what the 3D View animates. Only the moves of their piece's family
     * are in it.
     */
    readonly poses: readonly (HornEvent | HeldHornEvent)[];
    /** Each whole look once; the first is their own dress on the default hold */
    readonly looks: readonly LookState[];
    /** When each look starts, in order from count 0, each running until the next */
    readonly events: readonly LookEvent[];
}

export interface PerformerLookOptions {
    /** Seconds per count `k`, for snaps keyed in fixed time */
    readonly secondsPerCount: (k: number) => number;
    /** The show's flags among Equipment values */
    readonly flagOf?: FlagOf;
}

/** What `dress` changes of the uniform: options for `sectionUniform`'s `winds`. */
export function dressOptions(dress: Dress): { carry: Carry | null } {
    return { carry: dress.carry };
}

/**
 * Performer `id`'s look over the show, given `base`, the piece their own uniform carries.
 * Equipment cues change their dress (D-6), Position cues their hold (D-3); a new piece starts on
 * the default hold, and empty hands hold nothing. A move plays over the hold underneath it.
 */
export function performerLook(
    compiled: CompiledCues,
    id: number,
    base: Carry | null,
    { secondsPerCount, flagOf }: PerformerLookOptions,
): PerformerLook {
    const equipment = slotEquipment(
        compiled.segments(id, "equipment"),
        (c) => heldAt(compiled, id, c),
        base,
        flagOf,
    );
    const holds = windowHornEvents(compiled.segments(id, "position"), {
        secondsPerCount,
    });
    const poses: readonly (HornEvent | HeldHornEvent)[] = equipment
        ? heldHornEvents(holds, equipment, DEFAULT_HOLD, secondsPerCount)
        : familyHornEvents(holds, base?.family ?? null);
    const dresses: Dress[] = (equipment?.carries ?? [base]).map((carry) => ({
        carry,
    }));
    const looks: LookState[] = [];
    // dresses are distinct, so a dress and a hold name a look
    const keys = new Map<string, number>();
    const lookOf = (d: number, hold: HoldRef) => {
        const dress = dresses[d];
        const held = dress.carry === null ? DEFAULT_HOLD : hold;
        const key = `${d} ${held}`;
        let index = keys.get(key);
        if (index === undefined) {
            index = looks.length;
            looks.push({ ...dress, hold: held });
            keys.set(key, index);
        }
        return index;
    };
    lookOf(0, DEFAULT_HOLD);
    const events = poses.flatMap((e): LookEvent[] => {
        const d = "held" in e ? e.held : 0;
        if (e.work) {
            // a move shows a position: no look of its own, and nothing to fade from. A toss's
            // catch position shows from the catch, in the hold event the planner puts there
            const shows = (from: number, to: number, hold: HoldRef) => ({
                from,
                to,
                look: lookOf(d, hold),
                fromLook: null,
            });
            const under = e.fromState ?? e.state;
            const at = e.work.arrives;
            // the position it settles into shows from the click it takes effect, not before
            if (at === undefined || at >= e.to)
                return [shows(e.from, e.to, under)];
            if (at <= e.from) return [shows(e.from, e.to, e.state)];
            return [shows(e.from, at, under), shows(at, e.to, e.state)];
        }
        return [
            {
                from: e.from,
                to: e.to,
                look: lookOf(d, e.state),
                fromLook:
                    e.fromState !== null && e.to > e.from
                        ? lookOf(d, e.fromState)
                        : null,
            },
        ];
    });
    return { dresses, poses, looks, events };
}
