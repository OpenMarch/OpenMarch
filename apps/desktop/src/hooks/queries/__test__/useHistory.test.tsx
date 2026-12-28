import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

/**
 * After an undo or redo, `usePerformHistoryAction` goes to the page the action names and selects
 * its marchers (P7.13): page 0 included, a page the action restored once the page list has it, and
 * marchers the action restored.
 */

type TestPage = { id: number; name: string; beats: { index: number }[] };
type TestMarcher = { id: number };

const state = vi.hoisted(() => ({
    pages: [] as TestPage[],
    selectedPage: null as TestPage | null,
    setSelectedPage: vi.fn(),
    setSelectedMarchers: vi.fn(),
    performHistoryAction: vi.fn(),
}));

vi.mock("@/global/queryClient", () => ({ queryClient: undefined }));
vi.mock("@/global/database/db", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    db: {},
}));
vi.mock("@/db-functions", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    performHistoryAction: state.performHistoryAction,
}));
vi.mock("@/hooks/useTimingObjects", () => ({
    useTimingObjects: () => ({ pages: state.pages }),
}));
vi.mock("@/context/SelectedPageContext", () => ({
    useSelectedPage: () => ({
        selectedPage: state.selectedPage,
        setSelectedPage: state.setSelectedPage,
    }),
}));
vi.mock("@/context/SelectedMarchersContext", () => ({
    useSelectedMarchers: () => ({
        setSelectedMarchers: state.setSelectedMarchers,
    }),
}));

const { usePerformHistoryAction, runHistoryAction } =
    await import("../useHistory");
const { getSelectedMarchers, setSelectedMarchers } =
    await import("@/stores/SelectedMarchersStore");
const { useHistoryFocusStore, issueHistoryAction } =
    await import("@/stores/HistoryFocusStore");
const { putSelectedPage } = await import("@/stores/SelectedPageStore");
type Page = import("@/global/classes/Page").default;
type Marcher = import("@/global/classes/Marcher").default;
const { marcherKeys } = await import("../useMarchers");

const page = (id: number): TestPage => ({
    id,
    name: String(id),
    beats: [{ index: id * 8 }],
});

const setUp = (marchers: TestMarcher[]) => {
    const qc = new QueryClient({
        defaultOptions: { queries: { staleTime: Infinity, retry: false } },
    });
    qc.setQueryData(marcherKeys.rowsIncludingItems(), marchers);
    const wrapper = ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    const hook = renderHook(() => usePerformHistoryAction(), { wrapper });
    return { qc, hook };
};

const selectedMarcherIds = () =>
    (
        state.setSelectedMarchers.mock.calls.at(-1)?.[0] as
            | TestMarcher[]
            | undefined
    )?.map((m) => m.id);

