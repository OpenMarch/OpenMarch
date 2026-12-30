import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useView3dSyncStore } from "@/view3d/sync/view3dSyncStore";
import { useView3dSceneStore } from "../sceneStore";
import { noteChained } from "../drawWake";
import { LADDER, rungOfTier } from "../qualityLadder";
import { loadLearnedRung, saveLearnedRung } from "../qualityPreference";
import { HOLD_SETTLE_MS, useQualityLadder } from "../useQualityLadder";
import { REFRESH_RATE_CHECK_MS } from "../useTargetFps";

type Frame = (state: { clock: { elapsedTime: number } }, dt: number) => void;
let frame: Frame = () => {};
vi.mock("@react-three/fiber", () => ({
    useFrame: (fn: Frame) => {
        frame = fn;
    },
}));

/** The next step down from here, to Medium, changes the tier. */
const START = rungOfTier("medium") - 1;
const LOWERED = START + 1;

const useLadder = useQualityLadder;
let elapsed = 0;
/** Draws one frame, asked for at once by the last one. */
const drawFrame = (dt: number) => {
    elapsed += dt;
    frame({ clock: { elapsedTime: elapsed } }, dt);
    noteChained(elapsed, true);
};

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
        for (let i = 0; i < seconds * fps; i++) drawFrame(1 / fps);
    });
const wait = (ms: number) =>
    act(() => {
        vi.advanceTimersByTime(ms);
    });

