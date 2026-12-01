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
 * Only what changes the performer's own look belongs here. Where they stand, which way they face
 * and how they're lit move or tint the whole figure, and each view draws those live.
 *
 * Pure: no three.js or React.
 */
import { heldAt, type CompiledCues } from "@openmarch/core";
import type { Carry } from "@/view3d/core/instruments/catalog";
import type { HoldState } from "@/view3d/core/instruments/holds";
import type { HornEvent } from "@/view3d/core/marchers/hornChannel";
import {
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
    /** How the piece is held; the default hold for empty hands */
    readonly hold: HoldState;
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
     * they wear more than one: what the 3D View animates.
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
 * the default hold, and empty hands hold nothing.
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
        ? heldHornEvents(holds, equipment, DEFAULT_HOLD)
        : holds;
    const dresses: Dress[] = (equipment?.carries ?? [base]).map((carry) => ({
        carry,
    }));
    const looks: LookState[] = [];
    // dresses are distinct, so a dress and a hold name a look
    const keys = new Map<string, number>();
    const lookOf = (d: number, hold: HoldState) => {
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
    const events = poses.map((e): LookEvent => {
        const d = "held" in e ? e.held : 0;
        return {
            from: e.from,
            to: e.to,
            look: lookOf(d, e.state),
            fromLook:
                e.fromState !== null && e.to > e.from
                    ? lookOf(d, e.fromState)
                    : null,
        };
    });
    return { dresses, poses, looks, events };
}
