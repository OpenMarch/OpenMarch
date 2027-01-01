/**
 * Adding a cue over marked counts (docs/timeline/ui.md, UI-40, UI-41): the one way every cue is
 * added. Counts are marked first (a drag across a row, a click on it, or one count at the
 * playhead), then what happens there is picked from a menu. This file says what that menu holds
 * for the people the counts were marked for, and what a pick writes.
 *
 * What the marked counts mean is one rule for everything but a facing (UI-41):
 *
 * The menu's heading says which of the two it is and can change it (UI-43, `AddSpot.held`): "For
 * N counts, then back" or "From here on". A drag starts on the first and a click on the second:
 *
 * - **Two counts or more** are when it happens: whatever is picked starts on the first and is
 *   there for exactly those counts, and then what was there before shows again. A toss or spin
 *   takes them (a toss turns once a count, up to what its thing takes, `libraryWrite`); a
 *   position, a posture, a piece of equipment or being hidden is held for them, with no change
 *   leading into it.
 * - **One count** is where it starts: a value that can last is written from that count on, with
 *   its own change (a kneel's lead-in), as a chip writes it; a toss or spin takes its own counts.
 * - **A facing** turns over the marked counts, ending on the count after the last; one count is
 *   an instant turn on it.
 *
 * Counts typed with the name ("toss 6", "down 2") are used instead of the marked ones, with the
 * same meaning ("down 2" is Horns down for 2 counts, then back), and "x4" writes a toss or spin
 * that many times, back to back.
 *
 * Pure, so the menu, the commands and the tests read the same answers.
 */
import { cueLibraryValue } from "@openmarch/core";
import type { DatabaseCue } from "@/db-functions/cues";
import type { CueEdit } from "@/hooks/queries/useCues";
import { addHow, type AddTiming } from "./cueAddStore";
import { planInTurn } from "./cueAlike";
import {
    isLibraryChoice,
    planCueChoice,
    type CueChoice,
    type CueKind,
} from "./cueChoice";
import { transitionForTurn, turnCounts } from "./cueEdges";
import { repeatRoom } from "./cueRepeat";
import {
    isMomentaryChoice,
    isTossChoice,
    readCueText,
    withCounts,
    withRotations,
    wordFit,
} from "./cueText";
import { tossGroupsAt } from "./cueToss";
import {
    fitsAt,
    isMomentaryValue,
    leadCounts,
    leadRoom,
    offeredToss,
    ROTATIONS,
    tossCounts,
    transitionForLead,
} from "./libraryCues";
import type { EditorCues } from "./useShowCues";

/** The counts marked, and who for */
export interface AddSpot {
    /** A row's people, or the selection */
    readonly ids: readonly number[];
    /** The first count marked */
    readonly count: number;
    /** How many counts are marked, at least 1 */
    readonly length: number;
    /**
     * Whether what is picked is there for exactly the marked counts and then lets go ("For N
     * counts, then back", UI-43), even for one count. Left out: two counts or more are, and one
     * count is where it starts (the rule at the top of this file). A facing has no such choice
     */
    readonly held?: boolean;
    /**
     * The beat of the first count, where it isn't one of the show's stored counts (the playhead
     * past them, `playheadCueBeat`)
     */
    readonly beatId?: number;
}

/**
 * The spot some marked counts are, for cues of `kind`: the menu's two-way choice (`addHow`)
 * says whether what is picked is there for exactly the counts or from the first of them on. A
 * facing has no such choice: its counts are its turn's.
 */
export function markedSpot(
    kind: CueKind,
    marked: { readonly length: number; readonly how?: AddTiming },
    at: Pick<AddSpot, "ids" | "count" | "beatId">,
): AddSpot {
    const how = kind === "facing" ? null : addHow(marked);
    return {
        ...at,
        length: how === "from" ? 1 : Math.max(1, Math.round(marked.length)),
        ...(how !== null && { held: how === "for" }),
    };
}

/** One thing the menu can offer before it is known who it fits */
export interface AddCandidate {
    /** Its key among the cue tab's choices (`CueOption.key`) */
    readonly key: string;
    /** Its heading: what is held (Position), a family (Equipment), or null */
    readonly group: string | null;
    readonly choice: CueChoice;
}

/** One cue a pick writes: what, and for whom */
export interface AddWrite {
    readonly choice: CueChoice;
    readonly ids: readonly number[];
}

/** One line of the menu */
export interface AddEntry {
    readonly key: string;
    /** Its heading, or null for a line with none */
    readonly group: string | null;
    /** What picking it writes: one cue, or for the one Toss each group's own */
    readonly writes: readonly AddWrite[];
    /** The one Toss of people who hold different things */
    readonly merged: boolean;
}

