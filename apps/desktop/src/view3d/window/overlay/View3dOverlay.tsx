/**
 * The 3D View window's overlay (ui.md UI-2, UI-4, UI-5, UI-6), floating over
 * the scene:
 *
 * - top left: the camera menu, Pick a seat and Follow a performer, with the Cameras panel
 *   under them when open;
 * - top right: fullscreen and 3D View settings, with the settings panel
 *   (Venue, Performers and Preferences tabs) under them when open;
 * - bottom left: playback controls, then the readout;
 * - bottom right: whether to keep opening the 3D View with every show, until
 *   answered (`AutoOpenQuestion.tsx`), and why the view went to low quality,
 *   when it did on its own (`QualityNotice.tsx`).
 *
 * In fullscreen, everything but the readout hides after 3 s without pointer
 * movement (not while the settings panel is open), and the readout grows.
 *
 * Keys: Space (Shift+Space from the playhead), Q and E (Shift for a beat,
 * Alt or Home/End for the ends), and
 * ] and [ held for double or half speed, run the editor's playback actions, F toggles fullscreen, C the crowd and S the
 * paused pose. Esc closes the settings panel, then the Cameras panel, then
 * backs out of following a performer (their point of view, then following
 * them), then leaves fullscreen. The camera rig (P3.2) owns 1–9, D, P and V,
 * and Esc for pick-a-seat and pick-a-performer.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslate } from "@tolgee/react";
import {
    CornersInIcon,
    CornersOutIcon,
    GearSixIcon,
} from "@phosphor-icons/react";
import clsx from "clsx";
import { useCameraStore } from "../camera/cameraStore";
import { useFollowStore } from "../camera/followStore";
import { useView3dSceneStore } from "../sceneStore";
import { CameraBar } from "./CameraBar";
import DirectorBanner from "./DirectorBanner";
import { CamerasPanel } from "./CamerasPanel";
import { Panel, ToggleButton } from "./Panel";
import { HELD_PLAYBACK_ACTIONS, playbackActionForKey } from "./playback";
import type { View3dPlaybackAction } from "@/view3d/sync/protocol";
import { AutoOpenQuestion } from "./AutoOpenQuestion";
import { LoadingIndicator } from "./LoadingIndicator";
import { QualityNotice } from "./QualityNotice";
import { Readout } from "./Readout";
import { SettingsPanel, type SettingsTab } from "./SettingsPanel";
import { DirectionChangeRing } from "./DirectionChangeProgress";
import { PAUSED_POSE_KEY, TransportBar } from "./TransportBar";
import { useFullscreen, usePointerIdle } from "./useFullscreen";
import { useVenueRequest } from "./VenueControls";

/** True when a key press is meant for a text field or another control. */
export function isTypingTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    return (
        target.isContentEditable ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
        // An open menu uses Space and Enter to choose.
        !!target.closest('[role="menu"]')
    );
}

/**
 * Space, Q and E (with or without Shift) ask the editor to play, pause or
 * step, and ] and [ to change speed while held, with the editor's own
 * shortcuts. This listens in the capture phase and cancels the key, so Space
 * never also presses the focused button.
 */
function usePlaybackShortcuts() {
    useEffect(() => {
        // Held speed keys by physical key, let go on keyup or when the window
        // loses focus
        const held = new Map<string, View3dPlaybackAction>();
        const letGo = (code: string) => {
            const action = held.get(code);
            if (!action) return;
            held.delete(code);
            window.view3d.requestPlayback(action, true);
        };
        const letGoAll = () => [...held.keys()].forEach(letGo);
        const onKeyDown = (event: KeyboardEvent) => {
            if (isTypingTarget(event.target)) return;
            const action = playbackActionForKey(event);
            if (!action) return;
            event.preventDefault();
            // Holding Q or E steps through pages; holding Space doesn't
            // flicker, and a held speed key holds.
            if (
                event.repeat &&
                (action === "playPause" ||
                    action === "playPage" ||
                    HELD_PLAYBACK_ACTIONS.has(action))
            )
                return;
            if (HELD_PLAYBACK_ACTIONS.has(action)) held.set(event.code, action);
            window.view3d.requestPlayback(action);
        };
        const onKeyUp = (event: KeyboardEvent) => letGo(event.code);
        window.addEventListener("keydown", onKeyDown, { capture: true });
        window.addEventListener("keyup", onKeyUp);
        window.addEventListener("blur", letGoAll);
        return () => {
            window.removeEventListener("keydown", onKeyDown, {
                capture: true,
            });
            window.removeEventListener("keyup", onKeyUp);
            window.removeEventListener("blur", letGoAll);
            letGoAll();
        };
    }, []);
}

/**
 * F toggles fullscreen, C the crowd and S the paused pose (closed or the
 * actual step). Esc closes the settings panel, else the Cameras panel, else leaves fullscreen, unless the rig used it to
 * cancel pick-a-seat.
 */
