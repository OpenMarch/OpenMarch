/**
 * Who Delete reaches on the picked cue (docs/timeline/ui.md, UI-43): the trash, the Delete and
 * Backspace keys, the cue's menu and the command palette all run one command, and this says
 * what it does and how it is worded, so no way to it from a selected part of a cue deletes the
 * whole cue unsaid.
 *
 * - Several cues picked: all of them ("Delete 3 cues").
 * - The line's switch on **Only**: the selected are taken out and the cue stays for the rest
 *   ("Remove G1").
 * - Some of the cue's performers selected otherwise (the switch on **All**, or the playhead off
 *   the cue, where there is no switch): the cue, said with how many it is for ("Delete for all
 *   16").
 * - Else the cue ("Delete cue"): it is for one performer, for exactly the selection, or nobody
 *   of it is selected.
 *
 * Pure.
 */
export type DeleteReach =
    | { readonly kind: "several"; readonly count: number }
    | { readonly kind: "part"; readonly ids: readonly number[] }
    | { readonly kind: "all"; readonly count: number }
    | { readonly kind: "cue" };

export function deleteReach({
    picked,
    cueIds,
    selectedIds,
    part,
    scope,
}: {
    /** How many cues are picked */
    picked: number;
    /** The picked cue's performers */
    cueIds: readonly number[];
    /** The selected performers, whether or not they are in the cue */
    selectedIds: readonly number[];
    /** The selected part of the cue while it is being changed (`CueCommands.part`) */
    part: readonly number[] | null;
    scope: "only" | "all";
}): DeleteReach {
    if (picked > 1) return { kind: "several", count: picked };
    const selected = new Set(selectedIds);
    const inCue = cueIds.filter((id) => selected.has(id));
    const some = inCue.length > 0 && inCue.length < cueIds.length;
    if (!some) return { kind: "cue" };
    if (part !== null && scope === "only") return { kind: "part", ids: inCue };
    return { kind: "all", count: cueIds.length };
}

/**
 * What Delete is called for `reach`, or undefined for plain "Delete cue" (the action's own
 * name). `removes` is whether the selected can be taken out (the command has somebody to take):
 * without it a part is not removed, and the cue is deleted for all of them.
 */
export function deleteWords({
    reach,
    removes,
    cueCount,
    named,
    t,
}: {
    reach: DeleteReach | null;
    removes: boolean;
    /** How many performers the picked cue is for */
    cueCount: number;
    /** The selected part by name ("G1", "Trumpet 12") */
    named: (ids: readonly number[]) => string;
    t: (key: string, params?: Record<string, string | number>) => string;
}): string | undefined {
    if (!reach || reach.kind === "cue") return undefined;
    if (reach.kind === "several")
        return t("actions.cues.deleteCues", { count: reach.count });
    if (reach.kind === "part" && removes)
        return t("actions.cues.removeWho", { who: named(reach.ids) });
    return t("actions.cues.deleteForAll", { count: cueCount });
}
