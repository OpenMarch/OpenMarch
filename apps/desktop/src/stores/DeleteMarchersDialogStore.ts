import { create } from "zustand";

/**
 * Who the "Delete marchers" question asks about (`DeleteMarchersDialog`), or null while it's
 * closed. A store, so the `deleteSelectedMarchers` action can ask from a key, the field's menu or
 * the command palette.
 */
interface DeleteMarchersDialogState {
    readonly asked: DeleteMarchersQuestion | null;
    readonly ask: (question: DeleteMarchersQuestion) => void;
    readonly close: () => void;
}

export interface DeleteMarchersQuestion {
    readonly marcherIds: readonly number[];
    /** Props or equipment were selected too: they aren't deleted, and the question says so */
    readonly itemsStay: boolean;
}

export const useDeleteMarchersDialogStore = create<DeleteMarchersDialogState>(
    (set) => ({
        asked: null,
        ask: (asked) => set({ asked }),
        close: () => set({ asked: null }),
    }),
);
