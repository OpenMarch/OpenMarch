import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { editingPositionAt } from "@/timeline/timelineIsolationPlan";
import { useTimelineResolverStore } from "@/timeline/timelineStore";
import type { XY } from "../types";

/** The beat the move being edited starts at: the start flag, or the isolated move's start; none at Home */
export function moveStart(): number | null {
    return moveWindow()?.start ?? null;
}

/**
 * Where each marcher comes from in the move being edited: its position at the start flag (or at
 * the isolated move's start), not where it is drawn now at the playhead, which the edit is about
 * to replace. Empty at Home, where there is no move.
 */
export function originsAtStart(ids: readonly number[]): Map<number, XY> {
    const out = new Map<number, XY>();
    const resolver = useTimelineResolverStore.getState().resolver;
    const start = moveStart();
    if (!resolver || start === null) return out;
    const known = new Set(resolver.marcherIds());
    for (const id of ids) {
        if (!known.has(id)) continue;
        const [x, y] = editingPositionAt(resolver, id, start);
        out.set(id, { x, y });
    }
    return out;
}

/** The move being edited: its start flag (or the isolated move's start) to the playhead; none at Home */
function moveWindow(): { start: number; end: number } | null {
    const { selection, isolation } = useTimelineSelectionStore.getState();
    return isolation
        ? isolation
        : selection.kind === "range"
          ? selection
          : null;
}

/** The length in counts of the move being edited (its start flag to the playhead), if any */
export function moveCounts(): number | null {
    const window = moveWindow();
    return window ? window.end - window.start : null;
}

/**
 * Where each of `ids` is `t` (0 to 1) of the way through the move being edited, as playback puts
 * it there: along its pathway (a Follow trail, an arc), not in a straight line (#1106). Leaves out
 * marchers the timeline doesn't have, and everyone at Home, where there is no move.
 */
export function positionsThroughMove(
    ids: readonly number[],
    t: number,
): Map<number, XY> {
    const out = new Map<number, XY>();
    const resolver = useTimelineResolverStore.getState().resolver;
    const window = moveWindow();
    if (!resolver || !window) return out;
    const beat = window.start + (window.end - window.start) * t;
    const known = new Set(resolver.marcherIds());
    for (const id of ids) {
        if (!known.has(id)) continue;
        const [x, y] = editingPositionAt(resolver, id, beat);
        out.set(id, { x, y });
    }
    return out;
}
