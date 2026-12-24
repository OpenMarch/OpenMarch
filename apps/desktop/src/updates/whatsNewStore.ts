import { create } from "zustand";
import { markNotesSeen, type VersionNotes } from "./whatsNew";

/** The What's new panel under the title bar's version (#782) */
export const useWhatsNewStore = create<{
    /** The running version's notes, once this launch is recorded */
    notes: VersionNotes | null;
    open: boolean;
    /**
     * It opened by itself after an update, so it leaves the focus and the keys with the editor.
     * Kept while it closes: that's when the focus would move.
     */
    byItself: boolean;
    show: (how: { byItself: boolean }) => void;
    /** Closing it, however it opened, is having seen it */
    close: () => void;
}>((set) => ({
    notes: null,
    open: false,
    byItself: false,
    show: ({ byItself }) => set({ open: true, byItself }),
    close: () => {
        markNotesSeen();
        set({ open: false });
    },
}));
