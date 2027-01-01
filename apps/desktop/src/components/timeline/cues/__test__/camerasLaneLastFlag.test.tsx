import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { asc } from "drizzle-orm";
import { afterEach, beforeAll, expect, vi } from "vitest";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import {
    harnessQueryClient,
    probed,
    setUpFeature,
} from "@/test/featureHarness";
import { useDirectorModeStore } from "@/cameraLane/directorModeStore";
import { addCameraCut, getCameraCuts } from "@/db-functions/cameraCuts";
import { performRedo, performUndo } from "@/db-functions/history";
import { addPageFlag } from "@/db-functions/pageFlags";
import { refreshAfterStoredCounts } from "@/hooks/queries/useHistory";
import { useTimingObjects, type TimingObjects } from "@/hooks/useTimingObjects";
import { usePreviewModeStore } from "@/stores/PreviewModeStore";
import { pageEndBeat } from "@/timeline/timelineCanvas";
import { stopTimelineResolver } from "@/timeline/timelineStore";
import { useCamerasLaneBand } from "../CamerasLane";

const app = vi.hoisted(() => ({ client: (): unknown => null }));
vi.mock("@/global/queryClient", () => ({
    get queryClient() {
        return app.client();
    },
}));
app.client = harnessQueryClient;

const PPB = 16;

let timing: TimingObjects;
let stopRefresh: (() => void) | undefined;

/** The lane as Preview's timeline draws it, with the page flags as its snap points */
function Lane({ past }: { past: number }) {
    const band = useCamerasLaneBand();
    timing = useTimingObjects();
    // The timeline draws from the first count, so spec beat b is at view beat b - 1
    const flags = timing.pages.map((page) => pageEndBeat(page) - 1);
    return (
        <>
            {band?.render({
                top: 0,
                width: 4000,
                pixelsPerBeat: PPB,
                beatCount: (flags.at(-1) ?? 0) + past,
                snapBeats: flags,
                pageBeats: flags,
                downbeats: [],
                leadingInset: 0,
            })}
        </>
    );
}

beforeAll(() => {
    HTMLElement.prototype.setPointerCapture ??= () => {};
    // jsdom has no PointerEvent: without it a pointer event carries no button or clientX
    if (!("PointerEvent" in window)) {
        class PointerEventShim extends MouseEvent {
            readonly pointerId: number;
            readonly pointerType: string;
            constructor(type: string, init: PointerEventInit = {}) {
                super(type, init);
                this.pointerId = init.pointerId ?? 0;
                this.pointerType = init.pointerType ?? "mouse";
            }
        }
        Object.assign(window, { PointerEvent: PointerEventShim });
    }
});

afterEach(() => {
    stopRefresh?.();
    cleanup();
    stopTimelineResolver();
    useDirectorModeStore.getState().setOn(false);
    usePreviewModeStore.setState({ isPreview: false });
});

const beatsOf = (db: DbConnection) =>
    db
        .select({ id: schema.beats.id })
        .from(schema.beats)
        .orderBy(asc(schema.beats.position))
        .all();

/** The counts the cuts are on, with their cameras */
const lane = async (db: DbConnection) => {
    const beats = await beatsOf(db);
    return (await getCameraCuts({ db })).map((cut) => [
        beats.findIndex((beat) => beat.id === cut.beatId),
        cut.cameraId,
    ]);
};

/**
 * A page added at the end of the show, whose flag is after the last stored count (#1389), and a cut
 * `at` each of these counts before it. The lane draws `past` counts after the flag.
 */
const showWithCuts = async (db: DbConnection, at: number[], past = 0) => {
    await addPageFlag({ db, beat: (await beatsOf(db)).length + 8 });
    const stored = await beatsOf(db);
    const cameras = ["pressBox", "frontRow"];
    for (const [i, before] of at.entries())
        await addCameraCut({
            db,
            beatId: stored[stored.length - before]!.id,
            cameraId: cameras[i]!,
        });
    usePreviewModeStore.setState({ isPreview: true });
    useDirectorModeStore.getState().setOn(true);
    const { qc, result } = await setUpFeature(<Lane past={past} />, 1, []);
    // As the app does while a show is open
    stopRefresh = refreshAfterStoredCounts(qc);
    const flag = pageEndBeat(probed().pages.at(-1)!);
    expect(stored).toHaveLength(flag);
    await result.findAllByTestId("cameras-lane-cut-bar");
    const bars = () =>
        result
            .queryAllByTestId("cameras-lane-cut-bar")
            .map((bar) => [
                Number.parseFloat(bar.style.left) / PPB + 1,
                bar.dataset.cameraId,
            ]);
    return { flag, result, bars };
};

const pointer = { pointerId: 1, pointerType: "mouse", button: 0 };
/** Presses `bar` and moves it to each of these offsets in counts, then lets go unless `hold` */
const drag = async (bar: Element, offsets: number[], hold = false) => {
    await act(async () => {
        fireEvent.pointerDown(bar, { ...pointer, clientX: 500 });
    });
    for (const counts of offsets)
        await act(async () => {
            const clientX = 500 + counts * PPB;
            fireEvent.pointerMove(window, { ...pointer, clientX });
        });
    if (!hold) await drop(offsets.at(-1)!);
};
const drop = async (counts: number) =>
    await act(async () => {
        const clientX = 500 + counts * PPB;
        fireEvent.pointerUp(window, { ...pointer, clientX });
    });

