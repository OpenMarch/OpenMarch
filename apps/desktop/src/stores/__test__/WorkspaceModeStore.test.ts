// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { useCueSelectionStore } from "@/cues/cueSelectionStore";
import { isPreviewMode, usePreviewModeStore } from "../PreviewModeStore";
import {
    isAnimateMode,
    showWorkMode,
    useWorkspaceModeStore,
    workspaceMode,
} from "../WorkspaceModeStore";

afterEach(() => {
    usePreviewModeStore.setState({ isPreview: false });
    useWorkspaceModeStore.setState({ workMode: "write" });
    useCueSelectionStore.getState().pick(null);
});

describe("the workspace mode", () => {
    it("opens on Write", () => {
        expect(workspaceMode()).toBe("write");
        expect(isAnimateMode()).toBe(false);
        expect(isPreviewMode()).toBe(false);
    });

    it("shows Animate, and Write again", () => {
        showWorkMode("animate");
        expect(workspaceMode()).toBe("animate");
        expect(isAnimateMode()).toBe(true);
        showWorkMode("write");
        expect(workspaceMode()).toBe("write");
    });

    it("is Preview while Preview is on, whichever mode it came from", () => {
        showWorkMode("animate");
        usePreviewModeStore.getState().setPreview(true);
        expect(workspaceMode()).toBe("preview");
        expect(isPreviewMode()).toBe(true);
        // Animate's tools are off in Preview
        expect(isAnimateMode()).toBe(false);
    });

    it("leaves Preview back to the mode it was entered from", () => {
        showWorkMode("animate");
        usePreviewModeStore.getState().togglePreview();
        usePreviewModeStore.getState().togglePreview();
        expect(workspaceMode()).toBe("animate");

        showWorkMode("write");
        usePreviewModeStore.getState().setPreview(true);
        usePreviewModeStore.getState().setPreview(false);
        expect(workspaceMode()).toBe("write");
    });

    it("showing Write or Animate from Preview leaves Preview", () => {
        usePreviewModeStore.getState().setPreview(true);
        showWorkMode("animate");
        expect(workspaceMode()).toBe("animate");
        usePreviewModeStore.getState().setPreview(true);
        showWorkMode("write");
        expect(workspaceMode()).toBe("write");
    });

    it("Write picks no cue: its lane isn't there to show the pick", () => {
        showWorkMode("animate");
        useCueSelectionStore.getState().pick({ id: 4, createdAt: "then" });
        showWorkMode("animate");
        expect(useCueSelectionStore.getState().cueId).toBe(4);
        showWorkMode("write");
        expect(useCueSelectionStore.getState().cueId).toBeNull();
    });
});
