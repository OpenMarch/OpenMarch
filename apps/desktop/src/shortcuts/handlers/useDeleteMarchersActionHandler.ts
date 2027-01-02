import tolgee from "@/global/singletons/Tolgee";
import { performersOnly } from "@/global/classes/Marcher";
import { usePathPenStore } from "@/pathways/pathPenStore";
import { useMarcherOrderStore } from "@/pathways/marcherOrderStore";
import { useRecordPathStore } from "@/pathways/recordPathStore";
import { usePickStore } from "@/shapes/tool/pickByHand";
import { liveBoxHasSelection } from "@/shapes/placed/liveBoxMode";
import { useShapeToolStore } from "@/shapes/tool/shapeToolStore";
import { fieldEditMode } from "@/field/editMode/fieldEditModeStore";
import { useDeleteMarchersDialogStore } from "@/stores/DeleteMarchersDialogStore";
import { getIsPlaying } from "@/stores/IsPlayingStore";
import { useItemDrawingStore } from "@/stores/ItemDrawingStore";
import { getSelectedMarchers } from "@/stores/SelectedMarchersStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { useActionHandler } from "../useActionHandler";

/** Whether something is being drawn, picked or edited on the field: Delete is that tool's */
function fieldToolIsOpen(): boolean {
    const path = usePathPenStore.getState().session;
    return (
        useShapeToolStore.getState().tool !== null ||
        usePickStore.getState().session !== null ||
        (path !== null && path.phase !== "closed") ||
        useMarcherOrderStore.getState().sweep !== null ||
        useRecordPathStore.getState().phase !== "idle" ||
        useItemDrawingStore.getState().drawingMode !== null ||
        fieldEditMode.isActive()
    );
}

/** Why the selected performers can't be deleted now, or undefined when they can */
function deleteRefusal(): string | undefined {
    const selected = getSelectedMarchers();
    if (selected.length === 0)
        return tolgee.t("actions.shape.noMarchersSelected");
    if (performersOnly(selected).length === 0)
        return tolgee.t("actions.batchEdit.deleteMarchersOnlyItems");
    if (getIsPlaying())
        return tolgee.t("actions.batchEdit.deleteMarchersPaused");
    if (fieldToolIsOpen())
        return tolgee.t("actions.batchEdit.deleteMarchersToolOpen");
    // As on an open path, where Delete is the picked point's
    if (liveBoxHasSelection())
        return tolgee.t("actions.batchEdit.deleteMarchersPointPicked");
    // Isolation edits one move and locks everyone outside it: no edit of the whole show there
    if (useTimelineSelectionStore.getState().isolation !== null)
        return tolgee.t("actions.batchEdit.deleteMarchersIsolated");
    return undefined;
}

/**
 * Delete selected marchers (#727): asks first (`DeleteMarchersDialog`), then deletes the selected
 * performers from the whole show. Props and equipment in the selection stay; their panels delete
 * them. Read when asked (a key press, the menu or the palette opening), from the stores.
 */
export function useDeleteMarchersActionHandler() {
    useActionHandler(
        "deleteSelectedMarchers",
        () => {
            const selected = getSelectedMarchers();
            const performers = performersOnly(selected);
            useDeleteMarchersDialogStore.getState().ask({
                marcherIds: performers.map((marcher) => marcher.id),
                itemsStay: performers.length < selected.length,
            });
        },
        {
            enabled: () => deleteRefusal() === undefined,
            disabledReason: deleteRefusal,
            label: () => {
                const performers = performersOnly(getSelectedMarchers());
                return performers.length === 0
                    ? undefined
                    : tolgee.t("actions.batchEdit.deleteMarchersNamed", {
                          count: performers.length,
                          marcher: performers[0]!.drill_number,
                      });
            },
        },
    );
}
