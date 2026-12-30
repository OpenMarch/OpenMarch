/**
 * The screen's `devicePixelRatio`, kept up to date: the window can move to
 * another display, or zoom, without anything else rendering the scene again.
 */
// cspell:ignore dppx
import { useSyncExternalStore } from "react";

const ratio = () => window.devicePixelRatio || 1;

/** A `resolution` query matches one ratio only, so each change asks again. */
function subscribe(changed: () => void): () => void {
    let query: MediaQueryList | undefined;
    const watch = () => {
        query?.removeEventListener("change", onChange);
        query = window.matchMedia?.(`(resolution: ${ratio()}dppx)`);
        query?.addEventListener("change", onChange);
    };
    const onChange = () => {
        watch();
        changed();
    };
    watch();
    return () => query?.removeEventListener("change", onChange);
}

export function useDevicePixelRatio(): number {
    return useSyncExternalStore(subscribe, ratio, () => 1);
}
