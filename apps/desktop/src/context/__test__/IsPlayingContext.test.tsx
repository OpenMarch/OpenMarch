import { renderHook, act } from "@testing-library/react";
import { useIsPlaying, IsPlayingProvider } from "@/context/IsPlayingContext";
import { describe, expect, it } from "vitest";
import { getIsPlaying, setIsPlaying } from "@/stores/IsPlayingStore";

describe("IsPlayingContext", () => {
    it("initial isPlaying should be false", async () => {
        const { result } = renderHook(() => useIsPlaying(), {
            wrapper: IsPlayingProvider,
        });
        expect(result.current?.isPlaying).toBe(false);
    });

    it("set isPlaying once", async () => {
        const { result } = renderHook(() => useIsPlaying(), {
            wrapper: IsPlayingProvider,
        });

        let expectedIsPlaying = true;
        await act(() => result.current?.setIsPlaying(expectedIsPlaying));
        expect(result.current?.isPlaying).toEqual(expectedIsPlaying);
    });

    it("set isPlaying multiple times", async () => {
        const { result } = renderHook(() => useIsPlaying(), {
            wrapper: IsPlayingProvider,
        });

        let expectedIsPlaying = true;
        await act(() => result.current?.setIsPlaying(expectedIsPlaying));
        expect(result.current?.isPlaying).toEqual(expectedIsPlaying);

        expectedIsPlaying = false;
        await act(() => result.current?.setIsPlaying(expectedIsPlaying));
        expect(result.current?.isPlaying).toEqual(expectedIsPlaying);

        expectedIsPlaying = true;
        await act(() => result.current?.setIsPlaying(expectedIsPlaying));
        expect(result.current?.isPlaying).toEqual(expectedIsPlaying);

        expectedIsPlaying = true;
        await act(() => result.current?.setIsPlaying(expectedIsPlaying));
        expect(result.current?.isPlaying).toEqual(expectedIsPlaying);
    });

    // A store, so code outside React can read and set it (fork #376)
    it("playing set outside React shows in components, and closing the show stops it", async () => {
        const { result, unmount } = renderHook(() => useIsPlaying(), {
            wrapper: IsPlayingProvider,
        });
        await act(() => setIsPlaying(true));
        expect(result.current.isPlaying).toBe(true);
        await act(() => result.current.setIsPlaying(false));
        expect(getIsPlaying()).toBe(false);
        await act(() => setIsPlaying(true));
        unmount();
        expect(getIsPlaying()).toBe(false);
    });
});
