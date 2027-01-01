/**
 * Which cue lanes the timeline draws in the mode on screen (docs/timeline/ui.md, UI-41).
 *
 * In Write every lane that is shown draws, as the Lanes menu says. In Animate only the lane of
 * the open cue tab does: the others were one cramped row each under it, and what they said was
 * read on their own tab anyway. A lane can be kept in view beside the open one from the Lanes
 * menu ("Keep in view"); that pin lasts for the session, as the open rows do (`CueRowsStore`).
 * With no cue tab open (the tablet's Select tab) there is no lane to prefer: every shown lane
 * draws as its one row, and a tap on a lane's name opens its tab.
 */
import type { CueKind } from "@/cues/cueChoice";
import { useCueRowsStore } from "@/stores/CueRowsStore";
import { useIsAnimateMode } from "@/stores/WorkspaceModeStore";
import { useCueTabOpen, useToolbarTabStore } from "@/stores/ToolbarTabStore";
import { useLaneShown, useLaneStates } from "./timelineLanes";

/**
 * Whether a lane that is shown draws: always in Write; in Animate, open or kept in view, or
 * any lane while no cue tab is open
 */
export const laneDraws = ({
    animate,
    open,
    pinned,
    anyOpen = true,
}: {
    animate: boolean;
    open: boolean;
    pinned: boolean;
    /** Whether a cue tab is open at all */
    anyOpen?: boolean;
}): boolean => !animate || !anyOpen || open || pinned;

/** Whether the timeline draws cue lane `kind` now. */
export function useCueLaneDrawn(kind: CueKind): boolean {
    const shown = useLaneShown(kind);
    const animate = useIsAnimateMode();
    const open = useCueTabOpen(kind);
    const pinned = useCueRowsStore((s) => s.pinned[kind] === true);
    // (`mounted` is off while the touch toolbar has Select open in place of a cue tab)
    const anyOpen = useToolbarTabStore((s) => s.mounted);
    return shown && laneDraws({ animate, open, pinned, anyOpen });
}

/**
 * How many cue lanes the Lanes menu shows that Animate leaves out (the tabs that aren't open,
 * unless kept in view): the open lane's rows take the height they had (UI-41). 0 in Write.
 */
export function useCueLanesLeftOut(): number {
    const states = useLaneStates();
    const animate = useIsAnimateMode();
    const openTab = useToolbarTabStore((s) => (s.mounted ? s.cueTab : null));
    const pinned = useCueRowsStore((s) => s.pinned);
    if (!animate || openTab === null) return 0;
    return states.filter(
        (s) =>
            s.lane.cueType !== undefined &&
            s.shown &&
            s.lane.id !== openTab &&
            pinned[s.lane.id] !== true,
    ).length;
}
