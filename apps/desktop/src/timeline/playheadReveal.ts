/**
 * A seek that asks the timeline's view to keep the playhead itself in sight (Step entry,
 * docs/timeline/ui.md UI-34). Stopped, the view otherwise shows the edit window a seek leaves
 * (UI-23): the least move that shows all of it, and its start when it is wider than the view.
 * With the start flag far behind and the timeline zoomed in, that start is off to the left, so
 * every step of a run would take the view back there and lose the playhead.
 *
 * The command asks just before it seeks; the view takes the request when it sees the playhead
 * move (`useTimelineFollow`).
 */

/** A request older than this was never seen (no timeline on screen), and is dropped */
const REQUEST_MS = 1000;

let requestedAt: number | null = null;

/** Asks the view to bring the playhead in, not its window, for the seek that follows */
export function requestPlayheadInView(): void {
    requestedAt = performance.now();
}

/** Whether a seek just asked for the playhead; clears the request */
export function takePlayheadInView(): boolean {
    const at = requestedAt;
    requestedAt = null;
    return at !== null && performance.now() - at < REQUEST_MS;
}
