/**
 * Runs the Automatic quality ladder (`qualityLadder.ts`) for the scene. Only
 * in `auto`, never while the battery frame cap holds the rate down on
 * purpose, never while exporting or loading, and only for frames that follow
 * straight on from the last (`followsChained`): a paused, still view samples
 * nothing.
 *
 * A step applies live, also while the show plays, but never where it would
 * stop the picture: while the show plays or its playhead is dragged, heavy
 * imported models aren't exchanged for their Light copies, and the tier isn't
 * changed before its shaders are compiled. A step down held for that waits
 * for the show to stop, and then for {@link HOLD_SETTLE_MS} more, so pausing
 * and starting again at once doesn't run into it. Dragging the playhead, or
 * seeking, meanwhile puts it off again.
 */
import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useView3dSyncStore } from "@/view3d/sync/view3dSyncStore";
import { frameCapped } from "./drawPolicy";
import { followsChained } from "./drawWake";
import {
    LADDER,
    LIGHTEN_LOG_MESSAGE,
    createLadderState,
    fallbackStep,
    ladderLogMessage,
    rungOfTier,
    resetLadderSampling,
    stepDownNow,
    stepLadder,
    type LadderEvent,
    type LadderState,
} from "./qualityLadder";
import { useTargetFps } from "./useTargetFps";
import { saveLearnedRung } from "./qualityPreference";
import { useView3dSceneStore } from "./sceneStore";

/** How long the show has to stand still before a step that waits is made (ms). */
export const HOLD_SETTLE_MS = 1000;

type Clock = ReturnType<typeof useView3dSyncStore.getState>["clock"];
const isPlaying = () => !!useView3dSyncStore.getState().clock?.playing;
/** The show plays, or its playhead is dragged. */
const moves = (clock: Clock) => !!clock && (clock.playing || !!clock.scrubbing);

/** The ladder may act: `auto`, everything drawn, not exporting. */
function canStep(): boolean {
    const { exporting, qualityMode, rung, loading } =
        useView3dSceneStore.getState();
    return (
        !exporting &&
        qualityMode === "auto" &&
        rung !== null &&
        loading.venueReady &&
        loading.crowdReady &&
        loading.performersReady &&
        loading.fieldDetailReady
    );
}

/** Heavy imported models go first (#1091): their Light copies, then measure again. */
function lightens(): boolean {
    const store = useView3dSceneStore.getState();
    return fallbackStep(store) === "lightenHeavyModels";
}

function lighten(): void {
    // eslint-disable-next-line no-console -- like the ladder's own line
    console.info(LIGHTEN_LOG_MESSAGE);
    useView3dSceneStore.getState()._lightenHeavyModels();
}

function applyStep(
    event: Extract<LadderEvent, { kind: "down" | "up" }>,
    targetFps: number,
): void {
    // eslint-disable-next-line no-console -- design.md §9 asks for a log line
    console.info(ladderLogMessage(event, targetFps));
    useView3dSceneStore.getState()._setRung(event.to);
}

/** The ladder on the store's rung; what slow playback already asked for stands. */
function ladderFromStore(): LadderState | null {
    const { qualityMode, rung, softwareGl, fallbackDue, buildQuality } =
        useView3dSceneStore.getState();
    // Not when WebGL draws in software: a step only resizes the canvas, and
    // there a resize stalls playback for about half a second, so Automatic
    // stays on the rung it starts on (Low).
    if (qualityMode !== "auto" || rung === null || softwareGl) return null;
    return createLadderState(rung, {
        due: fallbackDue,
        topRung: buildQuality === "low" ? rungOfTier("low") : 0,
    });
}

/**
 * @param shadersReady - whether the other tiers' shaders are compiled, so that
 * changing the tier now wouldn't stop the picture
 */
