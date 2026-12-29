/**
 * The frame rate Automatic quality aims for on the display this window is on
 * (`targetFpsFor`). Main reads the display's refresh rate from the system. It is
 * asked again every few seconds, as nothing tells the page that its window
 * moved to another display or that the display's settings changed. A browser
 * doesn't say, so the web editor aims for 60.
 */
import { useEffect, useRef, type RefObject } from "react";
import { TARGET_FPS, targetFpsFor } from "./qualityLadder";

/** Under the time a step down takes (`FALLBACK_AFTER_S`), and well under a step up's */
export const REFRESH_RATE_CHECK_MS = 2000;

/** @param active - whether the ladder runs, so that something needs it */
export function useTargetFps(active: boolean): RefObject<number> {
    const target = useRef<number>(TARGET_FPS);
    useEffect(() => {
        const ask = window.view3d?.refreshRate;
        if (!active || !ask) return;
        let live = true;
        const check = () =>
            void ask().then(
                (hz) => {
                    if (live) target.current = targetFpsFor(hz);
                },
                // Not told: what it was, or 60, stands
                () => {},
            );
        check();
        const timer = setInterval(check, REFRESH_RATE_CHECK_MS);
        return () => {
            live = false;
            clearInterval(timer);
        };
    }, [active]);
    return target;
}
