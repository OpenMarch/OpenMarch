import { create } from "zustand";
import type Page from "@/global/classes/Page";

/**
 * The page selected in the open show. A store rather than React state, so code outside React
 * (commands, agents) can read and select a page (fork #376).
 *
 * `SelectedPageProvider` keeps it in step with the show while a show is open: it hands the store
 * the latest page list, refreshes the selected page when the list changes, selects a page that
 * was asked for before it was listed, and clears the selection when the show closes.
 */
interface SelectedPageState {
    readonly selectedPage: Page | null;
    /** Selects the page, or waits for it if it isn't listed yet; true if it was selected now */
    readonly setSelectedPage: (page: { id: number }) => boolean;
    /**
     * A page to select once it exists. This is good for selecting a page right after it is
     * created, as it might not be immediately available in the pages list.
     */
    readonly setPageToSelect: (page: { id: number }) => void;
}

/** How long a selection waits for its page to appear in the page list */
const PENDING_SELECTION_MS = 2000;

/**
 * What the provider keeps between renders, outside the store's state so writing it never
 * re-renders anyone: the latest page list (for a setter called through an older render's
 * closure) and a page waiting to be listed. `expires` is set only for a selection waiting on a
 * page that isn't listed yet.
 */
export const selectedPageSync: {
    pages: Page[];
    pageToSelect: { id: number; expires?: number } | null;
} = { pages: [], pageToSelect: null };

/**
 * Sets the selected page; the same page again changes nothing and re-renders no one, as React
 * state did.
 */
export const putSelectedPage = (page: Page | null): void =>
    useSelectedPageStore.setState((state) =>
        state.selectedPage === page ? state : { selectedPage: page },
    );

export const useSelectedPageStore = create<SelectedPageState>(() => ({
    selectedPage: null,
    setSelectedPage: (newPage) => {
        const page = selectedPageSync.pages.find((p) => p.id === newPage.id);
        if (page) {
            putSelectedPage(page);
            // A later choice wins over one still waiting for its page
            selectedPageSync.pageToSelect = null;
            return true;
        }
        // Not in the page list yet (an undo that just restored it, seen first by the caller):
        // select it if it appears soon, so a page that never comes back can't be selected by a
        // much later undo
        console.debug(
            `Page with id ${newPage.id} not found yet. Selecting it once it is.`,
        );
        // While the provider's page list hasn't loaded yet (each `useTimingObjects` caller gets
        // the data in its own commit; StateInitializer selects the first page on load), wait for
        // it without a deadline
        selectedPageSync.pageToSelect = {
            id: newPage.id,
            expires:
                selectedPageSync.pages.length === 0
                    ? undefined
                    : Date.now() + PENDING_SELECTION_MS,
        };
        return false;
    },
    setPageToSelect: (page) => {
        selectedPageSync.pageToSelect = page;
    },
}));

/** The selected page, outside React. */
export const getSelectedPage = (): Page | null =>
    useSelectedPageStore.getState().selectedPage;

/** Selects a page by id, outside React; true if it was selected now (see `setSelectedPage`). */
export const selectPage = (page: { id: number }): boolean =>
    useSelectedPageStore.getState().setSelectedPage(page);
