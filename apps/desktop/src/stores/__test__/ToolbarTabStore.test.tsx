import { afterEach, describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { usePreviewModeStore } from "../PreviewModeStore";
import {
    CUE_TABS,
    isCueTab,
    useCueTabOpen,
    useToolbarTab,
    useToolbarTabStore,
} from "../ToolbarTabStore";
import { showWorkMode, useWorkspaceModeStore } from "../WorkspaceModeStore";

const tabs = () => useToolbarTabStore.getState();

afterEach(() => {
    usePreviewModeStore.setState({ isPreview: false });
    useWorkspaceModeStore.setState({ workMode: "write" });
    useToolbarTabStore.setState({
        writeTab: "alignment",
        cueTab: "position",
        mounted: false,
    });
});

describe("the mouse toolbar's tab", () => {
    it("opens on Alignment in Write and on Position in Animate", () => {
        const { result } = renderHook(() => useToolbarTab());
        expect(result.current).toBe("alignment");
        act(() => showWorkMode("animate"));
        expect(result.current).toBe("position");
    });

    it("lists the cue tabs with the ones that move the body first (UI-36)", () => {
        expect([...CUE_TABS]).toEqual([
            "position",
            "posture",
            "facing",
            "equipment",
            "visible",
        ]);
        // The store opens on the first of them
        expect(useToolbarTabStore.getInitialState().cueTab).toBe(CUE_TABS[0]);
        expect(CUE_TABS.every(isCueTab)).toBe(true);
        expect(isCueTab("alignment")).toBe(false);
    });

    it("is remembered for each mode", () => {
        const { result } = renderHook(() => useToolbarTab());
        act(() => tabs().setTab("shapes"));
        act(() => showWorkMode("animate"));
        act(() => tabs().setTab("facing"));
        expect(result.current).toBe("facing");
        act(() => showWorkMode("write"));
        expect(result.current).toBe("shapes");
        act(() => showWorkMode("animate"));
        expect(result.current).toBe("facing");
    });

    it("a tab opened for the other mode waits there", () => {
        const { result } = renderHook(() => useToolbarTab());
        act(() => tabs().setTab("visible"));
        expect(result.current).toBe("alignment");
        act(() => showWorkMode("animate"));
        expect(result.current).toBe("visible");
    });
});

describe("what the field shows for an open cue tab", () => {
    it("only in Animate, with the toolbar on screen", () => {
        const { result } = renderHook(() => ({
            facing: useCueTabOpen("facing"),
            visible: useCueTabOpen("visible"),
        }));
        act(() => {
            tabs().setMounted(true);
            tabs().setTab("facing");
        });
        // Write: no cue tab is open, whichever one Animate remembers
        expect(result.current).toEqual({ facing: false, visible: false });

        act(() => showWorkMode("animate"));
        expect(result.current).toEqual({ facing: true, visible: false });

        act(() => tabs().setMounted(false));
        expect(result.current.facing).toBe(false);
        act(() => tabs().setMounted(true));

        act(() => showWorkMode("write"));
        expect(result.current.facing).toBe(false);
    });

    it("not in Preview entered from Animate", () => {
        const { result } = renderHook(() => useCueTabOpen("visible"));
        act(() => {
            tabs().setMounted(true);
            tabs().setTab("visible");
            showWorkMode("animate");
        });
        expect(result.current).toBe(true);
        act(() => usePreviewModeStore.getState().setPreview(true));
        expect(result.current).toBe(false);
    });
});
