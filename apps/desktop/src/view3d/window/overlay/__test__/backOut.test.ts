import { afterEach, describe, expect, it, vi } from "vitest";
import { useCameraStore } from "../../camera/cameraStore";
import { useFollowStore } from "../../camera/followStore";
import { cameraKeys } from "../SettingsPanel";
import { backOut } from "../useWindowActions";

function panels(settingsOpen: boolean, camerasOpen: boolean) {
    return {
        settingsOpen,
        closeSettings: vi.fn(),
        camerasOpen,
        closeCameras: vi.fn(),
    };
}

afterEach(() => {
    useCameraStore.getState().setPickMode(false);
    useFollowStore.setState({ picking: false, follow: null });
    vi.restoreAllMocks();
});

describe("backOut, the 3D View's Esc (#1499)", () => {
    it("cancels a seat pick first, then a performer pick", () => {
        useCameraStore.getState().setPickMode(true);
        useFollowStore.setState({ picking: true });
        const open = panels(true, true);
        expect(backOut(open)).toBe(true);
        expect(useCameraStore.getState().pickMode).toBe(false);
        expect(useFollowStore.getState().picking).toBe(true);
        expect(backOut(open)).toBe(true);
        expect(useFollowStore.getState().picking).toBe(false);
        expect(open.closeSettings).not.toHaveBeenCalled();
    });

    it("then closes the settings, then the Cameras panel", () => {
        const both = panels(true, true);
        backOut(both);
        expect(both.closeSettings).toHaveBeenCalledTimes(1);
        expect(both.closeCameras).not.toHaveBeenCalled();
        const cameras = panels(false, true);
        backOut(cameras);
        expect(cameras.closeCameras).toHaveBeenCalledTimes(1);
    });

    it("then backs out of following: point of view, then following", () => {
        useFollowStore.setState({ follow: { marcherId: 1, mode: "pov" } });
        const none = panels(false, false);
        expect(backOut(none)).toBe(true);
        expect(useFollowStore.getState().follow?.mode).toBe("third");
        expect(backOut(none)).toBe(true);
        expect(useFollowStore.getState().follow).toBeNull();
    });

    it("then leaves fullscreen, and else does nothing", () => {
        const exit = vi.fn(() => Promise.resolve());
        Object.assign(document, { exitFullscreen: exit });
        // jsdom has no Fullscreen API
        const setFullscreen = (value: Element | null) =>
            Object.defineProperty(document, "fullscreenElement", {
                configurable: true,
                value,
            });
        setFullscreen(document.body);
        expect(backOut(panels(false, false))).toBe(true);
        expect(exit).toHaveBeenCalledTimes(1);
        setFullscreen(null);
        expect(backOut(panels(false, false))).toBe(false);
    });
});

describe("the camera keys in the window's key help (#1499)", () => {
    it("are 1–9 as bound by default", () => {
        expect(cameraKeys({})).toEqual({ keys: ["1–9"] });
    });

    it("are each camera's own key once one is rebound or removed", () => {
        const keys = cameraKeys({ view3dCamera3: ["X"], view3dCamera9: [] });
        expect(keys).toEqual({
            actions: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `view3dCamera${n}`),
        });
    });
});
