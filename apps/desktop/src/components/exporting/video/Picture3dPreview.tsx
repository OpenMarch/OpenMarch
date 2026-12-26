import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslate } from "@tolgee/react";
import { probeWebGL } from "@/field/fieldQuality";
import { useShowCameras } from "@/hooks/queries/useShowCameras";
import { useVenueSettings } from "@/hooks/queries/useVenueSettings";
import {
    drawVideo3dPreview,
    type Picture3d,
    type Video3dExportArgs,
} from "./exportVideo3d";
import type { Quality3d } from "./PictureChoice";
import type { VideoTheme } from "./videoTheme";

/** Pixels the preview is drawn at; fewer without a graphics card, where a frame takes seconds. */
const SIZE = { width: 1280, height: 720 };
const SOFTWARE_SIZE = { width: 640, height: 360 };

/**
 * The first frame of a 3D video, in the Export video dialog: what the chosen camera films. Its
 * scene loads anew for each choice and goes away once the frame is drawn.
 */
export default function Picture3dPreview({
    picture,
    quality,
    beats,
    videoTheme,
    showVersion,
    paused,
}: {
    picture: Picture3d;
    quality: Quality3d;
    beats: Video3dExportArgs["beats"];
    videoTheme: VideoTheme;
    /** Draws the frame again when it changes, e.g. when the show's positions do */
    showVersion: number;
    /** An export is running: it has the 3D scene to itself */
    paused: boolean;
}) {
    const { t } = useTranslate();
    const queryClient = useQueryClient();
    const canvasRef = useRef<HTMLCanvasElement>(null);
    // The 3D View can stay open beside this dialog: its camera and venue changes show here too
    const cameras = useShowCameras();
    const venue = useVenueSettings();
    const loading = cameras.isPending || !venue.data;
    const key = JSON.stringify([
        picture,
        quality,
        videoTheme,
        showVersion,
        cameras.data,
        venue.data,
    ]);
    const [result, setResult] = useState<{ key: string; ok: boolean } | null>(
        null,
    );
    const settled = result?.key === key;

    useEffect(() => {
        if (loading || paused || settled) return;
        let cancelled = false;
        const frame = document.createElement("canvas");
        Object.assign(
            frame,
            probeWebGL().kind === "software" ? SOFTWARE_SIZE : SIZE,
        );
        drawVideo3dPreview(frame, {
            picture,
            quality,
            beats,
            queryClient,
            videoTheme,
            isCancelled: () => cancelled,
        }).then(
            () => {
                const canvas = canvasRef.current;
                if (cancelled || !canvas) return;
                canvas.width = frame.width;
                canvas.height = frame.height;
                canvas.getContext("2d")?.drawImage(frame, 0, 0);
                setResult({ key, ok: true });
            },
            (error: unknown) => {
                if (cancelled) return;
                console.error("The 3D video preview couldn't draw:", error);
                setResult({ key, ok: false });
            },
        );
        return () => {
            cancelled = true;
        };
    }, [
        loading,
        paused,
        settled,
        key,
        picture,
        quality,
        beats,
        queryClient,
        videoTheme,
    ]);

    const drawn = settled && result.ok;
    return (
        <div
            className="rounded-6 border-stroke text-body text-text/75 relative flex aspect-video w-full items-center justify-center overflow-hidden border"
            data-testid="video-3d-preview"
            data-drawn={drawn}
        >
            <canvas
                ref={canvasRef}
                className={`absolute inset-0 h-full w-full ${drawn ? "" : "invisible"}`}
            />
            {/* While an export runs, its own progress shows instead */}
            {!drawn &&
                !paused &&
                t(
                    settled
                        ? "exportCoordinates.drillChartPreviewUnavailable"
                        : "exportCoordinates.videoPreviewLoading",
                )}
        </div>
    );
}
