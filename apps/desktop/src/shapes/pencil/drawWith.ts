import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import { useActionHandler } from "@/shortcuts/useActionHandler";

/**
 * Pen | Pencil: how a path, a trail or a Line shape is drawn, one choice for all of them, kept in
 * the UI settings (`UiSettings.drawWith`) so it's remembered:
 *
 * - Pen: points placed by clicking. A drag makes a smooth point (the path pen), or draws a straight
 *   line (the Line and Curve tools).
 * - Pencil: a drag draws freehand; the stroke becomes smooth points (`pencilPoints`), editable as
 *   any other points. A click still places a point.
 */
export type DrawWith = "pen" | "pencil";

/** How things are drawn now, for code that reads it at event time */
export const drawWithNow = (): DrawWith =>
    useUiSettingsStore.getState().uiSettings.drawWith === "pencil"
        ? "pencil"
        : "pen";

/** How things are drawn, re-rendering when it changes */
export const useDrawWith = (): DrawWith =>
    useUiSettingsStore((s) =>
        s.uiSettings.drawWith === "pencil" ? "pencil" : "pen",
    );

/** Draws with `tool` from now on, and saves it */
export function setDrawWith(tool: DrawWith): void {
    const { uiSettings, setUiSettings } = useUiSettingsStore.getState();
    if (drawWithNow() === tool) return;
    setUiSettings({ ...uiSettings, drawWith: tool });
}

/** The commands the Pen | Pencil buttons run, so the palette and a custom key reach them too */
export function useDrawWithActions(): void {
    useActionHandler("drawWithPen", () => setDrawWith("pen"));
    useActionHandler("drawWithPencil", () => setDrawWith("pencil"));
}
