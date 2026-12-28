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
import { useEditorModeStore } from "@/stores/EditorModeStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { useTimelinePageBridge } from "@/timeline/useTimelinePageBridge";
import {
    stopTimelineResolver,
    useTimelineResolverStore,
} from "@/timeline/timelineStore";
import { deletePagesWithMoves } from "@/db-functions/pageDelete";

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
});

let undo = () => {};

function Commands() {
    useTimelinePageBridge(true);
    const history = usePerformHistoryAction();
    undo = () => history.mutate("undo");
    return null;
}

describeDbTests("undoing Delete page and its moves", (it) => {
    it("selects the restored page's box in Expert, from the grown page before it", async ({
        db,
        marchersAndPages: _,
    }) => {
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
        const pageCount = probed().pages.length;
        await selectTimeline(page3!);
        await selectTimeline(page2!);

        await act(async () => {
            await deletePagesWithMoves({ db, pageIds: new Set([page3!.id]) });
            await harnessQueryClient().invalidateQueries();
        });
        await waitFor(() => expect(probed().pages.length).toBe(pageCount - 1));
        act(() => {
            useTimelineSelectionStore.getState().selectRange(9, 25);
        });
        await waitFor(() => expect(probed().selectedPage?.id).toBe(page2!.id));

        act(() => undo());
        await waitFor(() => {
            expect(probed().selectedPage?.id).toBe(page3!.id);
            expect(timelineSelection().selection).toEqual({
                kind: "range",
                start: 17,
                end: 25,
            });
        });
    });
});
