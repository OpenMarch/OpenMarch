import { useEffect, useRef, type RefObject } from "react";
import { useTimelineResolverStore } from "@/timeline/timelineStore";
import { useAudioEnvelopeStore } from "@/timeline/timelineWaveform";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { settleView } from "./fieldNavigation";

/** How long the panels have to take their size once what they show has loaded. */
const LAYOUT_MS = 250;
/** Music that can't be read never says so: the opening view is over by then regardless. */
const LONGEST_OPENING_MS = 5000;

/**
 * Whether the timeline under the field has everything that sets its height: its moves, and the
 * waveform of the music (or of the silence standing in for it).
 */
const useTimelineLoaded = () => {
    const movesLoaded = useTimelineResolverStore(
        (s) => s.status === "ready" || s.status === "error",
    );
    const rowsLoaded = useTimelineSelectionStore(
        (s) => s.storedTimelines !== null,
    );
    const musicLoaded = useAudioEnvelopeStore((s) => s.envelope !== null);
    return movesLoaded && rowsLoaded && musicLoaded;
};

/**
 * Whether the panels around the field have taken their size as the show opens. The field can be
 * drawn well before its timeline, which then grows and leaves it a smaller pane: a view fitted to
 * the pane before that would stay zoomed in. Once the panels are done the view fits a last time,
 * unless the person has moved it.
 */
export function useOpeningLayout(ready: boolean): RefObject<boolean> {
    const done = useRef(false);
    const loaded = useTimelineLoaded();
    useEffect(() => {
        if (!ready || done.current) return;
        let frame = 0;
        const timeout = setTimeout(
            () => {
                frame = requestAnimationFrame(() => {
                    done.current = true;
                    settleView();
                });
            },
            loaded ? LAYOUT_MS : LONGEST_OPENING_MS,
        );
        return () => {
            clearTimeout(timeout);
            cancelAnimationFrame(frame);
        };
    }, [ready, loaded]);
    return done;
}
