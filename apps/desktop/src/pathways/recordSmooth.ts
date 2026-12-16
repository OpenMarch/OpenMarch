/**
 * Record mode's Smooth / Exact switch (owner, 2026-12-03): whether a take is saved smooth, its line
 * with the wobble taken out and walked at one steady speed from start to end, or exact, as
 * dragged. Smooth by default; kept between shows.
 */
import { useUiSettingsStore } from "@/stores/UiSettingsStore";

export function useRecordSmooth(): boolean {
    return useUiSettingsStore((s) => s.uiSettings.recordSmooth) !== false;
}

export const storedRecordSmooth = (): boolean =>
    useUiSettingsStore.getState().uiSettings.recordSmooth !== false;

export function setRecordSmooth(smooth: boolean): void {
    const { uiSettings, setUiSettings } = useUiSettingsStore.getState();
    setUiSettings({ ...uiSettings, recordSmooth: smooth });
}