describe("usePerformHistoryAction", () => {
    beforeEach(() => {
        state.pages = [page(0), page(1), page(2)];
        state.selectedPage = page(2);
        state.setSelectedPage.mockReset();
        state.setSelectedMarchers.mockReset();
        state.performHistoryAction.mockReset();
        // A failed case mustn't leave a page waiting for the next one
        setSelectedMarchers([]);
        useHistoryFocusStore.setState({ pendingFocus: null });
    });

    it("goes to page 0 and selects its marchers", async () => {
        state.performHistoryAction.mockResolvedValue({
            pageIdToGoTo: 0,
            marcherIdsToSelect: new Set([2]),
            queriesToInvalidate: [],
        });
        const { hook } = setUp([{ id: 1 }, { id: 2 }]);
        await act(() => hook.result.current.mutateAsync("undo"));
        await waitFor(() =>
            expect(state.setSelectedPage).toHaveBeenCalledWith(page(0)),
        );
        expect(selectedMarcherIds()).toEqual([2]);
        expect(state.performHistoryAction).toHaveBeenCalledWith(
            "undo",
            expect.anything(),
            { currentPageId: 2 },
        );
    });

    it("waits for a page the action restored, then goes there and selects its marchers", async () => {
        state.performHistoryAction.mockResolvedValue({
            pageIdToGoTo: 9,
            marcherIdsToSelect: new Set([1]),
            queriesToInvalidate: [],
        });
        const { hook } = setUp([{ id: 1 }, { id: 2 }]);
        await act(() => hook.result.current.mutateAsync("redo"));
        // Not in the page list yet: no navigation and no selection
        expect(state.setSelectedPage).not.toHaveBeenCalled();
        expect(state.setSelectedMarchers).not.toHaveBeenCalled();

        // The page list is fetched again and has it now
        state.pages = [...state.pages, page(9)];
        hook.rerender();
        await waitFor(() =>
            expect(state.setSelectedPage).toHaveBeenCalledWith(page(9)),
        );
        expect(selectedMarcherIds()).toEqual([1]);

        // Applied once
        hook.rerender();
        expect(state.setSelectedPage).toHaveBeenCalledTimes(1);
    });

    it("stays on the current page and selects marchers the action restored", async () => {
        const { qc, hook } = setUp([{ id: 1 }]);
        state.performHistoryAction.mockImplementation(async () => {
            // The undo restores marcher 5; its query has the new row before the hook selects
            qc.setQueryData(marcherKeys.rowsIncludingItems(), [
                { id: 1 },
                { id: 5 },
            ]);
            return {
                pageIdToGoTo: 2,
                marcherIdsToSelect: new Set([5]),
                queriesToInvalidate: [],
            };
        });
        await act(() => hook.result.current.mutateAsync("undo"));
        await waitFor(() => expect(selectedMarcherIds()).toEqual([5]));
        // Already on page 2: no page change
        expect(state.setSelectedPage).not.toHaveBeenCalled();
    });

    it("with no page, selects the marchers only", async () => {
        state.performHistoryAction.mockResolvedValue({
            pageIdToGoTo: undefined,
            marcherIdsToSelect: new Set([1]),
            queriesToInvalidate: [],
        });
        const { hook } = setUp([{ id: 1 }, { id: 2 }]);
        await act(() => hook.result.current.mutateAsync("undo"));
        expect(selectedMarcherIds()).toEqual([1]);
        expect(state.setSelectedPage).not.toHaveBeenCalled();
    });

    // Undo and redo outside React (fork #376): the selection stores and the focus store
    describe("runHistoryAction", () => {
        it("selects the marchers in the selection store", async () => {
            state.performHistoryAction.mockResolvedValue({
                pageIdToGoTo: undefined,
                marcherIdsToSelect: new Set([2]),
                queriesToInvalidate: [],
            });
            const { qc } = setUp([{ id: 1 }, { id: 2 }]);
            await runHistoryAction("undo", qc);
            expect(getSelectedMarchers().map((m) => m.id)).toEqual([2]);
            // No show selection in the store: the action keeps no page
            expect(state.performHistoryAction).toHaveBeenCalledWith(
                "undo",
                expect.anything(),
                { currentPageId: undefined },
            );
        });

        it("leaves the page to go to for a mounted editor, which goes there once", async () => {
            state.performHistoryAction.mockResolvedValue({
                pageIdToGoTo: 1,
                marcherIdsToSelect: new Set([1]),
                queriesToInvalidate: [],
            });
            const { qc, hook } = setUp([{ id: 1 }, { id: 2 }]);
            await act(() => runHistoryAction("redo", qc));
            await waitFor(() =>
                expect(state.setSelectedPage).toHaveBeenCalledWith(page(1)),
            );
            expect(selectedMarcherIds()).toEqual([1]);
            expect(useHistoryFocusStore.getState().pendingFocus).toBeNull();
            hook.rerender();
            expect(state.setSelectedPage).toHaveBeenCalledTimes(1);
        });
    });

    // Fork #1547: what the user does after pressing undo wins over where the undo goes
    describe("the user acts before the undo's page and marchers arrive", () => {
        const press = (key: string) =>
            window.dispatchEvent(new KeyboardEvent("keydown", { key }));
        const waitForPage9 = () =>
            state.performHistoryAction.mockResolvedValue({
                pageIdToGoTo: 9,
                marcherIdsToSelect: new Set([1]),
                queriesToInvalidate: [],
            });
        const listPage9 = (hook: { rerender: () => void }) => {
            state.pages = [...state.pages, page(9)];
            hook.rerender();
        };

        beforeEach(() => putSelectedPage(null));

        it("a page the user goes to wins", async () => {
            waitForPage9();
            const { hook } = setUp([{ id: 1 }, { id: 2 }]);
            await act(() => hook.result.current.mutateAsync("undo"));
            press("ArrowRight");
            putSelectedPage(page(1) as unknown as Page);
            listPage9(hook);
            expect(state.setSelectedPage).not.toHaveBeenCalled();
            expect(state.setSelectedMarchers).not.toHaveBeenCalled();
            expect(useHistoryFocusStore.getState().pendingFocus).toBeNull();
        });

        it("a selection the user makes or clears wins", async () => {
            setSelectedMarchers([{ id: 2 }] as Marcher[]);
            waitForPage9();
            const { hook } = setUp([{ id: 1 }, { id: 2 }]);
            await act(() => hook.result.current.mutateAsync("undo"));
            press("Escape");
            setSelectedMarchers([]);
            listPage9(hook);
            expect(state.setSelectedPage).not.toHaveBeenCalled();
            expect(state.setSelectedMarchers).not.toHaveBeenCalled();
        });

        it("marchers the user selects win over an undo's marchers on this page", async () => {
            const { hook } = setUp([{ id: 1 }, { id: 2 }]);
            state.performHistoryAction.mockImplementation(async () => {
                // The click lands while the undo is still running
                window.dispatchEvent(new Event("pointerdown"));
                setSelectedMarchers([{ id: 2 }] as Marcher[]);
                return {
                    pageIdToGoTo: undefined,
                    marcherIdsToSelect: new Set([1]),
                    queriesToInvalidate: [],
                };
            });
            await act(() => hook.result.current.mutateAsync("undo"));
            expect(state.setSelectedMarchers).not.toHaveBeenCalled();
            expect(getSelectedMarchers().map((m) => m.id)).toEqual([2]);
        });

        it("Escape wins even when nothing was selected", async () => {
            waitForPage9();
            const { hook } = setUp([{ id: 1 }, { id: 2 }]);
            await act(() => hook.result.current.mutateAsync("undo"));
            press("Escape");
            listPage9(hook);
            expect(state.setSelectedPage).not.toHaveBeenCalled();
            expect(state.setSelectedMarchers).not.toHaveBeenCalled();
        });

        it("a choice made while a queued press waited wins", async () => {
            waitForPage9();
            const { hook } = setUp([{ id: 1 }, { id: 2 }]);
            // Queued: what the user had then, before the click
            const issued = issueHistoryAction();
            window.dispatchEvent(new Event("pointerdown"));
            setSelectedMarchers([{ id: 2 }] as Marcher[]);
            await act(() =>
                hook.result.current.mutateAsync({ direction: "undo", issued }),
            );
            listPage9(hook);
            expect(state.setSelectedPage).not.toHaveBeenCalled();
            expect(state.setSelectedMarchers).not.toHaveBeenCalled();
        });

        it("quick presses in a row each still go to their page", async () => {
            const { hook } = setUp([{ id: 1 }, { id: 2 }]);
            // Three Ctrl+Z presses queued at once, each noting what the user had then
            const first = issueHistoryAction();
            press("z");
            const second = issueHistoryAction();
            press("z");
            issueHistoryAction();
            state.performHistoryAction.mockResolvedValueOnce({
                pageIdToGoTo: 1,
                marcherIdsToSelect: new Set([1]),
                queriesToInvalidate: [],
            });
            await act(() =>
                hook.result.current.mutateAsync({
                    direction: "undo",
                    issued: first,
                }),
            );
            await waitFor(() =>
                expect(state.setSelectedPage).toHaveBeenCalledWith(page(1)),
            );
            // The first undo's page, as the page store has it now
            putSelectedPage(page(1) as unknown as Page);
            state.performHistoryAction.mockResolvedValueOnce({
                pageIdToGoTo: 0,
                marcherIdsToSelect: new Set([2]),
                queriesToInvalidate: [],
            });
            await act(() =>
                hook.result.current.mutateAsync({
                    direction: "undo",
                    issued: second,
                }),
            );
            await waitFor(() =>
                expect(state.setSelectedPage).toHaveBeenLastCalledWith(page(0)),
            );
            expect(selectedMarcherIds()).toEqual([2]);
        });

        it("runHistoryAction: a page the user goes to wins", async () => {
            waitForPage9();
            const { qc, hook } = setUp([{ id: 1 }, { id: 2 }]);
            await act(() => runHistoryAction("redo", qc));
            press("ArrowLeft");
            putSelectedPage(page(0) as unknown as Page);
            listPage9(hook);
            expect(state.setSelectedPage).not.toHaveBeenCalled();
        });

        it("a key that changes neither page nor selection leaves the undo to go there", async () => {
            waitForPage9();
            const { hook } = setUp([{ id: 1 }, { id: 2 }]);
            await act(() => hook.result.current.mutateAsync("undo"));
            press("k");
            listPage9(hook);
            await waitFor(() =>
                expect(state.setSelectedPage).toHaveBeenCalledWith(page(9)),
            );
            expect(selectedMarcherIds()).toEqual([1]);
        });

        it("a page the app changes on its own (no key or press) leaves the undo to go there", async () => {
            waitForPage9();
            const { hook } = setUp([{ id: 1 }, { id: 2 }]);
            await act(() => hook.result.current.mutateAsync("undo"));
            // The undo's own refresh moving the page, as the playhead's page can
            putSelectedPage(page(1) as unknown as Page);
            press("Control");
            listPage9(hook);
            await waitFor(() =>
                expect(state.setSelectedPage).toHaveBeenCalledWith(page(9)),
            );
        });
    });

    it("with several copies mounted, a restored page is gone to once", async () => {
        state.performHistoryAction.mockResolvedValue({
            pageIdToGoTo: 9,
            marcherIdsToSelect: new Set([1]),
            queriesToInvalidate: [],
        });
        const { qc, hook } = setUp([{ id: 1 }, { id: 2 }]);
        const wrapper = ({ children }: { children: ReactNode }) => (
            <QueryClientProvider client={qc}>{children}</QueryClientProvider>
        );
        const others = [1, 2].map(() =>
            renderHook(() => usePerformHistoryAction(), { wrapper }),
        );
        await act(() => hook.result.current.mutateAsync("redo"));
        expect(state.setSelectedPage).not.toHaveBeenCalled();

        state.pages = [...state.pages, page(9)];
        hook.rerender();
        others.forEach((other) => other.rerender());
        await waitFor(() =>
            expect(state.setSelectedPage).toHaveBeenCalledWith(page(9)),
        );
        others.forEach((other) => other.rerender());
        expect(state.setSelectedPage).toHaveBeenCalledTimes(1);
        expect(state.setSelectedMarchers).toHaveBeenCalledTimes(1);
    });
});
