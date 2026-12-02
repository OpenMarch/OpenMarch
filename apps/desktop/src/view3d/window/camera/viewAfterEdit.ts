/**
 * What the 3D View does when the camera list changes while a camera is in
 * view (`CameraRig.tsx`), kept apart so it can be tested without a canvas:
 *
 * - `keep`: the camera in view is unchanged (another camera was edited, or
 *   the list was reordered). The view stays as it is, the eye button's
 *   choice and a head turn included.
 * - `chooseAgain`: its lens type changed. The view goes to it again, so it
 *   turns into the new lens.
 * - `becameOther`: it is new to the list or became another kind where the
 *   view is (Set to current view made a seat a saved view, or Add current
 *   view saved a picked seat). The view takes on its lens type.
 * - `edited`: anything else (a rename, a new eye width). The view keeps the
 *   eye button's choice.
 */
import type { CameraSeat } from "@/view3d/core/types";
import { cameraChanged, cameraLens } from "@/view3d/core/cameraList";

export type ViewAfterEdit = "keep" | "chooseAgain" | "becameOther" | "edited";

export function viewAfterEdit(
    before: CameraSeat | undefined,
    after: CameraSeat,
): ViewAfterEdit {
    if (!cameraChanged(before, after)) return "keep";
    if (!before) return "becameOther";
    if (cameraLens(before) !== cameraLens(after)) return "chooseAgain";
    if (before.kind !== after.kind) return "becameOther";
    return "edited";
}
