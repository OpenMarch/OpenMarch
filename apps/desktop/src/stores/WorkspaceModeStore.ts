import { create } from "zustand";
import { useCueSelectionStore } from "@/cues/cueSelectionStore";
import { useIsPreviewMode, usePreviewModeStore } from "./PreviewModeStore";

/**
 * The workspace switch's modes. **Write** places performers: the toolbar's File, Alignment,
 * Shapes and Paths tabs. **Animate** is the same screen with the cue tools: the toolbar's cue tabs
 * and the timeline's cue lanes. **Preview** watches the show and edits nothing
 * (`PreviewModeStore`). Not the editor mode, which is Basic or Expert (`EditorModeStore`).
 */
export type WorkspaceMode = "write" | "animate" | "preview";
/** The modes that edit the show */
export type WorkMode = Exclude<WorkspaceMode, "preview">;

/**
 * Write or Animate: the mode on screen outside Preview, and so the one Preview goes back to.
 * Whether Preview is on stays `PreviewModeStore`'s; the mode on screen is both together
 * (`workspaceMode`). Not saved: every session opens on Write.
 */
interface WorkspaceModeState {
    readonly workMode: WorkMode;
}

export const useWorkspaceModeStore = create<WorkspaceModeState>(() => ({
    workMode: "write",
}));

const modeOf = (isPreview: boolean, workMode: WorkMode): WorkspaceMode =>
    isPreview ? "preview" : workMode;

/** The mode on screen: a hook */
export function useWorkspaceMode(): WorkspaceMode {
    const preview = useIsPreviewMode();
    const workMode = useWorkspaceModeStore((s) => s.workMode);
    return modeOf(preview, workMode);
}

/** The mode on screen, for code outside React */
export const workspaceMode = (): WorkspaceMode =>
    modeOf(
        usePreviewModeStore.getState().isPreview,
        useWorkspaceModeStore.getState().workMode,
    );

/** Whether Animate is on screen (not while Preview covers it): a hook */
export const useIsAnimateMode = (): boolean => useWorkspaceMode() === "animate";

/** Whether Animate is on screen, for code outside React */
export const isAnimateMode = (): boolean => workspaceMode() === "animate";

/**
 * Shows Write or Animate, leaving Preview. What the `showWriteMode` and `showAnimateMode` actions
 * run; a control runs the action (docs/conventions/tablet-parity.md). Write picks no cue: no lane
 * is there to show the pick, and the cue commands act on a picked cue.
 */
export function showWorkMode(mode: WorkMode): void {
    if (mode === "write") useCueSelectionStore.getState().pick(null);
    useWorkspaceModeStore.setState({ workMode: mode });
    usePreviewModeStore.getState().setPreview(false);
}
