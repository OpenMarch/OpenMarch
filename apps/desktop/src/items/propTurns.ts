/**
 * A prop's turn is its Facing (ADR 0015, 2026-12-05 amendment; fork #1094): the same cue type
 * performers use, compiled for the props alone, so a prop turns like a performer does, at an even
 * speed, landing on the cue's count, and the nearest way round for a direction.
 *
 * Two conventions meet here. A Facing angle turns anticlockwise on screen (0° front, 90° side 2);
 * an Outline's `rotation` turns clockwise on screen (`placeOutline`). A prop facing 90° is drawn
 * at rotation −90°, and so on.
 *
 * Pure: no React or database.
 */
import {
    compileCues,
    facingAt,
    itemGeometryAt,
    nearestEquivalentDegrees,
    visibleAt,
    type CompiledCues,
    type CompileInput,
    type CueInput,
    type GeometryChange,
    type ItemGeometry,
} from "@openmarch/core";
import { cueClockAtBeat } from "@/cues/fieldFacing";
import {
    emptyPlan,
    landOn,
    sameSetting,
    type EquipmentSet,
} from "@/cues/equipment";
import type { DatabaseCue } from "@/db-functions/cues";

/**
 * A prop's Outline rotation (degrees, clockwise on screen) at a beat position. `firstTurn` is
 * where its first Facing cue starts turning and where it lands (beat positions), when it has one.
 */
export type PropTurnAt = ((position: number) => number) & {
    readonly firstTurn?: { readonly start: number; readonly lands: number };
};

/** Each prop's turn, by its marcher id. */
export type PropTurns = ReadonlyMap<number, PropTurnAt>;

/** Whether a prop is on the field (its Visible cues, fork #1245) at a beat position. */
export type PropShownAt = (position: number) => boolean;

/** Each prop with a Visible cue, by its marcher id; one left out is always on the field. */
export type PropShown = ReadonlyMap<number, PropShownAt>;

/** The Outline rotation a Facing angle draws, and the reverse: the same number, negated. */
export const rotationOfFacing = (degrees: number): number =>
    degrees === 0 ? 0 : -degrees;
export const facingOfRotation = rotationOfFacing;

/** What the props' compile reads of a beat: spec beats in order, beat 0 included. */
export interface PropTurnBeat {
    readonly id: number;
    readonly duration: number;
}

/** The compile's counts: each timed beat (one with a duration), in order. */
export function countsOfBeats(
    beats: readonly PropTurnBeat[],
): ReadonlyMap<number, number> {
    const counts = new Map<number, number>();
    for (const beat of beats)
        if (beat.duration > 0) counts.set(beat.id, counts.size);
    return counts;
}

/**
 * The props' Facing, compiled on its own: the props (by marcher id) and the show's Facing cues.
 * Performers' cues that name no prop reach nobody here and are left out.
 */
export function compilePropFacing(
    beats: readonly PropTurnBeat[],
    cues: readonly CueInput[],
    propIds: readonly number[],
    travelHeadings?: CompileInput["travelHeadings"],
): CompiledCues {
    return compilePropCues(beats, cues, propIds, "facing", travelHeadings);
}

/** The props' cues of `type`, compiled on their own (`compilePropFacing`). */
function compilePropCues(
    beats: readonly PropTurnBeat[],
    cues: readonly CueInput[],
    propIds: readonly number[],
    type: "facing" | "visible",
    travelHeadings?: CompileInput["travelHeadings"],
): CompiledCues {
    const props = new Set(propIds);
    return compileCues({
        travelHeadings,
        beats: beats
            .filter((b) => b.duration > 0)
            .map((b) => ({ id: b.id, duration: b.duration })),
        marchers: propIds.map((id) => ({
            id,
            section: "",
            carries: "none",
            type: "prop",
        })),
        cues: cues.filter(
            (c) => c.type === type && c.marcherIds.some((id) => props.has(id)),
        ),
    });
}

/**
 * Each prop's turn over the show, from its Facing cues: at beat position `position` (a spec beat,
 * fractional between clicks), the Outline rotation its Facing gives.
 *
 * @param beats the show's spec beats in order, beat 0 included
 */