/** The key of the one Toss a row of people holding different things has */
export const TOSS_KEY = "toss";

type Show = Pick<
    EditorCues,
    "cues" | "compiled" | "countOfBeat" | "beatIds" | "usualValue"
>;

/**
 * What the menu holds for `ids` on `count`: of `candidates`, each that fits someone, with who it
 * is written for. A Position value fits only who holds its thing on that count, so a row of
 * flags and rifles has each group's values under its own heading, and before them one Toss that
 * writes each group its own toss. With one group there are no headings.
 */
export function addEntries({
    show,
    ids,
    count,
    candidates,
    merge = true,
}: {
    show: Pick<Show, "compiled">;
    ids: readonly number[];
    count: number;
    candidates: readonly AddCandidate[];
    /** False keeps each group's own toss: what one cue can be changed to, not what is added */
    merge?: boolean;
}): AddEntry[] {
    const entries: AddEntry[] = [];
    for (const { key, group, choice } of candidates) {
        const value =
            choice.kind === "position"
                ? cueLibraryValue(choice.value)
                : undefined;
        const fits =
            choice.kind !== "position"
                ? ids
                : value
                  ? ids.filter((id) => fitsAt(show.compiled, value, id, count))
                  : [];
        if (fits.length === 0) continue;
        entries.push({
            key,
            group,
            writes: [{ choice, ids: fits }],
            merged: false,
        });
    }
    // One group of positions: its name is the row's, and a heading would only repeat it
    const poseGroups = new Set(
        entries.filter(isPose).map((entry) => entry.group),
    );
    if (poseGroups.size <= 1)
        return entries.map((entry) =>
            isPose(entry) ? { ...entry, group: null } : entry,
        );
    // People holding different things: one Toss for them all, each group its own
    const tosses = tossGroupsAt(show.compiled, ids, count);
    if (!merge || tosses.length < 2) return entries;
    const rest = entries.filter(
        (entry) => !entry.writes.some((write) => isTossChoice(write.choice)),
    );
    return [
        {
            key: TOSS_KEY,
            group: null,
            merged: true,
            writes: tosses.map((toss) => ({
                choice: { kind: "position" as const, value: toss.value.id },
                ids: toss.marcherIds,
            })),
        },
        ...rest,
    ];
}

const isPose = (entry: AddEntry): boolean =>
    entry.writes.some((write) => write.choice.kind === "position");

/** One line of the menu as what is typed in its filter box would write it */
export interface TypedEntry {
    readonly entry: AddEntry;
    /** Its writes with the counts and rotations typed */
    readonly writes: readonly AddWrite[];
    /** How many times it is written ("x4"); 1 unless typed */
    readonly times: number;
    /** Counts were typed for something that takes none (hiding and showing) */
    readonly noCounts: boolean;
}

/**
 * The lines of the menu that `text` means, the best match first, each as it would be written
 * (`readCueText`): "toss 6x" is the toss, six rotations; "down 4" is Horns down over 4 counts;
 * "rifle 8" a rifle for 8. A line matches by its name or one of its short forms (`wordsOf`).
 * Rotations leave only tosses, and "x4" only tosses and spins. Empty text is every line as it is.
 */
export function typedEntries({
    entries,
    wordsOf,
    text,
}: {
    entries: readonly AddEntry[];
    /** What a line can be typed as: its name, then its short forms */
    wordsOf: (entry: AddEntry) => readonly string[];
    text: string;
}): TypedEntry[] {
    const parts = readCueText(text);
    if (!parts)
        return entries.map((entry) => ({
            entry,
            writes: entry.writes,
            times: 1,
            noCounts: false,
        }));
    const best = (entry: AddEntry, name: string) =>
        wordsOf(entry).reduce<number | null>((most, word) => {
            const fit = wordFit(name, word);
            return fit !== null && (most === null || fit > most) ? fit : most;
        }, null);
    // All of it is a name ("side 1") before its end is read as counts
    const exact = entries.some((entry) => best(entry, parts.whole) === 4);
    const counted = !exact && parts.counts !== null;
    const found: (TypedEntry & { fit: number })[] = [];
    for (const entry of entries) {
        const fit = best(entry, counted ? parts.name : parts.whole);
        if (fit === null) continue;
        const choices = entry.writes.map((write) => write.choice);
        if (parts.rotations !== null && !choices.every(isTossChoice)) continue;
        if (parts.times !== null && !choices.every(isMomentaryChoice)) continue;
        let noCounts = false;
        const writes = entry.writes.map((write) => {
            let { choice } = write;
            if (counted) {
                const timed = withCounts(choice, parts.counts!);
                if (timed) choice = timed;
                else noCounts = true;
            }
            if (parts.rotations !== null)
                choice = withRotations(choice, parts.rotations);
            return { ...write, choice };
        });
        found.push({ entry, writes, times: parts.times ?? 1, noCounts, fit });
    }
    return found
        .map((one, i) => ({ one, i }))
        .sort((a, b) => b.one.fit - a.one.fit || a.i - b.i)
        .map(({ one: { fit: _, ...typed } }) => typed);
}

