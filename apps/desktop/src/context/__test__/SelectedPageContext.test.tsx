import { act, renderHook } from "@testing-library/react";
import {
    useSelectedPage,
    SelectedPageProvider,
} from "@/context/SelectedPageContext";
import type { ElectronApi } from "electron/preload";
import { mockPages } from "@/__mocks__/globalMocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useTimingObjects } from "@/hooks";
import { getSelectedPage, selectPage } from "@/stores/SelectedPageStore";

// Mock the electron api
window.electron = {
    sendSelectedPage: vi.fn(),
} as Partial<ElectronApi> as ElectronApi;

// Mock the useTimingObjects hook
vi.mock("@/hooks", () => ({
    useTimingObjects: vi.fn(() => ({
        pages: mockPages,
        measures: [],
        beats: [],
        fetchTimingObjects: vi.fn(),
        isLoading: false,
        hasError: false,
    })),
}));

/** The pages the mocked hook gives, as `vi.mock` set it up; the tests below put it back */
const timing = vi.mocked(useTimingObjects);
const base = timing.getMockImplementation()!;
const withPages = (pages: typeof mockPages) => () => ({
    ...(base as () => ReturnType<typeof useTimingObjects>)(),
    pages,
});

describe("SelectedPageContext", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    // A failing test must not leave its page list or clock to the next (pre-merge review C3)
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("set selected page", async () => {
        const { result } = renderHook(() => useSelectedPage(), {
            wrapper: SelectedPageProvider,
        });
        const pages = mockPages;

        // copy the first marcher to avoid reference equality issues
        const expectedPage = pages[0];
        void act(() => result.current?.setSelectedPage(expectedPage));
        expect(result.current?.selectedPage).toEqual({ ...expectedPage });
    });

    it("set selected page - multiple changes", async () => {
        const { result } = renderHook(() => useSelectedPage(), {
            wrapper: SelectedPageProvider,
        });
        const pages = mockPages;

        // copy the page to avoid reference equality issues
        let expectedPage = pages[0];
        void act(() => result.current?.setSelectedPage(expectedPage));
        expect(result.current?.selectedPage).toEqual({ ...expectedPage });

        // copy the page to avoid reference equality issues
        expectedPage = pages[2];
        void act(() => result.current?.setSelectedPage(expectedPage));
        expect(result.current?.selectedPage).toEqual({ ...expectedPage });

        // copy the page to avoid reference equality issues
        expectedPage = pages[1];
        void act(() => result.current?.setSelectedPage(expectedPage));
        expect(result.current?.selectedPage).toEqual({ ...expectedPage });
    });

    it("selects a page that isn't in the list yet once it is (an undo's restored page)", async () => {
        timing.mockImplementation(withPages(mockPages.slice(0, 2)) as never);
        const { result, rerender } = renderHook(() => useSelectedPage(), {
            wrapper: SelectedPageProvider,
        });
        void act(() => result.current?.setSelectedPage(mockPages[0]));
        // A caller that already sees the restored page asks for it first
        void act(() => result.current?.setSelectedPage(mockPages[2]));
        expect(result.current?.selectedPage?.id).toBe(mockPages[0].id);
        timing.mockImplementation(withPages(mockPages) as never);
        rerender();
        expect(result.current?.selectedPage?.id).toBe(mockPages[2].id);
    });

    it("a later choice wins over one still waiting for its page", async () => {
        timing.mockImplementation(withPages(mockPages.slice(0, 2)) as never);
        const { result, rerender } = renderHook(() => useSelectedPage(), {
            wrapper: SelectedPageProvider,
        });
        void act(() => result.current?.setSelectedPage(mockPages[2]));
        void act(() => result.current?.setSelectedPage(mockPages[1]));
        timing.mockImplementation(withPages(mockPages) as never);
        rerender();
        expect(result.current?.selectedPage?.id).toBe(mockPages[1].id);
    });

    it("a waiting choice lapses if its page doesn't appear soon", async () => {
        const now = vi.spyOn(Date, "now").mockReturnValue(1_000);
        timing.mockImplementation(withPages(mockPages.slice(0, 2)) as never);
        const { result, rerender } = renderHook(() => useSelectedPage(), {
            wrapper: SelectedPageProvider,
        });
        void act(() => result.current?.setSelectedPage(mockPages[0]));
        void act(() => result.current?.setSelectedPage(mockPages[2]));
        // Much later, an undo restores the page: it must not be selected then
        now.mockReturnValue(60_000);
        timing.mockImplementation(withPages(mockPages) as never);
        rerender();
        expect(result.current?.selectedPage?.id).toBe(mockPages[0].id);
    });

    // Refreshing the selection when the page list reloads (the provider's page list effect)
    it("refresh: pages reloaded as new objects give the fresh object by id", async () => {
        const { result, rerender } = renderHook(() => useSelectedPage(), {
            wrapper: SelectedPageProvider,
        });
        void act(() => result.current?.setSelectedPage(mockPages[1]));
        const reloaded = mockPages.map((p) => ({ ...p, notes: `${p.id}!` }));
        timing.mockImplementation(withPages(reloaded) as never);
        rerender();
        expect(result.current?.selectedPage).toBe(reloaded[1]);
    });

    it("refresh: a deleted selected page leaves nothing selected", async () => {
        const { result, rerender } = renderHook(() => useSelectedPage(), {
            wrapper: SelectedPageProvider,
        });
        void act(() => result.current?.setSelectedPage(mockPages[2]));
        timing.mockImplementation(
            withPages(
                mockPages.filter((p) => p.id !== mockPages[2].id),
            ) as never,
        );
        rerender();
        expect(result.current?.selectedPage).toBeNull();
    });

    it("refresh: an empty page list leaves nothing selected", async () => {
        const { result, rerender } = renderHook(() => useSelectedPage(), {
            wrapper: SelectedPageProvider,
        });
        void act(() => result.current?.setSelectedPage(mockPages[0]));
        timing.mockImplementation(withPages([]) as never);
        rerender();
        expect(result.current?.selectedPage).toBeNull();
    });

    // The selection is a store, so code outside React can read and select a page (fork #376)
    it("a page selected outside React shows in components, and closing the show clears it", async () => {
        timing.mockImplementation(withPages(mockPages) as never);
        const { result, unmount } = renderHook(() => useSelectedPage(), {
            wrapper: SelectedPageProvider,
        });
        void act(() => {
            expect(selectPage(mockPages[1])).toBe(true);
        });
        expect(result.current.selectedPage?.id).toBe(mockPages[1].id);
        void act(() => result.current.setSelectedPage(mockPages[2]));
        expect(getSelectedPage()?.id).toBe(mockPages[2].id);
        unmount();
        expect(getSelectedPage()).toBeNull();
    });

    it("a page asked for with no show open isn't selected when one opens", async () => {
        timing.mockImplementation(withPages(mockPages) as never);
        expect(selectPage(mockPages[2])).toBe(false);
        const { result } = renderHook(() => useSelectedPage(), {
            wrapper: SelectedPageProvider,
        });
        expect(result.current.selectedPage).toBeNull();
    });
});
