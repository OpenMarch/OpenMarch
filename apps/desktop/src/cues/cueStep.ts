/**
 * Step entry (docs/timeline/ui.md, UI-34): where the playhead goes after an entry made at it, so
 * a run of changes is written by choosing or typing one after another. Pure: the cue commands,
 * the toolbar's line and the tests read the same answer.
 *
 * - An entry steps by its own length: the counts typed for how long equipment lasts ("rifle 8"),
 *   the counts a turn takes ("back 4") or a position or posture changes over ("down 4"), and the
 *   counts of a toss or spin, which has a length of its own even from a chip (two counts, or the
 *   counts typed: "toss 4"). Every other entry steps one count: a chip, a typed name alone, Hide
 *   and Show.
 * - A toss or spin written several times ("drop 2 x4", UI-37) steps past them all: its counts,
 *   that many times.
 * - Only an entry that sets the selection at the playhead steps. One that changes the picked cue
 *   (`editableCue`) is as it always was.
 * - Not while the show plays, and only in Animate, where the switch is.
 * - Never past the show's end: there the entry still lands and the playhead stays.
 */
import { cueLibraryValue } from "@openmarch/core";
import type { CueChoice } from "./cueChoice";
import { turnCounts } from "./cueEdges";
import { isMomentaryValue, leadCounts, tossCounts } from "./libraryCues";
import { countToSpecBeat } from "./kindRows";

/**
 * How many counts the playhead moves on after `choice` is entered; `times` is how many of a toss
 * or spin are written back to back
 */
export function stepCounts(choice: CueChoice, times = 1): number {
    switch (choice.kind) {
        case "equipment":
            return Math.max(1, choice.length ?? 1);
        case "facing":
            // A turn leads into its cue: the same number of counts on is where the next turn
            // of that length lands, starting as this one ends
            return Math.max(1, turnCounts(choice.transition ?? null));
        case "visible":
            return 1;
        case "position":
        case "posture": {
            const value = cueLibraryValue(choice.value);
            // A toss or spin steps past itself, from a chip too: the next entry lands as it ends
            if (isMomentaryValue(value))
                return tossCounts(value, choice.length) * Math.max(1, times);
            // A lasting value steps one count, or the counts typed for its change
            return choice.transition == null
                ? 1
                : Math.max(1, leadCounts(value, choice.transition));
        }
    }
}

/** What an entry does about the playhead while Step entry is on */
export interface EntryStep {
    /** The spec beat the playhead moves on to; null where it stays (the show's end) */
    readonly to: number | null;
    /** How many counts that is; 0 where it stays */
    readonly counts: number;
}

/**
 * What entering `choice` does next, or null when the entry is as it always was: Step entry is
 * off, Animate isn't on screen, the show plays, the entry changes the picked cue, or there is no
 * count at the playhead. With an answer, the cue the entry makes isn't picked and no cue stays
 * picked: a picked cue would be changed, not added to, once the playhead came to rest on it.
 */
export function entryStep({
    on,
    animate,
    playing,
    changesPicked,
    choice,
    times = 1,
    count,
    from,
    end,
    beatIds,
    specOf,
}: {
    /** The switch (`useCueStepStore`) */
    on: boolean;
    /** Animate is on screen */
    animate: boolean;
    playing: boolean;
    /** The entry changes the picked cue instead of adding one (`editableCue`) */
    changesPicked: boolean;
    choice: CueChoice;
    /** How many of a toss or spin are written back to back ("x4"); 1 for everything else */
    times?: number;
    /** The compile's count at the playhead (`playheadCueCount`), or null */
    count: number | null;
    /** The spec beat the entry lands on (`playheadCueBeat`) */
    from: number;
    /** The spec beat the playhead never steps past: the show's end; null when unknown */
    end: number | null;
    /** The compile's beat ids, in count order (`ShowCues.beatIds`) */
    beatIds: readonly number[];
    /** Each beat id's spec beat */
    specOf: ReadonlyMap<number, number>;
}): EntryStep | null {
    if (!on || !animate || playing || changesPicked || count === null)
        return null;
    const by = stepCounts(choice, times);
    const to = countToSpecBeat(count + by, beatIds, specOf);
    if (end === null || to <= end)
        return to > from ? { to, counts: by } : { to: null, counts: 0 };
    return end > from
        ? { to: end, counts: end - from }
        : { to: null, counts: 0 };
}
