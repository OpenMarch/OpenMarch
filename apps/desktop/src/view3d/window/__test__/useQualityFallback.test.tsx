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
/** The paused show at `ms`, its playhead being dragged there or not. */
const pausedAt = (anchorShowMs: number, scrubbing = false) =>
    act(() => {
        useView3dSyncStore.setState({
            clock: {
                playing: false,
                anchorShowMs,
                scrubbing,
            } as typeof syncStart.clock,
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

    it("holds it through a drag out of playback, and waits a second from its end", () => {
        renderHook(useQualityFallback);
        setPlaying(true);
        draw(15, 10);
        for (let i = 0; i < 20; i++) {
            pausedAt(i * 100, true);
            // easy frames, which say nothing about the playback
            draw(60, 0.2);
            wait(200);
        }
        // held still, the button down
        wait(HOLD_SETTLE_MS * 5);
        expect(scene().quality).toBe("high");
        pausedAt(1900);
        wait(HOLD_SETTLE_MS - 1);
        expect(scene().quality).toBe("high");
        wait(1);
        expect(scene().quality).toBe("low");
    });

    it("holds a switch that already waits when a drag begins", () => {
        renderHook(useQualityFallback);
        setPlaying(true);
        draw(15, 10);
        pausedAt(0);
        wait(HOLD_SETTLE_MS / 2);
        pausedAt(100, true);
        wait(HOLD_SETTLE_MS * 3);
        expect(scene().quality).toBe("high");
        pausedAt(100);
        wait(HOLD_SETTLE_MS);
        expect(scene().quality).toBe("low");
    });

    it("starts the second over on every seek", () => {
        renderHook(useQualityFallback);
        setPlaying(true);
        draw(15, 10);
        pausedAt(0);
        for (let i = 1; i < 6; i++) {
            wait(HOLD_SETTLE_MS * 0.8);
            pausedAt(i * 500);
        }
        wait(HOLD_SETTLE_MS - 1);
        expect(scene().quality).toBe("high");
        // the same place again, sent for something else
        pausedAt(2500);
        wait(1);
        expect(scene().quality).toBe("low");
    });

    it("waits for the next stop when a drag goes back to playing", () => {
        renderHook(useQualityFallback);
        setPlaying(true);
        draw(15, 10);
        pausedAt(100, true);
        wait(HOLD_SETTLE_MS * 2);
        setPlaying(true);
        wait(HOLD_SETTLE_MS * 5);
        draw(15, 1);
        expect(scene().quality).toBe("high");
        setPlaying(false);
        wait(HOLD_SETTLE_MS);
        expect(scene().quality).toBe("low");
    });

    it("waits for the end of a slow drag of the paused playhead", () => {
        renderHook(useQualityFallback);
        pausedAt(0);
        pausedAt(100, true);
        draw(15, 10);
        expect(scene().quality).toBe("high");
        pausedAt(200);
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

    const loadingAgain = (performersReady: boolean) =>
        act(() => {
            useView3dSceneStore.setState((s) => ({
                loading: { ...s.loading, performersReady },
            }));
        });
    /** One frame that took `seconds`: the window was hidden, or something stalled. */
    const longFrame = (seconds: number) => act(() => frame(null, seconds));

    describe("keeps a switch that slow playback has asked for", () => {
        const stopAndSettle = () => {
            setPlaying(false);
            wait(HOLD_SETTLE_MS);
        };

        it("through a hidden window or a stall", () => {
            renderHook(useQualityFallback);
            setPlaying(true);
            draw(20, 4.5);
            longFrame(1.6);
            draw(20, 0.4);
            expect(scene().quality).toBe("high");
            stopAndSettle();
            expect(scene().quality).toBe("low");
        });

        it("but not one a stall came before", () => {
            renderHook(useQualityFallback);
            setPlaying(true);
            draw(20, 2);
            longFrame(1.6);
            draw(20, 2);
            stopAndSettle();
            expect(scene().quality).toBe("high");
        });

        it("through the venue or the performers loading again", () => {
            renderHook(useQualityFallback);
            setPlaying(true);
            draw(20, 4);
            loadingAgain(false);
            draw(20, 0.5);
            loadingAgain(true);
            draw(20, 0.5);
            stopAndSettle();
            expect(scene().quality).toBe("low");
        });

        it("until the scene has loaded, when it's loading as the wait ends", () => {
            renderHook(useQualityFallback);
            setPlaying(true);
            draw(20, 4);
            setPlaying(false);
            loadingAgain(false);
            wait(HOLD_SETTLE_MS * 3);
            expect(scene().quality).toBe("high");
            loadingAgain(true);
            expect(scene().quality).toBe("low");
        });

        it("until an export is over", () => {
            renderHook(useQualityFallback);
            setPlaying(true);
            draw(20, 4);
            setPlaying(false);
            act(() => scene()._setExporting(true));
            wait(HOLD_SETTLE_MS * 3);
            expect(scene().quality).toBe("high");
            act(() => scene()._setExporting(false));
            expect(scene().quality).toBe("low");
        });

        it("through a quick pause on battery, whose frame cap measures afresh", () => {
            useView3dSceneStore.setState({ onBattery: true });
            renderHook(useQualityFallback);
            setPlaying(true);
            draw(20, 4);
            setPlaying(false);
            wait(HOLD_SETTLE_MS / 2);
            setPlaying(true);
            draw(20, 0.5);
            stopAndSettle();
            expect(scene().quality).toBe("low");
        });

        it("through a moment of fast frames, but not once playback has caught up", () => {
            renderHook(useQualityFallback);
            setPlaying(true);
            draw(20, 4);
            draw(60, 0.6);
            stopAndSettle();
            expect(scene().quality).toBe("low");

            act(() => scene().setQualityMode("auto"));
            setPlaying(true);
            draw(20, 4);
            draw(60, 2.2);
            stopAndSettle();
            expect(scene().quality).toBe("high");
        });

        it("when the scene is taken down and built again, for another show", () => {
            const first = renderHook(useQualityFallback);
            setPlaying(true);
            draw(20, 4);
            first.unmount();
            expect(vi.getTimerCount()).toBe(0);
            setPlaying(false);
            renderHook(useQualityFallback);
            expect(scene().quality).toBe("high");
            wait(HOLD_SETTLE_MS);
            expect(scene().quality).toBe("low");
        });
    });

    it("drops a waiting switch for a mode chosen while the scene loads", () => {
        renderHook(useQualityFallback);
        setPlaying(true);
        draw(20, 4);
        setPlaying(false);
        loadingAgain(false);
        wait(HOLD_SETTLE_MS * 2);
        act(() => scene().setQualityMode("high"));
        act(() => scene().setQualityMode("auto"));
        loadingAgain(true);
        wait(HOLD_SETTLE_MS * 2);
        expect(scene().quality).toBe("high");
    });

    it("leaves nothing running when the view closes", () => {
        const { unmount } = renderHook(useQualityFallback);
        setPlaying(true);
        draw(15, 10);
        setPlaying(false);
        unmount();
        expect(vi.getTimerCount()).toBe(0);
        wait(HOLD_SETTLE_MS * 2);
        expect(scene().quality).toBe("high");
    });
});
