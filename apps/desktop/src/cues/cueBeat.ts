/**
 * Which stored beat a cue made at a playhead beat sits on, and its compile count. Pure, so the
 * cue commands for agents (`commands/cues.ts`) and the person's cue commands agree.
 */
import { endlessBeatOfId, endlessIdOf } from "@/timeline/endlessTimeline";
import type { ShowCues } from "./showCues";

/**
 * The beat a cue made at the paused playhead sits on: the beat whose click is the playhead, by its
 * spec beat `index`. Spec beat 0 (home) and 1 are both show time 0, so home is the first count.
 * At or past the stored counts (the end of a last page that used them all, fork #1545) it is an
 * endless beat (`endlessIdOf`), which the cue write stores first (endless counts). Null only
 * without beats.
 */
export function playheadCueBeat(
    beats: readonly { readonly id: number }[],
    playheadBeat: number,
): { readonly id: number; readonly index: number } | null {
    if (beats.length === 0) return null;
    const index = Math.max(1, Math.round(playheadBeat));
    return { id: beats[index]?.id ?? endlessIdOf(index), index };
}

/**
 * The compile's count for `beat` (`playheadCueBeat`): a stored beat's own, and past the stored
 * counts the counts after the last one. Cues last past the end, so the compile answers there with
 * the show's last state. Null for a stored beat the compile leaves out (one with no duration).
 */
export function playheadCueCount(
    beat: { readonly id: number; readonly index: number },
    storedBeats: number,
    show: Pick<ShowCues, "countOfBeat" | "beatIds">,
): number | null {
    const stored = show.countOfBeat.get(beat.id);
    if (stored !== undefined) return stored;
    if (endlessBeatOfId(beat.id) === null) return null;
    return show.beatIds.length + (beat.index - storedBeats);
}
