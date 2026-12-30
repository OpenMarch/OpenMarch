import { isPerformer } from "@/global/classes/Marcher";
import type { CueKind } from "./cueChoice";
import { selectionDoes, type DoesEntry } from "./selectionDoes";
import type { CueCommands } from "./useCueCommands";
import { facingMarcherIds, takesFacing, type EditorCues } from "./useShowCues";
import { whoHasWhat, type HasWhat } from "./whoHasWhat";
import { isLibraryKind } from "./libraryCues";

/** Whether cues of `kind` reach performers only: props take Facing and Visible alone */
export const performersOnly = (kind: CueKind): boolean =>
    kind === "equipment" || isLibraryKind(kind);

const NOTHING: readonly DoesEntry[] = [];

/**
 * What the selected performers (and props) do at the playhead's count, by kind of cue
 * (`selectionDoes`), from the cue commands' view of the show: the field's selection readout in
 * Animate draws it, and `cueShowInEffect` finds the cue behind an entry in it.
 */
export function doesNow(
    commands: Pick<CueCommands, "show" | "count" | "facingIds">,
): readonly DoesEntry[] {
    const { show, count, facingIds } = commands;
    if (!show || count === null || facingIds.length === 0) return NOTHING;
    return selectionDoes({
        compiled: show.compiled,
        usualValue: show.usualValue,
        facingIds: facingMarcherIds(show),
        selectedIds: facingIds,
        count,
    });
}

/** Everyone who takes cues of `kind`: the performers, and for Facing and Visible the props too */
export const takersOf = (
    kind: CueKind,
    show: Pick<EditorCues, "marchers" | "propIds">,
): number[] =>
    show.marchers
        .filter((m) =>
            performersOnly(kind) ? isPerformer(m) : takesFacing(show, m),
        )
        .map((m) => m.id);

/**
 * Who has what of `kind` at the playhead's count (`whoHasWhat`, docs/timeline/ui.md UI-35), from
 * the cue commands' view of the show: the selected, or everyone with nobody selected. The cue
 * tab's chips count it and the readout words it. Null without a show or a count.
 */
export function hasNow(
    kind: CueKind,
    commands: Pick<CueCommands, "show" | "count" | "selectedIds" | "facingIds">,
): HasWhat | null {
    const { show, count } = commands;
    if (!show || count === null) return null;
    return whoHasWhat({
        kind,
        compiled: show.compiled,
        cues: show.cues,
        takers: takersOf(kind, show),
        selectedIds: performersOnly(kind)
            ? commands.selectedIds
            : commands.facingIds,
        count,
    });
}
