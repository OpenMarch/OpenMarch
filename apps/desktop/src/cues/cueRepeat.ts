/**
 * Same again (docs/timeline/ui.md, UI-40): a cue with a length (a toss or a spin) written again
 * and again, back to back, in one write. "Drop spin for 2" on count 1, four in all, is drop spins
 * from count 1 to count 9. The + after a picked block writes one more, and dragged it writes as
 * many as it is dragged over.
 *
 * - Each copy is the cue again, its own length, starting where the one before it ends.
 * - Copies stop before the next cue any of their performers has of that type, and at the end of
 *   the show: a copy is written whole or not at all.
 * - Each lands by the rule every cue write follows (`planCueCopy`, so `landOn`), and they are
 *   plain, separate cues afterwards.
 *
 * Pure, so the lanes, the commands and the tests read the same answers.
 */
import type { DatabaseCue } from "@/db-functions/cues";
import type { CueEdit } from "@/hooks/queries/useCues";
import { planInTurn } from "./cueAlike";
import { planCueCopy } from "./cueCopy";
import type { CueScope } from "./cueSelectionStore";
import { equipmentSetIsEmpty } from "./equipment";
import { partOf } from "./facingSplit";

/**
 * Who a copy or a repeat of `cue` is for (UI-32): the selected part of a cue made for more, as
 * every change to such a cue is, unless its switch was set to All; else everyone in it.
 */
export const copyWho = (
    cue: DatabaseCue,
    selectedIds: readonly number[],
    scope: CueScope,
): readonly number[] =>
    scope === "only"
        ? (partOf(cue, selectedIds) ?? cue.marcherIds)
        : cue.marcherIds;

/** How much room there is to repeat something */
export interface RepeatRoom {
    /** How many copies fit after the first: 0 when there is no room */
    readonly copies: number;
    /** What stops them: their performers' next cue, or the end of the show */
    readonly stoppedBy: "next" | "end";
    /** The count the copies can't pass: where that next cue starts, or the show ends */
    readonly until: number;
}

/**
 * The room after something `length` counts long on `start` for `marcherIds`: how many more of it
 * fit, back to back, before their next cue of `type` (any sort: lasting, toss or spin) or the
 * show's end. `except` is the cue itself, when it is a stored one.
 */
export function repeatRoom({
    cues,
    type,
    marcherIds,
    start,
    length,
    countOf,
    showEnd,
    except,
}: {
    cues: readonly DatabaseCue[];
    type: string;
    marcherIds: readonly number[];
    start: number;
    length: number;
    /** A beat's count, or undefined for one that isn't a count */
    countOf: (beatId: number) => number | undefined;
    /** The count the show ends on: nothing is written on it or past it */
    showEnd: number;
    except?: number;
}): RepeatRoom {
    const who = new Set(marcherIds);
    let next: number | null = null;
    for (const other of cues) {
        if (other.id === except || other.type !== type) continue;
        if (!other.marcherIds.some((id) => who.has(id))) continue;
        const at = countOf(other.beatId);
        if (at === undefined || at <= start) continue;
        next = next === null ? at : Math.min(next, at);
    }
    const stoppedBy = next !== null && next <= showEnd ? "next" : "end";
    const until = stoppedBy === "next" ? next! : showEnd;
    const size = Math.max(1, length);
    return {
        copies: Math.max(0, Math.floor((until - start) / size) - 1),
        stoppedBy,
        until,
    };
}

/** The room after `cue` for `marcherIds` (`repeatRoom`); null for a cue with no length or no count */
export function cueRepeatRoom({
    cues,
    cue,
    marcherIds,
    countOf,
    showEnd,
}: {
    cues: readonly DatabaseCue[];
    cue: DatabaseCue;
    /** Who the copies are for: the cue's performers, or the selected part of them */
    marcherIds: readonly number[];
    countOf: (beatId: number) => number | undefined;
    showEnd: number;
}): RepeatRoom | null {
    const start = countOf(cue.beatId);
    if (cue.length === null || start === undefined) return null;
    const theirs = new Set(cue.marcherIds);
    const who = marcherIds.filter((id) => theirs.has(id));
    if (who.length === 0) return null;
    return repeatRoom({
        cues,
        type: cue.type,
        marcherIds: who,
        start,
        length: cue.length,
        countOf,
        showEnd,
        except: cue.id,
    });
}

/** What a repeat writes, and how far it reaches */
export interface CueRepeat {
    /** The one write, or null when it writes nothing */
    readonly edit: CueEdit | null;
    /** How many copies it makes: what was asked for, or as many as fit */
    readonly copies: number;
    /** The count the last copy ends on (the cue's own end with no copy) */
    readonly end: number;
}

