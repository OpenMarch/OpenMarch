import { act, renderHook, waitFor } from "@testing-library/react";
import type { CountGrid } from "../countGrid";
import type { ComponentType, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, vi } from "vitest";
import { describeDbTests, type DbConnection, schema } from "@/test/base";
import { transactionWithHistory } from "@/db-functions/history";
import { useIsPlaying } from "@/context/IsPlayingContext";
import { useTimingObjects } from "@/hooks";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { usePreviewModeStore } from "@/stores/PreviewModeStore";
import { useTimelinePlaybackDriver } from "../useTimelinePlaybackDriver";
import type { TimelineSeekGesture } from "@/components/timeline/TimelineViewModel";
import {
    playTimelineOn,
    playTimelinePage,
    seekTimeline,
    stopTimelinePlayback,
    toggleTimelinePlayback,
} from "../timelineTransport";

/**
 * Timeline mode's playback rules while playing (ui.md UI-9, UI-10, UI-17; P8.11), frame by frame
 * with fake animation frames. The audio clock is replaced by a settable one: `restartLivePlaybackAt`
 * moves it, as the real one moves the live position, and the audio player never restarts, so a loop
 * that waited for it would stall.
 */

const audio = vi.hoisted(() => ({
    seconds: 0,
    restarts: [] as number[],
    startInfo: { current: null as object | null },
}));
vi.mock("@/components/timeline/audio/AudioPlayer", () => ({
    getLivePlaybackPosition: () => audio.seconds,
    playbackStartInfoRef: audio.startInfo,
    restartLivePlaybackAt: (seconds: number) => {
        audio.restarts.push(seconds);
        audio.seconds = seconds;
    },
}));

const store = () => useTimelineSelectionStore.getState();

beforeEach(() => {
    store().reset();
    // reset keeps page boxes and the mode
    store().setPageBoxes([]);
    store().setStartStays(true);
    audio.seconds = 0;
    audio.restarts = [];
    audio.startInfo.current = null;
    vi.useFakeTimers({
        toFake: ["requestAnimationFrame", "cancelAnimationFrame"],
    });
});
afterEach(() => {
    vi.useRealTimers();
});

/** Beats 1..16 of 0.5 s after the fixed beat 0: beat b starts at (b - 1) / 2 s; the end is 17. */
const seedShow = (db: DbConnection) =>
    transactionWithHistory(db, "seedShow", async (tx) => {
        await tx.insert(schema.beats).values(
            Array.from({ length: 16 }, (_, i) => ({
                id: i + 1,
                position: i + 1,
                duration: 0.5,
            })),
        );
        await tx.insert(schema.pages).values([
            { id: 1, start_beat: 1 },
            { id: 2, start_beat: 9 },
        ]);
    });

const frame = () =>
    act(() => {
        vi.advanceTimersToNextFrame();
    });

