import tolgee from "@/global/singletons/Tolgee";
import { isPreviewMode } from "@/stores/PreviewModeStore";
import type { ActionId } from "./definitions";
import { isTempoModeOn, TEMPO_MODE_ACTIONS } from "@/tempo/tempoShortcuts";
import { directorModeActive } from "@/cameraLane/directorModeStore";
import { previewCanStep } from "@/cameraLane/previewUndo";

/**
 * What still works in Preview, which edits nothing: files, exports, page and beat navigation,
 * playback (but the loop: Preview always plays on), go-to, and the app's own windows and lists.
 * Everything else, the selection and undo included, is off.
 */
const PREVIEW_ACTIONS: ReadonlySet<ActionId> = new Set<ActionId>([
    "launchLoadFileDialogue",
    "launchSaveFileDialogue",
    "launchNewFileDialogue",
    "closeFile",
    "openExportDialog",
    "exportCoordinateSheets",
    "exportDrillCharts",
    "exportVideo",
    "exportToMobile",
    "nextPage",
    "lastPage",
    "previousPage",
    "firstPage",
    "nextBeat",
    "previousBeat",
    "playPause",
    "playPage",
    "playOn",
    "holdFasterPlayback",
    "holdSlowerPlayback",
    "nextPlaybackSpeed",
    "previousPlaybackSpeed",
    "resetPlaybackSpeed",
    "toggleMetronome",
    "timelineGoTo",
    "timelineZoomIn",
    "timelineZoomOut",
    "timelineFit",
    // the zoom box stays on the field in Preview (#1500: its buttons run these)
    "fieldZoomIn",
    "fieldZoomOut",
    "fieldZoomReset",
    "openSettings",
    "checkForUpdates",
    "showWhatsNew",
    "openView3d",
    "showShortcuts",
    "openCommandPalette",
    "togglePreview",
]);

/**
 * Whether the workspace on screen turns `id` off, from a key, the palette or a button: Preview
 * edits nothing, so only `PREVIEW_ACTIONS` work there.
 */
export function isActionOffInWorkspace(id: ActionId): boolean {
    if (isPreviewMode()) {
        // Preview changes only the Cameras lane: its Undo and Redo take back camera cuts only
        const step = historyStep(id);
        if (step && directorModeActive()) return !previewCanStep(step);
        return !PREVIEW_ACTIONS.has(id);
    }
    // Tempo mode leaves only navigation on (`TEMPO_MODE_ACTIONS`)
    return isTempoModeOn() && !TEMPO_MODE_ACTIONS.has(id);
}

/**
 * Why the workspace on screen turns `id` off (`isActionOffInWorkspace`), for every place that
 * shows it greyed out: Preview edits nothing, and Edit music leaves only navigation on.
 */
export function workspaceOffReason(id: ActionId): string | undefined {
    if (!isActionOffInWorkspace(id)) return undefined;
    if (isPreviewMode() && historyStep(id) && directorModeActive())
        return tolgee.t("commandPalette.previewUndoCutsOnly");
    return isPreviewMode()
        ? tolgee.t("commandPalette.offInPreview")
        : tolgee.t("commandPalette.offInEditMusic");
}

/** Which history stack an action steps, if it is Undo or Redo. */
const historyStep = (id: ActionId): "undo" | "redo" | null =>
    id === "performUndo" ? "undo" : id === "performRedo" ? "redo" : null;
