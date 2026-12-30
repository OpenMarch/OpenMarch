import { z } from "zod";
import tolgee from "@/global/singletons/Tolgee";
import { db, schema } from "@/global/database/db";
import { withShowParam } from "@/commands/registry";
import { refuse } from "@/commands/runCommand";
import {
    DEFAULT_COORDINATE_SHEET_OPTIONS,
    DEFAULT_DRILL_CHART_OPTIONS,
    DEFAULT_VIDEO_OPTIONS,
    useExportOptionsStore,
    type CoordinateRoundingDenominator,
    type VideoFrameRate,
    type VideoResolutionLabel,
} from "@/components/exporting/exportOptionsStore";
import { defaultVideoResolution } from "@/components/exporting/video/exportSettings";
import { useAppDialogStore } from "@/stores/AppDialogStore";
import { useInputModeStore } from "@/stores/InputModeStore";
import { isWebBuild } from "@/utilities/webBuild";
import { getIsPlaying } from "@/stores/IsPlayingStore";
import { createAgentRequest } from "../agentRequestStore";
import { agentRefusal } from "../agentResults";
import {
    checkAgentParams,
    jsonSchemaOf,
    listingOf,
    type AgentToolSpec,
} from "../agentTool";
import { personRequestResultSchema, recheckShowRequest } from "./requestTools";

/**
 * File-writing export tools (council plan 2026-12-11, step 3; ADR 0022 amendment):
 * - `export_coordinate_sheets`
 * - `export_drill_charts`
 * - `export_video`
 *
 * Each tool validates its options and creates a person-confirm request. After a trusted click on
 * the request card, it fills the options into `exportOptionsStore` and opens the app's own Export
 * dialog on the matching tab so the person chooses where to save and clicks Export. No file is
 * ever written or rendered without the person.
 */

async function checkShowReadyForExport({
    minPages,
}: {
    readonly minPages: number;
}): Promise<string | null> {
    const [fieldProps, marchers, pages] = await Promise.all([
        db
            .select({ id: schema.field_properties.id })
            .from(schema.field_properties)
            .all(),
        db.select({ id: schema.marchers.id }).from(schema.marchers).all(),
        db.select({ id: schema.pages.id }).from(schema.pages).all(),
    ]);
    if (fieldProps.length === 0) {
        return tolgee.t("agents.refusals.exportMissingField");
    }
    if (marchers.length === 0) {
        return tolgee.t("agents.refusals.exportNoMarchers");
    }
    if (pages.length < minPages) {
        return tolgee.t("agents.refusals.exportTooFewPages", {
            min: minPages,
        });
    }
    return null;
}

// ---------------------------------------------------------------------------------------------
// export_coordinate_sheets

const roundingDenominatorSchema = z.union([
    z.literal(1),
    z.literal(2),
    z.literal(4),
    z.literal(8),
    z.literal(10),
]);

const exportCoordinateSheetsParams = z
    .object({
        include_measures: z
            .boolean()
            .optional()
            .describe("Include measure numbers on each coordinate sheet."),
        abbreviate: z
            .boolean()
            .optional()
            .describe(
                "Abbreviate coordinate descriptions (automatically true when quarter_pages is true).",
            ),
        use_xy_headers: z
            .boolean()
            .optional()
            .describe(
                "Use X / Y headers instead of side-to-side / front-to-back.",
            ),
        quarter_pages: z
            .boolean()
            .optional()
            .describe("Format coordinate sheets as quarter-page layouts."),
        organize_by_section: z
            .boolean()
            .optional()
            .describe(
                "Organize exported coordinate sheets into folders by section.",
            ),
        rounding_denominator: roundingDenominatorSchema
            .optional()
            .describe(
                "Step rounding denominator: 1 (whole), 2 (half), 4 (quarter), 8 (eighth), or 10 (tenth).",
            ),
    })
    .strict();

const exportOutput = personRequestResultSchema();

async function preflightExport(
    show: { readonly id: string } | null,
    minPages: number,
) {
    if (!show) {
        return refuse("no_show_open", tolgee.t("agents.refusals.noShowOpen"));
    }
    if (getIsPlaying()) {
        return refuse("playing", tolgee.t("commands.refusals.playing"));
    }
    const notReady = await checkShowReadyForExport({ minPages });
    return notReady ? refuse("not_ready", notReady) : null;
}

