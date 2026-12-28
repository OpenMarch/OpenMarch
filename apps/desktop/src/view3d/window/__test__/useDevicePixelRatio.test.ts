import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useDevicePixelRatio } from "../useDevicePixelRatio";

afterEach(() => vi.unstubAllGlobals());

it("follows the window from one display to another, and back", () => {
    const listeners = new Map<string, () => void>();
    vi.stubGlobal("matchMedia", (query: string) => ({
        addEventListener: (_: string, fn: () => void) =>
            listeners.set(query, fn),
        removeEventListener: () => listeners.delete(query),
    }));
    const moveTo = (to: number) => {
        const [changed] = listeners.values();
        vi.stubGlobal("devicePixelRatio", to);
        act(() => changed());
    };
    vi.stubGlobal("devicePixelRatio", 1);
    const { result, unmount } = renderHook(() => useDevicePixelRatio());
    expect(result.current).toBe(1);
    moveTo(2);
    expect(result.current).toBe(2);
    moveTo(1);
    expect(result.current).toBe(1);
    unmount();
    expect(listeners.size).toBe(0);
});
