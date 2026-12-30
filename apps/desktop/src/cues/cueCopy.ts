/**
 * "Copy to playhead" (docs/timeline/ui.md, UI-32): the picked cue again on another count, for the
 * same performers or the selected part of them. Pure, so the command and its tests read the same
 * answers.
 */
import type { DatabaseCue } from "@/db-functions/cues";
import {
    editedPerformers,
    emptyPlan,
    landOn,
    sameSetting,
    type EquipmentSet,
} from "./equipment";

/**
 * Whether `count` is still on a cue's own counts, where a copy of it can't go: a lasting cue from
 * its start up to and on its end, a momentary one from its start to before its end.
 *
 * Inside them its performers already do what it sets. A lasting cue's end is where their next cue
 * starts, and where a click on its bar leaves the playhead, so a copy there would replace that next
 * cue without the count having been chosen. A momentary cue's end is free: a copy there is the
 * cue again, right after.
 */
export function copyCovers(
    cue: Pick<DatabaseCue, "length">,
    span: { start: number; end: number } | null,
    count: number | null,
): boolean {
    if (!span || count === null || count < span.start) return false;
    return cue.length === null ? count <= span.end : count < span.end;
}

/** Whether `other` is a cue the copy of `cue` would be: the same type, setting, length and turn */
const sameCue = (cue: DatabaseCue, other: DatabaseCue): boolean =>
    other.type === cue.type &&
    other.length === cue.length &&
    sameSetting(other, cue);

/**
 * What copying `cue` to `beatId` for `marcherIds` writes, as one undo step. The copy sets what the
 * cue sets, the same way: its value, settings, length and turn.
 *
 * Where it lands it follows the rule every cue write follows (`landOn`, as setting a choice at the
 * playhead does): a performer is in at most one cue of a type and kind on a count, so they leave
 * their other cues of that kind there (a cue left with nobody is deleted), and where a cue there
 * already sets the same thing the same way they join it instead of a second one being made.
 *
 * Every list is empty when nothing changes: nobody to copy it for, the cue's own count, or they
 * are all in that same cue there already.
 */
export function planCueCopy({
    cues,
    cue,
    marcherIds,
    beatId,
    relabelFor,
}: {
    cues: readonly DatabaseCue[];
    cue: DatabaseCue;
    /** Who the copy is for: the cue's performers, or the selected part of them */
    marcherIds: readonly number[];
    beatId: number;
    /** The label for a cue now holding these performers */
    relabelFor: (marcherIds: readonly number[]) => string | null;
}): EquipmentSet {
    const plan = emptyPlan();
    const theirs = new Set(cue.marcherIds);
    const who = marcherIds.filter((id) => theirs.has(id));
    if (who.length === 0 || beatId === cue.beatId) return plan;
    const target = landOn({
        cues,
        type: cue.type,
        beatId,
        length: cue.length,
        value: cue.value,
        matches: (other) => sameSetting(other, cue),
        marcherIds: who,
        relabelFor,
        plan,
    });
    if (target) {
        const joined = editedPerformers(target, who, "add");
        if (joined)
            plan.modifiedCues.push({
                id: target.id,
                marcherIds: joined,
                label: relabelFor(joined),
            });
        return plan;
    }
    plan.newCues.push({
        type: cue.type,
        beatId,
        value: cue.value,
        settings: cue.settings,
        ...(cue.length === null ? {} : { length: cue.length }),
        ...(cue.transition === null ? {} : { transition: cue.transition }),
        marcherIds: [...who],
        // The same performers keep the cue's own name; a part of them is named for who they are
        label:
            who.length === cue.marcherIds.length ? cue.label : relabelFor(who),
    });
    return plan;
}

/**
 * The cue a copy of `cue` for `marcherIds` landed in, among `cues` as they are after the write:
 * the newest cue that sets the same thing the same way and holds every one of them, on `beatId`
 * (`onBeat` says whether a cue is there: past the stored counts the write stores the beat under a
 * new id). Never the cue copied.
 */
export function copiedCueIn(
    cues: readonly DatabaseCue[],
    cue: DatabaseCue,
    marcherIds: readonly number[],
    onBeat: (other: DatabaseCue) => boolean,
): DatabaseCue | null {
    return cues
        .filter(
            (other) =>
                other.id !== cue.id &&
                sameCue(cue, other) &&
                onBeat(other) &&
                marcherIds.every((id) => other.marcherIds.includes(id)),
        )
        .reduce<DatabaseCue | null>(
            (newest, other) =>
                newest === null || other.id > newest.id ? other : newest,
            null,
        );
}
