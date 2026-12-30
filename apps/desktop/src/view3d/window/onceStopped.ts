/**
 * Picture quality never changes while the show plays. A change asked for
 * meanwhile, in this window or another, waits here until the show has stopped;
 * a later one takes its place.
 */
import { useState } from "react";
import { useView3dSyncStore } from "@/view3d/sync/view3dSyncStore";

let drop: (() => void) | null = null;

export const showPlays = () => !!useView3dSyncStore.getState().clock?.playing;

/** Forgets the change that waits, if one does. */
export function dropWaitingChange(): void {
    drop?.();
    drop = null;
}

/** The show plays, or its playhead is dragged, which may be a drag that playback goes on after. */
const moves = () => {
    const { clock } = useView3dSyncStore.getState();
    return !!clock && (clock.playing || !!clock.scrubbing);
};

/** Runs `change` now, or once the show that plays has stopped. */
export function onceStopped(change: () => void): void {
    dropWaitingChange();
    if (!moves()) {
        change();
        return;
    }
    drop = useView3dSyncStore.subscribe(() => {
        if (moves()) return;
        dropWaitingChange();
        change();
    });
}

/** `value`, but as it was while the show plays: a change shows once the show has stopped. */
export function useOnceStopped<T>(value: T): T {
    const moving = useView3dSyncStore(moves);
    const [shown, setShown] = useState(value);
    if (moving || Object.is(shown, value)) return shown;
    setShown(value);
    return value;
}
