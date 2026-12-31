import { flushSync } from "react-dom";
import { create } from "zustand";
import {
    timelineMoving,
    useTimelineSelectionStore,
} from "@/stores/TimelineSelectionStore";

/**
 * The playhead's beat, kept still while a gesture moves it, for work that only matters once it
 * stops: what the cue commands would do is costly to work out on every beat passed.
 */
const useSettledPlayhead = create<{ readonly beat: number }>(() => ({
    beat: useTimelineSelectionStore.getState().playheadBeat,
}));

const settle = () => {
    const { playheadBeat } = useTimelineSelectionStore.getState();
    if (useSettledPlayhead.getState().beat !== playheadBeat)
        useSettledPlayhead.setState({ beat: playheadBeat });
};

useTimelineSelectionStore.subscribe((state) => {
    if (!timelineMoving(state)) settle();
});

export const useSettledPlayheadBeat = (): number =>
    useSettledPlayhead((s) => s.beat);

/**
 * Renders what reads the settled beat for the playhead now. An action run mid-scrub (a key pressed
 * while the pointer drags) calls it first, so it never edits at the count the scrub began on.
 */
export function catchUpPlayhead(): void {
    if (
        useSettledPlayhead.getState().beat !==
        useTimelineSelectionStore.getState().playheadBeat
    )
        flushSync(settle);
}