/**
 * How the counts of something added are said, which is what is written:
 *
 * - `for`: a toss or spin, for its counts.
 * - `back`: a value that can last, held for its counts, then what was there shows again.
 * - `from`: lasting from its count on, at once.
 * - `over`: lasting from its count on, changing over the counts before it (a facing: its turn).
 * - `instant`: a facing's turn at once.
 */
export type AddHow = "for" | "back" | "over" | "from" | "instant";

/** One write as it lands */
export interface AddLanding {
    /** The choice as it is written, its counts set */
    readonly choice: CueChoice;
    readonly ids: readonly number[];
    /** The count its cue sits on */
    readonly count: number;
    /** The counts it takes, is held for or changes over; null for one that lasts at once */
    readonly counts: number | null;
    readonly how: AddHow;
    /** The counts a change was shortened from, where it had less room than marked; else null */
    readonly cutFrom: number | null;
}

/** Whether a choice came with counts of its own: typed ones win over the marked counts */
const hasCounts = (choice: CueChoice): boolean =>
    isLibraryChoice(choice)
        ? choice.length !== undefined || choice.transition !== undefined
        : choice.kind === "equipment"
          ? choice.length !== undefined
          : choice.kind === "facing"
            ? choice.transition !== undefined
            : choice.length !== undefined;

/**
 * Where `write` lands for the counts marked (`AddSpot`), by the rules at the top of this file.
 * Null when it can't be written: nobody to write it for, or no count there.
 */
export function addLanding(
    show: Pick<Show, "cues" | "countOfBeat" | "beatIds">,
    spot: AddSpot,
    write: AddWrite,
): AddLanding | null {
    const { choice, ids } = write;
    const end = show.beatIds.length;
    if (ids.length === 0 || spot.count < 0) return null;
    const marked = Math.max(1, Math.round(spot.length));
    // For exactly the marked counts, or from the first of them on
    const forCounts = spot.held ?? marked > 1;
    const typed = hasCounts(choice);
    // The last count there is: nothing sits on the show's end or past it
    const last = Math.max(spot.count, end - 1);
    const countOf = (beatId: number) => show.countOfBeat.get(beatId);
    const base = { ids, count: spot.count, cutFrom: null };
    switch (choice.kind) {
        case "visible":
        case "equipment": {
            const length = typed
                ? (choice.length ?? null)
                : forCounts
                  ? marked
                  : null;
            const fits =
                length === null
                    ? null
                    : Math.max(1, Math.min(length, end - spot.count));
            return {
                ...base,
                choice: { ...choice, length: fits },
                counts: fits,
                how: fits === null ? "from" : "back",
            };
        }
        case "facing": {
            if (typed || marked === 1) {
                const turn = turnCounts(choice.transition ?? null);
                return {
                    ...base,
                    choice,
                    counts: turn,
                    how: turn === 0 ? "instant" : "over",
                };
            }
            const land = Math.min(spot.count + marked, last);
            const turn = land - spot.count;
            return {
                ...base,
                count: land,
                choice: { ...choice, transition: transitionForTurn(turn) },
                counts: turn,
                how: turn === 0 ? "instant" : "over",
            };
        }
        case "position":
        case "posture": {
            const value = cueLibraryValue(choice.value);
            if (!value) return null;
            if (isMomentaryValue(value)) {
                const turns = choice.settings?.[ROTATIONS];
                const asked =
                    choice.length ??
                    (forCounts
                        ? marked
                        : // "toss 6x" on one count is a 6-count toss: it turns once a count
                          typeof turns === "number"
                          ? turns
                          : // One count is where it starts: its own counts, as a chip's
                            tossCounts(value, null));
                const length = Math.max(
                    1,
                    Math.min(Math.round(asked), end - spot.count),
                );
                return {
                    ...base,
                    choice: { ...choice, length },
                    counts: length,
                    how: "for",
                };
            }
            // A value that can last, for counts: held for exactly them, then back (UI-41)
            const held = choice.length ?? (!typed && forCounts ? marked : null);
            if (held !== null) {
                const length = Math.max(
                    1,
                    Math.min(Math.round(held), end - spot.count),
                );
                return {
                    ...base,
                    choice: { ...choice, length },
                    counts: length,
                    how: "back",
                };
            }
            // On one count it lasts from there, its own change leading into it as far as
            // there is room for
            const lead = leadCounts(value, choice.transition);
            const room = leadRoom({
                cues: show.cues,
                type: choice.kind,
                marcherIds: ids,
                count: spot.count,
                countOf,
            });
            const fits = Math.min(lead, room);
            return {
                ...base,
                choice:
                    fits === lead
                        ? choice
                        : { ...choice, transition: transitionForLead(fits) },
                counts: fits === 0 ? null : fits,
                how: fits === 0 ? "from" : "over",
                cutFrom: fits < lead ? lead : null,
            };
        }
    }
}

