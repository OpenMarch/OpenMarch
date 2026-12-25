import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useView3dSyncStore } from "@/view3d/sync/view3dSyncStore";
import type { View3dClock } from "@/view3d/sync/protocol";
import type { CountClock } from "@/timeline/countGrid";
import { useLivePageCount } from "../Readout";
import type { ReadoutPage } from "../readoutMath";

/** An 8-count page at 120 bpm: 4 seconds, starting at `timestamp` (seconds). */
const page = (
    id: number,
    name: string,
    order: number,
    timestamp: number,
): ReadoutPage => ({
    id,
    name,
    order,
    counts: 8,
    timestamp,
    duration: 4,
    beats: Array.from({ length: 8 }, (_, i) => ({
        timestamp: timestamp + i * 0.5,
    })),
});
const pages = [page(1, "1", 0, 0), page(2, "2", 1, 4)];
/** A count grid at this many counts a second. */
const countGrid = (perSecond: number): CountClock => ({
    timeAtBeat: (beat) => beat / perSecond,
    beatAtTime: (seconds) => seconds * perSecond,
});

const sync = () => useView3dSyncStore.getState();
/** Runs a store change inside `act`, so React settles before the next line. */
const change = (fn: () => void) => {
    act(() => {
        fn();
    });
};

let seq = 0;
const clock = (playing: boolean, anchorShowMs: number): View3dClock => ({
    seq: ++seq,
    playing,
    anchorShowMs,
    anchorWallMs: performance.timeOrigin + performance.now(),
    rate: 1,
    speed: 1,
    chosenSpeed: 1,
    playLoops: false,
});

describe("useLivePageCount", () => {
    /** Animation frames asked for and not yet run or cancelled. */
    let pending: Map<number, FrameRequestCallback>;
    let requested: number;
    /** Runs one display refresh: every frame callback pending at its start. */
    const refresh = () => {
        const callbacks = [...pending.values()];
        pending.clear();
        act(() => {
            callbacks.forEach((callback) => callback(performance.now()));
        });
    };

    beforeEach(() => {
        pending = new Map();
        requested = 0;
        vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
            requested += 1;
            pending.set(requested, cb);
            return requested;
        });
        vi.stubGlobal("cancelAnimationFrame", (id: number) => {
            pending.delete(id);
        });
        useView3dSyncStore.setState({
            clock: null,
            selection: { selectedPageId: null, selectedMarcherIds: [] },
        });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        useView3dSyncStore.setState({
            clock: null,
            selection: { selectedPageId: null, selectedMarcherIds: [] },
        });
    });

    const mount = () => {
        const timeRef = { current: document.createElement("span") };
        const hook = renderHook(
            (props) => useLivePageCount(props.pages, timeRef, props.grid),
            { initialProps: { pages, grid: countGrid(2) } },
        );
        return { timeRef, ...hook };
    };

    it("asks for no animation frames while the show is paused", () => {
        change(() => sync().receiveClock(clock(false, 0)));
        const { timeRef } = mount();
        expect(pending.size).toBe(0);
        expect(requested).toBe(0);

        // a seek while paused is read at once, still with no frame loop
        change(() => sync().receiveClock(clock(false, 61_500)));
        expect(timeRef.current.textContent).toBe("1:01.500");
        expect(requested).toBe(0);
    });

    it("follows seeks and page selections while paused", () => {
        change(() => sync().receiveClock(clock(false, 1_000)));
        const { result } = mount();
        expect(result.current).toMatchObject({ pageId: 1, count: 2 });

        change(() => sync().receiveClock(clock(false, 5_500)));
        expect(result.current).toMatchObject({ pageId: 2, count: 3 });

        // selecting a page the time is outside of shows that page's set
        change(() =>
            sync().receiveSelection({
                selectedPageId: 1,
                selectedMarcherIds: [],
            }),
        );
        expect(result.current).toMatchObject({ pageId: 1, count: 8 });
        expect(requested).toBe(0);
    });

    it("follows edits to the pages and the count grid while paused", () => {
        change(() => sync().receiveClock(clock(false, 10_000)));
        const { result, rerender } = mount();
        expect(result.current).toEqual({ pastEnd: 4 });

        rerender({ pages, grid: countGrid(3) });
        expect(result.current).toEqual({ pastEnd: 6 });

        rerender({
            pages: [...pages, page(3, "2A", 2, 8)],
            grid: countGrid(3),
        });
        expect(result.current).toMatchObject({
            pageId: 3,
            pageName: "2A",
            count: 4,
        });
        expect(requested).toBe(0);
    });

    it("runs one frame loop while playing, stops it on pause and restarts it on play", () => {
        change(() => sync().receiveClock(clock(false, 0)));
        const { timeRef } = mount();

        change(() => sync().receiveClock(clock(true, 0)));
        expect(pending.size).toBe(1);
        for (let i = 0; i < 5; i++) {
            refresh();
            // one loop, however many store changes arrive while it runs
            change(() =>
                sync().receiveSelection({
                    selectedPageId: null,
                    selectedMarcherIds: [i],
                }),
            );
            expect(pending.size).toBe(1);
        }

        change(() => sync().receiveClock(clock(false, 2_000)));
        // the frame already asked for runs, reads the pause and asks for no more
        refresh();
        expect(pending.size).toBe(0);
        expect(timeRef.current.textContent).toBe("0:02.000");
        const afterPause = requested;
        refresh();
        refresh();
        expect(requested).toBe(afterPause);

        change(() => sync().receiveClock(clock(true, 2_000)));
        expect(pending.size).toBe(1);
        refresh();
        expect(pending.size).toBe(1);
    });

    it("cancels its frame when it unmounts while playing", () => {
        change(() => sync().receiveClock(clock(true, 0)));
        const { unmount } = mount();
        expect(pending.size).toBe(1);
        unmount();
        expect(pending.size).toBe(0);
    });
});
