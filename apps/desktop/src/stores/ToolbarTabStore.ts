import { create } from "zustand";
import type { CueKind } from "@/cues/cueChoice";

/**
 * The mouse toolbar's tab. What it chooses about performers (the cue tabs) is also what the field
 * shows while the tab is open: Facing draws which way everyone faces, Visible draws the hidden ones
 * faint. Not saved: the toolbar opens on Alignment. The touch layout has its own
 * (`ToolbarPanelStore`).
 */
export const CUE_TABS = [
    "equipment",
    "facing",
    "visible",
] as const satisfies readonly CueKind[];
export const MOUSE_TOOLBAR_TABS = [
    "file",
    "alignment",
    "shapes",
    "paths",
    ...CUE_TABS,
] as const;
export type MouseToolbarTab = (typeof MOUSE_TOOLBAR_TABS)[number];

export const useToolbarTabStore = create<{
    readonly tab: MouseToolbarTab;
    /** Whether the mouse toolbar is on screen: only then does its tab change what the field shows */
    readonly mounted: boolean;
    readonly setTab: (tab: MouseToolbarTab) => void;
    /** The cue tab's typed box takes the keyboard as soon as it can, then sets this back */
    readonly typeNext: boolean;
    readonly setTypeNext: (typeNext: boolean) => void;
    readonly setMounted: (mounted: boolean) => void;
}>((set) => ({
    tab: "alignment",
    mounted: false,
    setTab: (tab) => set({ tab }),
    typeNext: false,
    setTypeNext: (typeNext) => set({ typeNext }),
    setMounted: (mounted) => set({ mounted }),
}));

export const isCueTab = (tab: string): tab is CueKind =>
    (CUE_TABS as readonly string[]).includes(tab);

/** Whether the field shows `kind` because its cue tab is open */
export const useCueTabOpen = (kind: CueKind): boolean =>
    useToolbarTabStore((s) => s.mounted && s.tab === kind);
