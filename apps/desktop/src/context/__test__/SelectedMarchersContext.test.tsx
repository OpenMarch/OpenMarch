import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect } from "react";
import type Marcher from "@/global/classes/Marcher";
import type Page from "@/global/classes/Page";

/**
 * `SelectedMarchersProvider` drops marchers hidden at the beat the field shows. An undo's page
 * jump selects the page and the marchers it touched in one update, and the timeline page bridge
 * moves the playhead there in that commit's effects: a marcher hidden only on the page left stays
 * selected (fork #1552).
 */

// Marcher 4 is hidden from beat 8 (page 2's flag) on
const steps = vi.hoisted(
    () =>
        new Map([
            [
                4,
                {
                    beats: [0, 8],
                    stacks: [[{ visible: true }], [{ visible: false }]],
                },
            ],
        ]),
);
vi.mock("@/hooks/useMarcherAppearanceSteps", () => ({
    useMarcherAppearanceSteps: () => steps,
}));
vi.mock("@/global/database/db", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    db: {},
}));

const { SelectedMarchersProvider } = await import("../SelectedMarchersContext");
const { getSelectedMarchers, setSelectedMarchers } =
    await import("@/stores/SelectedMarchersStore");
const { putSelectedPage, useSelectedPageStore } =
    await import("@/stores/SelectedPageStore");
const { useTimelineSelectionStore } =
    await import("@/stores/TimelineSelectionStore");
const { marcherKeys } = await import("@/hooks/queries/useMarchers");

const marchers = [1, 2, 3, 4].map((id) => ({ id }) as Marcher);
const page = (id: number) => ({ id }) as Page;
/** Each page's flag: where the bridge puts the playhead */
const pageBeat: Record<number, number> = { 1: 0, 2: 8 };

const playheadAt = (beat: number) =>
    useTimelineSelectionStore.setState({
        playheadBeat: beat,
        cursorBeat: null,
    });

/**
 * Stands in for the timeline page bridge (`useTimelinePageBridge`, mounted below the provider):
 * when the selected page changes, it moves the playhead to that page in the same commit's effects.
 */
function PageBridge() {
    const pageId = useSelectedPageStore((s) => s.selectedPage?.id);
    useEffect(() => {
        if (pageId !== undefined) playheadAt(pageBeat[pageId]!);
    }, [pageId]);
    return null;
}

const renderProvider = () => {
    const qc = new QueryClient({
        defaultOptions: { queries: { staleTime: Infinity, retry: false } },
    });
    qc.setQueryData(marcherKeys.rowsIncludingItems(), marchers);
    render(
        <QueryClientProvider client={qc}>
            <SelectedMarchersProvider>
                <PageBridge />
            </SelectedMarchersProvider>
        </QueryClientProvider>,
    );
};

const selectedIds = () => getSelectedMarchers().map((m) => m.id);

describe("SelectedMarchersProvider hidden marchers", () => {
    beforeEach(() => {
        putSelectedPage(page(2));
        playheadAt(8);
        setSelectedMarchers([]);
    });
    afterEach(() => {
        cleanup();
        putSelectedPage(null);
    });

    it("keeps a marcher an undo selects together with a page where it isn't hidden", () => {
        renderProvider();
        // As usePerformHistoryAction applies an undo's focus: the page and its marchers at once
        act(() => {
            putSelectedPage(page(1));
            setSelectedMarchers([marchers[3]!]);
        });
        expect(useTimelineSelectionStore.getState().playheadBeat).toBe(0);
        expect(selectedIds()).toEqual([4]);
    });

    it("drops a selected marcher when the field moves to a page that hides it", () => {
        putSelectedPage(page(1));
        playheadAt(0);
        renderProvider();
        act(() => {
            setSelectedMarchers([marchers[0]!, marchers[3]!]);
        });
        expect(selectedIds()).toEqual([1, 4]);
        act(() => {
            putSelectedPage(page(2));
        });
        expect(selectedIds()).toEqual([1]);
    });

    it("drops a marcher selected where the field hides it", () => {
        renderProvider();
        act(() => {
            setSelectedMarchers([marchers[0]!, marchers[3]!]);
        });
        expect(selectedIds()).toEqual([1]);
    });
});