describeDbTests("dragging a camera cut to the last page's flag", (it) => {
    it("puts the cut on the flag, not on the count before it", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { flag, result } = await showWithCuts(db, [8]);
        await drag(result.getByTestId("cameras-lane-cut-bar"), [8]);
        await waitFor(async () =>
            expect(await lane(db)).toEqual([[flag, "pressBox"]]),
        );
    });

    it("keeps the cut drawn where it is dragged and dropped, and undo and redo take one step", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { flag, result, bars } = await showWithCuts(db, [8]);
        const measures = () => timing.measures.length;
        const measuresBefore = measures();
        await drag(result.getByTestId("cameras-lane-cut-bar"), [8], true);
        expect(bars()).toEqual([[flag, "pressBox"]]);
        // A count long, as it is once dropped
        expect(result.getByTestId("cameras-lane-cut-bar").style.width).toBe(
            `${PPB - 1}px`,
        );
        // Every change to the lane from the drop until the counts are read
        const seen: unknown[] = [];
        const watch = new MutationObserver(() => seen.push(bars()));
        watch.observe(result.container, {
            attributes: true,
            childList: true,
            subtree: true,
        });
        await drop(8);
        await waitFor(() => expect(timing.beats).toHaveLength(flag + 1));
        await waitFor(() => expect(measures()).toBeGreaterThan(measuresBefore));
        watch.disconnect();
        for (const drawn of seen) expect(drawn).toEqual([[flag, "pressBox"]]);
        expect(bars()).toEqual([[flag, "pressBox"]]);

        await act(async () => void (await performUndo(db)));
        expect(await lane(db)).toEqual([[flag - 8, "pressBox"]]);
        expect(await beatsOf(db)).toHaveLength(flag);
        await act(async () => void (await performRedo(db)));
        expect(await lane(db)).toEqual([[flag, "pressBox"]]);
        expect(await beatsOf(db)).toHaveLength(flag + 1);
    });

    it("stores nothing for a drag over the flag and back", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { flag, result, bars } = await showWithCuts(db, [8], 16);
        const bar = result.getByTestId("cameras-lane-cut-bar");
        await drag(bar, [8, 12, 5, 8, 0]);
        expect(bars()).toEqual([[flag - 8, "pressBox"]]);
        await drag(bar, [8, 12, 3]);
        await waitFor(async () =>
            expect(await lane(db)).toEqual([[flag - 5, "pressBox"]]),
        );
        expect(await beatsOf(db)).toHaveLength(flag);
    });

    it("goes past the flag as far as the timeline draws, as a cue does", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { flag, result } = await showWithCuts(db, [8], 16);
        await drag(result.getByTestId("cameras-lane-cut-bar"), [13]);
        await waitFor(async () =>
            expect(await lane(db)).toEqual([[flag + 5, "pressBox"]]),
        );
        await waitFor(() => expect(timing.beats).toHaveLength(flag + 6));
        // The page stays as long as it was
        expect(pageEndBeat(probed().pages.at(-1)!)).toBe(flag);
        await drag(result.getByTestId("cameras-lane-cut-bar"), [500]);
        await waitFor(async () =>
            expect(await lane(db)).toEqual([[flag + 16, "pressBox"]]),
        );
    });

    it("replaces a cut on the flag, dropped there before the app reads the counts", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { flag, result, bars } = await showWithCuts(db, [8, 4]);
        // Nothing is read again: both drops name the flag's count as it was
        stopRefresh?.();
        const bar = (camera: string) =>
            result
                .getAllByTestId("cameras-lane-cut-bar")
                .find((b) => b.dataset.cameraId === camera)!;
        await drag(bar("pressBox"), [8]);
        expect(bars()).toContainEqual([flag, "pressBox"]);
        await drag(bar("frontRow"), [4], true);
        await drop(4);
        await waitFor(async () =>
            expect(await lane(db)).toEqual([[flag, "frontRow"]]),
        );
        expect(await beatsOf(db)).toHaveLength(flag + 1);
    });

    it("moves on with a second drag begun before the first is saved", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { flag, result, bars } = await showWithCuts(db, [8]);
        const bar = () => result.getByTestId("cameras-lane-cut-bar");
        // In one turn, so the first drop is still being written
        act(() => {
            fireEvent.pointerDown(bar(), { ...pointer, clientX: 500 });
        });
        act(() => {
            fireEvent.pointerMove(window, { ...pointer, clientX: 500 + 128 });
            fireEvent.pointerUp(window, { ...pointer, clientX: 500 + 128 });
        });
        act(() => {
            fireEvent.pointerDown(bar(), { ...pointer, clientX: 500 });
        });
        act(() => {
            fireEvent.pointerMove(window, { ...pointer, clientX: 500 - 48 });
        });
        await waitFor(async () =>
            expect(await lane(db)).toEqual([[flag, "pressBox"]]),
        );
        await waitFor(() => expect(timing.beats).toHaveLength(flag + 1));
        expect(bars()).toEqual([[flag - 3, "pressBox"]]);
        await drop(-3);
        await waitFor(async () =>
            expect(await lane(db)).toEqual([[flag - 3, "pressBox"]]),
        );
    });
});
