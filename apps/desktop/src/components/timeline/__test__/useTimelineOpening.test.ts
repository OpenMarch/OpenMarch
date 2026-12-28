import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    LONGEST_LENGTH_WAIT_MS,
    noteFieldDrawn,
    useTimelineDueStore,
} from "@/timeline/timelineDue";
import { useTimelineResolverStore } from "@/timeline/timelineStore";
import { useFieldQualityStore } from "@/field/fieldQuality";
import { usePendingUntilDue } from "../useTimelineOpening";

describe("usePendingUntilDue", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        useTimelineDueStore.setState({ fieldDrawn: false, due: false });
    });
    afterEach(() => {
        vi.useRealTimers();
        useFieldQualityStore.setState({ gl: null });
        useTimelineResolverStore.setState({ status: "off" });
    });
    const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
    const wait = (hasCounts: boolean, pending = true) =>
        renderHook((props) => usePendingUntilDue(props.pending, props.counts), {
            initialProps: { counts: hasCounts, pending },
        });

    it("stops waiting for good without a field, counting from when there are counts", () => {
        const { result, rerender } = wait(false);
        pass(2 * LONGEST_LENGTH_WAIT_MS);
        expect(result.current).toBe(true);
        rerender({ counts: true, pending: true });
        pass(LONGEST_LENGTH_WAIT_MS - 1);
        expect(result.current).toBe(true);
        pass(1);
        expect(result.current).toBe(false);
        // Nor does the next timeline (Preview) wait
        expect(wait(true).result.current).toBe(false);
    });

    it("doesn't wait once there's nothing to wait for", () => {
        const { result, rerender } = wait(true);
        expect(result.current).toBe(true);
        rerender({ counts: true, pending: false });
        expect(result.current).toBe(false);
        // What's read already, silence too, shows without a field as well
        pass(LONGEST_LENGTH_WAIT_MS);
        expect(useTimelineDueStore.getState().fieldDrawn).toBe(true);
    });

    it("doesn't wait for a field that can't be drawn", () => {
        const { result } = wait(true);
        expect(result.current).toBe(true);
        act(() => {
            useFieldQualityStore.setState({
                gl: { kind: "none", renderer: null },
            });
        });
        expect(result.current).toBe(false);
    });

    it("doesn't wait for a field whose moves can't be read", () => {
        const { result } = wait(true);
        act(() => {
            useTimelineResolverStore.setState({ status: "error" });
        });
        expect(result.current).toBe(false);
    });

    it("stops waiting soon after the field is drawn, however often it's drawn", () => {
        const { result } = wait(true);
        noteFieldDrawn();
        expect(useTimelineDueStore.getState().fieldDrawn).toBe(false);
        pass(200);
        expect(useTimelineDueStore.getState().fieldDrawn).toBe(true);
        noteFieldDrawn();
        expect(result.current).toBe(true);
        pass(50);
        expect(result.current).toBe(false);
        expect(wait(true).result.current).toBe(false);
    });
});
