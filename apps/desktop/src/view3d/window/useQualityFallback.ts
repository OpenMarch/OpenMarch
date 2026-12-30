/**
 * Runs the automatic quality fallback (`qualityFallback.ts`) for the scene.
 *
 * It never changes how the show looks while it plays or its playhead is
 * dragged: a switch rebuilds what is drawn, which stops the picture. When that
 * was slow, the switch waits for it to stop, and then for
 * {@link HOLD_SETTLE_MS} more, so pausing and starting again at once doesn't
 * run into it. Dragging the playhead, or seeking, meanwhile puts it off again.
 */
import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useView3dSyncStore } from "@/view3d/sync/view3dSyncStore";
import { frameCapped } from "./drawPolicy";
import {
    FALLBACK_LOG_MESSAGE,
    LIGHTEN_LOG_MESSAGE,
    createQualityFallbackState,
    fallbackStep,
    resetQualityFallback,
    stepQualityFallback,
} from "./qualityFallback";
import { useView3dSceneStore } from "./sceneStore";

/** How long the show has to stand still before a switch that waits is made (ms). */
export const HOLD_SETTLE_MS = 1000;

type Clock = ReturnType<typeof useView3dSyncStore.getState>["clock"];
const isPlaying = () => !!useView3dSyncStore.getState().clock?.playing;
/** The show plays, or its playhead is dragged. */
const moves = (clock: Clock) => !!clock && (clock.playing || !!clock.scrubbing);

/** The fallback may act: `auto`, still at `high`, everything drawn, not exporting. */
function canFallBack(): boolean {
    const { exporting, qualityMode, quality, loading } =
        useView3dSceneStore.getState();
    return (
        !exporting &&
        qualityMode === "auto" &&
        quality === "high" &&
        loading.venueReady &&
        loading.crowdReady &&
        loading.performersReady &&
        loading.fieldDetailReady
    );
}

export function useQualityFallback(): void {
    const measured = useRef(createQualityFallbackState());
    /** A switch waits for the show to stand still */
    const waiting = useRef(false);
    const qualityMode = useView3dSceneStore((s) => s.qualityMode);
    const autoLowered = useView3dSceneStore((s) => s.autoLowered);
    const onBattery = useView3dSceneStore((s) => s.onBattery);
    const playing = useView3dSyncStore((s) => !!s.clock?.playing);
    const capped = frameCapped(onBattery, playing);

    // Choosing a mode in the settings panel, which also clears `autoLowered`
    // and `fallbackDue`, measures afresh.
    useEffect(() => {
        measured.current = createQualityFallbackState(
            useView3dSceneStore.getState().fallbackDue,
        );
    }, [qualityMode, autoLowered]);
    // So does the battery frame cap lifting, but what slow playback asked for stands
    useEffect(() => {
        resetQualityFallback(measured.current);
    }, [capped]);

    const act = useRef(() => {
        // Heavy imported models first (#1091): their Light copies, then measure again
        const store = useView3dSceneStore.getState();
        measured.current = createQualityFallbackState();
        if (fallbackStep(store) === "lightenHeavyModels") {
            // eslint-disable-next-line no-console -- like the fallback's own line
            console.info(LIGHTEN_LOG_MESSAGE);
            store._lightenHeavyModels();
            return;
        }
        // eslint-disable-next-line no-console -- design.md §9 asks for a log line
        console.info(FALLBACK_LOG_MESSAGE);
        store._autoLower();
    }).current;

    // Read from the stores as they change: a frame can draw before the next render.
    useEffect(() => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        /** The show has stood still for long enough */
        let still = false;
        const apply = () => {
            // Not into a scene that's loading or being exported: once that's over
            if (!waiting.current || !still || !canFallBack()) return;
            waiting.current = false;
            act();
        };
        const settle = () => {
            clearTimeout(timer);
            still = false;
            timer = setTimeout(() => {
                still = true;
                apply();
            }, HOLD_SETTLE_MS);
        };
        const move = () => {
            clearTimeout(timer);
            still = false;
        };
        // Due since before this scene was built
        if (
            measured.current.due &&
            !moves(useView3dSyncStore.getState().clock)
        ) {
            waiting.current = true;
            settle();
        }
        const offClock = useView3dSyncStore.subscribe(
            ({ clock }, { clock: before }) => {
                if (clock === before) return;
                if (moves(clock)) {
                    move();
                    // Playing on is measured again. A drag isn't, while what playback
                    // asked for waits for its end
                    if (clock?.playing) waiting.current = false;
                    else if (before?.playing && measured.current.due)
                        waiting.current = true;
                    return;
                }
                const stopped = moves(before);
                if (stopped && measured.current.due) waiting.current = true;
                const sought = clock?.anchorShowMs !== before?.anchorShowMs;
                if (waiting.current && (stopped || sought)) settle();
            },
        );
        const offScene = useView3dSceneStore.subscribe(apply);
        return () => {
            offClock();
            offScene();
            clearTimeout(timer);
            waiting.current = false;
        };
        // a choice made meanwhile drops the switch that was waiting
    }, [qualityMode, act]);

    useFrame((_, dt) => {
        const store = useView3dSceneStore.getState();
        if (store.exporting) return;
        if (store.qualityMode !== "auto" || store.quality !== "high") return;
        if (!canFallBack()) {
            resetQualityFallback(measured.current);
            return;
        }
        // Not while the battery frame cap holds the rate down on purpose
        if (frameCapped(store.onBattery, isPlaying())) return;
        // Paused frames say nothing about the playback that asked for the switch
        if (waiting.current) return;
        const { clock } = useView3dSyncStore.getState();
        const fired = stepQualityFallback(measured.current, dt, moves(clock));
        if (fired) act();
        else if (measured.current.due !== store.fallbackDue)
            store._setFallbackDue(measured.current.due);
    });
}
