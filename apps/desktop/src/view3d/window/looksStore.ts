/**
 * Whose looks the 3D View's looks panel is on (`overlay/LooksPanel.tsx`).
 * While it is open, a click on a performer in the scene picks them (with
 * Shift, Command or Ctrl, adds or removes them), and the accent rings show
 * who is picked. It starts on the editor's selection and follows it when it
 * changes; picking here doesn't change the editor's.
 */
import { create } from "zustand";
import { useView3dSyncStore } from "@/view3d/sync/view3dSyncStore";
import { requestDraw } from "./drawWake";

/** Long enough to draw the rings once. */
const PICK_WAKE_MS = 100;

interface LooksState {
    open: boolean;
    setOpen: (open: boolean) => void;
    /** Marcher IDs; a new array on every change. */
    picked: readonly number[];
    /** Picks `ids`, or with `add` turns them on, or off when all of them are on. */
    pick: (ids: readonly number[], add?: boolean) => void;
}

export const useLooksStore = create<LooksState>()((set, get) => ({
    open: false,
    setOpen: (open) => {
        if (open === get().open) return;
        set({
            open,
            picked: open
                ? useView3dSyncStore.getState().selection.selectedMarcherIds
                : [],
        });
        requestDraw(PICK_WAKE_MS);
    },
    picked: [],
    pick: (ids, add = false) => {
        const { picked } = get();
        const allOn = ids.every((id) => picked.includes(id));
        set({
            picked: !add
                ? [...ids]
                : allOn
                  ? picked.filter((id) => !ids.includes(id))
                  : [...new Set([...picked, ...ids])],
        });
        requestDraw(PICK_WAKE_MS);
    },
}));

useView3dSyncStore.subscribe((state, prev) => {
    const ids = state.selection.selectedMarcherIds;
    if (
        useLooksStore.getState().open &&
        ids.join() !== prev.selection.selectedMarcherIds.join()
    )
        useLooksStore.getState().pick(ids);
});
