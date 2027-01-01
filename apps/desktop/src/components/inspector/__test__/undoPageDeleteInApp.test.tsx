import { act, cleanup, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, vi } from "vitest";
import { describeDbTests } from "@/test/base";
import { keepFixturesInPageMode } from "@/test/timelineMode";
import {
    harnessQueryClient,
    mountFeature,
    probed,
    selectTimeline,
    timelineSelection,
} from "@/test/featureHarness";
import { convertPagesToTimeline } from "@/test/convertPages";
import tolgee from "@/global/singletons/Tolgee";
import { usePerformHistoryAction } from "@/hooks/queries/useHistory";
import { queueHistoryAction } from "@/shortcuts/handlers/historyQueue";
import { useHistoryActionHandlers } from "@/shortcuts/handlers/useHistoryActionHandlers";
import { setSelectedMarchers } from "@/stores/SelectedMarchersStore";
import { resetHistorySteps } from "@/db-functions/historySteps";
import { useEditorModeStore } from "@/stores/EditorModeStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { useTimelinePageBridge } from "@/timeline/useTimelinePageBridge";
import {
    stopTimelineResolver,
    useTimelineResolverStore,
} from "@/timeline/timelineStore";
import { deletePagesWithMoves } from "@/db-functions/pageDelete";
import type { DbConnection } from "@/db-functions/types";

/**
 * Undoing "Delete page and its moves" brings the page back with the playhead
 * already on its flag, so the page bridge doesn't move the window. The grown
 * neighbor's box must not stay as the window: an edit would write a move across
 * both pages.
 */

const app = vi.hoisted(() => ({ client: (): unknown => null }));
vi.mock("@/global/queryClient", () => ({
    get queryClient() {
        return app.client();
    },
}));
app.client = harnessQueryClient;

keepFixturesInPageMode("its test converts the show itself");

beforeAll(async () => {
    await tolgee.run();
});
afterEach(() => {
    cleanup();
    stopTimelineResolver();
    useEditorModeStore.setState({ mode: null, loaded: false });
    setSelectedMarchers([]);
    resetHistorySteps();
});

let undo = () => {};

function Commands() {
    useTimelinePageBridge(true);
    useHistoryActionHandlers();
    const history = usePerformHistoryAction();
    undo = () => history.mutate("undo");
    return null;
}

/** A converted show in Expert, with this file's commands mounted; its pages 2 and 3. */
async function openInExpert(db: DbConnection) {
    await convertPagesToTimeline(db);
    act(() => {
        useEditorModeStore.setState({ mode: "expert", loaded: true });
    });
    mountFeature(<Commands />);
    await waitFor(() => {
        expect(probed().pages.length).toBeGreaterThan(3);
        expect(useTimelineResolverStore.getState().status).toBe("ready");
    });
    const [, , page2, page3] = probed().pages;
    await selectTimeline(page3!);
    await selectTimeline(page2!);
    return { page2: page2!, page3: page3! };
}

/** Deletes `page` with its moves, then selects `[start, 25)`, as the timeline does. */
async function deletePage(
    db: DbConnection,
    page: { id: number },
    start: number,
) {
    const pageCount = probed().pages.length;
    await act(async () => {
        await deletePagesWithMoves({ db, pageIds: new Set([page.id]) });
        await harnessQueryClient().invalidateQueries();
    });
    await waitFor(() => expect(probed().pages.length).toBe(pageCount - 1));
    act(() => {
        useTimelineSelectionStore.getState().selectRange(start, 25);
    });
}

describeDbTests("undoing Delete page and its moves", (it) => {
    it("selects the restored page's box in Expert, from the grown page before it", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { page2, page3 } = await openInExpert(db);
        await deletePage(db, page3, 9);
        await waitFor(() => expect(probed().selectedPage?.id).toBe(page2.id));

        act(() => undo());
        await waitFor(() => {
            expect(probed().selectedPage?.id).toBe(page3.id);
            expect(timelineSelection().selection).toEqual({
                kind: "range",
                start: 17,
                end: 25,
            });
        });
    });

    /** Both deletes undone with the second press before the first undo's page is selected. */
    const pressTwice = () =>
        Promise.all([queueHistoryAction("undo"), queueHistoryAction("undo")]);
    const undoTwiceQuickly = {
        // Not in act(): it would hold back the first undo's effects until both are done
        "queued presses (Ctrl+Z twice)": pressTwice,
        "direct calls (the title bar's button twice)": async () => {
            undo();
            undo();
        },
    };
    for (const [how, undoTwice] of Object.entries(undoTwiceQuickly))
        it(`selects the last restored page's box in Expert when undo is pressed twice quickly: ${how}`, async ({
            db,
            marchersAndPages: _,
        }) => {
            const { page2, page3 } = await openInExpert(db);
            await deletePage(db, page3, 9);
            await deletePage(db, page2, 1);

            await undoTwice();
            await waitFor(() => {
                expect(probed().selectedPage?.id).toBe(page3.id);
                expect(timelineSelection().selection).toEqual({
                    kind: "range",
                    start: 17,
                    end: 25,
                });
            });
        });

    // [9, 25) is also the box of the page the first undo brings back: still the user's window
    for (const start of [5, 9])
        it(`keeps a window the user chose in Expert, [${start}, 25), when undo is pressed twice quickly`, async ({
            db,
            marchersAndPages: _,
        }) => {
            const { page2, page3 } = await openInExpert(db);
            await deletePage(db, page3, 9);
            await deletePage(db, page2, start);

            await pressTwice();
            await waitFor(() =>
                expect(probed().selectedPage?.id).toBe(page3.id),
            );
            expect(timelineSelection().selection).toEqual({
                kind: "range",
                start,
                end: 25,
            });
        });

    it("keeps a move's clip selected over the same counts as the page's box", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { page2, page3 } = await openInExpert(db);
        await deletePage(db, page3, 9);
        await waitFor(() => expect(probed().selectedPage?.id).toBe(page2.id));

        // Undo starts on the page's box; the clip is clicked before its page is selected
        act(() => undo());
        act(() => {
            useTimelineSelectionStore.setState({
                storedTimelines: null,
                windowTimelineId: 999,
            });
        });
        await waitFor(() => expect(probed().selectedPage?.id).toBe(page3.id));
        expect(timelineSelection().selection).toEqual({
            kind: "range",
            start: 9,
            end: 25,
        });
    });
});