async function runExportCoordinateSheets(
    args: Record<string, unknown>,
    agent: string,
    requester: string,
    show: { readonly id: string } | null,
) {
    const parsed = checkAgentParams(exportCoordinateSheetsParams, args);
    if ("refusal" in parsed) return { result: parsed.refusal };
    const opts = parsed.data;
    if (opts.quarter_pages === true && opts.abbreviate === false) {
        return {
            result: agentRefusal(
                refuse(
                    "invalid_params",
                    tolgee.t("agents.refusals.quarterPagesTerse"),
                    {
                        param: "abbreviate",
                        expected:
                            "true (or omitted) when quarter_pages is true",
                    },
                ),
            ),
        };
    }
    const refusal = await preflightExport(show, 1);
    if (refusal || !show) return { result: refusal! };

    const quarterPages =
        opts.quarter_pages ?? DEFAULT_COORDINATE_SHEET_OPTIONS.quarterPages;
    const resolved = {
        includeMeasures:
            opts.include_measures ??
            DEFAULT_COORDINATE_SHEET_OPTIONS.includeMeasures,
        isTerse: quarterPages
            ? true
            : (opts.abbreviate ?? DEFAULT_COORDINATE_SHEET_OPTIONS.isTerse),
        useXY: opts.use_xy_headers ?? DEFAULT_COORDINATE_SHEET_OPTIONS.useXY,
        quarterPages,
        organizeBySection:
            opts.organize_by_section ??
            DEFAULT_COORDINATE_SHEET_OPTIONS.organizeBySection,
        roundingDenominator: (opts.rounding_denominator ??
            DEFAULT_COORDINATE_SHEET_OPTIONS.roundingDenominator) as CoordinateRoundingDenominator,
    };

    const summaryParts: string[] = [];
    if (resolved.quarterPages)
        summaryParts.push(tolgee.t("exportCoordinates.quarterPageLayout"));
    if (resolved.organizeBySection)
        summaryParts.push(tolgee.t("exportCoordinates.organizeBySection"));
    if (resolved.useXY)
        summaryParts.push(tolgee.t("exportCoordinates.useXYHeaders"));

    const created = createAgentRequest({
        tool: "export_coordinate_sheets",
        agent,
        requester,
        titleKey: "agents.request.export.coordinateSheetsTitle",
        detailKey: "agents.request.export.detail",
        ...(summaryParts.length > 0
            ? { detailItems: [summaryParts.join(" · ")] }
            : {}),
        confirmLabelKey: "agents.request.export.confirm",
        recheck: () => recheckShowRequest(show.id, { disallowPlaying: true }),
        execute: () => {
            const store = useExportOptionsStore.getState();
            store.reset();
            store.setCoordinateSheetOptions(resolved);
            useAppDialogStore.getState().openExport("coordinate-sheets");
            return {
                ok: true,
                tab: "coordinate-sheets",
                options: {
                    include_measures: resolved.includeMeasures,
                    abbreviate: resolved.isTerse,
                    use_xy_headers: resolved.useXY,
                    quarter_pages: resolved.quarterPages,
                    organize_by_section: resolved.organizeBySection,
                    rounding_denominator: resolved.roundingDenominator,
                },
                summary: tolgee.t("agents.tools.exportCoordinateSheets.done"),
            };
        },
    });

    if (!created.ok) return { result: created.refusal };
    return {
        result: {
            ok: true,
            status: "waiting_for_person",
            request_id: created.id,
            summary: tolgee.t("agents.tools.exportCoordinateSheets.waiting"),
        },
    };
}

function exportCoordinateSheetsTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "export_coordinate_sheets",
            titleKey: "agents.tools.exportCoordinateSheets.title",
            descriptionKey: "agents.tools.exportCoordinateSheets.description",
            input: withShowParam(
                jsonSchemaOf(exportCoordinateSheetsParams, "input"),
            ),
            output: exportOutput,
            readOnly: false,
            destructive: false,
            idempotent: true,
        }),
        output: exportOutput,
        takesShow: true,
        requiresPerson: true,
        run: (args, { agent, requester, show }) =>
            runExportCoordinateSheets(args, agent, requester, show),
    };
}

// ---------------------------------------------------------------------------------------------
// export_drill_charts

