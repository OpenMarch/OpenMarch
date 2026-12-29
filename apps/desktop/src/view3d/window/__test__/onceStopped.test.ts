import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useView3dSyncStore } from "@/view3d/sync/view3dSyncStore";
import { dropWaitingChange, onceStopped, useOnceStopped } from "../onceStopped";

const syncStart = useView3dSyncStore.getState();
const setClock = (playing: boolean, scrubbing = false) =>
    act(() => {
        useView3dSyncStore.setState({
            clock: { playing, scrubbing } as typeof syncStart.clock,
        });
    });

afterEach(() => {
    dropWaitingChange();
    useView3dSyncStore.setState(syncStart, true);
});

describe("onceStopped", () => {
    it("runs a change at once when nothing moves", () => {
        const change = vi.fn();
        onceStopped(change);
        expect(change).toHaveBeenCalledTimes(1);
    });

    it("waits through a playhead drag out of playback", () => {
        const change = vi.fn();
        setClock(true);
        onceStopped(change);
        setClock(false, true);
        expect(change).not.toHaveBeenCalled();
        setClock(true);
        expect(change).not.toHaveBeenCalled();
        setClock(false);
        expect(change).toHaveBeenCalledTimes(1);
    });
});

describe("useOnceStopped", () => {
    it("shows a new value only once the show has stopped", () => {
        const { result, rerender } = renderHook(
            ({ value }) => useOnceStopped(value),
            { initialProps: { value: false } },
        );
        setClock(true);
        rerender({ value: true });
        expect(result.current).toBe(false);
        setClock(false, true);
        expect(result.current).toBe(false);
        setClock(false);
        expect(result.current).toBe(true);
        rerender({ value: false });
        expect(result.current).toBe(false);
    });
});
