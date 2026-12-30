/**
 * Working on several cues at once (docs/timeline/ui.md, UI-32): which cues are like a picked one
 * ("Pick all like this"), and how one change to each of them becomes one write.
 *
 * Pure, so the commands and their tests read the same answers.
 */
import type { DatabaseCue } from "@/db-functions/cues";
import type { CueEdit } from "@/hooks/queries/useCues";
import { withEquipmentSet } from "./equipment";
import { diffCues } from "./facingSplit";

/** Whether two cues were made for exactly the same performers */
export function sameWho(
    a: Pick<DatabaseCue, "marcherIds">,
    b: Pick<DatabaseCue, "marcherIds">,
): boolean {
    if (a.marcherIds.length !== b.marcherIds.length) return false;
    const theirs = new Set(a.marcherIds);
    return b.marcherIds.every((id) => theirs.has(id));
}

/**
 * Whether `other` is like `cue`: the same type of cue, setting the same thing (its value, and its
 * settings: a Facing cue's angle), for exactly the same performers. Where it is, how long it lasts
 * and how many counts its turn takes don't matter: the same thing done again is the same thing.
 */
export const isAlike = (cue: DatabaseCue, other: DatabaseCue): boolean =>
    other.type === cue.type &&
    other.value === cue.value &&
    JSON.stringify(other.settings) === JSON.stringify(cue.settings) &&
    sameWho(cue, other);

/** Every other cue in `cues` like `cue` (`isAlike`), in the show's order */
export function alikeCues(
    cues: readonly DatabaseCue[],
    cue: DatabaseCue,
): DatabaseCue[] {
    return cues.filter((other) => other.id !== cue.id && isAlike(cue, other));
}

/**
 * One write made of several, planned in turn: each of `steps` plans its change on the show as the
 * ones before it left it, the cues they made included, so the result is what making them one at a
 * time would give. Null when nothing changes.
 */
export function planInTurn(
    cues: readonly DatabaseCue[],
    steps: readonly ((now: readonly DatabaseCue[]) => CueEdit | null)[],
): CueEdit | null {
    const stored = new Set(cues.map((c) => c.id));
    // Stand-in ids for the cues the changes make: above every stored id, as the database's
    // would be, so "the newest wins" reads them as it will read the real ones
    let nextId = cues.reduce((max, c) => Math.max(max, c.id), 0);
    let now: DatabaseCue[] = [...cues];
    for (const step of steps) {
        const edit = step(now);
        if (!edit) continue;
        const firstId = nextId + 1;
        nextId += edit.newCues.length;
        now = [
            ...withEquipmentSet(now, edit),
            ...edit.newCues.map(
                (made, i): DatabaseCue => ({
                    id: firstId + i,
                    type: made.type,
                    beatId: made.beatId,
                    value: made.value,
                    settings: made.settings ?? {},
                    length: made.length ?? null,
                    transition: made.transition ?? null,
                    marcherIds: [...made.marcherIds],
                    label: made.label ?? null,
                    notes: made.notes ?? null,
                    createdAt: "",
                    updatedAt: "",
                }),
            ),
        ];
    }
    return diffCues(
        cues,
        // A negative id is a new cue to `diffCues`
        now.map((c) => (stored.has(c.id) ? c : { ...c, id: -c.id })),
    );
}

/**
 * One write that changes each of `cueIds` in turn: `planOne` plans the change to one cue on the
 * show as the changes before it left it, so the result is what making them one at a time would
 * give, and the cues can't trip over each other (two of them on one count, one joining a cue
 * another just left). A cue an earlier change merged away is skipped. Null when nothing changes.
 */
export function planEach(
    cues: readonly DatabaseCue[],
    cueIds: readonly number[],
    planOne: (now: readonly DatabaseCue[], cue: DatabaseCue) => CueEdit | null,
): CueEdit | null {
    return planInTurn(
        cues,
        cueIds.map((cueId) => (now: readonly DatabaseCue[]) => {
            const cue = now.find((c) => c.id === cueId);
            return cue ? planOne(now, cue) : null;
        }),
    );
}
