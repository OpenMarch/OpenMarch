import { BinaryReader } from "./binaryReader";
import type { DrillContinuity, DrillPerformer, DrillSet } from "./types";

/** One `COM2` phrase as the file holds it. */
export interface ContinuityPhrase {
    /** First count of the phrase, on the set list's count scale. */
    firstCount: number;
    /** Last count of the phrase. */
    lastCount: number;
    text: string;
    /** Decimal marker ids it applies to. */
    markerIds: string[];
}

/**
 * `COM2` (FORMAT.md §2.7): `u16 phraseCount`, then per phrase `u16 firstCount,
 * u16 lastCount, u16 maskLen, mask, u16 textLen, UTF-8 text, u16 n, n × u64 marker id`. The mask
 * (a run of `X` and `s`, meaning unknown) is skipped. Reading stops at a phrase that runs past the
 * chunk.
 */
export function readContinuity(payload: Uint8Array): ContinuityPhrase[] {
    const reader = new BinaryReader(payload);
    if (reader.remaining < 2) return [];
    const count = reader.u16();
    const phrases: ContinuityPhrase[] = [];
    for (let i = 0; i < count; i++) {
        if (reader.remaining < 6) break;
        const firstCount = reader.u16();
        const lastCount = reader.u16();
        const maskLength = reader.u16();
        if (reader.remaining < maskLength + 2) break;
        reader.skip(maskLength);
        const textLength = reader.u16();
        if (reader.remaining < textLength + 2) break;
        const text = reader.utf8(textLength);
        const idCount = reader.u16();
        if (reader.remaining < idCount * 8) break;
        const markerIds: string[] = [];
        for (let k = 0; k < idCount; k++) markerIds.push(reader.u64String());
        phrases.push({ firstCount, lastCount, text, markerIds });
    }
    return phrases;
}

/**
 * The show's continuity: each phrase's marker ids become the ids of the performers and props the
 * show keeps (a merged prop's other markers name the kept prop), in order and once each. A phrase
 * that names none of them is dropped. `setIndex` is the set whose move holds the phrase's counts:
 * the previous set's count < `lastCount` ≤ the set's count, and `firstCount` ≥ the previous set's
 * count. A phrase over more than one move, or none, gets no `setIndex`.
 */
export function buildContinuity(
    phrases: ContinuityPhrase[],
    kept: DrillPerformer[],
    sets: DrillSet[],
): DrillContinuity[] {
    const idFor = new Map<string, string>();
    for (const performer of kept) {
        for (const id of performer.propParts ?? []) idFor.set(id, performer.id);
        idFor.set(performer.id, performer.id);
    }
    const continuity: DrillContinuity[] = [];
    for (const phrase of phrases) {
        const performerIds = [
            ...new Set(
                phrase.markerIds.flatMap((id) => {
                    const performerId = idFor.get(id);
                    return performerId === undefined ? [] : [performerId];
                }),
            ),
        ];
        if (performerIds.length === 0) continue;
        const setIndex = moveHolding(phrase, sets);
        continuity.push({
            text: phrase.text,
            performerIds,
            ...(setIndex === undefined ? {} : { setIndex }),
        });
    }
    return continuity;
}

function moveHolding(
    { firstCount, lastCount }: ContinuityPhrase,
    sets: DrillSet[],
): number | undefined {
    for (let i = 1; i < sets.length; i++) {
        const previous = sets[i - 1]!.startCount;
        if (
            previous < lastCount &&
            lastCount <= sets[i]!.startCount &&
            firstCount >= previous
        ) {
            return i;
        }
    }
    return undefined;
}
