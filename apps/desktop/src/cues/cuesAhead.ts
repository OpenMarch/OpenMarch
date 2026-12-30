/**
 * The cue edits written since the show's cues were last read. An edit takes a moment to be read
 * back, and one made in that moment (a toss moved right after its number was typed) has to plan
 * from it: planned from the cues as read, it would undo it or take its length from the old number.
 *
 * Kept by the cues they were made on, so cues read anew start with none. A new cue isn't here: it
 * has no id until it is read.
 */
import type { DatabaseCue } from "@/db-functions/cues";
import type { CueEdit } from "@/hooks/queries/useCues";
import { withEquipmentSet } from "./equipment";
import { compileShowCues } from "./showCues";
import type { EditorCues } from "./useShowCues";

interface Ahead {
    readonly cues: readonly DatabaseCue[];
    /** The show compiled with them, once something asked */
    show?: EditorCues;
}
const AHEAD = new WeakMap<readonly DatabaseCue[], Ahead>();

/** `show`, as read, with the edits written since: what the next edit plans from. */
export function withEditsAhead(
    show: EditorCues,
    beats: Parameters<typeof compileShowCues>[1],
): EditorCues {
    const ahead = AHEAD.get(show.cues);
    if (!ahead) return show;
    return (ahead.show ??= {
        ...show,
        ...compileShowCues(
            show.marchers,
            beats,
            ahead.cues,
            show.values,
            show.propIds,
        ),
        cues: ahead.cues,
    });
}

/**
 * Notes `edit`, about to be written to `show` as read. Call what it returns once the edit is read
 * back or has failed: it forgets the edit, unless a later one was noted on top of it.
 */
export function noteEditAhead(show: EditorCues, edit: CueEdit): () => void {
    const on = show.cues;
    const ahead: Ahead = {
        cues: withEquipmentSet(AHEAD.get(on)?.cues ?? on, edit),
    };
    AHEAD.set(on, ahead);
    return () => {
        if (AHEAD.get(on) === ahead) AHEAD.delete(on);
    };
}
