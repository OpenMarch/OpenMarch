import { describe, expect, it } from "vitest";
import type { CameraSeat } from "@/view3d/core/types";
import type { ViewCamera } from "@/view3d/core/cameraList";
import { viewAfterEdit } from "../viewAfterEdit";

/** What a camera-list edit does to the view at the camera in view. */

const pressBox: CameraSeat = {
    id: "pressBox",
    labelKey: "view3d.camera.pressBox",
    kind: "seat",
    position: [0, 14, 37],
    target: [0, 0, 0],
};

describe("viewAfterEdit", () => {
    it("keeps the view when another camera changed (a fresh copy of the same one)", () => {
        // The eye button's choice and a head turn stay.
        expect(viewAfterEdit(pressBox, { ...pressBox })).toBe("keep");
    });

    it("chooses the camera again when its lens type changed", () => {
        expect(viewAfterEdit(pressBox, { ...pressBox, lens: "eye" })).toBe(
            "chooseAgain",
        );
        expect(
            viewAfterEdit(
                { ...pressBox, lens: "eye" },
                { ...pressBox, lens: "camera" },
            ),
        ).toBe("chooseAgain");
    });

    it("keeps the eye button's choice on a rename or a new eye width", () => {
        expect(
            viewAfterEdit(pressBox, {
                ...pressBox,
                name: "Booth",
            } as ViewCamera),
        ).toBe("edited");
        expect(
            viewAfterEdit(
                { ...pressBox, lens: "eye" },
                { ...pressBox, lens: "eye", eyeWidthDeg: 90 },
            ),
        ).toBe("edited");
    });

    it("takes on the camera's lens when it became another kind or is new", () => {
        // Set to current view: the seat becomes a saved view, same lens.
        expect(viewAfterEdit(pressBox, { ...pressBox, kind: "saved" })).toBe(
            "becameOther",
        );
        // Add current view: the view is now a camera the list didn't have.
        expect(viewAfterEdit(undefined, pressBox)).toBe("becameOther");
    });
});