const exportDrillChartsParams = z
    .object({
        individual_charts: z
            .boolean()
            .optional()
            .describe(
                "True to export one PDF per performer; false (default) for a single overview PDF.",
            ),
        include_notes_appendix: z
            .boolean()
            .optional()
            .describe("Include a page notes appendix in the exported PDF."),
        view_from: z
            .enum(["audience", "performer"])
            .optional()
            .describe("Field perspective for the exported drill charts."),
    })
    .strict();

async function runExportDrillCharts(
    args: Record<string, unknown>,
    agent: string,
    requester: string,
    show: { readonly id: string } | null,
) {
    const parsed = checkAgentParams(exportDrillChartsParams, args);
    if ("refusal" in parsed) return { result: parsed.refusal };
    const refusal = await preflightExport(show, 2);
    if (refusal || !show) return { result: refusal! };

    const opts = parsed.data;
    const individualCharts =
        opts.individual_charts ?? DEFAULT_DRILL_CHART_OPTIONS.individualCharts;
    const includeNotesAppendix =
        opts.include_notes_appendix ??
        DEFAULT_DRILL_CHART_OPTIONS.includeNotesAppendix;
    const chartKind = individualCharts ? "individual" : "overview";
    const viewFrom =
        opts.view_from ?? DEFAULT_DRILL_CHART_OPTIONS.viewFromByKind[chartKind];

    const summaryParts = [
        individualCharts
            ? tolgee.t("exportCoordinates.individualCharts")
            : tolgee.t("agents.request.export.overviewChart"),
        viewFrom === "performer"
            ? tolgee.t("exportCoordinates.viewFromPerformers")
            : tolgee.t("exportCoordinates.viewFromAudience"),
    ];

    const created = createAgentRequest({
        tool: "export_drill_charts",
        agent,
        requester,
        titleKey: "agents.request.export.drillChartsTitle",
        detailKey: "agents.request.export.detail",
        detailItems: [summaryParts.join(" · ")],
        confirmLabelKey: "agents.request.export.confirm",
        recheck: () => recheckShowRequest(show.id, { disallowPlaying: true }),
        execute: () => {
            const store = useExportOptionsStore.getState();
            store.reset();
            store.setDrillChartOptions({
                individualCharts,
                includeNotesAppendix,
            });
            store.setDrillChartViewFrom(chartKind, viewFrom);
            useAppDialogStore.getState().openExport("drill-charts");
            return {
                ok: true,
                tab: "drill-charts",
                options: {
                    individual_charts: individualCharts,
                    include_notes_appendix: includeNotesAppendix,
                    view_from: viewFrom,
                },
                summary: tolgee.t("agents.tools.exportDrillCharts.done"),
            };
        },
    });

    if (!created.ok) return { result: created.refusal };
    return {
        result: {
            ok: true,
            status: "waiting_for_person",
            request_id: created.id,
            summary: tolgee.t("agents.tools.exportDrillCharts.waiting"),
        },
    };
}

function exportDrillChartsTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "export_drill_charts",
            titleKey: "agents.tools.exportDrillCharts.title",
            descriptionKey: "agents.tools.exportDrillCharts.description",
            input: withShowParam(
                jsonSchemaOf(exportDrillChartsParams, "input"),
            ),
            output: exportOutput,
            readOnly: false,
            destructive: false,
            idempotent: true,
        }),
        output: exportOutput,
        takesShow: true,
        requiresPerson: true,
        run: (args, { agent, requester, show }) =>
            runExportDrillCharts(args, agent, requester, show),
    };
}

// ---------------------------------------------------------------------------------------------
// export_video

const exportVideoParams = z
    .object({
        resolution: z
            .enum(["720p", "1080p", "4K"])
            .optional()
            .describe("Video resolution: 720p, 1080p, or 4K."),
        frame_rate: z
            .union([z.literal(30), z.literal(60)])
            .optional()
            .describe("Video frame rate in frames per second: 30 or 60."),
        background: z
            .enum(["light", "dark"])
            .optional()
            .describe("Video field background theme: light or dark."),
        view_from: z
            .enum(["audience", "performer"])
            .optional()
            .describe("Field perspective for the exported video."),
        show_set_counts: z
            .boolean()
            .optional()
            .describe("Show set and count labels in the video overlay."),
        show_measures: z
            .boolean()
            .optional()
            .describe("Show measure numbers in the video overlay."),
        show_tempo: z
            .boolean()
            .optional()
            .describe("Show current tempo in the video overlay."),
        show_clock: z
            .boolean()
            .optional()
            .describe("Show elapsed time in the video overlay."),
    })
    .strict();