/**
 * Repeating `cue` for `marcherIds`: `copies` more of it after it, back to back, as one undo step.
 * Fewer where they don't all fit (`cueRepeatRoom`); none for a cue with no length. Each copy sets
 * what the cue sets, the same way, and lands as a copy to that count would (`planCueCopy`).
 */
export function planCueRepeat({
    cues,
    cue,
    marcherIds,
    copies,
    countOf,
    beatIdAt,
    showEnd,
    relabelFor,
}: {
    cues: readonly DatabaseCue[];
    cue: DatabaseCue;
    marcherIds: readonly number[];
    /** How many copies are asked for, the cue itself not counted */
    copies: number;
    countOf: (beatId: number) => number | undefined;
    /** The beat a count is, or undefined for a count with none */
    beatIdAt: (count: number) => number | undefined;
    showEnd: number;
    /** The label for a cue now holding these performers */
    relabelFor: (marcherIds: readonly number[]) => string | null;
}): CueRepeat {
    const start = countOf(cue.beatId) ?? 0;
    const length = cue.length ?? 0;
    const room = cueRepeatRoom({ cues, cue, marcherIds, countOf, showEnd });
    const made = Math.max(0, Math.min(Math.floor(copies), room?.copies ?? 0));
    const beats: number[] = [];
    for (let k = 1; k <= made; k++) {
        const beatId = beatIdAt(start + k * length);
        if (beatId === undefined) break;
        beats.push(beatId);
    }
    const edit = planInTurn(
        cues,
        beats.map((beatId) => (now: readonly DatabaseCue[]) => {
            const plan = planCueCopy({
                cues: now,
                cue,
                marcherIds,
                beatId,
                relabelFor,
            });
            return equipmentSetIsEmpty(plan) ? null : plan;
        }),
    );
    return {
        edit,
        copies: beats.length,
        end: start + (beats.length + 1) * length,
    };
}

/**
 * Repeating every one of `repeats` in one write, each planned on the show as the ones before it
 * left it: several picked cues (a toss written for flags and rifles at once, UI-38), each with
 * the copies it has room for. Null when nothing is written.
 */
export function planCuesRepeat({
    cues,
    repeats,
    ...rest
}: {
    cues: readonly DatabaseCue[];
    /** Each cue to repeat, and who its copies are for (`copyWho`) */
    repeats: readonly {
        readonly cue: DatabaseCue;
        readonly marcherIds: readonly number[];
    }[];
    copies: number;
    countOf: (beatId: number) => number | undefined;
    beatIdAt: (count: number) => number | undefined;
    showEnd: number;
    relabelFor: (marcherIds: readonly number[]) => string | null;
}): CueEdit | null {
    return planInTurn(
        cues,
        repeats.map(({ cue, marcherIds }) => (now: readonly DatabaseCue[]) => {
            // As it is now: an earlier cue's copies may have changed who it is for
            const still = now.find((c) => c.id === cue.id);
            return still
                ? planCueRepeat({ ...rest, cues: now, cue: still, marcherIds })
                      .edit
                : null;
        }),
    );
}

/** Where a picked run of tosses or spins ends, and what is written again after it */
export interface RepeatTail {
    /** The picked cues that end last: the ones "Same again" writes once more */
    readonly cues: readonly DatabaseCue[];
    /** The count they end on, where the next one starts */
    readonly end: number;
    /** How long the next one is: the longest of them */
    readonly length: number;
    /** How many there are back to back so far, by where they start: 1 for one cue */
    readonly runs: number;
}

/**
 * The tail of the picked tosses and spins `cues` (each with a length): a run written with "Same
 * again" stays picked as one, and its + is after the last of it. Null with none.
 */
export function repeatTail(
    cues: readonly DatabaseCue[],
    countOf: (beatId: number) => number | undefined,
): RepeatTail | null {
    const spans = cues.flatMap((cue) => {
        const start = countOf(cue.beatId);
        return cue.length === null || start === undefined
            ? []
            : [{ cue, start, end: start + cue.length }];
    });
    if (spans.length === 0) return null;
    const end = Math.max(...spans.map((span) => span.end));
    const tail = spans.filter((span) => span.end === end);
    return {
        cues: tail.map((span) => span.cue),
        end,
        length: Math.max(...tail.map((span) => span.cue.length ?? 1)),
        runs: new Set(spans.map((span) => span.start)).size,
    };
}