describeDbTests("useTimelinePlaybackDriver", (it) => {
    const setUp = async (
        db: DbConnection,
        wrapper: ComponentType<{ children: ReactNode }>,
    ) => {
        await seedShow(db);
        const hook = renderHook(
            () => {
                useTimelinePlaybackDriver(true);
                return {
                    beats: useTimingObjects()!.beats,
                    countGrid: useTimingObjects()!.countGrid,
                    playing: useIsPlaying()!,
                };
            },
            { wrapper },
        );
        await waitFor(() => expect(hook.result.current.beats).toHaveLength(17));
        await waitFor(() => expect(store().showEndBeat).toBe(17));
        return hook;
    };
    const play = (result: {
        current: { playing: { setIsPlaying: (p: boolean) => void } };
    }) => {
        audio.startInfo.current = {};
        act(() => {
            result.current.playing.setIsPlaying(true);
        });
    };
    /** Space: loop the loop region, play the window once otherwise, or stop (UI-17, UI-26). */
    const space = (result: {
        current: {
            beats: { readonly length: number };
            playing: {
                isPlaying: boolean;
                setIsPlaying: (p: boolean) => void;
            };
        };
    }) => {
        act(() => {
            toggleTimelinePlayback({
                isPlaying: result.current.playing.isPlaying,
                setIsPlaying: result.current.playing.setIsPlaying,
            });
        });
        audio.startInfo.current = {};
    };

    /** Shift+Space: play on from P, or pause where it is while playing (UI-24). */
    const shiftSpace = (result: Parameters<typeof space>[0]) => {
        act(() => {
            playTimelinePage({
                isPlaying: result.current.playing.isPlaying,
                showEndBeat: result.current.beats.length,
                setIsPlaying: result.current.playing.setIsPlaying,
            });
        });
        audio.startInfo.current = {};
    };

    /** Alt+Space: play on from the start flag, or stop (UI-26). */
    const altSpace = (result: Parameters<typeof space>[0]) => {
        act(() => {
            playTimelineOn({
                isPlaying: result.current.playing.isPlaying,
                showEndBeat: result.current.beats.length,
                setIsPlaying: result.current.playing.setIsPlaying,
            });
        });
        audio.startInfo.current = {};
    };

    it("plays through the window's end without looping (UI-10 Play)", async ({
        db,
        wrapper,
    }) => {
        const { result } = await setUp(db, wrapper);
        act(() => {
            store().selectRange(1, 9);
        });
        audio.seconds = 3.9; // beat 8.8
        play(result);
        frame();
        audio.seconds = 4.2; // past beat 9, the window's end
        frame();
        expect(audio.restarts).toEqual([]);
        expect(result.current.playing.isPlaying).toBe(true);
    });

    it("pausing leaves the start flag: the window runs from it to the paused playhead", async ({
        db,
        wrapper,
    }) => {
        const { result } = await setUp(db, wrapper);
        act(() => {
            store().selectRange(9, 13);
        });
        audio.seconds = 6.1; // beat 13.2
        play(result);
        frame();
        act(() => {
            result.current.playing.setIsPlaying(false);
        });
        expect(store().playheadBeat).toBe(13);
        expect(store().startBeat).toBe(9);
        expect(store().selection).toEqual({ kind: "range", start: 9, end: 13 });
    });

    it("Space plays the window once and stops back on P past it (UI-26)", async ({
        db,
        wrapper,
    }) => {
        const { result } = await setUp(db, wrapper);
        act(() => {
            store().selectRange(9, 13);
        });
        space(result);
        expect(store().playback).toEqual({
            kind: "preview",
            from: 9,
            to: 13,
            once: true,
        });
        expect(store().cursorBeat).toBe(9);
        audio.seconds = 5.1; // beat 11.2, inside the window
        frame();
        expect(result.current.playing.isPlaying).toBe(true);
        audio.seconds = 6.1; // beat 13.2, past P
        frame();
        expect(result.current.playing.isPlaying).toBe(false);
        expect(store().cursorBeat).toBeNull();
        expect(store().playheadBeat).toBe(13);
        expect(store().startBeat).toBe(9);
        expect(audio.restarts).toEqual([]);
    });

    it("Alt+Space plays on from the start flag, and Space stops back where Play was pressed (UI-24, UI-26)", async ({
        db,
        wrapper,
    }) => {
        const { result } = await setUp(db, wrapper);
        act(() => {
            store().setPageBoxes([
                { start: 1, end: 9 },
                { start: 9, end: 17 },
            ]);
            store().selectRange(1, 9);
        });
        altSpace(result);
        audio.seconds = 6.1; // beat 13.2
        frame();
        expect(store().playback).toEqual({ kind: "on" });
        expect(store().playheadBeat).toBe(9);
        space(result);
        expect(result.current.playing.isPlaying).toBe(false);
        expect(store().cursorBeat).toBeNull();
        expect(store().playheadBeat).toBe(9);
        expect(store().startBeat).toBe(1);
        expect(store().selection).toEqual({ kind: "range", start: 1, end: 9 });
        expect(store().playback).toBeNull();
    });

    it("Shift+Space while playing pauses on the last whole beat, and moves the window there (UI-24)", async ({
        db,
        wrapper,
    }) => {
        const { result } = await setUp(db, wrapper);
        act(() => {
            store().setPageBoxes([
                { start: 1, end: 9 },
                { start: 9, end: 17 },
            ]);
            store().selectRange(1, 9);
        });
        // Play on, so the run passes P (Space would stop there)
        altSpace(result);
        audio.seconds = 6.1; // beat 13.2
        frame();
        shiftSpace(result);
        expect(result.current.playing.isPlaying).toBe(false);
        expect(store().playheadBeat).toBe(13);
        expect(store().cursorBeat).toBeNull();
        // In Expert the start flag stays: the window grows to the paused spot (UI-26)
        expect(store().startBeat).toBe(1);
        // Play again from there, then Stop goes back to the paused spot
        altSpace(result);
        audio.seconds = 7.1; // beat 15.2
        frame();
        altSpace(result);
        expect(store().playheadBeat).toBe(13);
        expect(store().startBeat).toBe(1);
    });

    it("a click while playing jumps there, and Stop still goes back to where Play was pressed (UI-24)", async ({
        db,
        wrapper,
    }) => {
        const { result } = await setUp(db, wrapper);
        act(() => {
            store().setPageBoxes([
                { start: 1, end: 9 },
                { start: 9, end: 17 },
            ]);
            store().selectRange(1, 9);
        });
        space(result);
        audio.seconds = 1;
        frame();
        act(() => {
            seekTimeline(result.current.countGrid, 14, undefined, {
                isPlaying: true,
                setIsPlaying: result.current.playing.setIsPlaying,
            });
        });
        frame();
        space(result);
        expect(store().playheadBeat).toBe(9);
        expect(store().startBeat).toBe(1);
    });

    it("Stop does nothing when nothing is playing (UI-24)", async ({
        db,
        wrapper,
    }) => {
        const { result } = await setUp(db, wrapper);
        act(() => {
            store().selectRange(1, 9);
        });
        act(() => {
            stopTimelinePlayback(result.current.playing.setIsPlaying);
        });
        expect(result.current.playing.isPlaying).toBe(false);
        expect(store().playheadBeat).toBe(9);
        expect(store().selection).toEqual({ kind: "range", start: 1, end: 9 });
    });

    it("Shift+Space pauses a loop where it is, and the loop follows the window there; Space stops it back on P (UI-24, UI-26)", async ({
        db,
        wrapper,
    }) => {
        const { result } = await setUp(db, wrapper);
        act(() => {
            store().selectRange(1, 9);
            store().setLoop({ start: 1, end: 9 });
        });
        space(result);
        audio.seconds = 2.3; // beat 5.6
        frame();
        space(result);
        expect(store().playheadBeat).toBe(9);
        expect(store().cursorBeat).toBeNull();
        space(result);
        audio.seconds = 2.3;
        frame();
        shiftSpace(result);
        expect(store().playheadBeat).toBe(5);
        expect(store().loop).toEqual({ start: 1, end: 5 });
    });

    it("Shift+Space plays on from the playhead, or the loop once back to its set (UI-17)", async ({
        db,
        wrapper,
    }) => {
        const { result } = await setUp(db, wrapper);
        act(() => {
            store().setPageBoxes([
                { start: 1, end: 9 },
                { start: 9, end: 17 },
            ]);
            store().selectRange(9, 13);
        });
        const shiftSpace = () =>
            act(() => {
                playTimelinePage({
                    isPlaying: result.current.playing.isPlaying,
                    showEndBeat: result.current.beats.length,
                    setIsPlaying: result.current.playing.setIsPlaying,
                });
            });
        shiftSpace();
        audio.startInfo.current = {};
        expect(store().playback).toEqual({ kind: "on" });
        expect(store().cursorBeat).toBe(13);
        shiftSpace();
        // With a loop, it plays the loop once and goes back to the playhead when it ends
        act(() => {
            store().selectRange(9, 17);
            store().setLoop({ start: 9, end: 17 });
        });
        shiftSpace();
        audio.startInfo.current = {};
        expect(store().playback).toEqual({
            kind: "preview",
            from: 9,
            to: 17,
            once: true,
        });
        expect(store().cursorBeat).toBe(9);
        audio.seconds = 8.05;
        frame();
        expect(result.current.playing.isPlaying).toBe(false);
        expect(store().cursorBeat).toBeNull();
        expect(store().playheadBeat).toBe(17);
    });

    it("Space plays from the start flag, and a pause in its first beat leaves the page", async ({
        db,
        wrapper,
    }) => {
        const { result } = await setUp(db, wrapper);
        act(() => {
            store().setPageBoxes([
                { start: 1, end: 9 },
                { start: 9, end: 17 },
            ]);
            store().selectRange(9, 17);
        });
        space(result);
        expect(store().cursorBeat).toBe(9);
        // Beat 9.4: on the flag, which is page 1's end flag
        audio.seconds = 4.2;
        frame();
        shiftSpace(result);
        expect(store().playheadBeat).toBe(17);
        expect(store().startBeat).toBe(9);
        expect(store().cursorBeat).toBeNull();
        // A beat or more in, pausing moves P there as ever
        space(result);
        audio.seconds = 4.6; // beat 10.2
        frame();
        shiftSpace(result);
        expect(store().playheadBeat).toBe(10);
        expect(store().startBeat).toBe(9);
    });

    it("a pause in the first beat of page 1 leaves the page too, not Home (fork #1548)", async ({
        db,
        wrapper,
    }) => {
        const { result } = await setUp(db, wrapper);
        act(() => {
            store().setPageBoxes([
                { start: 1, end: 9 },
                { start: 9, end: 17 },
            ]);
            store().selectRange(1, 9);
        });
        // Beat 1 is show time 0, which the cursor writes as 0
        for (const seconds of [0, 0.2]) {
            space(result);
            expect(store().cursorBeat).toBe(0);
            audio.seconds = seconds;
            frame();
            shiftSpace(result);
            expect(store().playheadBeat).toBe(9);
            expect(store().startBeat).toBe(1);
            expect(store().cursorBeat).toBeNull();
        }
        // A beat or more in, pausing moves P there as ever
        space(result);
        audio.seconds = 0.6; // beat 2.2
        frame();
        shiftSpace(result);
        expect(store().playheadBeat).toBe(2);
        expect(store().startBeat).toBe(1);

        // Basic plays on from the start of the page (Space, Alt+Space): the same
        act(() => {
            store().setStartStays(false);
            store().selectRange(1, 9);
        });
        for (const start of [space, altSpace]) {
            start(result);
            expect(store().cursorBeat).toBe(0);
            audio.seconds = 0.2; // beat 1.4
            frame();
            shiftSpace(result);
            expect(store().playheadBeat).toBe(9);
            expect(store().startBeat).toBe(1);
            expect(store().cursorBeat).toBeNull();
        }
    });

    it("Preview started over from the end and paused at once stays at Home, as a video does (fork #1548)", async ({
        db,
        wrapper,
    }) => {
        const { result } = await setUp(db, wrapper);
        act(() => {
            store().setPageBoxes([
                { start: 1, end: 9 },
                { start: 9, end: 17 },
            ]);
            store().selectRange(1, 17);
        });
        usePreviewModeStore.setState({ isPreview: true });
        try {
            // At the end of the show, Preview's Play starts over from Home
            space(result);
            expect(store().cursorBeat).toBe(0);
            audio.seconds = 0.2; // beat 1.4
            frame();
            space(result);
            expect(store().playheadBeat).toBe(0);
        } finally {
            usePreviewModeStore.setState({ isPreview: false });
        }
    });

    it("plays on and stops at the end of the show, back where Play was pressed (UI-24)", async ({
        db,
        wrapper,
    }) => {
        const { result } = await setUp(db, wrapper);
        act(() => {
            store().selectRange(1, 9);
        });
        audio.seconds = 7.9;
        play(result);
        frame();
        expect(result.current.playing.isPlaying).toBe(true);
        audio.seconds = 8; // the end of beat 16
        frame();
        expect(result.current.playing.isPlaying).toBe(false);
        expect(store().cursorBeat).toBeNull();
        expect(store().playheadBeat).toBe(9);
        expect(store().selection).toEqual({ kind: "range", start: 1, end: 9 });
    });

    it("plays on past the stored counts to the last move's end, and stops there (endless counts)", async ({
        db,
        wrapper,
    }) => {
        const { result } = await setUp(db, wrapper);
        act(() => {
            store().setStoredTimelines([
                { id: 1, start: 20, end: 30, marcherIds: new Set([1]) },
            ]);
        });
        await waitFor(() => expect(store().showEndBeat).toBe(30));
        audio.seconds = 7.9;
        play(result);
        frame();
        audio.seconds = 10; // beat 21, past the stored counts: it plays on
        frame();
        expect(result.current.playing.isPlaying).toBe(true);
        const pressedAt = store().playheadBeat;
        audio.seconds = 14.5; // beat 30, the last move's end
        frame();
        expect(result.current.playing.isPlaying).toBe(false);
        // It stops as Stop does, back to where Play was pressed (UI-24)
        expect(store().playheadBeat).toBe(pressedAt);
    });

    it("played from past where it stops, it plays on in silence until stopped (endless counts)", async ({
        db,
        wrapper,
    }) => {
        const { result } = await setUp(db, wrapper);
        act(() => {
            store().seek(40);
        });
        audio.seconds = 19.5; // beat 40
        play(result);
        frame();
        audio.seconds = 30; // beat 61
        frame();
        expect(result.current.playing.isPlaying).toBe(true);
        act(() => {
            result.current.playing.setIsPlaying(false);
        });
        expect(store().playheadBeat).toBe(61);
    });

    it("pausing leaves the playhead on the last whole beat played", async ({
        db,
        wrapper,
    }) => {
        const { result } = await setUp(db, wrapper);
        act(() => {
            store().selectRange(1, 9);
        });
        audio.seconds = 2.3; // beat 5.6
        play(result);
        frame();
        act(() => {
            result.current.playing.setIsPlaying(false);
        });
        expect(store().playheadBeat).toBe(5);
        expect(store().selection).toEqual({ kind: "range", start: 1, end: 5 });
    });

    it("pausing a play-on run moves the start flag with the playhead in Basic; in Expert it stays (UI-12 review, UI-26)", async ({
        db,
        wrapper,
    }) => {
        const { result } = await setUp(db, wrapper);
        act(() => {
            store().setStartStays(false);
            store().setPageBoxes([
                { start: 1, end: 9 },
                { start: 9, end: 17 },
            ]);
            store().selectRange(1, 9);
        });
        audio.seconds = 6.1; // beat 13.2
        play(result);
        frame();
        act(() => {
            result.current.playing.setIsPlaying(false);
        });
        expect(store().playheadBeat).toBe(13);
        expect(store().startBeat).toBe(9);
        expect(store().selection).toEqual({ kind: "range", start: 9, end: 13 });

        act(() => {
            store().setStartStays(true);
            store().selectRange(5, 9);
        });
        play(result);
        frame();
        act(() => {
            result.current.playing.setIsPlaying(false);
        });
        expect(store().playheadBeat).toBe(13);
        expect(store().startBeat).toBe(5);
    });

    it("does nothing before the audio has started", async ({ db, wrapper }) => {
        const { result } = await setUp(db, wrapper);
        act(() => {
            store().selectRange(1, 9);
        });
        audio.seconds = 5; // past the range, but there is no live position yet
        act(() => {
            result.current.playing.setIsPlaying(true);
        });
        frame();
        expect(audio.restarts).toEqual([]);
        act(() => {
            result.current.playing.setIsPlaying(false);
        });
        // A pause before any frame leaves the playhead alone
        expect(store().playheadBeat).toBe(9);
    });

    it("seeks past the end of the show (the counts never end) and ignores non-finite ones", async ({
        db,
        wrapper,
    }) => {
        await setUp(db, wrapper);
        act(() => {
            store().seek(40);
        });
        expect(store().playheadBeat).toBe(40);
        act(() => {
            store().seek(Number.NaN);
        });
        expect(store().playheadBeat).toBe(40);
    });

    it("Space loops the loop, which is the window, and never moves P (UI-17, UI-26)", async ({
        db,
        wrapper,
    }) => {
        const { result } = await setUp(db, wrapper);
        act(() => {
            // Paused, setting a loop longer than the window moves the window to it
            store().selectRange(9, 11);
            store().setLoop({ start: 9, end: 13 });
        });
        const loop = store().loop;
        expect(store().playheadBeat).toBe(13);
        space(result);
        expect(store().playback).toEqual({ kind: "preview", from: 9, to: 13 });
        expect(store().cursorBeat).toBe(9);
        expect(store().playheadBeat).toBe(13);
        expect(store().loop).toBe(loop);
        audio.seconds = 5.9; // beat 12.8, still inside the loop
        frame();
        expect(result.current.playing.isPlaying).toBe(true);
        expect(audio.restarts).toEqual([]);
        expect(store().playheadBeat).toBe(13);
        audio.seconds = 6; // beat 13, the loop's end: it repeats
        frame();
        expect(result.current.playing.isPlaying).toBe(true);
        expect(audio.restarts).toEqual([4]); // beat 9
        expect(store().cursorBeat).toBe(9);
        expect(store().playheadBeat).toBe(13);
        expect(store().loop).toBe(loop);
        audio.seconds = 6;
        frame();
        expect(audio.restarts).toEqual([4, 4]);
        expect(store().playheadBeat).toBe(13);
        expect(store().playback).toEqual({ kind: "preview", from: 9, to: 13 });

        // A seek behind the start flag swaps them, and the loop follows the new window
        space(result);
        expect(store().playheadBeat).toBe(13);
        act(() => {
            store().seek(2);
        });
        expect(store().startBeat).toBe(2);
        expect(store().playheadBeat).toBe(9);
        expect(store().loop).toEqual({ start: 2, end: 9 });
        space(result);
        expect(store().playback).toEqual({ kind: "preview", from: 2, to: 9 });
        expect(store().cursorBeat).toBe(2);
        expect(store().playheadBeat).toBe(9);
    });

    it("stopping a loop clears the cursor and leaves P (UI-17)", async ({
        db,
        wrapper,
    }) => {
        const { result } = await setUp(db, wrapper);
        act(() => {
            store().selectRange(9, 13);
            store().setLoop({ start: 9, end: 13 });
        });
        const loop = store().loop;
        space(result);
        audio.seconds = 5.6; // beat 12.2
        frame();
        space(result);
        expect(result.current.playing.isPlaying).toBe(false);
        expect(store().cursorBeat).toBeNull();
        expect(store().playheadBeat).toBe(13);
        expect(store().startBeat).toBe(9);
        expect(store().playback).toBeNull();
        expect(store().loop).toBe(loop);
        expect(store().selection).toEqual({ kind: "range", start: 9, end: 13 });
    });

    it("Space in isolation loops the isolated range and never moves P (UI-17)", async ({
        db,
        wrapper,
    }) => {
        const { result } = await setUp(db, wrapper);
        act(() => {
            store().setStoredTimelines([
                {
                    id: 1,
                    start: 9,
                    end: 17,
                    marcherIds: new Set([1]),
                },
            ]);
            store().isolate(1);
        });
        expect(store().playheadBeat).toBe(17);
        space(result);
        expect(store().playback).toEqual({
            kind: "preview",
            from: 9,
            to: 17,
        });
        expect(store().cursorBeat).toBe(9);
        audio.seconds = 8; // beat 17, the end of the isolated range
        frame();
        expect(result.current.playing.isPlaying).toBe(true);
        expect(audio.restarts).toEqual([4]); // beat 9
        expect(store().cursorBeat).toBe(9);
        expect(store().playheadBeat).toBe(17);
        expect(store().playback).toEqual({
            kind: "preview",
            from: 9,
            to: 17,
        });
    });

    it("a pause before the audio starts clears the cursor and leaves P (UI-17)", async ({
        db,
        wrapper,
    }) => {
        const { result } = await setUp(db, wrapper);
        act(() => {
            store().setPageBoxes([
                { start: 1, end: 9 },
                { start: 9, end: 17 },
            ]);
            store().selectRange(9, 13);
        });
        space(result);
        expect(store().playback).toEqual({
            kind: "preview",
            from: 9,
            to: 13,
            once: true,
        });
        expect(store().cursorBeat).toBe(9);
        // No frame: the audio never started, so there is no beat to stop on
        space(result);
        expect(store().cursorBeat).toBeNull();
        expect(store().playheadBeat).toBe(13);
        expect(store().playback).toBeNull();
    });

    describe("scrubbing while playing (UI-12 review)", () => {
        /** Sends seeks as the timeline does, recording each play/pause they cause */
        const scrubber = (result: {
            current: {
                countGrid: CountGrid;
                playing: {
                    isPlaying: boolean;
                    setIsPlaying: (p: boolean) => void;
                };
            };
        }) => {
            const playChanges: boolean[] = [];
            const setIsPlaying = (playing: boolean) => {
                playChanges.push(playing);
                result.current.playing.setIsPlaying(playing);
            };
            // Returns where the seek says it landed (`seekTimeline`)
            const send = (
                beat: number,
                gesture?: TimelineSeekGesture,
                line?: "playhead",
            ) => {
                let landed: number | null = null;
                act(() => {
                    landed = seekTimeline(
                        result.current.countGrid,
                        beat,
                        gesture,
                        {
                            isPlaying: result.current.playing.isPlaying,
                            setIsPlaying,
                            line,
                        },
                    );
                });
                return landed;
            };
            return { playChanges, send };
        };

        it("suspends playback for a drag, follows it, and resumes once from the release", async ({
            db,
            wrapper,
        }) => {
            const { result } = await setUp(db, wrapper);
            act(() => {
                store().selectRange(9, 13);
                store().setLoop({ start: 9, end: 13 });
            });
            const loop = store().loop;
            space(result);
            audio.seconds = 4.6; // beat 10.2
            frame();
            const { playChanges, send } = scrubber(result);

            // Over playback a press only marks where a click would jump: nothing has landed
            expect(send(11, "press")).toBeNull();
            expect(send(11.3, "drag")).toBeNull();
            // Still on the pressed beat: nothing has moved yet
            expect(playChanges).toEqual([]);
            expect(result.current.playing.isPlaying).toBe(true);

            // Suspended, the frame the scrub shows is where it landed
            expect(store().playbackHeld).toBe(false);
            expect(send(12, "drag")).toBe(12);
            expect(playChanges).toEqual([false]);
            expect(store().playbackHeld).toBe(true);
            // The suspension writes neither the playhead nor the frame the scrub shows
            expect(store().playheadBeat).toBe(13);
            expect(store().cursorBeat).toBe(12);
            expect(store().playback).toBeNull();
            const revision = store().playheadRevision;
            expect(send(12.4, "drag")).toBe(12);
            expect(store().playheadRevision).toBe(revision);
            send(11, "drag");
            expect(store().cursorBeat).toBe(11);

            send(10, "end");
            expect(playChanges).toEqual([false, true]);
            expect(store().playbackHeld).toBe(false);
            expect(result.current.playing.isPlaying).toBe(true);
            // Released inside the loop: the same preview keeps looping, and the loop stays (UI-17)
            expect(store().playback).toEqual({
                kind: "preview",
                from: 9,
                to: 13,
            });
            expect(store().cursorBeat).toBe(10);
            expect(store().playheadBeat).toBe(13);
            expect(store().loop).toBe(loop);
            expect(audio.restarts).toEqual([]);

            // Stopping the preview clears the cursor and leaves P
            audio.seconds = 5.1; // beat 11.2
            frame();
            act(() => {
                result.current.playing.setIsPlaying(false);
            });
            expect(store().playheadBeat).toBe(13);
            expect(store().cursorBeat).toBeNull();
            expect(store().startBeat).toBe(9);
            expect(store().loop).toBe(loop);
        });

        it("holds playback until a drag of the playhead's own line ends", async ({
            db,
            wrapper,
        }) => {
            const { result } = await setUp(db, wrapper);
            space(result);
            audio.seconds = 4.6;
            frame();
            const { send } = scrubber(result);
            send(11, "press", "playhead");
            send(12, "drag", "playhead");
            send(13, "drag", "playhead");
            expect(store().playbackHeld).toBe(true);
            send(13, "end", "playhead");
            expect(store().playbackHeld).toBe(false);
            // Ends the transport's own scrub, which the line drag's end leaves open
            send(13, "end");
        });

        it("a click inside a loop keeps the preview, and outside plays on, without changing the loop (UI-17)", async ({
            db,
            wrapper,
        }) => {
            const { result } = await setUp(db, wrapper);
            act(() => {
                store().selectRange(9, 13);
                store().setLoop({ start: 9, end: 13 });
            });
            const loop = store().loop;
            space(result);
            audio.seconds = 4.6;
            frame();
            const { playChanges, send } = scrubber(result);

            send(11, "press");
            send(11, "end");
            expect(playChanges).toEqual([]);
            expect(result.current.playing.isPlaying).toBe(true);
            expect(audio.restarts).toEqual([5]); // beat 11
            expect(store().playback).toEqual({
                kind: "preview",
                from: 9,
                to: 13,
            });
            expect(store().playheadBeat).toBe(13);
            expect(store().cursorBeat).toBe(11);
            expect(store().loop).toBe(loop);

            send(14, "press");
            send(14, "end");
            expect(playChanges).toEqual([]);
            expect(result.current.playing.isPlaying).toBe(true);
            expect(audio.restarts).toEqual([5, 6.5]); // beat 14
            // Outside the preview the run plays on; the loop region is untouched
            expect(store().playback).toEqual({ kind: "on" });
            expect(store().playheadBeat).toBe(13);
            expect(store().cursorBeat).toBe(14);
            expect(store().loop).toBe(loop);
        });

        it("a click before the loop keeps looping: playback reaches the loop and wraps at its end (owner 2026-10-19)", async ({
            db,
            wrapper,
        }) => {
            const { result } = await setUp(db, wrapper);
            act(() => {
                store().selectRange(9, 13);
                store().setLoop({ start: 9, end: 13 });
            });
            space(result);
            audio.seconds = 4.6;
            frame();
            const { playChanges, send } = scrubber(result);

            send(5, "press");
            send(5, "end");
            expect(playChanges).toEqual([]);
            expect(store().playback).toEqual({
                kind: "preview",
                from: 9,
                to: 13,
            });
            expect(store().cursorBeat).toBe(5);
            // At the loop's end it goes back to the loop's start, not on past it
            audio.seconds = 6.1; // beat 13.2
            frame();
            expect(result.current.playing.isPlaying).toBe(true);
            expect(store().cursorBeat).toBe(9);
        });

        it("a jump during an isolated preview keeps the isolated run (UI-17)", async ({
            db,
            wrapper,
        }) => {
            const { result } = await setUp(db, wrapper);
            act(() => {
                store().setStoredTimelines([
                    {
                        id: 1,
                        start: 9,
                        end: 17,
                        marcherIds: new Set([1]),
                    },
                ]);
                store().isolate(1);
            });
            space(result);
            expect(store().playback).toEqual({
                kind: "preview",
                from: 9,
                to: 17,
            });
            const { playChanges, send } = scrubber(result);
            send(12, "press");
            send(12, "end");
            expect(playChanges).toEqual([]);
            expect(result.current.playing.isPlaying).toBe(true);
            expect(store().playback).toEqual({
                kind: "preview",
                from: 9,
                to: 17,
            });
            expect(store().playheadBeat).toBe(17);
            expect(audio.restarts).toEqual([5.5]); // beat 12
        });

        it("a drag released outside the preview's window plays on from there", async ({
            db,
            wrapper,
        }) => {
            const { result } = await setUp(db, wrapper);
            act(() => {
                store().selectRange(9, 13);
                store().setLoop({ start: 9, end: 13 });
            });
            const loop = store().loop;
            space(result);
            audio.seconds = 4.6;
            frame();
            const { playChanges, send } = scrubber(result);

            send(14, "drag");
            send(16, "end");
            expect(playChanges).toEqual([false, true]);
            expect(store().playback).toEqual({ kind: "on" });
            expect(store().cursorBeat).toBe(16);
            expect(store().loop).toBe(loop);
        });
    });
});
