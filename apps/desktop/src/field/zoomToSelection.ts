import { activeFieldEditor } from "@/field/editor/activeFieldEditor";
import { DOT_RADIUS } from "@/field/editor/hitTest";
import { frameView } from "@/field/editor/view";
import { fieldEditMode } from "@/field/editMode/fieldEditModeStore";
import { shownPoint, useFieldViewStore } from "./three/fieldView";
import { glideTo, glideToFit } from "./three/fieldNavigation";

/**
 * How far past the base zoom (100%) Zoom to selection goes, so one marcher or a tight group is
 * framed close but not at the field's greatest zoom.
 */
export const MAX_FRAME_ZOOM = 4;

/** Room around the selected dots for their outlines and drill numbers, in field units */
const DOT_ROOM = DOT_RADIUS * 3;

/** Why Zoom to selection can't run now: the Edit field mode holds the view still, or no 2D field is on screen */
export type ZoomToSelectionRefusal = "editField" | "noField";

/** Why Zoom to selection can't run, or null when it can (its key, button and palette entry) */
export function zoomToSelectionRefusal({
    editingField,
    fieldShown,
}: {
    editingField: boolean;
    fieldShown: boolean;
}): ZoomToSelectionRefusal | null {
    if (editingField) return "editField";
    if (!fieldShown) return "noField";
    return null;
}

/**
 * Zoom to selection (#443): glides the field to frame the selected marchers and props, with a
 * margin, as they're drawn now, the field turned or not. With nothing selected it glides to the
 * fit, as clicking the zoom percentage does. Never on its own: only the button, its key and the
 * palette move the view. The Edit field mode holds the view still, so it does nothing there.
 */
export function zoomToSelection(): void {
    if (fieldEditMode.isActive()) return;
    const box = activeFieldEditor()?.selectionBounds() ?? null;
    if (!box) {
        glideToFit();
        return;
    }
    const { width, height, zoom, panX, panY, baseZoom, field, turn } =
        useFieldViewStore.getState();
    // The box's corners where the field is drawn at its turn (at rest, where a turn under way
    // lands), and the box around them: the view frames the field as drawn
    const now = { width, height, zoom, panX, panY };
    const atRest = { ...now, field, turn };
    const corners = [
        shownPoint(atRest, box.left, box.top),
        shownPoint(atRest, box.right, box.top),
        shownPoint(atRest, box.left, box.bottom),
        shownPoint(atRest, box.right, box.bottom),
    ];
    const xs = corners.map((p) => p.x);
    const ys = corners.map((p) => p.y);
    glideTo(
        frameView(
            now,
            {
                left: Math.min(...xs) - DOT_ROOM,
                top: Math.min(...ys) - DOT_ROOM,
                right: Math.max(...xs) + DOT_ROOM,
                bottom: Math.max(...ys) + DOT_ROOM,
            },
            baseZoom * MAX_FRAME_ZOOM,
        ),
    );
}