export function propTurns(
    beats: readonly PropTurnBeat[],
    cues: readonly CueInput[],
    propIds: readonly number[],
    travelHeadings?: CompileInput["travelHeadings"],
): PropTurns {
    if (propIds.length === 0) return new Map();
    const compiled = compilePropFacing(beats, cues, propIds, travelHeadings);
    const counts = countsOfBeats(beats);
    const indexOf = new Map(beats.map((beat, i) => [beat.id, i]));
    return new Map(
        propIds.map((id) => {
            const turnAt: PropTurnAt = Object.assign(
                (position: number) =>
                    rotationOfFacing(
                        facingAt(
                            compiled,
                            id,
                            cueClockAtBeat(beats, counts, position),
                        ),
                    ),
                { firstTurn: firstTurnOf(cues, id, indexOf) },
            );
            return [id, turnAt];
        }),
    );
}

/**
 * Where prop `id`'s earliest Facing cue starts turning and where it lands, in beat positions: it
 * lands on its beat, and a turn over `transition` counts starts that many counts earlier, counted
 * inclusively as cues are. Undefined with none.
 */
function firstTurnOf(
    cues: readonly CueInput[],
    id: number,
    indexOf: ReadonlyMap<number, number>,
): { start: number; lands: number } | undefined {
    let first: { start: number; lands: number } | undefined;
    for (const cue of cues) {
        if (cue.type !== "facing" || !cue.marcherIds.includes(id)) continue;
        const lands = indexOf.get(cue.beatId);
        if (lands === undefined) continue;
        const length = cue.transition ?? 0;
        const start = length > 1 ? lands - (length - 1) : lands;
        if (!first || start < first.start) first = { start, lands };
    }
    return first;
}

/**
 * Whether each prop with a Visible cue is on the field (fork #1245) at a beat position (a spec
 * beat, fractional between clicks). Props with none are left out: always on the field.
 *
 * @param beats the show's spec beats in order, beat 0 included
 */
export function propShown(
    beats: readonly PropTurnBeat[],
    cues: readonly CueInput[],
    propIds: readonly number[],
): PropShown {
    const props = new Set(propIds);
    const withCue = [
        ...new Set(
            cues
                .filter((c) => c.type === "visible")
                .flatMap((c) => c.marcherIds.filter((id) => props.has(id))),
        ),
    ];
    if (withCue.length === 0) return new Map();
    const compiled = compilePropCues(beats, cues, withCue, "visible");
    const counts = countsOfBeats(beats);
    return new Map(
        withCue.map((id) => [
            id,
            (position: number) =>
                visibleAt(
                    compiled,
                    id,
                    cueClockAtBeat(beats, counts, position),
                ),
        ]),
    );
}

/**
 * The position whose turn a prop shows at `position` (owner, 2026-12-08, option A twice). A prop
 * is on the field for the whole show (#1242) and, before the count it was made on (its first
 * Outline change), faces the earliest turn it was given:
 *
 * - its first Facing cue's angle, until that cue lands, when the cue starts before the made count
 *   (a turn set before it), so a turn there takes effect and nothing swings back;
 * - otherwise the turn it has on the made count (made turned: never facing front before it).
 *
 * From then on, its Facing as the cues say.
 */
function heldTurnPosition(
    changes: readonly GeometryChange[],
    position: number,
    turnAt: PropTurnAt,
): number {
    const made = Math.min(...changes.map((change) => change.beat));
    const first = turnAt.firstTurn;
    if (first && first.start < made)
        return position < first.lands ? first.lands : position;
    return Math.max(position, made);
}

/**
 * An item's Outline at `position` (`itemGeometryAt`), turned by its Facing when it's a prop.
 * Anything else (equipment) keeps its stored rotation.
 */
export function itemGeometryWithTurn(
    changes: readonly GeometryChange[],
    position: number,
    turnAt: PropTurnAt | undefined,
): ItemGeometry | null {
    const geometry = itemGeometryAt(changes, position);
    if (!geometry || !turnAt) return geometry;
    return {
        ...geometry,
        rotation: turnAt(heldTurnPosition(changes, position, turnAt)),
    };
}