export function useQualityLadder(shadersReady: () => boolean): void {
    const ladder = useRef<LadderState | null>(null);
    /** A step waits for the show to stand still */
    const waiting = useRef(false);
    const readyRef = useRef(shadersReady);
    readyRef.current = shadersReady;
    const qualityMode = useView3dSceneStore((s) => s.qualityMode);
    const softwareGl = useView3dSceneStore((s) => s.softwareGl);
    const onBattery = useView3dSceneStore((s) => s.onBattery);
    const playing = useView3dSyncStore((s) => !!s.clock?.playing);
    const capped = frameCapped(onBattery, playing);
    const targetFps = useTargetFps(qualityMode === "auto" && !softwareGl);

    // Choosing a mode in the settings panel, which also clears `fallbackDue`,
    // measures afresh.
    useEffect(() => {
        ladder.current = ladderFromStore();
    }, [qualityMode, softwareGl]);
    // So does the battery frame cap lifting, but what slow playback asked for stands
    useEffect(() => {
        if (ladder.current) resetLadderSampling(ladder.current);
    }, [capped]);

    // Read from the stores as they change: a frame can draw before the next render.
    useEffect(() => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        /** The show has stood still for long enough */
        let still = false;
        const due = () => !!ladder.current?.due;
        const apply = () => {
            // Not into a scene that's loading or being exported: once that's over
            if (!waiting.current || !still || !canStep()) return;
            waiting.current = false;
            const state = ladder.current;
            if (!state) return;
            if (lightens()) {
                state.due = false;
                resetLadderSampling(state);
                lighten();
                return;
            }
            const event = stepDownNow(state);
            if (event) applyStep(event, targetFps.current);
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
        if (due() && !moves(useView3dSyncStore.getState().clock)) {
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
                    else if (before?.playing && due()) waiting.current = true;
                    return;
                }
                const stopped = moves(before);
                if (stopped && due()) waiting.current = true;
                const sought = clock?.anchorShowMs !== before?.anchorShowMs;
                if (waiting.current && (stopped || sought)) settle();
            },
        );
        const offScene = useView3dSceneStore.subscribe((scene, before) => {
            // `auto` chosen again: nothing waits any more
            if (before.fallbackDue && !scene.fallbackDue) {
                waiting.current = false;
                if (ladder.current) ladder.current.due = false;
            }
            apply();
        });
        return () => {
            offClock();
            offScene();
            clearTimeout(timer);
            waiting.current = false;
        };
        // a choice made meanwhile drops the step that was waiting
    }, [qualityMode, softwareGl, targetFps]);

    useFrame(({ clock: { elapsedTime } }, dt) => {
        const store = useView3dSceneStore.getState();
        if (!ladder.current || store.exporting) return;
        if (store.qualityMode !== "auto" || store.rung === null) return;
        // `auto` chosen again starts on the learned rung
        if (ladder.current.rung !== store.rung)
            ladder.current = ladderFromStore();
        const state = ladder.current;
        if (!state) return;
        if (!canStep()) {
            resetLadderSampling(state);
            return;
        }
        // Not while the battery frame cap holds the rate down on purpose
        if (frameCapped(store.onBattery, isPlaying())) return;
        if (!followsChained(elapsedTime)) return;
        // Paused frames say nothing about the playback that asked for the step
        if (waiting.current) return;
        const moving = moves(useView3dSyncStore.getState().clock);
        const event = stepLadder(state, dt, {
            targetFps: targetFps.current,
            holds: (to) =>
                moving &&
                ((to > state.rung && lightens()) ||
                    (LADDER[to].tier !== LADDER[state.rung].tier &&
                        !readyRef.current())),
            beforeStepDown: () => {
                if (!lightens()) return false;
                lighten();
                return true;
            },
        });
        if (event?.kind === "learn") saveLearnedRung(event.rung);
        else if (event) applyStep(event, targetFps.current);
        else if (state.due !== store.fallbackDue)
            store._setFallbackDue(state.due);
    });
}
