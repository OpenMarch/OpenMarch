/**
 * What the cues do to one performer's look over the show (ADR 0015), worked out in one place
 * for every view: the 3D View animates it, and the 2D field's figures (ADR 0019) bake what it
 * changes of the view from above. A cue type that changes how a performer looks is added here,
 * once, and both views follow.
 *
 * - `performerEquipment`: the pieces Equipment cues put in their hands, and when (D-6).
 * - `performerHornEvents`: how Position cues have them hold each piece, horns up, down or at
 *   their side, a change of piece starting on the default hold (D-3).
 * - `performerOutlines`: the two together as the figures need them: each different outline
 *   from above the show uses (a piece and its hold), and when each starts, fading across a
 *   transition. Only what changes the outline belongs here; what moves or colors the whole
 *   figure (facing, lights) draws over its picture, and what can't be seen from above (feet)
 *   isn't drawn at all (ADR 0019 rule 4).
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
    type SlotEquipment,
} from "@/view3d/core/marchers/equipmentSpans";
import { DEFAULT_HOLD, windowHornEvents } from "./windowHorn";

/**
 * Every piece performer `id` holds over the show and when, given `base`, the piece their look
 * carries (their section's); null when they hold `base` all show. `flagOf` names the show's
 * flags among Equipment values.
 */
export function performerEquipment(
    compiled: CompiledCues,
    id: number,
    base: Carry | null,
    flagOf?: FlagOf,
): SlotEquipment | null {
    return slotEquipment(
        compiled.segments(id, "equipment"),
        (c) => heldAt(compiled, id, c),
        base,
        flagOf,
    );
}

/**
 * Performer `id`'s Horn/Equipment channel over the show: the default hold, then their Position
 * cues, on the piece in hand when `equipment` hands them others. `secondsPerCount` times snaps.
 */
export function performerHornEvents(
    compiled: CompiledCues,
    id: number,
    equipment: SlotEquipment | null,
    secondsPerCount: (k: number) => number,
): HornEvent[] | HeldHornEvent[] {
    const events = windowHornEvents(compiled.segments(id, "position"), {
        secondsPerCount,
    });
    return equipment ? heldHornEvents(events, equipment, DEFAULT_HOLD) : events;
}

/** What the view from straight above shows of a performer's look that cues change. */
export interface Outline {
    /** The piece in hand; null for empty hands */
    readonly carry: Carry | null;
    /** How it's held; the default hold for empty hands */
    readonly hold: HoldState;
}

/**
 * From count-clock `from`, the performer's outline is `outlines[outline]`; a transition comes
 * from `outlines[fromOutline]` until `to`, its click.
 */
export interface OutlineEvent {
    readonly from: number;
    readonly to: number;
    readonly outline: number;
    readonly fromOutline: number | null;
}

export interface OutlineTimeline {
    /** Each outline once; the first is the look's own, `base` on the default hold */
    readonly outlines: readonly Outline[];
    /** In order from count 0, each running until the next */
    readonly events: readonly OutlineEvent[];
}

export interface OutlineOptions {
    /** Seconds per count `k`, for snaps keyed in fixed time */
    readonly secondsPerCount: (k: number) => number;
    readonly flagOf?: FlagOf;
}

/**
 * Performer `id`'s outlines over the show (see the header), given `base`, the piece their look
 * carries. Null when it never changes.
 */
export function performerOutlines(
    compiled: CompiledCues,
    id: number,
    base: Carry | null,
    { secondsPerCount, flagOf }: OutlineOptions,
): OutlineTimeline | null {
    const equipment = performerEquipment(compiled, id, base, flagOf);
    const events = performerHornEvents(
        compiled,
        id,
        equipment,
        secondsPerCount,
    );
    const carries = equipment?.carries ?? [base];
    const outlines: Outline[] = [];
    const keys = new Map<string, number>();
    const outlineOf = (carry: Carry | null, hold: HoldState) => {
        const outline: Outline = {
            carry,
            // empty hands hold nothing, however the cues would have them hold it
            hold: carry === null ? DEFAULT_HOLD : hold,
        };
        const key = JSON.stringify(outline);
        let index = keys.get(key);
        if (index === undefined) {
            index = outlines.length;
            outlines.push(outline);
            keys.set(key, index);
        }
        return index;
    };
    outlineOf(base, DEFAULT_HOLD);
    const timeline = events.map((e): OutlineEvent => {
        const carry = carries["held" in e ? e.held : 0];
        return {
            from: e.from,
            to: e.to,
            outline: outlineOf(carry, e.state),
            fromOutline:
                e.fromState !== null && e.to > e.from
                    ? outlineOf(carry, e.fromState)
                    : null,
        };
    });
    return outlines.length > 1 ? { outlines, events: timeline } : null;
}