function useOverlayShortcuts(
    toggleFullscreen: () => void,
    settingsOpen: boolean,
    closeSettings: () => void,
    camerasOpen: boolean,
    closeCameras: () => void,
) {
    const { settings, request } = useVenueRequest();
    const latest = useRef({
        settings,
        request,
        toggleFullscreen,
        settingsOpen,
        closeSettings,
        camerasOpen,
        closeCameras,
    });
    latest.current = {
        settings,
        request,
        toggleFullscreen,
        settingsOpen,
        closeSettings,
        camerasOpen,
        closeCameras,
    };

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (
                event.repeat ||
                event.ctrlKey ||
                event.metaKey ||
                event.altKey ||
                isTypingTarget(event.target)
            )
                return;
            const key = event.key.toLowerCase();
            const current = latest.current;
            if (key === "f") {
                event.preventDefault();
                current.toggleFullscreen();
            } else if (key === "c" && current.settings) {
                event.preventDefault();
                current.request({
                    kind: "crowd",
                    crowd: !current.settings.crowd,
                });
            } else if (key === PAUSED_POSE_KEY.toLowerCase()) {
                event.preventDefault();
                const scene = useView3dSceneStore.getState();
                scene.setPausedPose(
                    scene.pausedPose === "step" ? "closed" : "step",
                );
            } else if (
                key === "escape" &&
                !event.defaultPrevented &&
                // The rig cancels pick-a-seat and pick-a-performer on this
                // Esc instead.
                !useCameraStore.getState().pickMode &&
                !useFollowStore.getState().picking
            ) {
                if (current.settingsOpen) {
                    event.preventDefault();
                    current.closeSettings();
                } else if (current.camerasOpen) {
                    event.preventDefault();
                    current.closeCameras();
                } else if (useFollowStore.getState().backOut()) {
                    event.preventDefault();
                } else if (document.fullscreenElement) {
                    void document.exitFullscreen();
                }
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, []);
}

export default function View3dOverlay() {
    const { t } = useTranslate();
    const [settingsOpen, setSettingsOpen] = useState(false);
    // The direction change ring opens the settings on Performers; the
    // gear opens them on the last tab used
    const [settingsTab, setSettingsTab] = useState<{
        tab: SettingsTab;
        n: number;
    } | null>(null);
    const openPerformersTab = () => {
        setSettingsTab((o) => ({ tab: "performers", n: (o?.n ?? 0) + 1 }));
        setSettingsOpen(true);
    };
    const [camerasOpen, setCamerasOpen] = useState(false);
    const { isFullscreen, toggleFullscreen } = useFullscreen();
    const hidden = usePointerIdle(
        isFullscreen && !settingsOpen && !camerasOpen,
    );
    const closeSettings = () => {
        setSettingsOpen(false);
        setSettingsTab(null);
    };
    const closeCameras = () => setCamerasOpen(false);
    usePlaybackShortcuts();
    useOverlayShortcuts(
        toggleFullscreen,
        settingsOpen,
        closeSettings,
        camerasOpen,
        closeCameras,
    );

    const fade = clsx(
        "motion-safe:transition-opacity motion-safe:duration-300",
        hidden && "opacity-0 [&_*]:pointer-events-none!",
    );
    const fullscreenLabel = t(
        isFullscreen
            ? "view3d.overlay.exitFullscreen"
            : "view3d.overlay.enterFullscreen",
    );
    const settingsLabel = t("view3d.settings.panelTitle");

    return (
        <div
            className={clsx(
                "pointer-events-none absolute inset-0 z-10 flex flex-col justify-between gap-8 p-8",
                hidden && "cursor-none",
            )}
            data-testid="view3d-overlay"
            data-hidden={hidden}
            data-fullscreen={isFullscreen}
        >
            <div
                className={clsx(
                    "flex min-h-0 flex-1 items-start justify-between gap-8",
                    fade,
                )}
            >
                <div className="flex max-h-full min-h-0 flex-col items-start gap-8">
                    <CameraBar onEdit={() => setCamerasOpen(true)} />
                    {/* Under the camera bar, so it has the width it needs in a narrow window */}
                    <DirectorBanner />
                    {camerasOpen && (
                        <CamerasPanel
                            onClose={closeCameras}
                            className="min-h-0"
                        />
                    )}
                </div>
                <div className="flex max-h-full min-h-0 flex-col items-end gap-8">
                    <Panel>
                        <DirectionChangeRing onOpen={openPerformersTab} />
                        <ToggleButton
                            pressed={isFullscreen}
                            onClick={toggleFullscreen}
                            icon={
                                isFullscreen ? (
                                    <CornersInIcon size={16} />
                                ) : (
                                    <CornersOutIcon size={16} />
                                )
                            }
                            label={fullscreenLabel}
                            tooltip={fullscreenLabel}
                            shortcut="F"
                            iconOnly
                            testId="view3d-fullscreen"
                        />
                        <ToggleButton
                            pressed={settingsOpen}
                            onClick={() =>
                                settingsOpen
                                    ? closeSettings()
                                    : setSettingsOpen(true)
                            }
                            icon={<GearSixIcon size={16} />}
                            label={settingsLabel}
                            testId="view3d-settings-button"
                        />
                    </Panel>
                    {settingsOpen && (
                        <SettingsPanel
                            key={settingsTab?.n ?? 0}
                            initialTab={settingsTab?.tab}
                            onClose={closeSettings}
                            className="min-h-0"
                        />
                    )}
                </div>
            </div>
            <div className="flex min-w-0 items-end gap-8">
                <div className={fade}>
                    <TransportBar />
                </div>
                <Readout large={isFullscreen} />
                <div className="ml-auto flex flex-col items-end gap-8">
                    <LoadingIndicator />
                    <AutoOpenQuestion />
                    <QualityNotice />
                </div>
            </div>
        </div>
    );
}
