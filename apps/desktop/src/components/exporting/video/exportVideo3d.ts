import type { QueryClient } from "@tanstack/react-query";
import Page from "@/global/classes/Page";
import { cameraCutsQueryOptions } from "@/hooks/queries/useCameraCuts";
import { allItemsQueryOptions } from "@/hooks/queries/useItems";
import { timedCuts } from "@/cameraLane/cameraLaneModel";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import { hiddenPropsOf } from "@/view3d/sync/protocol";
import type { ExportShot } from "@/view3d/export/ExportCamera";
import type { OffscreenScene } from "@/view3d/export/offscreenScene";
import { encodeVideo, type VideoExportResult } from "./encodeVideo";
import { showDurationSeconds } from "./videoRenderer";
import { drawBranding, loadBrandingLogo } from "./videoOverlay";
import type { VideoTheme } from "./videoTheme";

/** What a 3D export films (fork #1522). */
export type Picture3d =
    | { readonly kind: "director" }
    | { readonly kind: "camera"; readonly cameraId: string };

/** What a 3D picture is drawn from, for the video and for its preview. */
interface Picture3dArgs {
    picture: Picture3d;
    /** As the live 3D View draws it, or everything at full detail */
    quality: "draft" | "full";
    /** The show's counts, which the cuts are placed on */
    beats: readonly { id: number; timestamp: number }[];
    /** The editor's: the scene reads the show from its cache */
    queryClient: QueryClient;
    width: number;
    height: number;
    /** For the corner branding, as on the 2D export */
    videoTheme: VideoTheme;
    isCancelled?: () => boolean;
}

export interface Video3dExportArgs extends Picture3dArgs {
    /** All pages of the show, sorted by order */
    sortedPages: Page[];
    /** Raw bytes of the selected audio file */
    audioData: ArrayBuffer;
    audioOffsetSeconds: number;
    fps: number;
    onProgress?: (fraction: number) => void;
    /** The scene starts loading (true), then is ready and frames are drawn (false) */
    onLoading?: (loading: boolean) => void;
    /**
     * Some direction changes didn't fit in the graphics memory, so their performers snap in
     * this video: `count` of the `total` the show plays, so far. Called as the count grows.
     */
    onNoRoom?: (count: number, total: number) => void;
}

/** The lane's cuts with their show times. */
async function directorShot(
    queryClient: QueryClient,
    beats: Video3dExportArgs["beats"],
): Promise<ExportShot> {
    const cuts = await queryClient.fetchQuery(cameraCutsQueryOptions());
    return { kind: "cuts", cuts: timedCuts(cuts, beats) };
}

/** Opens the scene that films `picture`. Its `ready` says when it can be drawn. */
async function openPicture(args: Picture3dArgs): Promise<OffscreenScene> {
    const shot: ExportShot =
        args.picture.kind === "director"
            ? await directorShot(args.queryClient, args.beats)
            : { kind: "camera", cameraId: args.picture.cameraId };
    // The 3D View's code loads only when a 3D picture is drawn
    const { createOffscreenScene } =
        await import("@/view3d/export/offscreenScene");
    return createOffscreenScene({
        width: args.width,
        height: args.height,
        queryClient: args.queryClient,
        shot,
        isCancelled: args.isCancelled,
        quality: args.quality,
        hiddenItemIds: new Set(
            hiddenPropsOf(
                useUiSettingsStore.getState().uiSettings.hiddenPropIds,
                await args.queryClient.fetchQuery(allItemsQueryOptions()),
            ).hiddenItemIds,
        ),
    });
}

/**
 * Draws the first frame of the video `exportVideo3d` would make onto `canvas`, at its size. The
 * scene goes away again afterwards: a big show's takes graphics memory the export needs.
 */
export async function drawVideo3dPreview(
    canvas: HTMLCanvasElement,
    args: Omit<Picture3dArgs, "width" | "height">,
): Promise<void> {
    const { width, height } = canvas;
    const scene = await openPicture({ ...args, width, height });
    try {
        await scene.ready;
        await scene.prepare(0);
        const logo = await loadBrandingLogo(args.videoTheme);
        const ctx = canvas.getContext("2d");
        if (!ctx || args.isCancelled?.()) return;
        scene.draw(0);
        ctx.drawImage(scene.canvas, 0, 0, width, height);
        drawBranding(ctx, logo, width, height, args.videoTheme);
    } finally {
        scene.dispose();
    }
}

/**
 * Renders the show as the 3D View films it to a video file (fork #1522): the Director cameras
 * lane's cuts and transitions, or one camera throughout. The scene is drawn off screen inside the
 * editor (`offscreenScene.tsx`), one frame per video frame at its show time, then copied onto the
 * export's 2D canvas with the corner branding; `encodeVideo` adds the audio and saves it.
 */
// eslint-disable-next-line max-lines-per-function -- the frame source keeps loading, drawing and timing together
export async function exportVideo3d(
    args: Video3dExportArgs,
): Promise<VideoExportResult> {
    const { width, height, fps } = args;
    const durationSeconds = showDurationSeconds(args.sortedPages);
    let scene: OffscreenScene | null = null;
    let brandingLogo: HTMLImageElement | null = null;
    // How long loading and drawing took, for the log line at the end
    const timing = {
        started: 0,
        ready: 0,
        drawMs: 0,
        frames: 0,
        // waiting for each frame's direction changes to be built
        buildMs: 0,
    };
    const noRoom = new Set<string>();

    return encodeVideo({
        durationSeconds,
        width,
        height,
        fps,
        audioData: args.audioData,
        audioOffsetSeconds: args.audioOffsetSeconds,
        onProgress: args.onProgress,
        isCancelled: args.isCancelled,
        source: {
            prepare: async () => {
                args.onLoading?.(true);
                timing.started = performance.now();
                scene = await openPicture(args);
                await scene.ready;
                brandingLogo = await loadBrandingLogo(args.videoTheme);
                args.onLoading?.(false);
                timing.ready = performance.now();
            },
            renderFrame: async (ctx, timeSeconds) => {
                if (!scene) return;
                // the direction changes this frame and the next few counts play, built first
                const built = performance.now();
                const frame = await scene.prepare(timeSeconds * 1000);
                timing.buildMs += performance.now() - built;
                if (frame.noRoom.some((row) => !noRoom.has(row))) {
                    for (const row of frame.noRoom) noRoom.add(row);
                    args.onNoRoom?.(noRoom.size, frame.total);
                }
                const start = performance.now();
                scene.draw(timeSeconds * 1000);
                ctx.drawImage(scene.canvas, 0, 0, width, height);
                timing.drawMs += performance.now() - start;
                timing.frames++;
                drawBranding(ctx, brandingLogo, width, height, args.videoTheme);
            },
            dispose: () => {
                scene?.dispose();
                if (timing.frames === 0) return;
                const total =
                    (performance.now() - timing.ready) / timing.frames;
                // eslint-disable-next-line no-console -- how long a 3D export takes, for reports
                console.info(
                    `3D video export: scene ready in ${Math.round((timing.ready - timing.started) / 1000)} s; ` +
                        `${timing.frames} frames, ${Math.round(timing.drawMs / timing.frames)} ms drawing, ` +
                        `${Math.round(timing.buildMs / timing.frames)} ms building direction changes and ` +
                        `${Math.round(total)} ms in all per frame`,
                );
            },
        },
    });
}
