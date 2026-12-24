import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LONGEST_LENGTH_WAIT_MS, useNotForLong } from "../useTimelineOpening";

describe("useNotForLong", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());
    const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

    it("stops waiting for good, counting from when there are counts to draw", () => {
        const { result, rerender } = renderHook(
            ({ hasCounts }) => useNotForLong(true, hasCounts),
            { initialProps: { hasCounts: false } },
        );
        pass(2 * LONGEST_LENGTH_WAIT_MS);
        expect(result.current).toBe(true);
        rerender({ hasCounts: true });
        pass(LONGEST_LENGTH_WAIT_MS - 1);
        expect(result.current).toBe(true);
        pass(1);
        expect(result.current).toBe(false);
        rerender({ hasCounts: false });
        expect(result.current).toBe(false);
    });

    it("doesn't wait once there's nothing to wait for", () => {
        const { result, rerender } = renderHook(
            ({ pending }) => useNotForLong(pending, true),
            { initialProps: { pending: true } },
        );
        expect(result.current).toBe(true);
        rerender({ pending: false });
        expect(result.current).toBe(false);
    });
});
