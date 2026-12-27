// cspell:words hfov
import { render } from "@testing-library/react";
import { PerspectiveCamera } from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ViewCamera } from "@/view3d/window/sceneStore";
import { useView3dSceneStore } from "@/view3d/window/sceneStore";
import { useCameraStore } from "@/view3d/window/camera/cameraStore";
import { seatLens } from "@/view3d/window/camera/seatLens";
import ExportCamera from "../ExportCamera";

const three = vi.hoisted(() => ({
    camera: null as unknown,
    frame: null as (() => void) | null,
}));
vi.mock("@react-three/fiber", async (original) => ({
    ...(await original<object>()),
    useThree: (pick: (state: unknown) => unknown) =>
        pick({ camera: three.camera, size: { width: 1920, height: 1080 } }),
    useFrame: (frame: () => void) => (three.frame = frame),
}));
vi.mock("@/view3d/window/cinema/subjectPoints", () => ({
    useCinemaContext: () => ({}),
}));

// Where the camera stands isn't what's tested here
vi.mock("@/view3d/window/cinema/transitionPose", async (original) => ({
    ...(await original<object>()),
    transitionPose: () => null,
}));

const PRESS_BOX = {
    id: "pressBox",
    kind: "seat",
    labelKey: "pressBox",
    position: [0, 14, 36],
    target: [0, 10, -30],
    fovDeg: 40,
    lens: "eye",
    eyeWidthDeg: 90,
    focus: { fStop: 2.8, on: { kind: "distance", meters: 20 } },
} as unknown as ViewCamera;

describe("ExportCamera", () => {
    beforeEach(() => {
        three.camera = new PerspectiveCamera();
        useView3dSceneStore.setState({ cameras: [] });
        useCameraStore.setState({ eyeLens: false, focus: null });
    });

    it("films through the camera's lens once the venue's cameras have loaded", () => {
        render(
            <ExportCamera shot={{ kind: "camera", cameraId: "pressBox" }} />,
        );
        // The scene draws while it loads, before it has any cameras
        three.frame!();
        expect(useCameraStore.getState().eyeLens).toBe(false);

        useView3dSceneStore.setState({ cameras: [PRESS_BOX] });
        three.frame!();
        expect(useCameraStore.getState().eyeLens).toBe(true);
        expect(useCameraStore.getState().focus).toEqual(PRESS_BOX.focus);
        expect(seatLens.hfovDeg).toBe(90);
    });
});
