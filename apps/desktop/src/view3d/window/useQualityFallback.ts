/**
 * Runs the automatic quality fallback (`qualityFallback.ts`) for the scene.
 *
 * It never changes how the show looks while it plays: a switch rebuilds what
 * is drawn, which stops the picture. When playback was slow, the switch waits
 * for playback to stop, and then for {@link HOLD_SETTLE_MS} more, so pausing
 * and starting again at once doesn't run into it.
 */
import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useView3dSyncStore } from "@/view3d/sync/view3dSyncStore";
import { frameCapped } from "./drawPolicy";
import {
    FALLBACK_LOG_MESSAGE,
    LIGHTEN_LOG_MESSAGE,
    createQualityFallbackState,
    fallbackDue,
    fallbackStep,
    stepQualityFallback,
} from "./qualityFallback";
import { useView3dSceneStore } from "./sceneStore";

/** How long playback has to stay stopped before a switch it asked for is made (ms). */
export const HOLD_SETTLE_MS = 1000;

const isPlaying = () => !!useView3dSyncStore.getState().clock?.playing;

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
    const held = useRef<ReturnType<typeof setTimeout> | null>(null);
    const qualityMode = useView3dSceneStore((s) => s.qualityMode);
    const autoLowered = useView3dSceneStore((s) => s.autoLowered);
    const onBattery = useView3dSceneStore((s) => s.onBattery);
    const playing = useView3dSyncStore((s) => !!s.clock?.playing);
    const capped = frameCapped(onBattery, playing);

    // Choosing a mode in the settings panel, which also clears `autoLowered`,
    // measures afresh, and so does the battery frame cap lifting.
    useEffect(() => {
        measured.current = createQualityFallbackState();
    }, [qualityMode, autoLowered, capped]);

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

    // Read from the store as it changes: a frame can draw before the next render.
    useEffect(() => {
        const drop = () => {
            if (held.current !== null) clearTimeout(held.current);
            held.current = null;
        };
        const unsubscribe = useView3dSyncStore.subscribe((next, prev) => {
            if (!!next.clock?.playing === !!prev.clock?.playing) return;
            drop();
            if (next.clock?.playing || !fallbackDue(measured.current)) return;
            held.current = setTimeout(() => {
                held.current = null;
                if (canFallBack() && !isPlaying()) act();
            }, HOLD_SETTLE_MS);
        });
        return () => {
            unsubscribe();
            drop();
        };
        // a choice made meanwhile drops the switch that was waiting
    }, [qualityMode, act]);

    useFrame((_, dt) => {
        const store = useView3dSceneStore.getState();
        if (store.exporting) return;
        if (store.qualityMode !== "auto" || store.quality !== "high") return;
        if (!canFallBack()) {
            measured.current = createQualityFallbackState();
            return;
        }
        // Not while the battery frame cap holds the rate down on purpose
        if (frameCapped(store.onBattery, isPlaying())) return;
        // Paused frames say nothing about the playback that asked for the switch
        if (held.current !== null) return;
        if (stepQualityFallback(measured.current, dt, isPlaying())) act();
    });
}
