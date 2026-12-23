/**
 * The field's preview of a cue choice: pointing at a choice in a cue tab, or typing one, draws the
 * field as choosing it would leave it, before anything is written. The preview is the same planned
 * edit the choice writes, compiled over the show's cues, so what's shown is what lands.
 */
import { useMemo } from "react";
import { create } from "zustand";
import type { DatabaseCue } from "@/db-functions/cues";
import type { CueEdit } from "@/hooks/queries/useCues";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import { withEquipmentSet } from "./equipment";
import { compileShowCues } from "./showCues";
import type { EditorCues } from "./useShowCues";

export const useCuePreviewStore = create<{
    readonly edit: CueEdit | null;
    readonly preview: (edit: CueEdit | null) => void;
}>((set, get) => ({
    edit: null,
    preview: (edit) => {
        if (get().edit !== edit) set({ edit });
    },
}));

/** `cues` as `edit` would leave them, its new cues included, newest last as the database adds them */
export function cuesAfterEdit(
    cues: readonly DatabaseCue[],
    edit: CueEdit,
): DatabaseCue[] {
    let id = cues.reduce((max, c) => Math.max(max, c.id), 0);
    return [
        ...withEquipmentSet(cues, edit),
        ...edit.newCues.map(
            (c): DatabaseCue => ({
                id: ++id,
                type: c.type,
                beatId: c.beatId,
                value: c.value,
                settings: c.settings ?? {},
                length: c.length ?? null,
                transition: c.transition ?? null,
                label: c.label ?? null,
                notes: c.notes ?? null,
                marcherIds: [...c.marcherIds],
                createdAt: "",
                updatedAt: "",
            }),
        ),
    ];
}

/** `show` with the previewed choice in it, or `show` itself while nothing is previewed */
export function usePreviewedCues(show: EditorCues | null): EditorCues | null {
    const edit = useCuePreviewStore((s) => s.edit);
    const beats = useTimingObjects()?.beats;
    return useMemo(() => {
        if (!show || !edit || !beats) return show;
        const cues = cuesAfterEdit(show.cues, edit);
        return {
            ...show,
            ...compileShowCues(
                show.marchers,
                beats,
                cues,
                show.values,
                show.propIds,
            ),
            cues,
        };
    }, [show, edit, beats]);
}
