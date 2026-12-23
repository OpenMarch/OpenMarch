import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTimelineResolverStore } from "@/timeline/timelineStore";
import { useAudioEnvelopeStore } from "@/timeline/timelineWaveform";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { settleView } from "../fieldNavigation";
import { useOpeningLayout } from "../openingLayout";

vi.mock("../fieldNavigation", () => ({ settleView: vi.fn() }));

const envelope = { peaks: new Float32Array(1), rate: 200, seconds: 1 };
const loadMoves = () => {
    useTimelineResolverStore.setState({ status: "ready" });
    useTimelineSelectionStore.setState({ storedTimelines: [] });
};
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("the opening layout", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.mocked(settleView).mockClear();
        useTimelineResolverStore.setState({ status: "loading" });
        useTimelineSelectionStore.setState({ storedTimelines: null });
        useAudioEnvelopeStore.setState({ envelope: null, failed: false });
    });
    afterEach(() => {
        cleanup();
        vi.useRealTimers();
    });

    it("is over once the timeline has its moves and music, however late", async () => {
        const { result } = renderHook(() => useOpeningLayout(true));
        await pass(1000);
        void act(loadMoves);
        await pass(1000);
        expect(result.current()).toBe(false);

        void act(() => useAudioEnvelopeStore.setState({ envelope }));
        await pass(100);
        expect(result.current()).toBe(false);
        await pass(300);
        expect(result.current()).toBe(true);
        // The view fits the panels' last size
        expect(settleView).toHaveBeenCalledOnce();
    });

    it("is over at once with music that can't be read", async () => {
        const { result } = renderHook(() => useOpeningLayout(true));
        void act(loadMoves);
        await pass(1000);
        expect(result.current()).toBe(false);
        void act(() => useAudioEnvelopeStore.setState({ failed: true }));
        await pass(300);
        expect(result.current()).toBe(true);
        expect(settleView).toHaveBeenCalledOnce();
    });

    it("is over in the end if something never loads", async () => {
        const { result } = renderHook(() => useOpeningLayout(true));
        await pass(6000);
        expect(result.current()).toBe(true);
    });

    it.each([
        ["a press", () => new Event("pointerdown")],
        ["the wheel", () => new Event("wheel")],
        ["a key", () => new KeyboardEvent("keydown", { key: "t" })],
    ])("is over for good at the person's input: %s", async (_name, event) => {
        const { result } = renderHook(() => useOpeningLayout(true));
        await pass(300);
        expect(result.current()).toBe(false);
        window.dispatchEvent(event());
        expect(result.current()).toBe(true);

        // What loads afterwards doesn't fit the view again
        void act(loadMoves);
        void act(() => useAudioEnvelopeStore.setState({ envelope }));
        await pass(6000);
        expect(settleView).not.toHaveBeenCalled();
    });

    it("is over once the window has another size, before it says so", async () => {
        const { result } = renderHook(() => useOpeningLayout(true));
        const width = window.innerWidth;
        try {
            await pass(300);
            expect(result.current()).toBe(false);
            window.innerWidth = width - 180;
            expect(result.current()).toBe(true);
            window.innerWidth = width;
            expect(result.current()).toBe(true);
        } finally {
            window.innerWidth = width;
        }
    });

    it("is over at an item of the app's menu", async () => {
        const before = window.electron;
        let choose = () => {};
        const stop = vi.fn();
        window.electron = {
            onMenuAction: (callback: () => void) => {
                choose = callback;
                return stop;
            },
        } as unknown as typeof window.electron;
        const { result, unmount } = renderHook(() => useOpeningLayout(true));
        choose();
        expect(result.current()).toBe(true);
        unmount();
        expect(stop).toHaveBeenCalledOnce();
        window.electron = before;
    });

    it("isn't over at what isn't the person's: the window's own first size, a key held from before", async () => {
        const { result } = renderHook(() => useOpeningLayout(true));
        await pass(100);
        const width = window.innerWidth;
        try {
            window.innerWidth = width - 180;
            window.dispatchEvent(
                new KeyboardEvent("keydown", { repeat: true }),
            );
            await pass(300);
            expect(result.current()).toBe(false);
        } finally {
            window.innerWidth = width;
        }
    });

    it("isn't over at input before the show is ready", async () => {
        const { result, rerender } = renderHook(
            ({ ready }) => useOpeningLayout(ready),
            { initialProps: { ready: false } },
        );
        window.dispatchEvent(new Event("pointerdown"));
        rerender({ ready: true });
        await pass(300);
        expect(result.current()).toBe(false);
    });

    it("doesn't begin before the show is ready, or again after it", async () => {
        loadMoves();
        useAudioEnvelopeStore.setState({ envelope });
        const { result, rerender } = renderHook(
            ({ ready }) => useOpeningLayout(ready),
            { initialProps: { ready: false } },
        );
        await pass(6000);
        expect(result.current()).toBe(false);
        rerender({ ready: true });
        await pass(300);
        expect(result.current()).toBe(true);

        // Other music, later: the person's view stays
        void act(() => useAudioEnvelopeStore.setState({ envelope: null }));
        void act(() => useAudioEnvelopeStore.setState({ envelope }));
        await pass(6000);
        expect(settleView).toHaveBeenCalledOnce();
    });
});
