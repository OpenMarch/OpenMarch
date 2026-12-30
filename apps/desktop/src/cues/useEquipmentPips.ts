import { useMemo } from "react";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import { isPerformer } from "@/global/classes/Marcher";
import type { LaneTone } from "./kindRows";
import { countAtFieldBeat } from "./useEquipmentIcons";
import type { EditorCues } from "./useShowCues";
import { isLibraryKind, type LibraryKind } from "./libraryCues";
import { equipmentPipsAt, posePipsAt } from "./whoHasWhat";

/** The cue tabs whose values draw as pips on the field */
export type PipsKind = "equipment" | LibraryKind;

/** The pips the 2D field draws at a beat. A new object whenever they may have changed. */
export interface FieldPips {
    /** Each performer a cue hands something, and the tone of it; the others have no pip */
    readonly tones: ReadonlyMap<number, LaneTone>;
}

export interface EquipmentPips {
    /** The pips at spec beat `beat` (fractional while playing) */
    at(beat: number | null): FieldPips;
}

const NONE: FieldPips = { tones: new Map() };

/**
 * What a cue has each performer hold at the field's beat, as a pip in that value's lane color
 * beside their dot (docs/timeline/ui.md, UI-35), while the Equipment tab is open (`kind`); with
 * the Position or Posture tab open, the pips are who a cue has in a position or posture other
 * than the usual one (UI-36). Null while nothing draws them, and in a show with no cue of that
 * kind, where nobody has one.
 *
 * `at` is cheap to call every frame, as the facing carets' source is: it works the pips out again
 * only when the count changes, a binary search per performer (`whoHasWhat.ts`). `show` is the
 * field's one compile (`useShowCues`).
 */
export function useEquipmentPips(
    show: EditorCues | null,
    kind: PipsKind | null,
): EquipmentPips | null {
    const beats = useTimingObjects()?.beats;
    return useMemo(() => {
        if (!show || !beats || !kind) return null;
        if (!show.cues.some((cue) => cue.type === kind)) return null;
        // Props and equipment are marchers rows too, but hold nothing
        const performers = new Set(
            show.marchers.filter(isPerformer).map((m) => m.id),
        );
        const usual = new Map(
            [...show.usual].filter(([id]) => performers.has(id)),
        );
        let lastCount: number | null = null;
        let last = NONE;
        return {
            at(beat) {
                const count = countAtFieldBeat(beats, show.countOfBeat, beat);
                if (count === undefined) return NONE;
                if (count === lastCount) return last;
                lastCount = count;
                last = {
                    tones: isLibraryKind(kind)
                        ? posePipsAt({
                              kind,
                              compiled: show.compiled,
                              ids: performers,
                              count,
                          })
                        : equipmentPipsAt({
                              compiled: show.compiled,
                              cues: show.cues,
                              usual,
                              count,
                          }),
                };
                return last;
            },
        };
    }, [show, beats, kind]);
}
