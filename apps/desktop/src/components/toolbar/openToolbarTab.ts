import { runAction } from "@/shortcuts/registry";
import {
    isCueTab,
    useToolbarTabStore,
    type MouseToolbarTab,
} from "@/stores/ToolbarTabStore";
import { useToolbarPanelStore } from "@/stores/ToolbarPanelStore";
import { workspaceMode } from "@/stores/WorkspaceModeStore";

/**
 * Opens a mouse toolbar tab from elsewhere (the field's menu, a cue lane's name): shows the tab's
 * mode first, a cue tab's Animate or a placing tab's Write, through the mode's own action, then
 * opens the tab. In the touch layout a cue tab is then the open one in place of Select; its panel
 * stays as it was, open or closed, so the field isn't covered by a tap on the timeline.
 */
export function openToolbarTab(tab: MouseToolbarTab): void {
    const mode = isCueTab(tab) ? "animate" : "write";
    if (workspaceMode() !== mode)
        runAction(mode === "animate" ? "showAnimateMode" : "showWriteMode");
    useToolbarTabStore.getState().setTab(tab);
    if (isCueTab(tab)) useToolbarPanelStore.getState().setAnimateSelect(false);
}
