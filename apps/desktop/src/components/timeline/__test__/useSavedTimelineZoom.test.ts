import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import { useSavedTimelineZoom } from "../useSavedTimelineZoom";

const saved = () => {
    const { timelinePixelsPerBeat, timelineZoomFitted } =
        useUiSettingsStore.getState().uiSettings;
    return [timelinePixelsPerBeat, timelineZoomFitted];
};

describe("useSavedTimelineZoom", () => {
    const before = useUiSettingsStore.getState().uiSettings;
    beforeEach(() => {
        vi.useFakeTimers();
        // Fit is remembered, beside the zoom of another show
        useUiSettingsStore.setState({
            uiSettings: {
                ...before,
                timelinePixelsPerBeat: 12.4,
                timelineZoomFitted: true,
            },
        });
    });
    afterEach(() => {
        vi.useRealTimers();
        useUiSettingsStore.setState({ uiSettings: before });
    });

    it("never saves that it isn't fitted beside another show's zoom", () => {
        const { result, unmount } = renderHook(useSavedTimelineZoom);
        act(() => result.current.onPixelsPerBeatChange(3));
        act(() => result.current.onZoomFittedChange(false));
        // Left (Preview, a reload) before the zoom has rested
        unmount();
        vi.runAllTimers();
        expect(saved()).toEqual([3, false]);
        expect(renderHook(useSavedTimelineZoom).result.current).toMatchObject({
            pixelsPerBeat: 3,
            zoomFitted: false,
        });
    });

    const zoomOn = () => {
        const { result, unmount } = renderHook(useSavedTimelineZoom);
        act(() => result.current.onPixelsPerBeatChange(3));
        act(() => result.current.onZoomFittedChange(false));
        act(() => result.current.onPixelsPerBeatChange(5));
        return unmount;
    };

    it("keeps the last zoom, not its first step, in the timeline that takes its place", () => {
        // Preview's timeline is rendered before the editor's has gone
        zoomOn();
        const next = renderHook(useSavedTimelineZoom);
        expect(next.result.current.pixelsPerBeat).toBe(5);
    });

    it("keeps it when the timeline goes away", () => {
        zoomOn()();
        expect(saved()).toEqual([5, false]);
    });

    it("keeps it when the page is reloaded", () => {
        zoomOn();
        window.dispatchEvent(new Event("pagehide"));
        expect(saved()).toEqual([5, false]);
    });

    it("saves a zoom that goes on once it rests", () => {
        const { result } = renderHook(useSavedTimelineZoom);
        act(() => result.current.onPixelsPerBeatChange(3));
        act(() => result.current.onZoomFittedChange(false));
        act(() => result.current.onPixelsPerBeatChange(5));
        expect(saved()).toEqual([3, false]);
        vi.advanceTimersByTime(400);
        expect(saved()).toEqual([5, false]);
    });
});
