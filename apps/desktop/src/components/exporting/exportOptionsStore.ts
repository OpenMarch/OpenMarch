import { create } from "zustand";
import type { FieldViewFrom } from "@/field/fieldViewFrom";
import { isWebBuild } from "@/utilities/webBuild";
import {
    defaultVideoFrameRate,
    type VideoResolution,
} from "./video/exportSettings";
import {
    DEFAULT_FIELD_FRAMING,
    type FieldFraming,
} from "./video/videoFrameRenderer";
import {
    DEFAULT_OVERLAY_PLACEMENT,
    type OverlayPlacement,
} from "./video/videoOverlay";
import type { VideoTheme } from "./video/videoTheme";
import type { VideoPicture } from "./video/PictureChoice";

/**
 * Shared option state for the Export dialog's three file-export tabs (coordinate sheets, drill
 * charts, video). Only the user-configurable options live here — modal open state stays in
 * `AppDialogStore`, and progress/rendering/export handlers stay inside `ExportCoordinatesModal`.
 * This lets an agent pre-fill export options before the person approves opening the dialog to
 * choose where to save.
 *
 * A tab's options last while the person is on it, as when each tab held its own state: leaving a
 * tab resets its options (`resetTab`, from `AppDialogStore.setExportTab`), and closing Export
 * resets them all (fork #1654). The video's picture stays, so whoever closes Export to change a
 * camera comes back to it. Opening another show loads the window anew, and this store with it.
 */

export type CoordinateRoundingDenominator = 1 | 2 | 4 | 8 | 10;
export type VideoResolutionLabel = VideoResolution["label"];
export type VideoFrameRate = 30 | 60;

export interface CoordinateSheetExportOptions {
    readonly isTerse: boolean;
    readonly includeMeasures: boolean;
    readonly useXY: boolean;
    readonly roundingDenominator: CoordinateRoundingDenominator;
    readonly organizeBySection: boolean;
    readonly quarterPages: boolean;
}

export interface DrillChartExportOptions {
    readonly individualCharts: boolean;
    readonly includeNotesAppendix: boolean;
    readonly viewFromByKind: Readonly<
        Record<"individual" | "overview", FieldViewFrom>
    >;
}

export interface VideoExportOptions {
    /** Null means use the device default (720p on web/touch, 1080p on desktop). */
    readonly resolution: VideoResolutionLabel | null;
    readonly frameRate: VideoFrameRate;
    /** Null means follow the app's current theme. */
    readonly videoTheme: VideoTheme | null;
    readonly showSetCounts: boolean;
    readonly showMeasures: boolean;
    readonly showTempo: boolean;
    readonly showClock: boolean;
    readonly placement: OverlayPlacement;
    readonly fieldFraming: FieldFraming;
    readonly viewFrom: FieldViewFrom;
}

export const DEFAULT_COORDINATE_SHEET_OPTIONS: CoordinateSheetExportOptions = {
    isTerse: false,
    includeMeasures: true,
    useXY: false,
    roundingDenominator: 4,
    organizeBySection: false,
    quarterPages: false,
};

export const DEFAULT_DRILL_CHART_OPTIONS: DrillChartExportOptions = {
    individualCharts: false,
    includeNotesAppendix: true,
    // A performer reads their own chart, so individual charts start in the performers' view;
    // the full-field chart in the audience's (#1268).
    viewFromByKind: { individual: "performer", overview: "audience" },
};

export const DEFAULT_VIDEO_OPTIONS: VideoExportOptions = {
    resolution: null,
    frameRate: defaultVideoFrameRate(isWebBuild) as VideoFrameRate,
    videoTheme: null,
    showSetCounts: true,
    showMeasures: true,
    showTempo: false,
    showClock: true,
    placement: DEFAULT_OVERLAY_PLACEMENT,
    fieldFraming: DEFAULT_FIELD_FRAMING,
    // The video follows the whole show, so it starts in the audience's view (#1265).
    viewFrom: "audience",
};

interface ExportOptionsStoreState {
    coordinateSheets: CoordinateSheetExportOptions;
    drillCharts: DrillChartExportOptions;
    video: VideoExportOptions;
    /** What the video shows. The camera may be gone since: `availablePicture` */
    videoPicture: VideoPicture;
    setCoordinateSheetOptions: (
        patch: Partial<CoordinateSheetExportOptions>,
    ) => void;
    setDrillChartOptions: (patch: Partial<DrillChartExportOptions>) => void;
    setDrillChartViewFrom: (
        kind: "individual" | "overview",
        viewFrom: FieldViewFrom,
    ) => void;
    setVideoOptions: (patch: Partial<VideoExportOptions>) => void;
    setVideoPicture: (picture: VideoPicture) => void;
    setVideoFieldFraming: (
        next: FieldFraming | ((current: FieldFraming) => FieldFraming),
    ) => void;
    reset: () => void;
    /** Resets one tab's options to their defaults; Mobile has none */
    resetTab: (tab: string) => void;
}

export const useExportOptionsStore = create<ExportOptionsStoreState>((set) => ({
    coordinateSheets: DEFAULT_COORDINATE_SHEET_OPTIONS,
    drillCharts: DEFAULT_DRILL_CHART_OPTIONS,
    video: DEFAULT_VIDEO_OPTIONS,
    videoPicture: { kind: "field" },

    setCoordinateSheetOptions: (patch) =>
        set((state) => {
            const next = { ...state.coordinateSheets, ...patch };
            // Quarter-page layout always abbreviates coordinate descriptions.
            if (next.quarterPages) next.isTerse = true;
            return { coordinateSheets: next };
        }),

    setDrillChartOptions: (patch) =>
        set((state) => ({
            drillCharts: {
                ...state.drillCharts,
                ...patch,
                viewFromByKind: patch.viewFromByKind
                    ? {
                          ...state.drillCharts.viewFromByKind,
                          ...patch.viewFromByKind,
                      }
                    : state.drillCharts.viewFromByKind,
            },
        })),

    setDrillChartViewFrom: (kind, viewFrom) =>
        set((state) => ({
            drillCharts: {
                ...state.drillCharts,
                viewFromByKind: {
                    ...state.drillCharts.viewFromByKind,
                    [kind]: viewFrom,
                },
            },
        })),

    setVideoOptions: (patch) =>
        set((state) => ({
            video: { ...state.video, ...patch },
        })),

    setVideoPicture: (picture) => set({ videoPicture: picture }),

    setVideoFieldFraming: (next) =>
        set((state) => ({
            video: {
                ...state.video,
                fieldFraming:
                    typeof next === "function"
                        ? next(state.video.fieldFraming)
                        : next,
            },
        })),

    reset: () =>
        set({
            coordinateSheets: DEFAULT_COORDINATE_SHEET_OPTIONS,
            drillCharts: DEFAULT_DRILL_CHART_OPTIONS,
            video: DEFAULT_VIDEO_OPTIONS,
        }),

    resetTab: (tab) => {
        if (tab === "coordinate-sheets")
            set({ coordinateSheets: DEFAULT_COORDINATE_SHEET_OPTIONS });
        else if (tab === "drill-charts")
            set({ drillCharts: DEFAULT_DRILL_CHART_OPTIONS });
        else if (tab === "video") set({ video: DEFAULT_VIDEO_OPTIONS });
    },
}));
