import { useEffect } from "react";
import { CHECKED_MENU_ACTIONS, isMenuAction } from "@/global/menuActions";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { ACTIONS, getActionDefinition, type ActionId } from "../definitions";
import {
    isActionChecked,
    runAction,
    subscribeToActionHandlers,
    subscribeToActionRuns,
} from "../registry";

/** Playback controls, and peeks that only change what's drawn, leave a held preview frame alone (UI-11) */
const TRANSPORT_ACTIONS: ReadonlySet<ActionId> = new Set<ActionId>([
    "playPause",
    "toggleLoop",
    "playPage",
    "playOn",
    "toggleMetronome",
    "holdFasterPlayback",
    "holdSlowerPlayback",
    "nextPlaybackSpeed",
    "resetPlaybackSpeed",
    "toggleStartFlagPositions",
]);

export function useTimelineActionEffects() {
    // UI-11: anything but the transport puts a held preview frame back on the playhead, so
    // edits start from the positions they change. Nor do the commands that only change what's
    // on screen around the show (`leavesPreviewFrame`, #1500): their buttons never did
    useEffect(
        () =>
            subscribeToActionRuns((id) => {
                if (TRANSPORT_ACTIONS.has(id)) return;
                if (getActionDefinition(id).leavesPreviewFrame) return;
                const timelineSelection = useTimelineSelectionStore.getState();
                if (timelineSelection.playback === null)
                    timelineSelection.clearCursor();
            }),
        [],
    );

    // The app menu's Show on field ticks follow their actions' checked state (fork #1332)
    useEffect(() => {
        const send = window.electron?.setMenuChecked;
        if (!send) return;
        let last = "";
        const update = () => {
            const checked = Object.fromEntries(
                CHECKED_MENU_ACTIONS.map(({ action }) => [
                    action,
                    action in ACTIONS && isActionChecked(action as ActionId),
                ]),
            );
            const key = JSON.stringify(checked);
            if (key === last) return;
            last = key;
            send(checked);
        };
        update();
        return subscribeToActionHandlers(update);
    }, []);

    // The app menu's playback and help items run their action here, and only those
    // (docs/adr/0003-menu-actions-ipc.md)
    useEffect(
        () =>
            window.electron?.onMenuAction?.((action) => {
                if (isMenuAction(action) && action in ACTIONS)
                    runAction(action as ActionId);
            }),
        [],
    );
}
