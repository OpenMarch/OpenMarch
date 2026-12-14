import { visibleAt } from "@openmarch/core";
import { cueClockAtBeat } from "./fieldFacing";
import type { EditorCues } from "./useShowCues";

/** Whether a marcher or prop is off the field at a resolver beat. */
export type OffFieldAt = (marcherId: number, beat: number) => boolean;

/**
 * Who's off the field at a resolver beat, from the show's Visible cues (fork #1245): what the 2D
 * field hides, and what the exports leave out. Null for a show with no Visible cue, so callers
 * can skip the check per frame. `show` is the editor's compile (`useShowCues`).
 */
export function offFieldAt(
    show: Pick<
        EditorCues,
        "cues" | "compiled" | "countOfBeat" | "marchers" | "propIds"
    >,
    beats: readonly { readonly id: number }[],
): OffFieldAt | null {
    if (!show.cues.some((c) => c.type === "visible")) return null;
    // Who takes Visible cues: the performers and the props (`facingMarcherIds`)
    const takers = new Set([
        ...show.marchers.map((m) => m.id),
        ...show.propIds,
    ]);
    return (id, beat) =>
        takers.has(id) &&
        !visibleAt(
            show.compiled,
            id,
            cueClockAtBeat(beats, show.countOfBeat, beat),
        );
}
