import { useMemo } from "react";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import { beatsThrough } from "@/timeline/endlessTimeline";

type LaneBeat = { id: number; duration: number; position: number };

/**
 * The beats a cue lane places cues on: the stored ones and, after them, the endless ones the
 * timeline draws up to `beatCount` (docs/timeline/endless-counts.md rule 3, #338). A cue dropped
 * on an endless beat names its `endlessIdOf` id, and the cue's write stores the counts up to it.
 */
export function useLaneBeats(
    stored: readonly LaneBeat[],
    beatCount: number,
): readonly LaneBeat[] {
    const countGrid = useTimingObjects()?.countGrid;
    return useMemo(
        () =>
            countGrid
                ? (beatsThrough(
                      countGrid,
                      stored as Parameters<typeof beatsThrough>[1],
                      beatCount,
                  ) as readonly LaneBeat[])
                : stored,
        [countGrid, stored, beatCount],
    );
}
