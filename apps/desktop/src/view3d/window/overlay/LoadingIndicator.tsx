/**
 * Unobtrusive loading pill shown in the 3D View overlay while the venue kit,
 * crowd, animated performer models and full-resolution field details stream in
 * behind the immediate interactive scene.
 *
 * `pointer-events-none` so it never blocks orbiting, clicking or playback, and
 * disappears as soon as every progressive stage has settled.
 */
import { CircleNotchIcon } from "@phosphor-icons/react";
import { useTranslate } from "@tolgee/react";
import {
    isSceneSettled,
    useView3dSceneStore,
    type View3dLoadingState,
} from "../sceneStore";

export type LoadingStage =
    | "field"
    | "venueAndPerformers"
    | "venue"
    | "performers"
    | "crowd"
    | "details";

export interface LoadingSummary {
    stage: LoadingStage;
    key: string;
    /** Progress fraction in `(0, 1)`. */
    progress: number;
}

/**
 * Pure summary of which progressive stage the 3D View is currently loading,
 * or null once everything has settled.
 */
export function loadingSummary(
    loading: View3dLoadingState,
): LoadingSummary | null {
    if (isSceneSettled(loading)) return null;

    const completed =
        (loading.fieldReady ? 1 : 0) +
        (loading.venueReady ? 1 : 0) +
        (loading.crowdReady ? 1 : 0) +
        (loading.performersReady ? 1 : 0) +
        (loading.performersFullReady ? 1 : 0) +
        (loading.fieldDetailReady ? 1 : 0);
    const progress = Math.max(0.12, Math.min(0.95, completed / 6));

    if (!loading.fieldReady) {
        return { stage: "field", key: "view3d.loading.field", progress };
    }
    if (!loading.venueReady && !loading.performersReady) {
        return {
            stage: "venueAndPerformers",
            key: "view3d.loading.venueAndPerformers",
            progress,
        };
    }
    if (!loading.venueReady) {
        return { stage: "venue", key: "view3d.loading.venue", progress };
    }
    if (!loading.performersReady) {
        return {
            stage: "performers",
            key: "view3d.loading.performers",
            progress,
        };
    }
    if (!loading.crowdReady) {
        return { stage: "crowd", key: "view3d.loading.crowd", progress };
    }
    return { stage: "details", key: "view3d.loading.details", progress };
}

export function LoadingIndicator() {
    const { t } = useTranslate();
    const loading = useView3dSceneStore((s) => s.loading);
    const summary = loadingSummary(loading);
    if (!summary) return null;

    const label = t(summary.key);
    const pct = Math.round(summary.progress * 100);

    return (
        <div
            role="status"
            aria-live="off"
            data-testid="view3d-loading-indicator"
            data-stage={summary.stage}
            className="border-stroke bg-modal backdrop-blur-32 rounded-6 shadow-modal text-text pointer-events-none flex min-w-180 flex-col gap-6 border px-12 py-8"
        >
            <div className="flex items-center gap-8">
                <CircleNotchIcon
                    size={16}
                    aria-hidden
                    className="text-accent shrink-0 motion-safe:animate-spin"
                />
                <span className="text-sub font-medium whitespace-nowrap">
                    {label}
                </span>
            </div>
            <div
                role="progressbar"
                aria-label={label}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={pct}
                className="bg-text/10 h-4 w-full overflow-hidden rounded-full"
            >
                <div
                    className="bg-accent h-full rounded-full motion-safe:transition-[width] motion-safe:duration-150"
                    style={{ width: `${pct}%` }}
                />
            </div>
        </div>
    );
}
