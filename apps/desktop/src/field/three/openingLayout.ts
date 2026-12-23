import { useEffect, useRef, type RefObject } from "react";
import { useTimelineResolverStore } from "@/timeline/timelineStore";
import { useAudioEnvelopeStore } from "@/timeline/timelineWaveform";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { settleView } from "./fieldNavigation";

/** How long the panels have to take their size once what they show has loaded. */
const LAYOUT_MS = 250;
/** Should something never load, nor say it can't: the opening view is over by then regardless. */
const LONGEST_OPENING_MS = 5000;

/**
 * Whether the timeline under the field has everything that sets its height: its moves, and the
 * waveform of the music (or of the silence standing in for it), or the news that it can't be read.
 */
const useTimelineLoaded = () => {
    const movesLoaded = useTimelineResolverStore(
        (s) => s.status === "ready" || s.status === "error",
    );
    const rowsLoaded = useTimelineSelectionStore(
        (s) => s.storedTimelines !== null,
    );
    const musicLoaded = useAudioEnvelopeStore(
        (s) => s.envelope !== null || s.failed,
    );
    return movesLoaded && rowsLoaded && musicLoaded;
};

/**
 * Calls `onInput` at the person's next input anywhere in the window: a press, a key, the wheel, an
 * item of the app's menu, or resizing the window. Returns the cleanup.
 */
function listenForInput(onInput: () => void) {
    const listening = new AbortController();
    const options = {
        capture: true,
        passive: true,
        signal: listening.signal,
    };
    window.addEventListener("pointerdown", onInput, options);
    window.addEventListener("wheel", onInput, options);
    // A key still held from before the show opened isn't new
    const onKey = (event: KeyboardEvent) => {
        if (!event.repeat) onInput();
    };
    window.addEventListener("keydown", onKey, options);
    // The window takes its own size as the show opens: only a later change is the person's. It's
    // heard here before the field's pane is measured again
    const opened = setTimeout(
        () => window.addEventListener("resize", onInput, options),
        LAYOUT_MS,
    );
    const stopMenu = window.electron?.onMenuAction?.(onInput);
    return () => {
        clearTimeout(opened);
        listening.abort();
        stopMenu?.();
    };
}

/**
 * Whether the panels around the field have taken their size as the show opens. The field can be
 * drawn well before its timeline, which then grows and leaves it a smaller pane: a view fitted to
 * the pane before that would stay zoomed in. Once the panels are done the view fits a last time,
 * unless the person has moved it.
 *
 * The person's first input ends it for good, whatever has loaded: from then on a pane that changes
 * size does so for them (a mode, a panel, the window), and the view stays as they see it.
 */
export function useOpeningLayout(ready: boolean): RefObject<boolean> {
    const done = useRef(false);
    const loaded = useTimelineLoaded();
    useEffect(() => {
        if (!ready || done.current) return;
        return listenForInput(() => {
            done.current = true;
        });
    }, [ready]);
    useEffect(() => {
        if (!ready || done.current) return;
        let frame = 0;
        const timeout = setTimeout(
            () => {
                frame = requestAnimationFrame(() => {
                    if (done.current) return;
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
