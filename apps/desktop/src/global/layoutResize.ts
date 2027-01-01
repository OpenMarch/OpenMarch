/**
 * Whether a layout drag (the canvas/timeline splitter) is resizing the panes. While it is, the
 * field canvas keeps its size (only growing when its viewport outgrows it) and refits once when
 * the drag ends, instead of clearing and redrawing the whole field on every frame.
 */
let resizing = false;
const listeners = new Set<(resizing: boolean) => void>();

export const isLayoutResizing = () => resizing;

/** When the person last resized the panes themselves: a drag's start and end, a key on the divider */
let byHandAt = -Infinity;
/** How long after it a pane's change of size is still taken to be theirs, in ms */
const BY_HAND_MS = 500;

/** The person resized the panes themselves (the splitter's keys and double-click; a drag marks itself) */
export const markLayoutResizedByHand = () => {
    byHandAt = performance.now();
};

/**
 * Whether a change of the panes' size now is the person's own doing, not the app's (a timeline
 * that grew a row): the field keeps its zoom and place through theirs (docs/timeline/ui.md, UI-19)
 */
export const layoutResizedByHand = () =>
    resizing || performance.now() - byHandAt < BY_HAND_MS;

export const setLayoutResizing = (next: boolean) => {
    if (resizing === next) return;
    resizing = next;
    markLayoutResizedByHand();
    for (const listener of listeners) listener(next);
};

export const subscribeLayoutResizing = (
    listener: (resizing: boolean) => void,
) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};
