/**
 * Performers' Facing and Visible cues in the `.om` export (schema 0.4.0, README "Facing" and
 * "Visible"): each performer's angle and whether they're on the field, as the 2D field shows
 * them (`facingAt` and `visibleAt` on the editor's compile, at the count clock of each beat),
 * written as the keys a reader plays back to the same values at every tick.
 *
 * A performer whose value is the default the whole show (front, shown) gets no entry. Every
 * performer's facing is written the same way, whatever turns them: a section that starts facing
 * a side (bass drums) gets a key on tick 0, as the README asks, cue or no cue (owner,
 * 2026-12-11: no special case for bass drums).
 */
import { facingAt, visibleAt, type CompiledCues } from "@openmarch/core";
import type { OpenMarchShowData } from "@openmarch/schema";
import { cueClockAtBeat } from "@/cues/fieldFacing";
import {
    TRAVEL_TOLERANCE,
    heldFromShowEnd,
    joinedKeys,
    linearKeys,
    stepKeys,
} from "./track-keys";

export interface PerformerTrackSource {
    /** The performers, in the file's order */
    marcherIds: readonly number[];
    /** The show's cues compiled (`compileShowCues`) */
    compiled: CompiledCues;
    /** Spec beats in order, beat 0 included, and each timed beat's count */
    beats: readonly { readonly id: number }[];
    countOfBeat: ReadonlyMap<number, number>;
    /** Who any Facing or Visible cue names: everyone else keeps one value all show */
    namedBy: { facing: ReadonlySet<number>; visible: ReadonlySet<number> };
    /** Who faces their direction of travel somewhere in the show */
    travelers?: ReadonlySet<number>;
    /** The last beat position a value can change on */
    lastBeat: number;
    /** The show's end beat (the last page's end): every value holds from there on */
    showEndBeat?: number;
}

type FacingEntry = NonNullable<OpenMarchShowData["facing"]>[number];
type VisibleEntry = NonNullable<OpenMarchShowData["visible"]>[number];

/** How long building may hold the main thread before it yields, in milliseconds. */
const SLICE_MS = 8;

const yieldToEventLoop = () =>
    new Promise<void>((resolve) => setTimeout(resolve, 0));

/** The performers' `facing` and `visible` lists, each left empty when no one has an entry. */
export async function buildPerformerTracks(
    source: PerformerTrackSource,
): Promise<{ facing: FacingEntry[]; visible: VisibleEntry[] }> {
    const { compiled, beats, countOfBeat } = source;
    const clock = heldFromShowEnd(
        (beat: number) => cueClockAtBeat(beats, countOfBeat, beat),
        source.showEndBeat,
    );
    const facing: FacingEntry[] = [];
    const visible: VisibleEntry[] = [];
    let sliceStart = performance.now();
    for (const id of source.marcherIds) {
        const angleAt = (beat: number) => {
            const degrees = facingAt(compiled, id, clock(beat));
            return [degrees === 0 ? 0 : degrees];
        };
        // No cue names them: the angle they start with is theirs all show (a section default)
        const named = source.namedBy.facing.has(id);
        const exact = linearKeys(angleAt, named ? source.lastBeat : 0, [0]);
        const keys = source.travelers?.has(id)
            ? joinedKeys(exact, TRAVEL_TOLERANCE)
            : exact;
        if (keys.length > 0)
            facing.push({
                marcherId: String(id),
                keys: keys.map((k) => ({
                    tick: k.tick,
                    easeTicks: k.easeTicks,
                    degrees: k.value[0]!,
                })),
            });
        if (source.namedBy.visible.has(id)) {
            const shown = stepKeys(
                (beat) => visibleAt(compiled, id, clock(beat)),
                source.lastBeat,
                true,
            );
            if (shown.length > 0)
                visible.push({
                    marcherId: String(id),
                    keys: shown.map((k) => ({
                        tick: k.tick,
                        easeTicks: k.easeTicks,
                        visible: k.value,
                    })),
                });
        }
        if (performance.now() - sliceStart > SLICE_MS) {
            await yieldToEventLoop();
            sliceStart = performance.now();
        }
    }
    return { facing, visible };
}