/**
 * How many counts a turn set at the playhead takes: from the start flag's count to the
 * playhead's, counted inclusively as every cue's transition is, so it starts as the movers leave
 * the start flag and lands as they arrive. Null (instant) for a window of one count or none.
 */
export function turnTransition(
    startCount: number | null,
    playheadCount: number,
): number | null {
    if (startCount === null) return null;
    const length = playheadCount - startCount + 1;
    return length > 1 ? length : null;
}

/**
 * The Facing angle to store for a prop turned by hand to `degrees` at beat position `playhead`,
 * for a cue on `beatId` whose turn takes `transition` counts. A prop following its path shows an
 * angle that counts the path's laps, and the turn starts without them, so storing it as shown
 * would spin the prop through every lap. The prop turns instead from where its turn starts, the
 * near way round to where the path had it, plus what the hand added. Any other prop's angle is
 * stored as given, spins and all.
 *
 * @param shownBeats the beats the field shows the prop with, where `beats` goes on past them to the
 *   cue's: with more beats the path's last heading would be read differently from what was shown
 */
export function handTurnDegrees({
    beats,
    shownBeats = beats,
    cues,
    travelHeadings,
    marcherId,
    playhead,
    beatId,
    transition,
    degrees,
}: {
    beats: readonly PropTurnBeat[];
    shownBeats?: readonly PropTurnBeat[];
    cues: readonly CueInput[];
    travelHeadings: CompileInput["travelHeadings"];
    marcherId: number;
    playhead: number;
    beatId: number;
    transition: number | null;
    degrees: number;
}): number {
    if (!travelHeadings) return degrees;
    const compiled = compilePropFacing(
        shownBeats,
        cues,
        [marcherId],
        travelHeadings,
    );
    const clock = cueClockAtBeat(
        shownBeats,
        countsOfBeats(shownBeats),
        playhead,
    );
    const now = compiled
        .segments(marcherId, "facing")
        .findLast((s) => s.from <= clock);
    if (!now?.travelDegrees) return degrees;
    // The turn as it will be, for the angle it starts from
    const turn: CueInput = {
        id: Math.max(0, ...cues.map((c) => c.id)) + 1,
        type: "facing",
        beatId,
        value: "builtin:facing.angle",
        settings: { degrees },
        length: null,
        transition,
        marcherIds: [marcherId],
    };
    const others = cues.filter(
        (c) => c.beatId !== beatId || !c.marcherIds.includes(marcherId),
    );
    const start = compilePropFacing(
        beats,
        [...others, turn],
        [marcherId],
        travelHeadings,
    )
        .segments(marcherId, "facing")
        .find((s) => s.cueId === turn.id)?.fromDegrees;
    if (start === undefined) return degrees;
    const shown = facingAt(compiled, marcherId, clock);
    return nearestEquivalentDegrees(shown, start) + (degrees - shown);
}

/**
 * Turning prop `marcherId` to `degrees` (a Facing angle) on `beatId`: it leaves its other Facing
 * cues on that count (a cue left with nobody is deleted), then joins the cue there that sets the
 * same angle over the same counts, or a new lasting Angle cue is made. One undo step.
 */
export function planPropTurn({
    cues,
    marcherId,
    beatId,
    degrees,
    transition,
    label,
}: {
    cues: readonly DatabaseCue[];
    marcherId: number;
    beatId: number;
    degrees: number;
    transition: number | null;
    label: string | null;
}): EquipmentSet {
    const plan = emptyPlan();
    const value = "builtin:facing.angle";
    const settings = { degrees };
    const made = { value, settings, transition } as unknown as DatabaseCue;
    const target = landOn({
        cues,
        type: "facing",
        beatId,
        length: null,
        value,
        matches: (c) => sameSetting(c, made),
        marcherIds: [marcherId],
        relabelFor: () => null,
        plan,
    });
    if (target) {
        if (!target.marcherIds.includes(marcherId))
            plan.modifiedCues.push({
                id: target.id,
                marcherIds: [...target.marcherIds, marcherId].sort(
                    (a, b) => a - b,
                ),
            });
    } else
        plan.newCues.push({
            type: "facing",
            beatId,
            value,
            settings,
            transition,
            marcherIds: [marcherId],
            label,
        });
    return plan;
}
