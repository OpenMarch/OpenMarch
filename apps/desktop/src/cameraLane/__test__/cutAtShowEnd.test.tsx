import { asc } from "drizzle-orm";
import { act, cleanup, waitFor } from "@testing-library/react";
import { afterEach, expect, vi } from "vitest";
import { describeDbTests, schema } from "@/test/base";
import {
    harnessQueryClient,
    probed,
    setUpFeature,
} from "@/test/featureHarness";
import { addCameraCut, getCameraCuts } from "@/db-functions/cameraCuts";
import { performUndo } from "@/db-functions/history";
import { addPageFlag } from "@/db-functions/pageFlags";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { endlessIdOf } from "@/timeline/endlessTimeline";
import { pageEndBeat } from "@/timeline/timelineCanvas";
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

afterEach(() => {
    cleanup();
    stopTimelineResolver();
});

let director: DirectorCameras;
function Director() {
    director = useDirectorCameras();
    return null;
}

/** A page added at the end of the show has its flag after the last stored count (#1389) */
describeDbTests("a cut at the last page's flag", (it) => {
    it("changes camera when another is chosen before the app has read the new count", async ({
        db,
        marchersAndPages: _,
    }) => {
        const beatId = endlessIdOf(
            (await db.select().from(schema.beats).all()).length,
        );
        await addCameraCut({ db, beatId, cameraId: "pressBox" });
        await addCameraCut({ db, beatId, cameraId: "frontRow" });
        expect(await getCameraCuts({ db })).toMatchObject([
            { cameraId: "frontRow" },
        ]);
    });

    it("is saved on that count, and one undo takes both back", async ({
        db,
        marchersAndPages: _,
    }) => {
        const beats = () =>
            db
                .select({ id: schema.beats.id })
                .from(schema.beats)
                .orderBy(asc(schema.beats.position))
                .all();
        await addPageFlag({ db, beat: (await beats()).length + 8 });
        await setUpFeature(<Director />, 1, []);
        const flag = pageEndBeat(probed().pages.at(-1)!);
        expect(await beats()).toHaveLength(flag);
        act(() => {
            useTimelineSelectionStore.getState().selectRange(flag - 8, flag);
        });
        await waitFor(() => expect(director.cutReason("pressBox")).toBeNull());
        act(() => {
            director.cutTo("pressBox");
        });
        await waitFor(async () =>
            expect(await getCameraCuts({ db })).toMatchObject([
                { cameraId: "pressBox", beatId: (await beats())[flag]?.id },
            ]),
        );
        await performUndo(db);
        expect(await getCameraCuts({ db })).toEqual([]);
        expect(await beats()).toHaveLength(flag);
    });
});