beforeEach(() => {
    // where `auto`, chosen again, starts. Before the fake timers: storage events use a timer
    saveLearnedRung(START);
    vi.useFakeTimers();
    vi.spyOn(console, "info").mockImplementation(() => {});
    // the frame before the first asked for it
    noteChained(elapsed, true);
    useView3dSyncStore.setState(syncStart, true);
    useView3dSceneStore.setState(
        {
            ...start,
            qualityMode: "auto",
            tier: LADDER[START].tier,
            renderScale: LADDER[START].scale,
            rung: START,
            autoLowered: false,
            fallbackDue: false,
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
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
});

describe("useQualityLadder", () => {
    it("lowers the quality at once when the show isn't playing", () => {
        renderHook(useLadder);
        draw(20, 4);
        expect(scene().rung).toBe(LOWERED);
    });

    it("changes neither the resolution nor the tier while playing, and does once playback stopped", () => {
        for (const from of [0, START]) {
            const { tier, scale } = LADDER[from];
            useView3dSceneStore.setState({
                rung: from,
                tier,
                renderScale: scale,
            });
            const { unmount } = renderHook(useLadder);
            setPlaying(true);
            draw(15, 60);
            expect(scene()).toMatchObject({
                rung: from,
                tier,
                renderScale: scale,
            });
            setPlaying(false);
            draw(60, 0.5);
            wait(HOLD_SETTLE_MS - 1);
            expect(scene().rung).toBe(from);
            wait(1);
            expect(scene().rung).toBe(from + 1);
            unmount();
        }
    });

    it("raises the quality only once smooth playback stopped, on battery too", () => {
        useView3dSceneStore.setState({ onBattery: true });
        renderHook(useLadder);
        setPlaying(true);
        draw(60, 90);
        expect(scene().rung).toBe(START);
        setPlaying(false);
        wait(HOLD_SETTLE_MS - 1);
        expect(scene().rung).toBe(START);
        wait(1);
        expect(scene().rung).toBe(START - 1);
    });

    it("doesn't raise it when playback slowed again before it stopped", () => {
        renderHook(useLadder);
        setPlaying(true);
        draw(60, 30);
        draw(40, 1);
        setPlaying(false);
        wait(HOLD_SETTLE_MS * 5);
        expect(scene().rung).toBe(START);
    });

    it("leaves it alone when playback caught up before it stopped", () => {
        renderHook(useLadder);
        setPlaying(true);
        draw(15, 10);
        draw(60, 2);
        setPlaying(false);
        wait(HOLD_SETTLE_MS * 5);
        expect(scene().rung).toBe(START);
    });

    it("waits for the next stop when playback starts again at once", () => {
        renderHook(useLadder);
        setPlaying(true);
        draw(15, 10);
        setPlaying(false);
        wait(HOLD_SETTLE_MS / 2);
        setPlaying(true);
        wait(HOLD_SETTLE_MS * 5);
        draw(15, 1);
        expect(scene().rung).toBe(START);
        setPlaying(false);
        wait(HOLD_SETTLE_MS);
        expect(scene().rung).toBe(LOWERED);
    });

    it.each([
        [20, 2.9],
        [60, 19.8],
        [10, 1.2],
    ])(
        "finishes no measurement in the first second after a stop (%i fps for %f s)",
        (fps, seconds) => {
            renderHook(useLadder);
            setPlaying(true);
            draw(fps, seconds);
            expect(scene().rung).toBe(START);
            setPlaying(false);
            draw(fps, 0.6);
            expect(scene().rung).toBe(START);
        },
    );

    it("holds it through a drag out of playback, and waits a second from its end", () => {
        renderHook(useLadder);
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
        expect(scene().rung).toBe(START);
        pausedAt(1900);
        wait(HOLD_SETTLE_MS - 1);
        expect(scene().rung).toBe(START);
        wait(1);
        expect(scene().rung).toBe(LOWERED);
    });

    it("holds a switch that already waits when a drag begins", () => {
        renderHook(useLadder);
        setPlaying(true);
        draw(15, 10);
        pausedAt(0);
        wait(HOLD_SETTLE_MS / 2);
        pausedAt(100, true);
        wait(HOLD_SETTLE_MS * 3);
        expect(scene().rung).toBe(START);
        pausedAt(100);
        wait(HOLD_SETTLE_MS);
        expect(scene().rung).toBe(LOWERED);
    });

    it("starts the second over on every seek", () => {
        renderHook(useLadder);
        setPlaying(true);
        draw(15, 10);
        pausedAt(0);
        for (let i = 1; i < 6; i++) {
            wait(HOLD_SETTLE_MS * 0.8);
            pausedAt(i * 500);
        }
        wait(HOLD_SETTLE_MS - 1);
        expect(scene().rung).toBe(START);
        // the same place again, sent for something else
        pausedAt(2500);
        wait(1);
        expect(scene().rung).toBe(LOWERED);
    });

    it("waits for the next stop when a drag goes back to playing", () => {
        renderHook(useLadder);
        setPlaying(true);
        draw(15, 10);
        pausedAt(100, true);
        wait(HOLD_SETTLE_MS * 2);
        setPlaying(true);
        wait(HOLD_SETTLE_MS * 5);
        draw(15, 1);
        expect(scene().rung).toBe(START);
        setPlaying(false);
        wait(HOLD_SETTLE_MS);
        expect(scene().rung).toBe(LOWERED);
    });

    it("waits for the end of a slow drag of the paused playhead", () => {
        renderHook(useLadder);
        pausedAt(0);
        pausedAt(100, true);
        draw(15, 10);
        expect(scene().rung).toBe(START);
        pausedAt(200);
        wait(HOLD_SETTLE_MS);
        expect(scene().rung).toBe(LOWERED);
    });

    it("holds back the heavy models' Light copies the same way", () => {
        useView3dSceneStore.setState({ hasHeavyModels: true });
        renderHook(useLadder);
        setPlaying(true);
        draw(15, 10);
        expect(scene().heavyModelsLightened).toBe(false);
        setPlaying(false);
        wait(HOLD_SETTLE_MS);
        expect(scene().heavyModelsLightened).toBe(true);
        expect(scene().rung).toBe(START);
    });

    it("still applies on battery, whose frame cap returns with the pause", () => {
        useView3dSceneStore.setState({ onBattery: true });
        renderHook(useLadder);
        setPlaying(true);
        draw(15, 10);
        setPlaying(false);
        wait(HOLD_SETTLE_MS);
        expect(scene().rung).toBe(LOWERED);
    });

    it("applies an explicit choice at once, which drops a waiting switch", () => {
        renderHook(useLadder);
        setPlaying(true);
        draw(15, 10);
        act(() => {
            scene().setQualityMode("low");
        });
        expect(scene().tier).toBe("low");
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
        expect(scene().rung).toBe(START);
        expect(scene().autoLowered).toBe(false);
    });

    const loadingAgain = (performersReady: boolean) =>
        act(() => {
            useView3dSceneStore.setState((s) => ({
                loading: { ...s.loading, performersReady },
            }));
        });
    /** One frame that took `seconds`: the window was hidden, or something stalled. */
    const longFrame = (seconds: number) => act(() => drawFrame(seconds));

    describe("keeps a switch that slow playback has asked for", () => {
        const stopAndSettle = () => {
            setPlaying(false);
            wait(HOLD_SETTLE_MS);
        };

        it("through a hidden window or a stall", () => {
            renderHook(useLadder);
            setPlaying(true);
            draw(20, 4.5);
            longFrame(1.6);
            draw(20, 0.4);
            expect(scene().rung).toBe(START);
            stopAndSettle();
            expect(scene().rung).toBe(LOWERED);
        });

        it("but not one a stall came before", () => {
            renderHook(useLadder);
            setPlaying(true);
            draw(20, 2);
            longFrame(1.6);
            draw(20, 2);
            stopAndSettle();
            expect(scene().rung).toBe(START);
        });

        it("through the venue or the performers loading again", () => {
            renderHook(useLadder);
            setPlaying(true);
            draw(20, 4);
            loadingAgain(false);
            draw(20, 0.5);
            loadingAgain(true);
            draw(20, 0.5);
            stopAndSettle();
            expect(scene().rung).toBe(LOWERED);
        });

        it("until the scene has loaded, when it's loading as the wait ends", () => {
            renderHook(useLadder);
            setPlaying(true);
            draw(20, 4);
            setPlaying(false);
            loadingAgain(false);
            wait(HOLD_SETTLE_MS * 3);
            expect(scene().rung).toBe(START);
            loadingAgain(true);
            expect(scene().rung).toBe(LOWERED);
        });

        it("until an export is over", () => {
            renderHook(useLadder);
            setPlaying(true);
            draw(20, 4);
            setPlaying(false);
            act(() => scene()._setExporting(true));
            wait(HOLD_SETTLE_MS * 3);
            expect(scene().rung).toBe(START);
            act(() => scene()._setExporting(false));
            expect(scene().rung).toBe(LOWERED);
        });

        it("through a quick pause on battery, whose frame cap measures afresh", () => {
            useView3dSceneStore.setState({ onBattery: true });
            renderHook(useLadder);
            setPlaying(true);
            draw(20, 4);
            setPlaying(false);
            wait(HOLD_SETTLE_MS / 2);
            setPlaying(true);
            draw(20, 0.5);
            stopAndSettle();
            expect(scene().rung).toBe(LOWERED);
        });

        it("through a moment of fast frames, but not once playback has caught up", () => {
            renderHook(useLadder);
            setPlaying(true);
            draw(20, 4);
            draw(60, 0.6);
            stopAndSettle();
            expect(scene().rung).toBe(LOWERED);

            act(() => scene().setQualityMode("auto"));
            setPlaying(true);
            draw(20, 4);
            draw(60, 2.2);
            stopAndSettle();
            expect(scene().rung).toBe(START);
        });

        it("when the scene is taken down and built again, for another show", () => {
            const first = renderHook(useLadder);
            setPlaying(true);
            draw(20, 4);
            first.unmount();
            expect(vi.getTimerCount()).toBe(0);
            setPlaying(false);
            renderHook(useLadder);
            expect(scene().rung).toBe(START);
            wait(HOLD_SETTLE_MS);
            expect(scene().rung).toBe(LOWERED);
        });
    });

    it("drops a waiting switch for a mode chosen while the scene loads", () => {
        renderHook(useLadder);
        setPlaying(true);
        draw(20, 4);
        setPlaying(false);
        loadingAgain(false);
        wait(HOLD_SETTLE_MS * 2);
        act(() => scene().setQualityMode("high"));
        act(() => scene().setQualityMode("auto"));
        loadingAgain(true);
        wait(HOLD_SETTLE_MS * 2);
        expect(scene().rung).toBe(START);
    });

    it("doesn't climb above a scene that opened on Low, but opens higher next time", () => {
        const low = rungOfTier("low");
        saveLearnedRung(low);
        act(() => scene().setQualityMode("auto"));
        expect(scene().buildQuality).toBe("low");
        renderHook(useLadder);
        draw(60, 90);
        expect(scene().rung).toBe(low);
        expect(loadLearnedRung()).toBe(low - 1);
        act(() => scene().setQualityMode("auto"));
        expect(scene()).toMatchObject({ tier: "medium", buildQuality: "high" });
    });

    it("keeps blocked levels through play and pause on battery", () => {
        useView3dSceneStore.setState({ rung: 0, renderScale: 1 });
        renderHook(useLadder);
        draw(20, 4);
        expect(scene().rung).toBe(1);
        act(() => useView3dSceneStore.setState({ onBattery: true }));
        setPlaying(true);
        setPlaying(false);
        draw(60, 30);
        // High 100% was too slow half a minute ago
        expect(scene().rung).toBe(1);
    });

    describe("on another display", () => {
        let hz: number | null = 60;
        const settle = (ms: number) =>
            act(() => vi.advanceTimersByTimeAsync(ms));
        beforeEach(() => {
            vi.stubGlobal("view3d", { refreshRate: () => Promise.resolve(hz) });
        });

        it("raises the quality at a 50 Hz display's full rate", async () => {
            hz = 50;
            const { unmount } = renderHook(useLadder);
            await settle(0);
            draw(50, 25);
            expect(scene().rung).toBe(START - 1);
            unmount();
            expect(vi.getTimerCount()).toBe(0);
        });

        it("doesn't at 50 fps on a 60 Hz one, until the window moves", async () => {
            hz = 60;
            renderHook(useLadder);
            await settle(0);
            draw(50, 60);
            expect(scene().rung).toBe(START);
            hz = 50;
            await settle(REFRESH_RATE_CHECK_MS);
            draw(50, 25);
            expect(scene().rung).toBe(START - 1);
        });

        it("aims for 60 where nobody says", async () => {
            hz = null;
            renderHook(useLadder);
            await settle(0);
            draw(50, 60);
            expect(scene().rung).toBe(START);
        });
    });

    it("leaves nothing running when the view closes", () => {
        const { unmount } = renderHook(useLadder);
        setPlaying(true);
        draw(15, 10);
        setPlaying(false);
        unmount();
        expect(vi.getTimerCount()).toBe(0);
        wait(HOLD_SETTLE_MS * 2);
        expect(scene().rung).toBe(START);
    });
});
