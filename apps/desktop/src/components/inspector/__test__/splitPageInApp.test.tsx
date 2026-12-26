import {
    act,
    cleanup,
    fireEvent,
    screen,
    waitFor,
} from "@testing-library/react";
import { eq } from "drizzle-orm";
import { afterEach, beforeAll, expect, vi } from "vitest";
import { DbConnection, describeDbTests, schema } from "@/test/base";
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
import { useTimelinePageBridge } from "@/timeline/useTimelinePageBridge";
import {
    stopTimelineResolver,
    useTimelineResolverStore,
} from "@/timeline/timelineStore";
import { withTimelineWriteLock } from "@/db-functions/history";
import { conToastError } from "@/utilities/utils";
import PageEditor from "../PageEditor";
import { useSplitPage } from "../PageEditorUtils";

/**
 * Split page leaves the selection where it was: the count the playhead is on is still the flag of
 * the set being looked at, now the second half. So undo brings back the page's box as selected.
 */

const app = vi.hoisted(() => ({ client: (): unknown => null }));
vi.mock("@/global/queryClient", () => ({
    get queryClient() {
        return app.client();
    },
}));
app.client = harnessQueryClient;

vi.mock("@/utilities/utils", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/utilities/utils")>()),
    conToastError: vi.fn(),
}));

// The switch and collapsible measure themselves; jsdom has no ResizeObserver
globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
} as unknown as typeof ResizeObserver;

keepFixturesInPageMode("its tests convert the show themselves");

beforeAll(async () => {
    await tolgee.run();
});
afterEach(() => {
    cleanup();
    stopTimelineResolver();
    useEditorModeStore.setState({ mode: null, loaded: false });
});

const commands: { split: () => void; undo: () => void } = {
    split: () => {},
    undo: () => {},
};

function Commands() {
    useTimelinePageBridge(true);
    const split = useSplitPage();
    const history = usePerformHistoryAction();
    commands.split = () => split.mutate({ page: probed().selectedPage! });
    commands.undo = () => history.mutate("undo");
    return null;
}

/** What a person sees selected: the window, the playhead and the inspector's page */
const seen = () => ({
    selection: timelineSelection().selection,
    playheadBeat: timelineSelection().playheadBeat,
    page: probed().selectedPage?.name,
    counts: probed().selectedPage?.counts,
});

const splitThenUndo = async (db: DbConnection, mode: "basic" | "expert") => {
    await convertPagesToTimeline(db);
    act(() => {
        useEditorModeStore.setState({ mode, loaded: true });
    });
    mountFeature(<Commands />);
    await waitFor(() => {
        expect(probed().pages.length).toBeGreaterThan(2);
        expect(useTimelineResolverStore.getState().status).toBe("ready");
    });
    await selectTimeline(probed().pages[2]!);
    const before = seen();
    expect(before).toEqual({
        selection: { kind: "range", start: 9, end: 17 },
        playheadBeat: 17,
        page: "2",
        counts: 8,
    });
    const pageCount = probed().pages.length;

    act(() => commands.split());
    // The playhead stays on the set's flag, now the second half's. Basic's window is always the
    // page's box; Expert's start flag stays where it was
    await waitFor(() =>
        expect(seen()).toEqual({
            ...before,
            selection: {
                kind: "range",
                start: mode === "basic" ? 13 : 9,
                end: 17,
            },
            page: "2A",
            counts: 4,
        }),
    );

    act(() => commands.undo());
    await waitFor(() => {
        expect(probed().pages.length).toBe(pageCount);
        expect(seen()).toEqual(before);
    });
};

describeDbTests("undoing Split page", (it) => {
    it("leaves the page's box selected in Expert", async ({
        db,
        marchersAndPages: _,
    }) => {
        await splitThenUndo(db, "expert");
    });

    it("leaves the page's box selected in Basic", async ({
        db,
        marchersAndPages: _,
    }) => {
        await splitThenUndo(db, "basic");
    });
});

const splitButton = () =>
    screen.getByRole<HTMLButtonElement>("button", { name: "Split page" });

describeDbTests("Split page from a page list behind the show", (it) => {
    it("refuses, reads the pages again, and splits on the next press", async ({
        db,
        marchersAndPages: _,
    }) => {
        await convertPagesToTimeline(db);
        mountFeature(<PageEditor />);
        await waitFor(() => expect(probed().pages.length).toBeGreaterThan(2));
        await selectTimeline(probed().pages[2]!);
        const pageId = probed().selectedPage!.id;
        const pageCount = probed().pages.length;
        // Page 2's flag moves to count 11 without the app hearing of it
        await db
            .update(schema.pages)
            .set({ start_beat: 11 })
            .where(eq(schema.pages.start_beat, 17));

        fireEvent.click(splitButton());
        await waitFor(() => expect(conToastError).toHaveBeenCalledOnce());
        await waitFor(() => expect(probed().pages[2]!.counts).toBe(2));
        // The playhead, still on count 17, is now on the next page: back to Page 2
        await selectTimeline(probed().pages[2]!);
        expect(probed().pages.length).toBe(pageCount);
        await waitFor(() => expect(splitButton().disabled).toBe(false));

        // Held behind another write: a second press has nothing to press
        let release = () => {};
        const held = withTimelineWriteLock(
            () => new Promise<void>((resolve) => (release = resolve)),
        );
        fireEvent.click(splitButton());
        await waitFor(() => expect(splitButton().disabled).toBe(true));
        release();
        await held;
        await waitFor(() => expect(probed().pages.length).toBe(pageCount + 1));
        expect(probed().selectedPage?.id).toBe(pageId);
        expect(conToastError).toHaveBeenCalledOnce();
    });
});