async function runExportVideo(
    args: Record<string, unknown>,
    agent: string,
    requester: string,
    show: { readonly id: string } | null,
) {
    const parsed = checkAgentParams(exportVideoParams, args);
    if ("refusal" in parsed) return { result: parsed.refusal };
    const refusal = await preflightExport(show, 2);
    if (refusal || !show) return { result: refusal! };

    const opts = parsed.data;
    // Left out, the person's own default for this device: 720p on the web or in touch mode,
    // 1080p otherwise. The dialog keeps "no choice" (null) so it shows that default itself.
    const resolution: VideoResolutionLabel =
        opts.resolution ??
        (defaultVideoResolution(
            isWebBuild,
            useInputModeStore.getState().mode === "touch",
        ) as VideoResolutionLabel);
    const frameRate: VideoFrameRate =
        opts.frame_rate ?? DEFAULT_VIDEO_OPTIONS.frameRate;
    const viewFrom = opts.view_from ?? DEFAULT_VIDEO_OPTIONS.viewFrom;
    const showSetCounts =
        opts.show_set_counts ?? DEFAULT_VIDEO_OPTIONS.showSetCounts;
    const showMeasures =
        opts.show_measures ?? DEFAULT_VIDEO_OPTIONS.showMeasures;
    const showTempo = opts.show_tempo ?? DEFAULT_VIDEO_OPTIONS.showTempo;
    const showClock = opts.show_clock ?? DEFAULT_VIDEO_OPTIONS.showClock;

    const summaryParts = [
        resolution,
        tolgee.t("exportCoordinates.videoFrameRateValue", { fps: frameRate }),
        viewFrom === "performer"
            ? tolgee.t("exportCoordinates.viewFromPerformers")
            : tolgee.t("exportCoordinates.viewFromAudience"),
    ];

    const created = createAgentRequest({
        tool: "export_video",
        agent,
        requester,
        titleKey: "agents.request.export.videoTitle",
        detailKey: "agents.request.export.detail",
        detailItems: [summaryParts.join(" · ")],
        confirmLabelKey: "agents.request.export.confirm",
        recheck: () => recheckShowRequest(show.id, { disallowPlaying: true }),
        execute: () => {
            const store = useExportOptionsStore.getState();
            store.reset();
            store.setVideoOptions({
                resolution: opts.resolution ?? null,
                frameRate,
                videoTheme: opts.background ?? null,
                viewFrom,
                showSetCounts,
                showMeasures,
                showTempo,
                showClock,
            });
            // These options are the 2D field's; `reset` keeps the camera chosen last
            store.setVideoPicture({ kind: "field" });
            useAppDialogStore.getState().openExport("video");
            return {
                ok: true,
                tab: "video",
                options: {
                    resolution,
                    frame_rate: frameRate,
                    ...(opts.background ? { background: opts.background } : {}),
                    view_from: viewFrom,
                    show_set_counts: showSetCounts,
                    show_measures: showMeasures,
                    show_tempo: showTempo,
                    show_clock: showClock,
                },
                summary: tolgee.t("agents.tools.exportVideo.done"),
            };
        },
    });

    if (!created.ok) return { result: created.refusal };
    return {
        result: {
            ok: true,
            status: "waiting_for_person",
            request_id: created.id,
            summary: tolgee.t("agents.tools.exportVideo.waiting"),
        },
    };
}

function exportVideoTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "export_video",
            titleKey: "agents.tools.exportVideo.title",
            descriptionKey: "agents.tools.exportVideo.description",
            input: withShowParam(jsonSchemaOf(exportVideoParams, "input")),
            output: exportOutput,
            readOnly: false,
            destructive: false,
            idempotent: true,
        }),
        output: exportOutput,
        takesShow: true,
        requiresPerson: true,
        run: (args, { agent, requester, show }) =>
            runExportVideo(args, agent, requester, show),
    };
}

/** The file-export tools (`export_coordinate_sheets`, `export_drill_charts`, `export_video`). */
export function exportTools(): AgentToolSpec[] {
    return [
        exportCoordinateSheetsTool(),
        exportDrillChartsTool(),
        exportVideoTool(),
    ];
}
