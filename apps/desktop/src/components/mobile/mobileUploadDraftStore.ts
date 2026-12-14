import { create } from "zustand";

/**
 * Holds a pending revision title prepared for OpenMarch Mobile (e.g. after the person approves an
 * agent's `upload_to_mobile` request card). `SubmitRevisionForm` reads and consumes it so the
 * person sees the title pre-filled and presses Push/Publish themselves; nothing uploads on its own.
 */

interface MobileUploadDraftState {
    /** Prepared revision title waiting to populate `SubmitRevisionForm`, or null. */
    readonly pendingTitle: string | null;
    /** Monotonic counter so a repeated draft with the same title still triggers an update. */
    readonly nonce: number;
    setPendingTitle: (title: string | null) => void;
    consumePendingTitle: () => string | null;
    reset: () => void;
}

export const useMobileUploadDraftStore = create<MobileUploadDraftState>(
    (set, get) => ({
        pendingTitle: null,
        nonce: 0,
        setPendingTitle: (title) =>
            set((state) => ({
                pendingTitle: title,
                nonce: state.nonce + 1,
            })),
        consumePendingTitle: () => {
            const title = get().pendingTitle;
            if (title !== null) set({ pendingTitle: null });
            return title;
        },
        reset: () => set({ pendingTitle: null, nonce: 0 }),
    }),
);
