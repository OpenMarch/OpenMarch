/**
 * Picture quality never changes while the show plays. A change asked for
 * meanwhile, in this window or another, waits here until the show has stopped;
 * a later one takes its place.
 */
import { useView3dSyncStore } from "@/view3d/sync/view3dSyncStore";

let drop: (() => void) | null = null;

export const showPlays = () => !!useView3dSyncStore.getState().clock?.playing;

/** Forgets the change that waits, if one does. */
export function dropWaitingChange(): void {
    drop?.();
    drop = null;
}

/** Runs `change` now, or once the show that plays has stopped. */
export function onceStopped(change: () => void): void {
    dropWaitingChange();
    if (!showPlays()) {
        change();
        return;
    }
    drop = useView3dSyncStore.subscribe(({ clock }) => {
        if (clock?.playing) return;
        dropWaitingChange();
        change();
    });
}
