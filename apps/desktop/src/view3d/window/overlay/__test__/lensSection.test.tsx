import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TolgeeProvider } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";
import type { ViewCamera } from "@/view3d/core/cameraList";
import { LensSection } from "../CameraSettings";
import { useCameraStore } from "../../camera/cameraStore";

/** The Lens section of a camera's settings: its type and how wide it sees. */

const camera = (
    kind: ViewCamera["kind"],
    extra: Partial<ViewCamera> = {},
): ViewCamera => ({
    id: "cam",
    labelKey: "view3d.camera.judges",
    kind,
    position: [0, 10, 20],
    target: [0, 0, 0],
    ...extra,
});

const show = (cam: ViewCamera) => {
    const edit = vi.fn();
    const setEyeWidth = vi.fn();
    render(
        <TolgeeProvider tolgee={tolgee}>
            <LensSection
                camera={cam}
                list={{ edit, setEyeWidth, eyeWidthDefault: 95 }}
                fovDeg={40}
                fovField={(key, options) => (
                    <span data-testid={`field-${key}`}>{options.value}</span>
                )}
                withFov={(fovDeg) => fovDeg}
            />
        </TolgeeProvider>,
    );
    const option = (value: string) =>
        screen.getByTestId(`view3d-camera-lens-type-${value}`);
    return { edit, setEyeWidth, option };
};

beforeAll(async () => {
    await tolgee.run();
});
afterEach(() => {
    cleanup();
    useCameraStore.setState({ eyeLensDrawable: true });
});

describe("LensSection", () => {
    it.each([
        ["seat", "camera"],
        ["floor", "camera"],
        ["topDown", "camera"],
        ["aerial", "camera"],
        ["saved", "camera"],
    ] as const)(
        "starts a %s camera on its automatic type (%s)",
        (kind, type) => {
            const { option } = show(camera(kind));
            expect(option(type).getAttribute("aria-checked")).toBe("true");
            // Nothing is greyed out: every camera can use either.
            expect(option("eye").hasAttribute("disabled")).toBe(false);
            expect(option("camera").hasAttribute("disabled")).toBe(false);
        },
    );

    it("stores a picked type, and stores none when the automatic one is picked", () => {
        const first = show(camera("floor"));
        fireEvent.click(first.option("eye"));
        expect(first.edit).toHaveBeenCalledWith({
            kind: "setLens",
            id: "cam",
            lens: "eye",
        });
        cleanup();
        const second = show(camera("floor", { lens: "eye" }));
        expect(second.option("eye").getAttribute("aria-checked")).toBe("true");
        fireEvent.click(second.option("camera"));
        expect(second.edit).toHaveBeenCalledWith({
            kind: "setLens",
            id: "cam",
            lens: null,
        });
    });

    it("lets a top-down camera use Human eye", () => {
        const { edit, option } = show(camera("topDown"));
        fireEvent.click(option("eye"));
        expect(edit).toHaveBeenCalledWith({
            kind: "setLens",
            id: "cam",
            lens: "eye",
        });
        // The picked type shows at once, with the eye's width.
        expect(option("eye").getAttribute("aria-checked")).toBe("true");
        expect(
            screen.getByTestId("view3d-camera-setting-eye-width"),
        ).toBeTruthy();
    });

    it("shows the eye's width for Human eye: the venue's, else the camera's own", () => {
        show(camera("seat", { lens: "eye" }));
        const field = screen.getByTestId(
            "view3d-camera-setting-eye-width",
        ) as HTMLInputElement;
        expect(field.value).toBe("95");
        // No focal length or vertical field of view for Human eye.
        expect(screen.queryByTestId("field-focal")).toBeNull();
        expect(screen.queryByTestId("field-fov")).toBeNull();
        cleanup();
        show(camera("seat", { lens: "eye", eyeWidthDeg: 120 }));
        expect(
            (
                screen.getByTestId(
                    "view3d-camera-setting-eye-width",
                ) as HTMLInputElement
            ).value,
        ).toBe("120");
    });

    it("saves a typed width", () => {
        const { setEyeWidth } = show(camera("seat", { lens: "eye" }));
        const field = screen.getByTestId("view3d-camera-setting-eye-width");
        fireEvent.focus(field);
        fireEvent.change(field, { target: { value: "80" } });
        fireEvent.keyDown(field, { key: "Enter" });
        fireEvent.blur(field);
        expect(setEyeWidth).toHaveBeenCalledWith("cam", 80);
    });

    it("greys the type and says why where Human eye can't be drawn", () => {
        useCameraStore.setState({ eyeLensDrawable: false });
        const { option } = show(camera("seat"));
        // The view shows Camera here, so the switch does too, with its fields.
        expect(option("camera").getAttribute("aria-checked")).toBe("true");
        expect(option("eye").hasAttribute("disabled")).toBe(true);
        expect(option("camera").hasAttribute("disabled")).toBe(true);
        expect(
            screen.getByTestId("view3d-camera-lens-type-reason").textContent,
        ).toMatch(/graphics acceleration/);
        expect(screen.getByTestId("field-focal")).toBeTruthy();
        cleanup();
        useCameraStore.setState({ eyeLensDrawable: true });
        show(camera("seat"));
        expect(
            screen.queryByTestId("view3d-camera-lens-type-reason"),
        ).toBeNull();
    });

    it("shows Camera's focal length and field of view as before", () => {
        show(camera("seat", { lens: "camera" }));
        expect(screen.getByTestId("field-focal")).toBeTruthy();
        expect(screen.getByTestId("field-fov").textContent).toBe("40");
        expect(
            screen.queryByTestId("view3d-camera-setting-eye-width"),
        ).toBeNull();
    });
});
