import { asc, gt } from "drizzle-orm";
import { act, cleanup, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, expect, vi } from "vitest";
import { describeDbTests, schema } from "@/test/base";
import { harnessQueryClient, setUpFeature } from "@/test/featureHarness";
import AudioPlayer, {
    LIVE_LEAD,
} from "@/components/timeline/audio/AudioPlayer";
import { useSelectedAudioFile } from "@/context/SelectedAudioFileContext";
import { getCameraCuts } from "@/db-functions/cameraCuts";
import { performUndo } from "@/db-functions/history";
import AudioFile from "@/global/classes/AudioFile";
import { refreshAfterStoredCounts } from "@/hooks/queries/useHistory";
import { useTimingObjects, type TimingObjects } from "@/hooks/useTimingObjects";
import { useIsPlayingStore } from "@/stores/IsPlayingStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { stopTimelineResolver } from "@/timeline/timelineStore";
import type { StretchMessage } from "@/timeline/timeStretchMessages";
import {
    useDirectorCameras,
    type DirectorCameras,
} from "../useDirectorCameras";

const app = vi.hoisted(() => ({ client: (): unknown => null }));
vi.mock("@/global/queryClient", () => ({
    get queryClient() {
        return app.client();
    },
}));
app.client = harnessQueryClient;

// jsdom has no audio: what the player tells the engine that plays it, and the clock it reads
const sent: StretchMessage[] = [];
const clock = { currentTime: 0 };
const node = () => ({
    gain: {
        value: 0,
        setValueAtTime: () => {},
        cancelScheduledValues: () => {},
        linearRampToValueAtTime: () => {},
    },
    port: { postMessage: (message: StretchMessage) => sent.push(message) },
    connect: (to: unknown) => to,
    disconnect: () => {},
});
beforeEach(() => {
    sent.length = 0;
    clock.currentTime = 0;
    vi.stubGlobal(
        "AudioContext",
        class {
            state = "running";
            destination = {};
            audioWorklet = { addModule: async () => {} };
            get currentTime() {
                return clock.currentTime;
            }
            createGain = node;
            // Music that can't be read plays as silence
            decodeAudioData = async () => {
                throw new Error("no music here");
            };
        },
    );
    vi.stubGlobal(
        "AudioWorkletNode",
        class {
            constructor() {
                Object.assign(this, node());
            }
        },
    );
    vi.spyOn(AudioFile, "getSelectedAudioFile").mockResolvedValue(
        new AudioFile({ id: 1, path: "", nickname: "", selected: true }),
    );
});

let stopRefresh: (() => void) | undefined;
afterEach(() => {
    act(() => {
        useIsPlayingStore.getState().setIsPlaying(false);
    });
    stopRefresh?.();
    cleanup();
    stopTimelineResolver();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

let director: DirectorCameras;
let timing: TimingObjects;
function Show() {
    director = useDirectorCameras();
    timing = useTimingObjects();
    const audio = useSelectedAudioFile()!;
    const { setSelectedAudioFile } = audio;
    useEffect(() => {
        void AudioFile.getSelectedAudioFile().then(setSelectedAudioFile);
    }, [setSelectedAudioFile]);
    return <AudioPlayer />;
}

/** Play started after the last stored count: each cut stores the counts up to it */
describeDbTests("cutting while the show plays past its last count", (it) => {
    it("plays on, cuts on each count picked, and undo takes back one cut", async ({
        db,
        marchersAndPages: _,
    }) => {
        // 140 BPM: a count's length isn't a round number, so its sums differ by a hair
        await db
            .update(schema.beats)
            .set({ duration: 60 / 140 })
            .where(gt(schema.beats.position, 0));
        const beats = () =>
            db
                .select({ id: schema.beats.id })
                .from(schema.beats)
                .orderBy(asc(schema.beats.position))
                .all();
        const lane = async () => {
            const order = await beats();
            return (await getCameraCuts({ db })).map((cut) => [
                order.findIndex((beat) => beat.id === cut.beatId),
                cut.cameraId,
            ]);
        };
        const { qc } = await setUpFeature(<Show />, 1, []);
        stopRefresh = refreshAfterStoredCounts(qc);
        const stored = (await beats()).length;
        const start = stored + 7;
        act(() => {
            useTimelineSelectionStore.getState().seek(start);
        });
        const plays = () => sent.filter((message) => message.type === "play");
        await waitFor(() =>
            expect(sent.some((message) => message.type === "metronome")).toBe(
                true,
            ),
        );
        act(() => {
            useIsPlayingStore.getState().setIsPlaying(true);
        });
        await waitFor(() => expect(plays()).toHaveLength(1));

        const from = timing.countGrid.timeAtBeat(start);
        const { at } = plays()[0] as { at: number };
        const playTo = (beat: number) => {
            clock.currentTime =
                at - LIVE_LEAD + timing.countGrid.timeAtBeat(beat) - from;
        };
        playTo(start + 5);
        act(() => {
            director.pick("pressBox");
        });
        await waitFor(() => expect(timing.beats).toHaveLength(start + 6));
        await waitFor(() => expect(director.timed).toHaveLength(1));
        // Nearer the next count than the one playing
        playTo(start + 8.6);
        act(() => {
            director.pick("frontRow");
        });
        await waitFor(() => expect(timing.beats).toHaveLength(start + 10));
        await waitFor(() => expect(director.timed).toHaveLength(2));
        expect(await lane()).toEqual([
            [start + 5, "pressBox"],
            [start + 9, "frontRow"],
        ]);
        expect(plays(), "playback started").toHaveLength(1);

        await act(async () => void (await performUndo(db)));
        expect(await lane()).toEqual([[start + 5, "pressBox"]]);
        expect(await beats()).toHaveLength(start + 6);
    });
});
