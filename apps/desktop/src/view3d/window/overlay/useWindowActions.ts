/**
 * The 3D View window's own actions (#1499): the handlers of the `view3d` actions in
 * `shortcuts/definitions.ts`, which `View3dShortcuts` runs on their keys as the user bound them.
 */
import {
    useActionHandler,
    useActionHandlerGroup,
} from "@/shortcuts/useActionHandler";
import type { ActionId } from "@/shortcuts/definitions";
import { useCameraStore } from "../camera/cameraStore";
import { useFollowStore } from "../camera/followStore";
import { backToCameras, useDirectorStore } from "../cinema/directorStore";
import { useView3dSceneStore } from "../sceneStore";
import { useVenueRequest } from "./VenueControls";

const CAMERA_ACTIONS: readonly ActionId[] = [
    "view3dCamera1",
    "view3dCamera2",
    "view3dCamera3",
    "view3dCamera4",
    "view3dCamera5",
    "view3dCamera6",
    "view3dCamera7",
    "view3dCamera8",
    "view3dCamera9",
];

/**
 * Esc, the first that applies: cancel pick-a-seat or pick-a-performer, close the settings panel,
 * else the Cameras panel, back out of following a performer (their point of view, then following
 * them), leave fullscreen. Whether it did anything.
 */
export function backOut({
    settingsOpen,
    closeSettings,
    camerasOpen,
    closeCameras,
}: {
    settingsOpen: boolean;
    closeSettings: () => void;
    camerasOpen: boolean;
    closeCameras: () => void;
}): boolean {
    const cameras = useCameraStore.getState();
    const follow = useFollowStore.getState();
    if (cameras.pickMode) cameras.setPickMode(false);
    else if (follow.picking) follow.setPicking(false);
    else if (settingsOpen) closeSettings();
    else if (camerasOpen) closeCameras();
    else if (follow.backOut()) return true;
    else if (document.fullscreenElement) void document.exitFullscreen();
    else return false;
    return true;
}

export function useWindowActions(options: {
    toggleFullscreen: () => void;
    settingsOpen: boolean;
    closeSettings: () => void;
    camerasOpen: boolean;
    closeCameras: () => void;
}) {
    const { settings, request } = useVenueRequest();

    useActionHandler("view3dFullscreen", options.toggleFullscreen);
    useActionHandler(
        "view3dCrowd",
        () => {
            if (settings) request({ kind: "crowd", crowd: !settings.crowd });
        },
        { enabled: settings !== undefined },
    );
    useActionHandler("view3dPausedPose", () => {
        const scene = useView3dSceneStore.getState();
        scene.setPausedPose(scene.pausedPose === "step" ? "closed" : "step");
    });
    useActionHandler("view3dFollowPerformer", () => {
        const follow = useFollowStore.getState();
        follow.setPicking(!follow.picking);
    });
    useActionHandler(
        "view3dPointOfView",
        () => useFollowStore.getState().toggleMode(),
        { enabled: () => useFollowStore.getState().follow !== null },
    );
    useActionHandler("view3dBackToCameras", backToCameras, {
        enabled: () => useDirectorStore.getState().free,
    });
    useActionHandlerGroup(CAMERA_ACTIONS, (_id, args) => {
        const index = Number(args?.index);
        const camera = useView3dSceneStore.getState().cameras[index];
        if (camera) useCameraStore.getState().selectCamera(camera.id);
    });
    useActionHandler("view3dBack", () => backOut(options), {
        // Nothing to back out of: Esc is left alone
        enabled: () =>
            useCameraStore.getState().pickMode ||
            useFollowStore.getState().picking ||
            options.settingsOpen ||
            options.camerasOpen ||
            useFollowStore.getState().follow !== null ||
            document.fullscreenElement !== null,
    });
}
