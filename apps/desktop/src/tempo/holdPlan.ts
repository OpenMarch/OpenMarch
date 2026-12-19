/**
 * Tempo mode: planning held counts (fermatas), shared between Edit music (`TempoBand`'s
 * `toggleHold` and `editHold`) and the agent's `set_held_counts` command.
 */
import { readMeters } from "./meters";
import { laneChangesOf, unitsOf } from "./setTempoPlan";
import { retime, type TempoEditResult } from "./tempoMath";
import type { DurationEdit } from "./tempoWrites";
import type { TempoData } from "./useTempoData";

/** Minimum seconds accepted by the inline hold-length editor */
export const HOLD_MIN_SECONDS = 0.05;
/** Maximum seconds accepted for a held count */
export const HOLD_MAX_SECONDS = 600;

/** Parse a hold length typed by the user (such as "2.5" or "2.5s"); null when out of range */
export function parseHoldSeconds(value: string): number | null {
    const seconds = Number(value.trim().replace(/s$/i, "").trim());
    return Number.isFinite(seconds) &&
        seconds >= HOLD_MIN_SECONDS &&
        seconds <= HOLD_MAX_SECONDS
        ? seconds
        : null;
}

/** Toggle one beat's hold flag: the next held set and whether the beat is now held */
export function planToggleHold(
    holds: ReadonlySet<number>,
    beat: number,
): { holds: Set<number>; making: boolean } {
    const next = new Set(holds);
    const making = !next.has(beat);
    if (making) next.add(beat);
    else next.delete(beat);
    return { holds: next, making };
}

/** Retime one held count to `seconds` (clamped at `MIN_COUNT_SECONDS`, no 20 BPM floor) */
export function planEditHold(
    durations: readonly number[],
    beat: number,
    seconds: number,
): TempoEditResult {
    return retime(durations, beat, beat + 1, [seconds], { hold: true });
}

/**
 * Plan setting or clearing fermatas on `beats`, optionally updating their duration in seconds in
 * the same undo step (`writeDurationsInTransaction`).
 */
export function planSetHeldCounts(
    data: Pick<TempoData, "durations" | "holds" | "changes" | "measures">,
    beats: readonly number[],
    held: boolean,
    seconds?: number,
): DurationEdit {
    const holds = new Set(data.holds);
    for (const beat of beats) {
        if (held) holds.add(beat);
        else holds.delete(beat);
    }
    if (!held || seconds === undefined) {
        return {
            before: data.durations,
            after: data.durations,
            holds,
        };
    }
    let after = [...data.durations];
    for (const beat of beats) {
        after = planEditHold(after, beat, seconds).durations;
    }
    const units = unitsOf(data.measures, readMeters(data.measures));
    const changes = laneChangesOf(
        { durations: data.durations, holds, changes: data.changes },
        units,
    );
    return {
        before: data.durations,
        after,
        holds,
        changes,
    };
}
