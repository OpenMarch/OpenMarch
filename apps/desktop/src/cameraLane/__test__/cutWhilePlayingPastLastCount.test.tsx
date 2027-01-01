import { asc } from "drizzle-orm";
import { act, cleanup, waitFor } from "@testing-library/react";
import { afterEach, expect, vi } from "vitest";
import { describeDbTests, schema } from "@/test/base";
import { harnessQueryClient, setUpFeature } from "@/test/featureHarness";
import { getCameraCuts } from "@/db-functions/cameraCuts";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import { useIsPlayingStore } from "@/stores/IsPlayingStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import type { CountGrid } from "@/timeline/countGrid";
import { stopTimelineResolver } from "@/timeline/timelineStore";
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

// jsdom has no audio: where the show is playing
const audio = vi.hoisted(() => ({ seconds: 0 }));
vi.mock("@/components/timeline/audio/AudioPlayer", async (original) => ({
    ...(await original<object>()),
    getLivePlaybackPosition: () => audio.seconds,
}));

afterEach(() => {
    act(() => {
        useIsPlayingStore.getState().setIsPlaying(false);
        useTimelineSelectionStore.getState().setShowEndBeat(null);
    });
    cleanup();
    stopTimelineResolver();
});

let director: DirectorCameras;
let grid: CountGrid;
function Director() {
    director = useDirectorCameras();
    grid = useTimingObjects().countGrid;
    return null;
}

/** The show plays on past its stored counts while the music or a move lasts */
describeDbTests("a camera picked while playing past the last count", (it) => {
    it("cuts where the show is, not on the last stored count", async ({
        db,
        marchersAndPages: _,
    }) => {
        const beats = () =>
            db
                .select({ id: schema.beats.id })
                .from(schema.beats)
                .orderBy(asc(schema.beats.position))
                .all();
        await setUpFeature(<Director />, 1, []);
        const playing = (await beats()).length + 12;
        audio.seconds = grid.timeAtBeat(playing);
        act(() => {
            useIsPlayingStore.getState().setIsPlaying(true);
        });
        await waitFor(() => expect(director.isPlaying).toBe(true));

        act(() => {
            director.pick("pressBox");
        });

        await waitFor(async () =>
            expect(await getCameraCuts({ db })).toHaveLength(1),
        );
        const [cut] = await getCameraCuts({ db });
        const at = (await beats()).findIndex((b) => b.id === cut!.beatId);
        expect(at, "the count the cut is on").toBe(playing);
    });

    it("cuts on the count playing when the nearest is where playing stops", async ({
        db,
        marchersAndPages: _,
    }) => {
        const beats = () =>
            db
                .select({ id: schema.beats.id })
                .from(schema.beats)
                .orderBy(asc(schema.beats.position))
                .all();
        const before = await beats();
        await setUpFeature(<Director />, 1, []);
        const stop = before.length;
        audio.seconds = grid.timeAtBeat(stop - 0.3);
        act(() => {
            useTimelineSelectionStore.getState().setShowEndBeat(stop);
            useIsPlayingStore.getState().setIsPlaying(true);
        });
        await waitFor(() => expect(director.isPlaying).toBe(true));

        act(() => {
            director.pick("pressBox");
        });

        await waitFor(async () =>
            expect(await getCameraCuts({ db })).toHaveLength(1),
        );
        const [cut] = await getCameraCuts({ db });
        // A cut on the stop point would never play
        expect(cut!.beatId).toBe(before.at(-1)!.id);
        expect(await beats()).toEqual(before);
    });
});
