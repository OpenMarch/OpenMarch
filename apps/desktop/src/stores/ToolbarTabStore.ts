import { create } from "zustand";
import type { CueKind } from "@/cues/cueChoice";
import { useIsAnimateMode } from "./WorkspaceModeStore";

/**
 * The toolbar's tabs, by workspace mode (`WorkspaceModeStore`). Write has the tabs that
 * place performers; Animate has one tab for each kind of cue. Each mode remembers its own open
 * tab. What a cue tab chooses about performers is also what the field shows while it's open:
 * Facing draws which way everyone faces, Visible draws the hidden ones faint. Not saved: Write
 * opens on Alignment and Animate on Position. The touch layout has its own
 * Write tabs and a Select tab (`ToolbarPanelStore`), and shares Animate's cue tab.
 *
 * Animate's tabs are in the order they are worked in (docs/timeline/ui.md, UI-36): what the
 * performers do through the show first (Position, Posture, Facing), then what is set up once
 * and seldom changed (Equipment, Visible). The cue lanes are drawn in the same order.
 */
export const WRITE_TABS = ["file", "alignment", "shapes", "paths"] as const;
export type WriteToolbarTab = (typeof WRITE_TABS)[number];
export const CUE_TABS = [
    "position",
    "posture",
    "facing",
    "equipment",
    "visible",
] as const satisfies readonly CueKind[];
export const MOUSE_TOOLBAR_TABS = [...WRITE_TABS, ...CUE_TABS] as const;
export type MouseToolbarTab = (typeof MOUSE_TOOLBAR_TABS)[number];

export const useToolbarTabStore = create<{
    /** Write's open tab */
    readonly writeTab: WriteToolbarTab;
    /** Animate's open tab */
    readonly cueTab: CueKind;
    /**
     * Whether a toolbar is on screen with Animate's cue tab as its open tab: only then does that
     * tab change what the field shows. The mouse toolbar always is; the touch one is unless
     * Select is its open tab (`ToolbarPanelStore.animateSelect`)
     */
    readonly mounted: boolean;
    /** Opens `tab` in its own mode's toolbar; it doesn't change the mode (`openToolbarTab` does) */
    readonly setTab: (tab: MouseToolbarTab) => void;
    /** The cue tab's typed box takes the keyboard as soon as it can, then sets this back */
    readonly typeNext: boolean;
    readonly setTypeNext: (typeNext: boolean) => void;
    readonly setMounted: (mounted: boolean) => void;
}>((set) => ({
    writeTab: "alignment",
    cueTab: "position",
    mounted: false,
    setTab: (tab) => set(isCueTab(tab) ? { cueTab: tab } : { writeTab: tab }),
    typeNext: false,
    setTypeNext: (typeNext) => set({ typeNext }),
    setMounted: (mounted) => set({ mounted }),
}));

export const isCueTab = (tab: string): tab is CueKind =>
    (CUE_TABS as readonly string[]).includes(tab);

/** The open tab of the mode on screen: Animate's cue tab, otherwise Write's */
export function useToolbarTab(): MouseToolbarTab {
    const animate = useIsAnimateMode();
    return useToolbarTabStore((s) => (animate ? s.cueTab : s.writeTab));
}

/**
 * Whether the field shows `kind` because its cue tab is open: only in Animate, where the cue tabs
 * are. In Write no cue tab is open, whichever one Animate remembers.
 */
export function useCueTabOpen(kind: CueKind): boolean {
    const animate = useIsAnimateMode();
    const open = useToolbarTabStore((s) => s.mounted && s.cueTab === kind);
    return animate && open;
}
