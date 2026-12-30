import { create } from "zustand";

/**
 * Step entry (docs/timeline/ui.md, UI-34): whether the playhead moves on after each entry made in
 * Animate, so a run of changes is typed without touching the timeline. One switch for the three
 * cue tabs. Off when the app opens, and not saved: a forgotten switch from another day would move
 * the playhead when nobody expects it.
 */
interface CueStepState {
    readonly on: boolean;
    readonly setOn: (on: boolean) => void;
    readonly toggle: () => void;
}

export const useCueStepStore = create<CueStepState>((set) => ({
    on: false,
    setOn: (on) => set({ on }),
    toggle: () => set((s) => ({ on: !s.on })),
}));
