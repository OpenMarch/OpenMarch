import { useUiSettingsStore } from "@/stores/UiSettingsStore";

/**
 * How a path or a trail is drawn (the drawing bar's Pen | Pencil), kept in the UI settings
 * (`UiSettings.pathDrawWith`) so the choice is remembered:
 *
 * - Pen: a click places a corner, a press-and-drag a smooth point whose roundness follows the drag.
 * - Pencil: a press-and-drag draws the way freehand; on release the stroke becomes smooth points
 *   (`pencilPoints`), editable as the Pen's are. A click still places a corner.
 */
export type PathDrawWith = "pen" | "pencil";

/** How paths are drawn now, for code that reads it at event time */
export const pathDrawWithNow = (): PathDrawWith =>
    useUiSettingsStore.getState().uiSettings.pathDrawWith === "pencil"
        ? "pencil"
        : "pen";

/** How paths are drawn, re-rendering when it changes */
export const usePathDrawWith = (): PathDrawWith =>
    useUiSettingsStore((s) =>
        s.uiSettings.pathDrawWith === "pencil" ? "pencil" : "pen",
    );

/** Draws paths with `tool` from now on, and saves it */
export function setPathDrawWith(tool: PathDrawWith): void {
    const { uiSettings, setUiSettings } = useUiSettingsStore.getState();
    if (pathDrawWithNow() === tool) return;
    setUiSettings({ ...uiSettings, pathDrawWith: tool });
}
