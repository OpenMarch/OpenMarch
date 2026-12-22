import { act, renderHook } from "@testing-library/react";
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
        useAudioEnvelopeStore.setState({ envelope: null });
    });
    afterEach(() => vi.useRealTimers());

    it("is over once the timeline has its moves and music, however late", async () => {
        const { result } = renderHook(() => useOpeningLayout(true));
        await pass(1000);
        void act(loadMoves);
        await pass(1000);
        expect(result.current.current).toBe(false);

        void act(() => useAudioEnvelopeStore.setState({ envelope }));
        await pass(100);
        expect(result.current.current).toBe(false);
        await pass(300);
        expect(result.current.current).toBe(true);
        // The view fits the panels' last size
        expect(settleView).toHaveBeenCalledOnce();
    });

    it("is over without music that can't be read", async () => {
        const { result } = renderHook(() => useOpeningLayout(true));
        void act(loadMoves);
        await pass(6000);
        expect(result.current.current).toBe(true);
    });

    it("doesn't begin before the show is ready, or again after it", async () => {
        loadMoves();
        useAudioEnvelopeStore.setState({ envelope });
        const { result, rerender } = renderHook(
            ({ ready }) => useOpeningLayout(ready),
            { initialProps: { ready: false } },
        );
        await pass(6000);
        expect(result.current.current).toBe(false);
        rerender({ ready: true });
        await pass(300);
        expect(result.current.current).toBe(true);

        // Other music, later: the person's view stays
        void act(() => useAudioEnvelopeStore.setState({ envelope: null }));
        void act(() => useAudioEnvelopeStore.setState({ envelope }));
        await pass(6000);
        expect(settleView).toHaveBeenCalledOnce();
    });
});
