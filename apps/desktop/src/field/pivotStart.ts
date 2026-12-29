import { screenCellOf, shapeKeyAt } from "@/shapes/editor/pivotScreen";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import type { BoxPointKey } from "./editor/selectionPivot";

/**
 * Where a new selection's pivot starts (#1314): the spot last picked on the inspector's pivot
 * grid, the middle until one is. It's kept (`UiSettings.pivotStart`) as the spot of the selection
 * on screen, so a group's left stays its left however the field view is turned
 * (`fieldViewTurns.ts`); the grid and the field editor name spots by the field, so it's turned on
 * the way in and out.
 */
export const pivotStart = {
    get: (): BoxPointKey =>
        shapeKeyAt(
            viewAngle(),
            useUiSettingsStore.getState().uiSettings.pivotStart ?? "c",
        ),
    set: (key: BoxPointKey): void => {
        const { uiSettings, setUiSettings } = useUiSettingsStore.getState();
        const shown = screenCellOf(viewAngle(), key);
        if (uiSettings.pivotStart !== shown)
            setUiSettings({ ...uiSettings, pivotStart: shown });
    },
};

/** How far the field view is turned, in radians clockwise */
const viewAngle = (): number =>
    ((useUiSettingsStore.getState().uiSettings.fieldViewTurns ?? 0) * Math.PI) /
    2;
