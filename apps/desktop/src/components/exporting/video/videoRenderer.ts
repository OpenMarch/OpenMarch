import tolgee from "@/global/singletons/Tolgee";
import type { FieldViewFrom } from "@/field/fieldViewFrom";
import { FieldProperties } from "@openmarch/core";
import Marcher from "@/global/classes/Marcher";
import Page from "@/global/classes/Page";
import type { ResolverFrameSampler } from "@/timeline/timelineExport";
import type { AppearanceStepsByMarcherId } from "@/services/appearance/appearanceSteps";
import Measure from "@/global/classes/Measure";
import {
    loadBrandingLogo,
    OverlayOptions,
    OverlayPlacement,
    OverlayTimeline,
} from "./videoOverlay";
import { type VideoTheme } from "./videoTheme";
import type { OffFieldAt } from "@/cues/offField";
import {
    createVideoRenderContext,
    DEFAULT_FIELD_FRAMING,
    type FieldFraming,
    type VideoFieldItems,
    renderVideoFrame,
} from "./videoFrameRenderer";
import { encodeVideo, type VideoExportResult } from "./encodeVideo";

export type { VideoExportResult } from "./encodeVideo";

export interface VideoExportArgs {
    fieldProperties: FieldProperties;
    marchers: Marcher[];
    /** All pages of the show, sorted by order */
    sortedPages: Page[];
    /** Samples every marcher's position from the resolver at each frame */
    frameSampler: ResolverFrameSampler;
    /** Each marcher's appearance over the show, as the field draws it */
    appearanceSteps: AppearanceStepsByMarcherId | undefined;
    /** The decoded field image, or null when the show has none */
    backgroundImage: ImageBitmap | null;
    /** Raw bytes of the selected audio file */
    audioData: ArrayBuffer;
    /** Same offset that live playback applies (workspace setting) */
    audioOffsetSeconds: number;
    width: number;
    height: number;
    fps: number;
    /** App light/dark theme for letterbox background and overlays */
    videoTheme: VideoTheme;
    /** Pan/zoom for the field within the frame */
    fieldFraming?: FieldFraming;
    /** The side the field is seen from; the audience's by default (#1265) */
    viewFrom?: FieldViewFrom;
    /** Who's off the field (Visible cues, fork #1245): not drawn. Null for nobody. */
    offFieldAt?: OffFieldAt | null;
    /** The show's props, drawn at their size and turn (#1265) */
    items?: VideoFieldItems;
    /** When set, an info HUD (set, counts, measure, etc.) is drawn on each frame */
    overlay?: {
        options: OverlayOptions;
        measures: Measure[];
        placement: OverlayPlacement;
    };
    onProgress?: (fraction: number) => void;
    isCancelled?: () => boolean;
}

/** The show's length in seconds, from its pages; throws when there is nothing to export. */
export function showDurationSeconds(sortedPages: Page[]): number {
    if (sortedPages.length === 0)
        throw new Error(
            tolgee.t(
                "exportCoordinates.videoNoPages",
                "The show has no pages to export",
            ),
        );
    const lastPage = sortedPages[sortedPages.length - 1];
    const durationSeconds = lastPage.timestamp + lastPage.duration;
    if (durationSeconds <= 0)
        throw new Error(
            tolgee.t(
                "exportCoordinates.videoNoDuration",
                "The show has no duration to export",
            ),
        );
    return durationSeconds;
}

/**
 * Render the show to a video file (animation + synced audio).
 *
 * Frames are rendered through the new field off screen (`offscreenField.tsx`), at
 * full quality whatever the machine, from the same resolver as live playback.
 * Each frame is drawn synchronously and copied onto the export's 2D canvas with the
 * overlay and branding; `encodeVideo` captures and saves it with the audio.
 */
export async function exportVideo(
    args: VideoExportArgs,
): Promise<VideoExportResult> {
    const {
        sortedPages,
        width,
        height,
        fps,
        fieldFraming = DEFAULT_FIELD_FRAMING,
    } = args;
    const durationSeconds = showDurationSeconds(sortedPages);

    let renderContext: Awaited<
        ReturnType<typeof createVideoRenderContext>
    > | null = null;
    let brandingLogo: HTMLImageElement | null = null;
    const overlayTimeline = args.overlay
        ? new OverlayTimeline(sortedPages, args.overlay.measures)
        : null;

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
                renderContext = await createVideoRenderContext({
                    fieldProperties: args.fieldProperties,
                    marchers: args.marchers,
                    frameSampler: args.frameSampler,
                    appearanceSteps: args.appearanceSteps,
                    backgroundImage: args.backgroundImage,
                    width,
                    height,
                    viewFrom: args.viewFrom,
                    offFieldAt: args.offFieldAt,
                    items: args.items,
                });
                brandingLogo = await loadBrandingLogo(args.videoTheme);
            },
            renderFrame: (ctx, timeSeconds) => {
                if (!renderContext) return;
                renderVideoFrame({
                    ctx,
                    context: renderContext,
                    timeSeconds,
                    durationSeconds,
                    width,
                    height,
                    videoTheme: args.videoTheme,
                    fieldFraming,
                    overlayState:
                        overlayTimeline && args.overlay
                            ? overlayTimeline.getState(timeSeconds)
                            : undefined,
                    overlayOptions: args.overlay?.options,
                    overlayPlacement: args.overlay?.placement,
                    brandingLogo,
                });
            },
            dispose: () => renderContext?.dispose(),
        },
    });
}
