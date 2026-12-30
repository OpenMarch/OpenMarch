/**
 * Draws the 3D View only when something changes (docs/3d/fidelity.md P7.2).
 * The canvas runs with `frameloop="demand"`; this component decides, after
 * each frame, whether to ask for another one now, after a frame-cap delay,
 * or not at all (`drawPolicy.ts`).
 *
 * It keeps drawing while the show plays or the camera moves, and for a while
 * after anything that changes the picture: input, a store change, a show
 * edit, a resize. A paused show with a still camera draws nothing.
 */
import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { useQueryClient } from "@tanstack/react-query";
import { useView3dSyncStore } from "@/view3d/sync/view3dSyncStore";
import { useView3dSceneStore } from "./sceneStore";
import { useCameraStore } from "./camera/cameraStore";
import { useDirectorStore } from "./cinema/directorStore";
import { useFollowStore } from "./camera/followStore";
import {
    createDrawState,
    createShadowState,
    nextFrameDelay,
    noteFrame,
    onlyOverlayChanged,
    onlyUnlitChanged,
    refreshShadows,
    shadowsNeedUpdate,
    syncMovesCasters,
    wake,
} from "./drawPolicy";
import { noteChained, registerDrawWaker } from "./drawWake";
import { showCamerasKeys } from "@/hooks/queries/useShowCameras";

/** How long each kind of change keeps the window drawing (ms). */
const WAKE = {
    /** Lighting change on a live kit (the pro roof slides for about 2 s). */
    lighting: 2500,
    /** Initial mount or static scene change (kit, crowd, quality). */
    scene: 250,
    /** A camera pick or fly-to. */
    camera: 1500,
    /** A clock or selection from the editor. */
    sync: 600,
    /** A show edit landing in the query cache. */
    data: 300,
    /** A resize, focus or visibility change. */
    window: 400,
} as const;

interface BatteryLike extends EventTarget {
    charging: boolean;
}

export default function DrawWhenNeeded() {
    const invalidate = useThree((s) => s.invalidate);
    const gl = useThree((s) => s.gl);
    const queryClient = useQueryClient();
    const state = useRef(createDrawState());
    const shadows = useRef(createShadowState());
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

    // Every request goes through here: extend the wake window and draw.
    useEffect(() => {
        const kick = (ms: number) => {
            wake(state.current, performance.now(), ms);
            invalidate();
        };
        // A change to what casts or lights also redraws the shadow map.
        const kickLit = (ms: number) => {
            refreshShadows(shadows.current, performance.now(), ms);
            kick(ms);
        };
        const unregister = registerDrawWaker(kick, kickLit);
        kickLit(WAKE.scene);

        const unsubscribe = [
            useView3dSceneStore.subscribe((next, prev) => {
                if (onlyOverlayChanged(next, prev)) return;
                if (onlyUnlitChanged(next, prev)) {
                    kick(WAKE.scene);
                    return;
                }
                const lightingSwitched =
                    next.lighting !== prev.lighting &&
                    prev.kit !== null &&
                    next.kit === prev.kit;
                kickLit(lightingSwitched ? WAKE.lighting : WAKE.scene);
            }),
            useCameraStore.subscribe(() => kick(WAKE.camera)),
            // The Director turning on or off, or getting its track.
            useDirectorStore.subscribe(() => kick(WAKE.camera)),
            // Following a performer, its settings, or a body left out.
            useFollowStore.subscribe(() => kick(WAKE.camera)),
            useView3dSyncStore.subscribe((next, prev) =>
                syncMovesCasters(next, prev)
                    ? kickLit(WAKE.sync)
                    : kick(WAKE.sync),
            ),
            queryClient.getQueryCache().subscribe((event) => {
                // A component starting or stopping to read a query, or the
                // show's camera lists, change nothing that casts or lights.
                if (
                    event.type.startsWith("observer") ||
                    event.query.queryKey[0] === showCamerasKeys.all()[0]
                )
                    kick(WAKE.data);
                else kickLit(WAKE.data);
            }),
        ];
        const onWindow = () => kick(WAKE.window);
        window.addEventListener("resize", onWindow);
        window.addEventListener("focus", onWindow);
        document.addEventListener("visibilitychange", onWindow);
        return () => {
            unregister();
            unsubscribe.forEach((u) => u());
            window.removeEventListener("resize", onWindow);
            window.removeEventListener("focus", onWindow);
            document.removeEventListener("visibilitychange", onWindow);
            if (timer.current) clearTimeout(timer.current);
        };
    }, [invalidate, queryClient]);

    // The battery reading, where the platform gives one.
    useEffect(() => {
        const nav = navigator as Navigator & {
            getBattery?: () => Promise<BatteryLike>;
        };
        if (typeof nav.getBattery !== "function") return;
        let battery: BatteryLike | null = null;
        let live = true;
        const update = () => {
            if (battery)
                useView3dSceneStore.getState()._setOnBattery(!battery.charging);
        };
        nav.getBattery()
            .then((b) => {
                if (!live) return;
                battery = b;
                update();
                b.addEventListener("chargingchange", update);
            })
            .catch(() => {
                // No battery API: treat as mains power.
            });
        return () => {
            live = false;
            battery?.removeEventListener("chargingchange", update);
        };
    }, []);

    // Before each render: decide whether the shadow map redraws. Then draw
    // again now, after the frame cap, or sleep.
    useFrame(({ clock }) => {
        const now = performance.now();
        noteFrame(state.current, now);
        const scene = useView3dSceneStore.getState();
        const showClock = useView3dSyncStore.getState().clock;
        gl.shadowMap.autoUpdate = false;
        if (showClock?.playing || shadowsNeedUpdate(shadows.current, now))
            gl.shadowMap.needsUpdate = true;
        const delay = nextFrameDelay(state.current, now, {
            moving: !!showClock?.playing,
            onBattery: scene.onBattery,
            playing: !!showClock?.playing,
        });
        // Only frames asked for at once measure the GPU (qualityLadder.ts).
        noteChained(clock.elapsedTime, delay === 0);
        if (delay === null) return;
        if (delay === 0) {
            invalidate();
            return;
        }
        if (timer.current) return;
        timer.current = setTimeout(() => {
            timer.current = null;
            invalidate();
        }, delay);
    });

    return null;
}
