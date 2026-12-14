import { beforeEach, describe, expect, it } from "vitest";
import { usePreviewModeStore } from "@/stores/PreviewModeStore";
import {
    setDirectorModeFrom3d,
    useDirectorModeStore,
} from "../directorModeStore";

describe("Director Mode from the 3D View", () => {
    beforeEach(() => {
        useDirectorModeStore.getState().setOn(false);
        usePreviewModeStore.getState().setPreview(false);
        useDirectorModeStore.setState({ returnToEditor: false });
    });

    it("goes back to Editor when it ends, if turning it on left Editor", () => {
        setDirectorModeFrom3d(true);
        expect(usePreviewModeStore.getState().isPreview).toBe(true);
        expect(useDirectorModeStore.getState().on).toBe(true);
        // Turned off from the editor's own button
        useDirectorModeStore.getState().toggle();
        expect(usePreviewModeStore.getState().isPreview).toBe(false);
    });

    it("goes back to Editor when turned off from the 3D View too", () => {
        setDirectorModeFrom3d(true);
        setDirectorModeFrom3d(false);
        expect(usePreviewModeStore.getState().isPreview).toBe(false);
    });

    it("stays in Preview when Preview was already open", () => {
        usePreviewModeStore.getState().setPreview(true);
        setDirectorModeFrom3d(true);
        setDirectorModeFrom3d(false);
        expect(usePreviewModeStore.getState().isPreview).toBe(true);
    });

    it("forgets the way back once Preview is left by hand", () => {
        setDirectorModeFrom3d(true);
        usePreviewModeStore.getState().setPreview(false);
        usePreviewModeStore.getState().setPreview(true);
        useDirectorModeStore.getState().setOn(false);
        expect(usePreviewModeStore.getState().isPreview).toBe(true);
    });
});
