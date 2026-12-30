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
 * Keys are the app's shortcut registry (#1499, `View3dShortcuts.tsx`): the
 * editor's playback, page, undo, save and metronome keys run there, and the
 * window's own actions (fullscreen, the crowd, the paused pose, the cameras,
 * following, Esc) are registered here (`useWindowActions`), all as the user
 * bound them in Settings.
 */
import { useState } from "react";
import { useTranslate } from "@tolgee/react";
import {
    CornersInIcon,
    CornersOutIcon,
    GearSixIcon,
} from "@phosphor-icons/react";
import clsx from "clsx";
import { CameraBar } from "./CameraBar";
import DirectorBanner from "./DirectorBanner";
import { CamerasPanel } from "./CamerasPanel";
import { Panel, ToggleButton } from "./Panel";
import { AutoOpenQuestion } from "./AutoOpenQuestion";
import { LoadingIndicator } from "./LoadingIndicator";
import { QualityNotice } from "./QualityNotice";
import { Readout } from "./Readout";
import { SettingsPanel, type SettingsTab } from "./SettingsPanel";
import { DirectionChangeRing } from "./DirectionChangeProgress";
import { TransportBar } from "./TransportBar";
import { useFullscreen, usePointerIdle } from "./useFullscreen";
import { useWindowActions } from "./useWindowActions";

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
    useWindowActions({
        toggleFullscreen,
        settingsOpen,
        closeSettings,
        camerasOpen,
        closeCameras,
    });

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
                            action="view3dFullscreen"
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
