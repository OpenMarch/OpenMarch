import { create } from "zustand";

/** Whether the Import pages from CSV window is open (File menu, or the command palette) */
export const useImportPagesDialogStore = create<{
    readonly open: boolean;
    readonly setOpen: (open: boolean) => void;
}>((set) => ({
    open: false,
    setOpen: (open) => set({ open }),
}));
