import { create } from "zustand";

/**
 * The Toss tool (docs/timeline/ui.md, UI-38): whether it is on, and how many turns its tosses
 * take where a group has the choice (rifles: a single or a double). A mode like Step entry: off
 * when the app opens, and not saved.
 */
interface CueTossState {
    readonly on: boolean;
    /** The turns a toss takes in the air: 1, or 2 for a double where a group has one */
    readonly rotations: number;
    readonly setOn: (on: boolean) => void;
    readonly toggle: () => void;
    readonly setRotations: (rotations: number) => void;
}

export const useCueTossStore = create<CueTossState>((set) => ({
    on: false,
    rotations: 1,
    setOn: (on) => set({ on }),
    toggle: () => set((s) => ({ on: !s.on })),
    setRotations: (rotations) => set({ rotations }),
}));
