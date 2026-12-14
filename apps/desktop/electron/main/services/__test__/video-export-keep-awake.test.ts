// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
    keepExportRunning,
    type ExportingWindow,
} from "../video-export-keep-awake";

function fakeWindow(throttled = true) {
    let allowed = throttled;
    let destroyed = false;
    const window: ExportingWindow = {
        isDestroyed: () => destroyed,
        getBackgroundThrottling: () => allowed,
        setBackgroundThrottling: vi.fn((value: boolean) => {
            allowed = value;
        }),
    };
    return {
        window,
        throttled: () => allowed,
        destroy: () => {
            destroyed = true;
        },
    };
}

const fakePowerSave = () => ({ start: vi.fn(() => 7), stop: vi.fn() });

describe("keepExportRunning", () => {
    it("keeps the computer awake and the window at full speed until released", () => {
        const w = fakeWindow();
        const power = fakePowerSave();
        const release = keepExportRunning(w.window, power);
        expect(power.start).toHaveBeenCalledOnce();
        expect(w.throttled()).toBe(false);

        release();
        expect(power.stop).toHaveBeenCalledWith(7);
        expect(w.throttled()).toBe(true);
    });

    it("puts back a window that was never throttled as it was", () => {
        const w = fakeWindow(false);
        keepExportRunning(w.window, fakePowerSave())();
        expect(w.throttled()).toBe(false);
    });

    it("releases once, and leaves a closed window alone", () => {
        const w = fakeWindow();
        const power = fakePowerSave();
        const release = keepExportRunning(w.window, power);
        w.destroy();
        release();
        release();
        expect(power.stop).toHaveBeenCalledOnce();
        expect(w.window.setBackgroundThrottling).toHaveBeenCalledOnce();
    });
});
