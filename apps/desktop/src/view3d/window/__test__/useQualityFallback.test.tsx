import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useView3dSyncStore } from "@/view3d/sync/view3dSyncStore";
import { useView3dSceneStore } from "../sceneStore";
import { HOLD_SETTLE_MS, useQualityFallback } from "../useQualityFallback";

let frame: (state: unknown, dt: number) => void = () => {};
vi.mock("@react-three/fiber", () => ({
    useFrame: (fn: typeof frame) => {
        frame = fn;
    },
}));

const scene = () => useView3dSceneStore.getState();
const start = useView3dSceneStore.getState();
const syncStart = useView3dSyncStore.getState();

const setPlaying = (playing: boolean) =>
    act(() => {
        useView3dSyncStore.setState({
            clock: { playing } as typeof syncStart.clock,
        });
    });
/** Draws `seconds` at `fps`. */
const draw = (fps: number, seconds: number) =>
    act(() => {
        for (let i = 0; i < seconds * fps; i++) frame(null, 1 / fps);
    });
const wait = (ms: number) =>
    act(() => {
        vi.advanceTimersByTime(ms);
    });

beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "info").mockImplementation(() => {});
    useView3dSyncStore.setState(syncStart, true);
    useView3dSceneStore.setState(
        {
            ...start,
            qualityMode: "auto",
            quality: "high",
            autoLowered: false,
            heavyModelsLightened: false,
            hasHeavyModels: false,
            onBattery: false,
            exporting: false,
            loading: {
                ...start.loading,
                venueReady: true,
                crowdReady: true,
                performersReady: true,
                fieldDetailReady: true,
            },
        },
        true,
    );
});
afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe("useQualityFallback", () => {
    it("lowers the quality at once when the show isn't playing", () => {
        renderHook(useQualityFallback);
        draw(20, 4);
        expect(scene().autoLowered).toBe(true);
    });

    it("never lowers it while playing, and does once playback stopped", () => {
        renderHook(useQualityFallback);
        setPlaying(true);
        draw(15, 60);
        expect(scene().quality).toBe("high");
        setPlaying(false);
        draw(60, 0.5);
        wait(HOLD_SETTLE_MS - 1);
        expect(scene().quality).toBe("high");
        wait(1);
        expect(scene().quality).toBe("low");
        expect(scene().autoLowered).toBe(true);
    });

    it("leaves it alone when playback caught up before it stopped", () => {
        renderHook(useQualityFallback);
        setPlaying(true);
        draw(15, 10);
        draw(60, 2);
        setPlaying(false);
        wait(HOLD_SETTLE_MS * 5);
        expect(scene().quality).toBe("high");
    });

    it("waits for the next stop when playback starts again at once", () => {
        renderHook(useQualityFallback);
        setPlaying(true);
        draw(15, 10);
        setPlaying(false);
        wait(HOLD_SETTLE_MS / 2);
        setPlaying(true);
        wait(HOLD_SETTLE_MS * 5);
        draw(15, 1);
        expect(scene().quality).toBe("high");
        setPlaying(false);
        wait(HOLD_SETTLE_MS);
        expect(scene().quality).toBe("low");
    });

    it("holds back the heavy models' Light copies the same way", () => {
        useView3dSceneStore.setState({ hasHeavyModels: true });
        renderHook(useQualityFallback);
        setPlaying(true);
        draw(15, 10);
        expect(scene().heavyModelsLightened).toBe(false);
        setPlaying(false);
        wait(HOLD_SETTLE_MS);
        expect(scene().heavyModelsLightened).toBe(true);
        expect(scene().quality).toBe("high");
    });

    it("still applies on battery, whose frame cap returns with the pause", () => {
        useView3dSceneStore.setState({ onBattery: true });
        renderHook(useQualityFallback);
        setPlaying(true);
        draw(15, 10);
        setPlaying(false);
        wait(HOLD_SETTLE_MS);
        expect(scene().quality).toBe("low");
    });

    it("applies an explicit choice at once, which drops a waiting switch", () => {
        renderHook(useQualityFallback);
        setPlaying(true);
        draw(15, 10);
        act(() => {
            scene().setQualityMode("low");
        });
        expect(scene().quality).toBe("low");
        act(() => {
            scene().setQualityMode("auto");
        });
        draw(15, 10);
        setPlaying(false);
        act(() => {
            scene().setQualityMode("high");
        });
        act(() => {
            scene().setQualityMode("auto");
        });
        wait(HOLD_SETTLE_MS * 5);
        expect(scene().quality).toBe("high");
        expect(scene().autoLowered).toBe(false);
    });

    it("drops a waiting switch when the scene is loading again or goes away", () => {
        const { unmount } = renderHook(useQualityFallback);
        setPlaying(true);
        draw(15, 10);
        setPlaying(false);
        act(() => {
            useView3dSceneStore.setState((s) => ({
                loading: { ...s.loading, performersReady: false },
            }));
        });
        wait(HOLD_SETTLE_MS);
        expect(scene().quality).toBe("high");
        unmount();
        expect(vi.getTimerCount()).toBe(0);
    });
});
