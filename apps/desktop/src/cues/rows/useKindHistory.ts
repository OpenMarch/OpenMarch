import { useMemo, useRef } from "react";
import { defaultCueValue, type CueType } from "@openmarch/core";
import { kindHistory, type KindHistory } from "../consolidate";
import { facingMarcherIds, type EditorCues } from "../useShowCues";

/** Everyone who takes cues of `kind`: the performers, and for Visible and Facing the props too */
export const takersOf = (
    kind: CueType,
    show: Pick<EditorCues, "marchers" | "propIds">,
): number[] =>
    kind === "visible" || kind === "facing"
        ? facingMarcherIds(show)
        : show.marchers.map((m) => m.id);

/**
 * The default everyone has in `kind`, whatever they hold: on the field for Visible, standing for
 * Posture. Equipment and Position have a default per person, which only the compile knows.
 */
export const homeOf = (kind: CueType): string | undefined =>
    kind === "visible" || kind === "posture"
        ? (defaultCueValue(kind, "none") ?? undefined)
        : undefined;

/**
 * Everyone's history of one kind of cue, as the consolidated rows read it (`kindHistory`). After
 * an edit, whoever the edit didn't touch keeps the very same history object, which is what lets
 * a lane work out again only the rows holding someone who changed (`createConsolidator`).
 */
export function useKindHistory(
    kind: CueType,
    show: EditorCues | null,
): KindHistory | null {
    const previous = useRef<KindHistory | undefined>(undefined);
    return useMemo(() => {
        if (!show) return null;
        const beatOf = new Map(show.cues.map((cue) => [cue.id, cue.beatId]));
        const next = kindHistory({
            type: kind,
            compiled: show.compiled,
            ids: takersOf(kind, show),
            previous: previous.current,
            home: homeOf(kind),
            cueStart: (cueId) => {
                const beatId = beatOf.get(cueId);
                return beatId === undefined
                    ? undefined
                    : show.countOfBeat.get(beatId);
            },
        });
        previous.current = next;
        return next;
    }, [kind, show]);
}
