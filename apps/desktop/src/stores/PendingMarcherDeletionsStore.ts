import { create } from "zustand";

/**
 * The marchers marked for deletion in the Marchers panel, waiting for Save or Discard. Kept
 * outside the list so they last while the panel shows another of its views, such as a marcher's
 * edit form. Closing the sidebar, leaving the panel, or opening or closing a show drops them.
 */
interface PendingMarcherDeletionsState {
    /** In the order they were marked */
    readonly ids: readonly number[];
    add: (id: number) => void;
    /** Forgets the marchers that are not in `existingIds` */
    keepOnly: (existingIds: ReadonlySet<number>) => void;
    reset: () => void;
}

export const usePendingMarcherDeletionsStore =
    create<PendingMarcherDeletionsState>((set) => ({
        ids: [],
        add: (id) => set((state) => ({ ids: [...state.ids, id] })),
        keepOnly: (existingIds) =>
            set((state) => {
                const ids = state.ids.filter((id) => existingIds.has(id));
                return ids.length === state.ids.length ? state : { ids };
            }),
        reset: () => set({ ids: [] }),
    }));
