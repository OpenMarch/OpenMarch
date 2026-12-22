import { powerSaveBlocker, type WebContents } from "electron";

/** The window an export runs in, as far as keeping it running needs */
export type ExportingWindow = Pick<
    WebContents,
    "isDestroyed" | "getBackgroundThrottling" | "setBackgroundThrottling"
>;

export interface PowerSaveDeps {
    start: () => number;
    stop: (id: number) => void;
}

const electronPowerSave: PowerSaveDeps = {
    start: () => powerSaveBlocker.start("prevent-app-suspension"),
    stop: (id) => {
        if (powerSaveBlocker.isStarted(id)) powerSaveBlocker.stop(id);
    },
};

/**
 * Keeps a video export running at full speed until the returned function is called: the
 * computer doesn't sleep, and the exporting window isn't slowed down while it's hidden,
 * minimized or behind another window (Chromium otherwise throttles a background page's timers).
 * The screen may still turn off. Calling the returned function again does nothing.
 */
export function keepExportRunning(
    window: ExportingWindow,
    powerSave: PowerSaveDeps = electronPowerSave,
): () => void {
    const blocker = powerSave.start();
    const throttled = window.getBackgroundThrottling();
    window.setBackgroundThrottling(false);
    let released = false;
    return () => {
        if (released) return;
        released = true;
        powerSave.stop(blocker);
        if (!window.isDestroyed()) window.setBackgroundThrottling(throttled);
    };
}