/** What a pick writes */
export interface AddPlan {
    /** The one write; null when it changes nothing */
    readonly edit: CueEdit | null;
    /** Each cue it writes first, as it lands: the ones that are picked afterward */
    readonly made: readonly AddLanding[];
    /** How many times it is written: fewer than asked where they don't all fit */
    readonly times: number;
    /** What stops the rest, when fewer fit than were asked for; null when they all fit */
    readonly stoppedBy: "next" | "end" | null;
}

/**
 * Writing `writes` for the counts marked, as one undo step: each lands by its own rule
 * (`addLanding`) and is written as the cue tab's choice of it is (`planCueChoice`), so who
 * leaves which cue follows the rules every cue write does. `times` writes a toss or a spin that
 * many times, back to back, as many as fit before its performers' next cue or the show's end.
 */
export function planAdd({
    show,
    spot,
    writes,
    times = 1,
    labelFor,
    relabelFor,
}: {
    show: Pick<Show, "cues" | "countOfBeat" | "beatIds">;
    spot: AddSpot;
    writes: readonly AddWrite[];
    /** How many times a toss or spin is written ("x4"); 1 unless typed */
    times?: number;
    /** The label for a new cue of this kind with these performers */
    labelFor: (kind: CueKind) => (ids: readonly number[]) => string | null;
    /** The label for a cue now holding these performers */
    relabelFor: (ids: readonly number[]) => string | null;
}): AddPlan {
    const asked = Math.max(1, Math.floor(times));
    const end = show.beatIds.length;
    const countOf = (beatId: number) => show.countOfBeat.get(beatId);
    const made: AddLanding[] = [];
    const steps: ((now: readonly DatabaseCue[]) => CueEdit | null)[] = [];
    let most = 1;
    let stoppedBy: AddPlan["stoppedBy"] = null;
    for (const write of writes) {
        const landing = addLanding(show, spot, write);
        if (!landing) continue;
        made.push(landing);
        const { choice, ids, count } = landing;
        const length =
            landing.how === "for" && isLibraryChoice(choice)
                ? (landing.counts ?? 1)
                : null;
        // Only something with counts of its own is written more than once
        let fit = 1;
        if (asked > 1 && length !== null) {
            const room = repeatRoom({
                cues: show.cues,
                type: choice.kind,
                marcherIds: ids,
                start: count,
                length,
                countOf,
                showEnd: end,
            });
            fit = Math.min(asked, room.copies + 1);
            if (fit < asked) stoppedBy ??= room.stoppedBy;
        }
        most = Math.max(most, fit);
        for (let k = 0; k < fit; k++) {
            // The first on the marked count's own beat, which may be past the stored counts
            const beatId =
                k === 0 && count === spot.count && spot.beatId !== undefined
                    ? spot.beatId
                    : show.beatIds[count + k * (length ?? 0)];
            if (beatId === undefined) continue;
            steps.push((now) =>
                planCueChoice({
                    cues: now,
                    choice,
                    ids,
                    beatId,
                    editing: null,
                    labelFor: labelFor(choice.kind),
                    relabelFor,
                }),
            );
        }
    }
    return {
        edit: planInTurn(show.cues, steps),
        made,
        times: most,
        stoppedBy: most < asked ? stoppedBy : null,
    };
}

/** The value a cue of `choice` is stored with, as far as finding it again needs */
export function writtenValue(choice: CueChoice): string | null {
    if (!isLibraryChoice(choice)) return null;
    const value = cueLibraryValue(choice.value);
    return value ? offeredToss(value).id : choice.value;
}
