import { useEffect } from "react";
import { cameraLaneAvailable } from "@/cameraLane/available";
import { watchPreviewUndo } from "@/cameraLane/previewUndo";
import { readShortcutContext } from "@/shortcuts/context";
import { notifyActionHandlersChanged } from "@/shortcuts/registry";
import { useActionHandler } from "@/shortcuts/useActionHandler";
import {
    useIsPreviewMode,
    usePreviewModeStore,
} from "@/stores/PreviewModeStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { showWorkMode } from "@/stores/WorkspaceModeStore";

/**
 * Runs the workspace switch's modes (`WorkspaceModeStore`). **Alt+W** shows Write and **Alt+A**
 * Animate, from Preview too. **Alt+P** turns Preview (`PreviewModeStore`) on and off and **Esc**
 * leaves it, back to the mode it was entered from. Going in
 * leaves anything mid-edit: an isolated move or a line drag. Playback that loops or plays a window once plays on instead, as
 * Preview always does. Mount once, in the editor.
 */
export function PreviewModeHost() {
    const preview = useIsPreviewMode();
    useActionHandler("showWriteMode", () => showWorkMode("write"));
    useActionHandler("showAnimateMode", () => showWorkMode("animate"));
    useActionHandler("togglePreview", () =>
        usePreviewModeStore.getState().togglePreview(),
    );

    useEffect(() => {
        // Preview turns most actions off (`isActionOffInWorkspace`): buttons and the palette read again
        notifyActionHandlersChanged();
        if (!preview) return;
        // Undo and Redo work on camera cuts here: keep up with what's on their stacks
        const stopWatching = cameraLaneAvailable()
            ? watchPreviewUndo(notifyActionHandlersChanged)
            : undefined;
        const timeline = useTimelineSelectionStore.getState();
        if (timeline.lineDrag) timeline.cancelLineDrag();
        if (timeline.isolation) timeline.exitIsolation();
        if (timeline.playback?.kind === "preview")
            timeline.setPlayback({ kind: "on" });

        // Esc leaves, unless a dialog or menu is open or a box is being typed in, which take it
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Escape" || event.defaultPrevented) return;
            const context = readShortcutContext();
            if (context.modalOpen || context.inTextInput) return;
            event.preventDefault();
            usePreviewModeStore.getState().setPreview(false);
        };
        window.addEventListener("keydown", onKeyDown);
        return () => {
            window.removeEventListener("keydown", onKeyDown);
            stopWatching?.();
        };
    }, [preview]);

    return null;
}
