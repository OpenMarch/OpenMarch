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
const appearance = vi.hoisted(() => {
    const initial = new Map([
        [
            4,
            {
                beats: [0, 8],
                stacks: [[{ visible: true }], [{ visible: false }]],
            },
        ],
    ]);
    return { initial, steps: initial };
});
vi.mock("@/hooks/useMarcherAppearanceSteps", () => ({
    useMarcherAppearanceSteps: () => appearance.steps,
}));
vi.mock("@/global/database/db", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    db: {},
}));

const { SelectedMarchersProvider } = await import("../SelectedMarchersContext");
const { getSelectedMarchers, setSelectedMarchers, useSelectedMarchersStore } =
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
    return qc;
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

describe("SelectedMarchersProvider when the marcher list changes", () => {
    beforeEach(() => {
        putSelectedPage(page(1));
        playheadAt(0);
        setSelectedMarchers([]);
    });
    afterEach(() => {
        cleanup();
        putSelectedPage(null);
        appearance.steps = appearance.initial;
    });

    const renamed = (id: number) => ({ id, name: `New ${id}` }) as Marcher;

    /** The provider with marchers 3, 1 and 2 selected, in that order */
    const selectThree = () => {
        const qc = renderProvider();
        act(() => {
            setSelectedMarchers([marchers[2]!, marchers[0]!, marchers[1]!]);
        });
        // React Query tells its readers on a later tick
        const readAs = (rows: Marcher[]) =>
            act(async () => {
                qc.setQueryData(marcherKeys.rowsIncludingItems(), rows);
                await new Promise((resolve) => setTimeout(resolve, 0));
            });
        return { readAs };
    };

    it("takes the new rows in the selection's order, in one write", async () => {
        const { readAs } = selectThree();
        const writes = vi.fn();
        const unsubscribe = useSelectedMarchersStore.subscribe(writes);
        const rows = [1, 2, 3, 4].map(renamed);
        await readAs(rows);
        unsubscribe();

        expect(getSelectedMarchers()).toEqual([rows[2], rows[0], rows[1]]);
        expect(writes).toHaveBeenCalledTimes(1);
    });

    it("drops a deleted marcher", async () => {
        const { readAs } = selectThree();
        await readAs([renamed(2), renamed(3), renamed(4)]);
        expect(getSelectedMarchers()).toEqual([renamed(3), renamed(2)]);
    });

    it("keeps the new rows when the same change hides another selected marcher", async () => {
        const { readAs } = selectThree();
        act(() => {
            setSelectedMarchers([marchers[1]!, marchers[0]!]);
        });
        // As an edit that moves marcher 2 into a hidden section: rows and steps in one render
        appearance.steps = new Map([
            [2, { beats: [0], stacks: [[{ visible: false }]] }],
        ]);
        await readAs([1, 2, 3, 4].map(renamed));
        expect(getSelectedMarchers()).toEqual([renamed(1)]);
    });
});
