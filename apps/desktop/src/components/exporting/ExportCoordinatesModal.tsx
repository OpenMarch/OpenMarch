/* eslint-disable no-control-regex */
import { reportMilestone, sizeBucket } from "@/analytics/usageEvents";
import { useAudioOffsetSeconds } from "@/tempo/audioOffset";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import MarcherCoordinateSheetPreview from "./MarcherCoordinateSheet";
import {
    allSectionAppearancesQueryOptions,
    allTagAppearancesQueryOptions,
    fieldPropertiesQueryOptions,
    marcherIdsForAllTagIdsQueryOptions,
    tagAppearanceByPageIdMapQueryOptions,
} from "@/hooks/queries";
import { buildMarcherAppearancesByPageId } from "./utils/exportAppearances";
import {
    drillChartWorkerCount,
    makeDrillChartFiles,
} from "./utils/drillChartFiles";
import { findExportCodeError } from "./utils/exportCodeError";
import { loadExportFonts } from "./utils/exportFonts";
import { useShowTexts } from "./useShowTexts";
import { useWebExport } from "./useWebExport";
import {
    buildCoordinateSheets,
    coordinateSheetHeaders,
    coordinateSheetTexts,
    coordinateSheetMarchers,
} from "./utils/coordinateSheets";
import {
    marchersWithoutPositions,
    readExportPositions,
    type PagePositionMap,
} from "./utils/exportPagePositions";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@openmarch/ui";
import { MoonIcon, SunIcon } from "@phosphor-icons/react";
import InfoTip from "@/components/ui/InfoTip";
import * as ToggleGroup from "@radix-ui/react-toggle-group";
import {
    Button,
    Checkbox,
    Select,
    SelectContent,
    SelectItem,
    SelectTriggerButton,
    Slider,
} from "@openmarch/ui";
import * as Form from "@radix-ui/react-form";
import { toast } from "sonner";
import { ACTION_TOAST_DURATION_MS } from "@/components/ui/toastDurations";
import { useTimingObjects } from "@/hooks";
import { Tabs, TabsList, TabContent, TabItem } from "@openmarch/ui";
import MovesPastEndWarning from "./MovesPastEndWarning";
import { useAppDialogStore, type ExportTab } from "@/stores/AppDialogStore";
import { coordinateRoundingOptions } from "../../config/exportOptions";
import "../../styles/shimmer.css";
import { T } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";
import { formatFixed } from "@/utilities/formatLocale";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { allMarchersQueryOptions } from "@/hooks/queries/useMarchers";
import { assert } from "@/utilities/utils";
import {
    prepareDrillCharts,
    type DrillCharts,
    getFieldImageForExport,
    getFieldPropertiesImage,
} from "./utils/svg-generator";
import { convertFieldImageForPdf } from "./utils/fieldImageForPdf";
import { useFieldImage } from "@/view3d/window/useFieldImage";
import { useMarcherAppearanceSteps } from "@/hooks/useMarcherAppearanceSteps";
import { NoWebGLError } from "@/field/fieldQuality";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import { useShallow } from "zustand/react/shallow";
import { notesHtmlToPlainText, truncateHtmlNotes } from "@/utilities/notesText";
import Constants from "@/global/Constants";
import { db } from "@/global/database/db";
import { useVenueCameraNames } from "@/cameraLane/useVenueCameraNames";
import PictureChoice, {
    availablePicture,
    QualityChoice,
    type Quality3d,
} from "./video/PictureChoice";
import { exportVideo3d } from "./video/exportVideo3d";
import { cameraCutsQueryOptions } from "@/hooks/queries/useCameraCuts";
import { showEndTime } from "@/timeline/timeMap";
import {
    readExportSnapshot,
    ResolverFrameSampler,
} from "@/timeline/timelineExport";
import { useTimelineResolverStore } from "@/timeline/timelineStore";
import AudioFile from "@/global/classes/AudioFile";
import { exportVideo } from "./video/videoRenderer";
import {
    OverlayOptions,
    OverlayState,
    OverlayTimeline,
} from "./video/videoOverlay";
import OverlayPreview from "./video/OverlayPreview";
import Picture3dPreview from "./video/Picture3dPreview";
import ViewFromChoice, { EXPORT_TOGGLE_ITEM_CLASS } from "./ViewFromChoice";
import DrillChartPreview from "./DrillChartPreview";
import { useOffFieldAt } from "@/cues/useFieldPresence";
import { useShowFieldItems } from "@/hooks/useShowFieldItems";
import type { SilentVideoReason } from "./video/encodeVideo";
import type { VideoTheme } from "./video/videoTheme";
import {
    clampFieldFraming,
    createVideoRenderContext,
    DEFAULT_FIELD_FRAMING,
    MAX_FIELD_OFFSET,
    MAX_FIELD_SCALE,
    MIN_FIELD_OFFSET,
    MIN_FIELD_SCALE,
    type VideoRenderContext,
} from "./video/videoFrameRenderer";
import {
    useExportOptionsStore,
    type CoordinateRoundingDenominator,
    type VideoFrameRate,
    type VideoResolutionLabel,
} from "./exportOptionsStore";
import { useTheme } from "@/context/ThemeContext";
import { useSidebarModalStore } from "@/stores/SidebarModalStore";
import { MobileExportModalContents } from "@/components/mobile/MobileExportModal";
import WebMobileUnavailable from "@/components/mobile/WebMobileUnavailable";
import { isWebBuild } from "@/utilities/webBuild";
import { WEB_CHANNELS } from "../../../web/protocol";
import { isSignInEnabled } from "@/global/auth/constants";
import { useIsTouchMode } from "@/stores/InputModeStore";
import { hasOpfs, isAppleTouchDevice } from "@/utilities/device";
import {
    defaultVideoResolution,
    keepScreenAwake,
    useEncodingSupport,
    videoResolutionsFor,
    type EncodingSupport,
} from "./video/exportSettings";
import { formatList } from "@/utilities/formatList";
import {
    liveTotal,
    useLiveProgressStore,
} from "@/view3d/window/performers/liveProgressStore";

/** The error message `readExportPositions` throws when the show changed mid-export (P7.7). */
const showChangedMessage = () =>
    tolgee.t("exportCoordinates.showChangedDuringExport");

/**
 * Warns when a marcher has no positions at all: its quarter sheets are left out and its full
 * sheet is empty (before P7.7 a quarter-sheet export aborted instead).
 */
function warnMarchersWithoutPositions(
    marchers: readonly { id: number; drill_number: string }[],
    positions: Pick<PagePositionMap, "marcherPagesByMarcher">,
) {
    const missing = marchersWithoutPositions(marchers, positions);
    if (missing.length === 0) return;
    const drillNumbers = formatList(missing.map((m) => m.drill_number));
    console.warn(`Coordinate sheets: no positions for ${drillNumbers}`);
    toast.warning(
        tolgee.t("exportCoordinates.marchersWithoutPositions", {
            drillNumbers,
        }),
    );
}

/**
 * If an export stopped because the web build couldn't load its code, says so and returns true.
 * After an update, only a reload can fix it.
 */
function toastExportCodeError(error: unknown): boolean {
    const codeError = findExportCodeError(error);
    if (!codeError) return false;
    if (codeError.reason === "offline")
        toast.error(tolgee.t("exportCoordinates.webOffline"));
    else
        toast.error(tolgee.t("exportCoordinates.webUpdated"), {
            duration: ACTION_TOAST_DURATION_MS,
            action: {
                label: tolgee.t("titlebar.reload"),
                onClick: () => window.location.reload(),
            },
        });
    return true;
}

/** Says why the drill charts stopped. */
function toastDrillChartsFailed(error: unknown) {
    if (toastExportCodeError(error)) return;
    toast.error(
        tolgee.t("exportCoordinates.pdfExportFailed", {
            error:
                error instanceof Error
                    ? error.message
                    : tolgee.t("exportCoordinates.unknownError"),
        }),
    );
}

const startDrillChartExport = async () =>
    window.electron.export.createExportDirectory(
        await window.electron.getCurrentFilename(),
        await convertFieldImageForPdf(await getFieldPropertiesImage()),
    );

const mobileExportScreenshotUrls = [2, 3, 4, 5].map(
    (index) => `https://assets.openmarch.com/desktop/mobile-wipe/${index}.webp`,
);

// eslint-disable-next-line max-lines-per-function
function CoordinateSheetExport() {
    const {
        isTerse,
        includeMeasures,
        useXY,
        roundingDenominator,
        organizeBySection,
        quarterPages,
    } = useExportOptionsStore((s) => s.coordinateSheets);
    const setCoordinateSheetOptions = useExportOptionsStore(
        (s) => s.setCoordinateSheetOptions,
    );
    const setIsTerse = (next: boolean) =>
        setCoordinateSheetOptions({ isTerse: next });
    const setIncludeMeasures = (next: boolean) =>
        setCoordinateSheetOptions({ includeMeasures: next });
    const setUseXY = (next: boolean) =>
        setCoordinateSheetOptions({ useXY: next });
    const setRoundingDenominator = (next: CoordinateRoundingDenominator) =>
        setCoordinateSheetOptions({ roundingDenominator: next });
    const setOrganizeBySection = (next: boolean) =>
        setCoordinateSheetOptions({ organizeBySection: next });
    const setQuarterPages = (next: boolean) =>
        setCoordinateSheetOptions({ quarterPages: next });
    const { data: marchers, isSuccess: marchersLoaded } = useQuery(
        allMarchersQueryOptions(),
    );
    const { pages } = useTimingObjects();
    const { data: fieldProperties } = useQuery(fieldPropertiesQueryOptions());
    const [isLoading, setIsLoading] = useState(false);
    const [progress, setProgress] = useState(0);
    const [currentStep, setCurrentStep] = useState("");
    const isCancelled = useRef(false);
    const { filesToSave, offerFiles, dropFiles, hasChanged, optionsLocked } =
        useWebExport({
            tab: "coordinate-sheets",
            madeFrom: JSON.stringify([
                isTerse,
                includeMeasures,
                useXY,
                roundingDenominator,
                organizeBySection,
                quarterPages,
                pages.map((page) => page.id),
            ]),
            isExporting: isLoading,
            isCancelled,
        });
    // Closing the dialog also stops the PDFs still being made
    useEffect(() => {
        if (!isWebBuild) return;
        return () => {
            void window.electron.invoke(WEB_CHANNELS.cancelCoordinateSheets);
        };
    }, []);
    const showTexts = useShowTexts();
    const t = tolgee.t;

    // eslint-disable-next-line max-lines-per-function
    const handleExport = useCallback(async () => {
        setIsLoading(true);
        setProgress(0);
        dropFiles();

        // Fun marching band phrases that rotate during export
        const funPhrases = [
            t("exportCoordinates.funPhrase.0"),
            t("exportCoordinates.funPhrase.1"),
            t("exportCoordinates.funPhrase.2"),
            t("exportCoordinates.funPhrase.3"),
            t("exportCoordinates.funPhrase.4"),
            t("exportCoordinates.funPhrase.5"),
        ];

        let currentPhraseIndex = 0;
        let phraseInterval: NodeJS.Timeout;

        // Start rotating phrases every 2 seconds
        const startPhraseRotation = () => {
            setCurrentStep(funPhrases[currentPhraseIndex]);
            phraseInterval = setInterval(() => {
                currentPhraseIndex =
                    (currentPhraseIndex + 1) % funPhrases.length;
                setCurrentStep(funPhrases[currentPhraseIndex]);
            }, 2000);
        };

        const stopPhraseRotation = () => {
            if (phraseInterval) {
                clearInterval(phraseInterval);
            }
        };

        if (!fieldProperties) {
            toast.error(t("exportCoordinates.fieldPropertiesRequired"));
            setIsLoading(false);
            return;
        }

        if (!marchersLoaded) {
            setIsLoading(true);
            return;
        }

        try {
            isCancelled.current = false;
            startPhraseRotation();
            setProgress(5);

            // The web fetches the export's code now, and stops here if it can't
            if (isWebBuild)
                await window.electron.invoke(
                    WEB_CHANNELS.prepareCoordinateSheets,
                );

            // Read positions first, before the pauses below: samples the resolver at each
            // page's end beat and checks that `pages` and `marchers` match that snapshot (P7.7)
            const positions = await readExportPositions({
                db,
                rendered: { pages, marchers },
                showChangedMessage: showChangedMessage(),
            });

            // Simulate more granular progress updates
            await new Promise((resolve) => setTimeout(resolve, 500));
            if (isCancelled.current)
                throw new Error(t("exportCoordinates.cancelledByUser"));
            setProgress(15);

            const processedMarchers = coordinateSheetMarchers(marchers);

            await new Promise((resolve) => setTimeout(resolve, 300));
            if (isCancelled.current)
                throw new Error(t("exportCoordinates.cancelledByUser"));
            setProgress(25);

            // Check for cancellation
            if (isCancelled.current) {
                throw new Error(t("exportCoordinates.cancelledByUser"));
            }

            // Generate coordinate sheets with progress tracking
            setProgress(35);
            await new Promise((resolve) => setTimeout(resolve, 200));
            if (isCancelled.current)
                throw new Error(t("exportCoordinates.cancelledByUser"));

            warnMarchersWithoutPositions(processedMarchers, positions);

            const groupedSheets = buildCoordinateSheets({
                marchers: processedMarchers,
                pages,
                positions,
                fieldProperties,
                options: {
                    quarterPages,
                    terse: isTerse,
                    includeMeasures,
                    useXY,
                    roundingDenominator,
                },
                t,
            });

            // Nobody stands on any page: there's nothing to print
            if (groupedSheets.length === 0)
                throw new Error(t("exportCoordinates.noMarcherPages"));

            const headers = coordinateSheetHeaders({ quarterPages, useXY }, t);
            const showName = await window.electron.getCurrentFilename();
            // Text Helvetica can't draw (other scripts) needs the Noto pieces
            const fonts = await loadExportFonts(
                coordinateSheetTexts(groupedSheets, headers, showName),
                showTexts ?? [],
            );

            // Closed while the fonts were loading
            if (isWebBuild && isCancelled.current)
                throw new Error(t("exportCoordinates.cancelledByUser"));

            // Continue with fun phrases during PDF generation
            setProgress(85);

            const pdfGenerationPromise = window.electron.export.pdf({
                sheets: groupedSheets,
                organizeBySection,
                quarterPages,
                includeMeasures,
                headers,
                showName,
                fonts,
            });

            // Simulate smooth progress during PDF generation
            const progressInterval = setInterval(() => {
                setProgress((prev) => {
                    if (prev < 95) {
                        return prev + 1;
                    }
                    return prev;
                });
            }, 100);

            const result = await pdfGenerationPromise.finally(() =>
                clearInterval(progressInterval),
            );

            // Closed while the PDFs were made
            if (isWebBuild && isCancelled.current)
                throw new Error(t("exportCoordinates.cancelledByUser"));
            if (!result.success) {
                if (result.cancelled) {
                    // User cancelled the export dialog - don't show error
                    return;
                }
                throw new Error(result.error);
            }

            // Pages added from the dialog aren't in the sheets
            if (isWebBuild && hasChanged())
                throw new Error(showChangedMessage());

            setProgress(100);
            setCurrentStep(t("exportCoordinates.exportComplete"));
            reportMilestone("export finished", {
                kind: "coordinate_sheets",
                marchers: sizeBucket(processedMarchers.length),
            });

            // The web keeps the files until the person taps Save
            if (isWebBuild) {
                offerFiles({
                    exportDir: result.path,
                    count: result.files ?? 1,
                });
                return;
            }

            toast.success(
                t("exportCoordinates.coordinateSheetsExported", {
                    count: processedMarchers.length,
                }),
                {
                    duration: ACTION_TOAST_DURATION_MS,
                    action: {
                        label: t("exportCoordinates.showInFolder"),
                        onClick: async () => {
                            const error =
                                await window.electron.openExportDirectory(
                                    result.path,
                                );
                            if (error) {
                                toast.error(
                                    t(
                                        "exportCoordinates.openExportDirectoryError",
                                        { error },
                                    ),
                                );
                            }
                        },
                    },
                },
            );
        } catch (error) {
            console.error("Export error:", error);
            if (!isCancelled.current)
                reportMilestone("export failed", { kind: "coordinate_sheets" });
            setCurrentStep(t("exportCoordinates.exportFailed"));
            if (!toastExportCodeError(error))
                toast.error(
                    t("exportCoordinates.exportFailedToast", {
                        error:
                            error instanceof Error
                                ? error.message
                                : t("exportCoordinates.unknownError"),
                    }),
                );
        } finally {
            stopPhraseRotation();
            // Keep the completed state visible for a moment before hiding
            setTimeout(() => {
                setIsLoading(false);
                setProgress(0);
                setCurrentStep("");
            }, 1500);
        }
    }, [
        t,
        fieldProperties,
        marchersLoaded,
        marchers,
        pages,
        quarterPages,
        organizeBySection,
        roundingDenominator,
        isTerse,
        useXY,
        includeMeasures,
        showTexts,
        dropFiles,
        offerFiles,
        hasChanged,
    ]);

    return (
        <div className="flex flex-col gap-16">
            <Form.Root className="grid grid-cols-2 gap-y-24">
                <Form.Field
                    name="includeMeasures"
                    className="flex w-full items-center gap-12"
                >
                    <Form.Control asChild>
                        <Checkbox
                            checked={includeMeasures}
                            disabled={optionsLocked}
                            onCheckedChange={(checked: boolean) =>
                                setIncludeMeasures(checked)
                            }
                        />
                    </Form.Control>
                    <Form.Label className="text-body">
                        <T keyName="exportCoordinates.includeMeasures" />
                    </Form.Label>
                </Form.Field>

                <Form.Field
                    name="abbreviateCoordinateDescriptions"
                    className="flex w-full items-center gap-12"
                >
                    <Form.Control asChild>
                        <Checkbox
                            checked={isTerse || quarterPages}
                            disabled={quarterPages || optionsLocked}
                            onCheckedChange={(checked: boolean) => {
                                setIsTerse(checked);
                            }}
                        />
                    </Form.Control>
                    <Form.Label className="text-body">
                        <T keyName="exportCoordinates.abbreviateCoordinateDescriptions" />
                    </Form.Label>
                </Form.Field>

                <Form.Field
                    name="useXYHeaders"
                    className="flex w-full items-center gap-12"
                >
                    <Form.Control asChild>
                        <Checkbox
                            checked={useXY}
                            disabled={optionsLocked}
                            onCheckedChange={(checked: boolean) =>
                                setUseXY(checked)
                            }
                        />
                    </Form.Control>
                    <Form.Label className="text-body">
                        <T keyName="exportCoordinates.useXYHeaders" />
                    </Form.Label>
                </Form.Field>

                <Form.Field
                    name="quarterPageLayout"
                    className="flex w-full items-center gap-12"
                >
                    <Form.Control asChild>
                        <Checkbox
                            checked={quarterPages}
                            disabled={optionsLocked}
                            onCheckedChange={(checked: boolean) => {
                                checked && setIsTerse(checked);
                                setQuarterPages(checked);
                            }}
                        />
                    </Form.Control>
                    <Form.Label className="text-body">
                        <T keyName="exportCoordinates.quarterPageLayout" />
                    </Form.Label>
                </Form.Field>

                <Form.Field
                    name="organizeBySection"
                    className="flex w-full items-center gap-12"
                >
                    <Form.Control asChild>
                        <Checkbox
                            checked={organizeBySection}
                            disabled={optionsLocked}
                            onCheckedChange={(checked: boolean) =>
                                setOrganizeBySection(checked)
                            }
                        />
                    </Form.Control>
                    <Form.Label className="text-body">
                        <T keyName="exportCoordinates.organizeBySection" />
                    </Form.Label>

                    <InfoTip
                        side="top"
                        contentClassName="z-[100000] p-16"
                        content={
                            <T keyName="exportCoordinates.organizeBySectionHint" />
                        }
                    />
                </Form.Field>

                <Form.Field
                    name="roundingDenominator"
                    className="flex w-full items-center justify-between gap-12"
                >
                    <Form.Label className="text-body">
                        <T keyName="exportCoordinates.roundingDenominator" />
                    </Form.Label>
                    <Select
                        value={roundingDenominator.toString()}
                        disabled={optionsLocked}
                        onValueChange={(value: string) =>
                            setRoundingDenominator(
                                parseInt(
                                    value,
                                ) as CoordinateRoundingDenominator,
                            )
                        }
                    >
                        <SelectTriggerButton
                            label={
                                coordinateRoundingOptions.find(
                                    (opt) => opt.value === roundingDenominator,
                                )?.label ||
                                t("exportCoordinates.selectRoundingDenominator")
                            }
                            className="w-[16rem] whitespace-nowrap"
                        />
                        <SelectContent>
                            {coordinateRoundingOptions.map((option) => (
                                <SelectItem
                                    key={option.value}
                                    value={option.value.toString()}
                                >
                                    {option.label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </Form.Field>
            </Form.Root>

            {/* Preview Section */}
            <div className="flex flex-col gap-8">
                <div className="flex w-full items-center justify-between">
                    <h5 className="text-h5">
                        <T keyName="exportCoordinates.preview" />
                    </h5>
                </div>
                <div className="rounded-6 mx-2 max-h-[28vh] overflow-auto border border-gray-200 bg-white text-black">
                    <MarcherCoordinateSheetPreview
                        terse={isTerse}
                        includeMeasures={includeMeasures}
                        useXY={useXY}
                        roundingDenominator={roundingDenominator || 4}
                    />
                </div>
            </div>

            {/* Export Button */}
            <div className="flex w-full justify-end gap-8">
                <Button
                    size="compact"
                    onClick={handleExport}
                    disabled={isLoading || !marchersLoaded}
                >
                    {isLoading ? (
                        <T keyName="exportCoordinates.exporting" />
                    ) : (
                        <T keyName="exportCoordinates.export" />
                    )}
                </Button>
                <DialogClose>
                    <Button
                        size="compact"
                        variant="secondary"
                        onClick={() => (isCancelled.current = true)}
                    >
                        <T keyName="exportCoordinates.cancel" />
                    </Button>
                </DialogClose>
            </div>

            {filesToSave && (
                <WebFinishedExport
                    files={filesToSave}
                    text={COORDINATE_SHEETS_TEXT}
                />
            )}

            {/* Progress Bar */}
            {isLoading && (
                <div className="flex flex-col gap-8">
                    {/* Status Text */}
                    <div className="flex flex-col gap-4">
                        {/* Fun phrase */}
                        <div className="flex items-center justify-between">
                            <span className="text-body text-text/75">
                                {currentStep}
                            </span>
                            <span className="text-sub text-text/60">
                                {Math.round(progress)}%
                            </span>
                        </div>
                    </div>

                    {/* Progress Bar Container */}
                    <div className="relative h-8 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700">
                        {/* Background Progress Bar */}
                        <div
                            className="bg-accent absolute top-0 left-0 h-full rounded-full transition-all duration-500 ease-out"
                            style={{
                                width: `${progress}%`,
                                transform: `translateX(${progress < 100 ? "0" : "0"})`,
                            }}
                        />

                        {/* Animated Shimmer Effect */}
                        <div
                            className="absolute top-0 left-0 h-full w-full rounded-full bg-gradient-to-r from-transparent via-white/20 to-transparent"
                            style={{
                                animation:
                                    progress > 0 && progress < 100
                                        ? "shimmer 2s infinite"
                                        : "none",
                                transform: "translateX(-100%)",
                            }}
                        />
                    </div>
                </div>
            )}
        </div>
    );
}

// eslint-disable-next-line max-lines-per-function
function DrillChartExport() {
    const { pages, beats } = useTimingObjects()!;
    // Who's off the field on each page (Visible cues), left out of the charts
    const offFieldAt = useOffFieldAt();
    // The props, drawn at their size and turn as on the field (#1589)
    const showItems = useShowFieldItems(beats);
    const chartItems = useMemo(
        () =>
            !showItems.isLoading && !showItems.hasError
                ? { data: showItems.data, labels: showItems.labels }
                : undefined,
        [
            showItems.isLoading,
            showItems.hasError,
            showItems.data,
            showItems.labels,
        ],
    );
    const showTexts = useShowTexts();
    const { data: fieldProperties } = useQuery(fieldPropertiesQueryOptions());
    const { data: marchers, isSuccess: marchersLoaded } = useQuery(
        allMarchersQueryOptions(),
    );
    const { data: sectionAppearances } = useQuery(
        allSectionAppearancesQueryOptions(),
    );
    const { data: marcherIdsByTagId } = useQuery(
        marcherIdsForAllTagIdsQueryOptions(),
    );
    const { data: allTagAppearances } = useQuery(
        allTagAppearancesQueryOptions(),
    );
    const { data: tagAppearanceIdsByPageId } = useQuery(
        tagAppearanceByPageIdMapQueryOptions(),
    );
    const uiSettings = useUiSettingsStore(
        useShallow((s) => ({
            gridLines: s.uiSettings.gridLines,
            halfLines: s.uiSettings.halfLines,
        })),
    );

    const marcherAppearancesByPageId = useMemo(() => {
        if (
            !fieldProperties ||
            !marchers?.length ||
            !sectionAppearances ||
            !marcherIdsByTagId ||
            !allTagAppearances ||
            !tagAppearanceIdsByPageId
        ) {
            return undefined;
        }

        return buildMarcherAppearancesByPageId({
            sortedPages: pages,
            marchers,
            sectionAppearances,
            marcherIdsByTagId,
            allTagAppearances,
            tagAppearanceIdsByPageId,
            fieldProperties,
        });
    }, [
        fieldProperties,
        marchers,
        sectionAppearances,
        marcherIdsByTagId,
        allTagAppearances,
        tagAppearanceIdsByPageId,
        pages,
    ]);

    // Loading bar
    const [isLoading, setIsLoading] = useState(false);
    const isCancelled = useRef(false);
    const [progress, setProgress] = useState(0);
    const [currentStep, setCurrentStep] = useState("");

    const t = tolgee.t;

    // Export options (shared in exportOptionsStore so agents can pre-fill before the person exports)
    const { individualCharts, includeNotesAppendix, viewFromByKind } =
        useExportOptionsStore((s) => s.drillCharts);
    const setDrillChartOptions = useExportOptionsStore(
        (s) => s.setDrillChartOptions,
    );
    const setDrillChartViewFrom = useExportOptionsStore(
        (s) => s.setDrillChartViewFrom,
    );
    const setIndividualCharts = (next: boolean) =>
        setDrillChartOptions({ individualCharts: next });
    const setIncludeNotesAppendix = (next: boolean) =>
        setDrillChartOptions({ includeNotesAppendix: next });
    const chartKind = individualCharts ? "individual" : "overview";
    const viewFrom = viewFromByKind[chartKind];

    const { filesToSave, offerFiles, dropFiles, hasChanged, optionsLocked } =
        useWebExport({
            tab: "drill-charts",
            madeFrom: JSON.stringify([
                individualCharts,
                includeNotesAppendix,
                viewFrom,
                pages.map((page) => page.id),
            ]),
            isExporting: isLoading,
            isCancelled,
        });

    /**
     * Exports the charts as a PDF file for each marcher or a single overview PDF.
     * Throws when no PDF was made, with the reason as the message.
     */
    const exportDrillCharts = useCallback(
        async (charts: DrillCharts, exportName: string, exportDir: string) => {
            if (!marchersLoaded) {
                throw new Error(t("exportCoordinates.marchersNotLoaded"));
            }
            const exportPages = pages.map((page) => {
                if (!page.notes) return page;

                // Truncate HTML while preserving formatting tags
                const truncatedHtml = truncateHtmlNotes(
                    page.notes,
                    Constants.PageNotesExportMaxLines,
                    Constants.PageNotesExportCharLimit,
                );

                return {
                    ...page,
                    notes: truncatedHtml,
                };
            });

            const notesAppendixPages = includeNotesAppendix
                ? pages
                      .filter(
                          (page) =>
                              notesHtmlToPlainText(page.notes ?? "").trim()
                                  .length > 0,
                      )
                      .map((page) => ({
                          pageName: page.name,
                          // Preserve rich-text HTML so the main process can
                          // convert it to markdown-like text for the appendix.
                          notes: page.notes ?? "",
                      }))
                : [];

            // Fonts for text Helvetica can't draw (Japanese, Chinese, Korean, Thai,
            // Greek, Cyrillic, most of Central Europe), loaded once for the export
            const fonts = await loadExportFonts(
                [
                    exportName,
                    ...marchers.map((marcher) => marcher.drill_number),
                    ...exportPages.flatMap((page) => [
                        page.name,
                        page.notes ?? "",
                    ]),
                    ...notesAppendixPages.map((entry) => entry.notes),
                    ...charts.texts(),
                ],
                showTexts ?? [],
            );

            // One PDF per marcher, or one combined "MAIN" chart. Throws when the combined
            // chart fails, at the first save error, or when no individual chart was made,
            // so the export shows as failed
            let attempted = 0;
            return await makeDrillChartFiles({
                count: charts.count,
                // The web build draws several on workers at once; Electron's main process
                // draws one at a time
                concurrency: isWebBuild ? drillChartWorkerCount() : 1,
                individualCharts,
                // Index i is always marchers[i]. A marcher missing a position on some page
                // has no pages here: skip its PDF rather than draw an incomplete one
                skipReason: (marcher) => {
                    if (charts.isComplete(marcher)) return undefined;
                    console.warn(
                        `Drill charts: no positions for ${marchers[marcher]?.drill_number ?? ""} on every page; skipped`,
                    );
                    return t("exportCoordinates.marcherPositionsMissing");
                },
                makePdf: async (marcher) => {
                    // Drawn here and let go once its PDF is made: a large show's charts don't
                    // fit in the web editor's memory together
                    const { svgPages, coords } = charts.draw(marcher);
                    return await window.electron.export.generateDocForMarcher({
                        svgPages,
                        drillNumber: individualCharts
                            ? marchers[marcher].drill_number
                            : "MAIN",
                        marcherCoordinates: coords,
                        pages: exportPages,
                        notesAppendixPages:
                            includeNotesAppendix && notesAppendixPages.length
                                ? notesAppendixPages
                                : undefined,
                        showName: exportName,
                        exportDir,
                        individualCharts,
                        fonts,
                    });
                },
                onAttempted: (marcher) => {
                    attempted += 1;
                    // Never move the bar back
                    setProgress((prev) =>
                        Math.max(prev, (100 * attempted) / charts.count),
                    );
                    setCurrentStep(
                        t("exportCoordinates.generatingPDF", {
                            drillNumber:
                                marchers[marcher]?.drill_number ?? "MAIN",
                        }),
                    );
                },
                onFailed: (marcher, error) => {
                    console.error("Drill chart PDF failed with error:", error);
                    toast.error(
                        t("exportCoordinates.svgExportFailed", {
                            drillNumber: marchers[marcher]?.drill_number ?? "",
                            error,
                        }),
                    );
                },
                isCancelled: () => isCancelled.current,
                cancelledMessage: t("exportCoordinates.cancelledByUser"),
                noneMadeMessage: t("exportCoordinates.noDrillChartsMade"),
                unknownErrorMessage: t("exportCoordinates.unknownError"),
            });
        },
        [
            includeNotesAppendix,
            individualCharts,
            marchers,
            marchersLoaded,
            pages,
            showTexts,
            t,
        ],
    );

    // Check if we have the minimum requirements for export
    const canExport = !!(
        fieldProperties &&
        pages.length > 1 &&
        marchers &&
        marchers.length > 0 &&
        // Without the props rather than leave them off unannounced
        !showItems.hasError
    );

    /**
     * Handles the export process, generating SVGs and exporting them as PDFs.
     */
    // eslint-disable-next-line max-lines-per-function
    const handleExport = useCallback(async () => {
        isCancelled.current = false;
        setIsLoading(true);
        setProgress(0);
        dropFiles();

        assert(marchersLoaded, t("exportCoordinates.marchersNotLoaded"));
        assert(
            fieldProperties,
            t("exportCoordinates.fieldPropertiesNotLoaded"),
        );
        assert(
            sectionAppearances,
            t("exportCoordinates.sectionAppearancesNotLoaded"),
        );

        // On the web this loads the export's code, so do it before the slow part. The desktop
        // app asks for a folder here, which waits until the charts are ready
        let started: Awaited<ReturnType<typeof startDrillChartExport>> | null =
            null;
        if (isWebBuild) {
            try {
                started = await startDrillChartExport();
            } catch (error) {
                toastDrillChartsFailed(error);
                reportMilestone("export failed", { kind: "drill_charts" });
                setIsLoading(false);
                return;
            }
        }

        // Read what the charts draw from the show
        let charts: DrillCharts | null = null;
        try {
            // Samples the resolver at each page's end beat and checks that `pages` and
            // `marchers` match that snapshot (P7.7)
            const positions = await readExportPositions({
                db,
                rendered: { pages, marchers },
                showChangedMessage: showChangedMessage(),
            });
            const backgroundImage = await getFieldImageForExport();
            charts = await prepareDrillCharts({
                fieldProperties,
                marchers,
                sortedPages: pages,
                marcherPagesMap: positions,
                walkedPaths: positions.walkedPaths,
                sectionAppearances: sectionAppearances,
                marcherAppearancesByPageId,
                backgroundImage,
                gridLines: uiSettings.gridLines,
                halfLines: uiSettings.halfLines,
                individualCharts: individualCharts,
                viewFrom,
                offFieldAt,
                items: chartItems,
            });
        } catch (error) {
            toast.error(
                t("exportCoordinates.svgGenerationFailed", {
                    error:
                        error instanceof Error
                            ? error.message
                            : t("exportCoordinates.unknownError"),
                }),
            );
            setCurrentStep(t("exportCoordinates.exportFailed"));
            reportMilestone("export failed", { kind: "drill_charts" });
            isCancelled.current = true;
            setIsLoading(false);
        }
        // It failed, or was cancelled meanwhile
        if (!charts || isCancelled.current) return;

        try {
            // Create export directory
            const { exportName, exportDir } =
                started ?? (await startDrillChartExport());

            // Create documents for each marcher with smooth progress
            const exportPromise = exportDrillCharts(
                charts,
                exportName,
                exportDir,
            );

            // Simulate smooth progress while the one overview PDF is made. Individual
            // charts report real progress as each one finishes, and creeping ahead of
            // that made the bar jump back
            const finalProgressInterval = setInterval(() => {
                if (individualCharts) return;
                setProgress((prev) => {
                    if (prev < 95) {
                        return prev + 0.5;
                    }
                    return prev;
                });
            }, 150);

            // Throws when no PDF was made, so reaching here means at least one was
            let made: number;
            try {
                made = await exportPromise;
            } finally {
                clearInterval(finalProgressInterval);
            }

            if (isWebBuild) {
                // Closed while the overview was drawn
                if (isCancelled.current)
                    throw new Error(t("exportCoordinates.cancelledByUser"));
                // Pages added from the dialog aren't in the charts
                if (hasChanged()) throw new Error(showChangedMessage());
            }

            setProgress(100);
            setCurrentStep(t("exportCoordinates.exportComplete"));

            reportMilestone("export finished", { kind: "drill_charts" });

            // The web keeps the files until the person taps Save
            if (isWebBuild) {
                offerFiles({ exportDir, count: made });
                return;
            }

            toast.success(t("exportCoordinates.drillChartsExported"), {
                duration: ACTION_TOAST_DURATION_MS,
                action: {
                    label: t("exportCoordinates.showInFolder"),
                    onClick: () =>
                        void window.electron.openExportDirectory(exportDir),
                },
            });
        } catch (error) {
            if (!isCancelled.current)
                reportMilestone("export failed", { kind: "drill_charts" });
            toastDrillChartsFailed(error);
            setCurrentStep(t("exportCoordinates.exportFailed"));
        } finally {
            // Keep the completed state visible for a moment before hiding
            setTimeout(() => {
                isCancelled.current = false;
                setIsLoading(false);
                setProgress(0);
                setCurrentStep("");
            }, 1000);
        }
    }, [
        t,
        marchersLoaded,
        fieldProperties,
        sectionAppearances,
        marcherAppearancesByPageId,
        pages,
        marchers,
        uiSettings.gridLines,
        uiSettings.halfLines,
        individualCharts,
        viewFrom,
        dropFiles,
        offerFiles,
        hasChanged,
        offFieldAt,
        chartItems,
        exportDrillCharts,
    ]);

    return (
        <div className="flex flex-col gap-16">
            {/* Export Options */}
            <Form.Root className="flex flex-col gap-y-24">
                <div className="grid grid-cols-2 gap-24">
                    <Form.Field
                        name="includeTitle"
                        className="flex w-full items-center gap-12"
                    >
                        <Form.Control asChild>
                            <Checkbox
                                checked={individualCharts}
                                disabled={optionsLocked}
                                onCheckedChange={(checked: boolean) =>
                                    setIndividualCharts(checked)
                                }
                            />
                        </Form.Control>
                        <Form.Label className="text-body">
                            <T keyName="exportCoordinates.individualCharts" />
                        </Form.Label>
                        <InfoTip
                            side="top"
                            contentClassName="z-[100000] p-16"
                            content={
                                <>
                                    <div>
                                        <T keyName="exportCoordinates.individualChartsTooltip" />
                                    </div>
                                    <div>
                                        <T keyName="exportCoordinates.individualChartsTooltipDescription" />
                                    </div>
                                </>
                            }
                        />
                    </Form.Field>

                    <Form.Field
                        name="includeNotesAppendix"
                        className="flex w-full items-center gap-12"
                    >
                        <Form.Control asChild>
                            <Checkbox
                                checked={includeNotesAppendix}
                                disabled={optionsLocked}
                                onCheckedChange={(checked: boolean) =>
                                    setIncludeNotesAppendix(checked)
                                }
                            />
                        </Form.Control>
                        <Form.Label className="text-body">
                            <T keyName="exportCoordinates.includeNotesAppendix" />
                        </Form.Label>
                        <InfoTip
                            side="top"
                            contentClassName="z-[100000] p-16"
                            content={
                                <>
                                    <div>
                                        <T keyName="exportCoordinates.includeNotesAppendixTooltip" />
                                    </div>
                                    <div>
                                        <T keyName="exportCoordinates.includeNotesAppendixTooltipDescription" />
                                    </div>
                                </>
                            }
                        />
                    </Form.Field>
                </div>
                <ViewFromChoice
                    value={viewFrom}
                    disabled={optionsLocked}
                    onChange={(next) => setDrillChartViewFrom(chartKind, next)}
                />
            </Form.Root>

            {/* Preview Section */}
            <div className="flex flex-col gap-8">
                <div className="flex w-full items-center justify-between">
                    <h5 className="text-h5">
                        <T keyName="exportCoordinates.preview" />
                    </h5>
                </div>

                {/* Show Demo SVGs or Error if Export Requirement Not Met */}
                {canExport ? (
                    <div className="flex flex-col items-center gap-8">
                        <div className="rounded-6 max-h-[20rem] w-full max-w-[20rem] border border-gray-200 bg-white px-8 py-4 text-black">
                            <DrillChartPreview
                                fieldProperties={fieldProperties!}
                                pages={pages}
                                marchers={marchers!}
                                sectionAppearances={sectionAppearances}
                                marcherAppearancesByPageId={
                                    marcherAppearancesByPageId
                                }
                                gridLines={uiSettings.gridLines}
                                halfLines={uiSettings.halfLines}
                                individualCharts={individualCharts}
                                viewFrom={viewFrom}
                                offFieldAt={offFieldAt}
                                items={chartItems}
                            />
                        </div>
                    </div>
                ) : (
                    <div className="flex flex-col items-center justify-center gap-12 bg-white py-20 text-black">
                        <h4 className="text-h4">
                            <T keyName="exportCoordinates.exportNotAvailable" />
                        </h4>
                        <p className="text-body max-w-md text-center text-gray-600">
                            {showItems.hasError ? (
                                <T keyName="exportCoordinates.chartPropsFailed" />
                            ) : (
                                <T keyName="exportCoordinates.exportNotAvailableDescription" />
                            )}
                        </p>
                        <div className="text-sub text-center text-gray-500">
                            <div>
                                {t("exportCoordinates.checkFieldProperties", {
                                    status: fieldProperties ? "ok" : "missing",
                                })}
                            </div>
                            <div>
                                {t("exportCoordinates.checkPage", {
                                    status: pages.length > 1 ? "ok" : "missing",
                                })}
                            </div>
                            <div>
                                {t("exportCoordinates.checkMarcher", {
                                    status:
                                        marchers && marchers.length > 0
                                            ? "ok"
                                            : "missing",
                                })}
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {/* Export Button */}
            <div className="flex w-full justify-end gap-8">
                <Button
                    size="compact"
                    onClick={handleExport}
                    // Waits for the cues and the props, so the charts leave out who's off the
                    // field and draw the props
                    disabled={
                        isLoading ||
                        !canExport ||
                        offFieldAt === undefined ||
                        !chartItems
                    }
                >
                    {isLoading
                        ? t("exportCoordinates.exporting")
                        : t("exportCoordinates.export")}
                </Button>
                <DialogClose>
                    <Button
                        size="compact"
                        variant="secondary"
                        onClick={() => (isCancelled.current = true)}
                    >
                        <T keyName="exportCoordinates.cancel" />
                    </Button>
                </DialogClose>
            </div>

            {filesToSave && (
                <WebFinishedExport
                    files={filesToSave}
                    text={DRILL_CHARTS_TEXT}
                />
            )}

            {/* Progress Bar */}
            {isLoading && (
                <div className="flex flex-col gap-8">
                    {/* Status Text */}
                    <div className="flex items-center justify-between">
                        <span className="text-body text-text/75">
                            {currentStep}
                        </span>
                        <span className="text-sub text-text/60">
                            {Math.round(progress)}%
                        </span>
                    </div>

                    {/* Progress Bar Container */}
                    <div className="relative h-8 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700">
                        {/* Background Progress Bar */}
                        <div
                            className="bg-accent absolute top-0 left-0 h-full rounded-full transition-all duration-500 ease-out"
                            style={{
                                width: `${progress}%`,
                                transform: `translateX(${progress < 100 ? "0" : "0"})`,
                            }}
                        />

                        {/* Animated Shimmer Effect */}
                        <div
                            className="absolute top-0 left-0 h-full w-full rounded-full bg-gradient-to-r from-transparent via-white/20 to-transparent"
                            style={{
                                animation:
                                    progress > 0 && progress < 100
                                        ? "shimmer 2s infinite"
                                        : "none",
                                transform: "translateX(-100%)",
                            }}
                        />
                    </div>
                </div>
            )}
        </div>
    );
}

const VIDEO_RESOLUTIONS = videoResolutionsFor(isWebBuild);
const VIDEO_FRAME_RATES = [30, 60] as const;

// eslint-disable-next-line max-lines-per-function
function VideoExport() {
    const { pages, measures, beats } = useTimingObjects()!;
    // Positions come from the resolver (P7.8)
    const storeResolver = useTimelineResolverStore((s) => s.resolver);
    // The store's resolver is updated in place; a new version redraws the preview
    const resolverVersion = useTimelineResolverStore((s) => s.version);
    const { data: fieldProperties } = useQuery(fieldPropertiesQueryOptions());
    const { data: marchers, isSuccess: marchersLoaded } = useQuery(
        allMarchersQueryOptions(),
    );
    // Each marcher's appearance over the show, as the field draws it (#207)
    const appearanceSteps = useMarcherAppearanceSteps(true);
    // Who's off the field at each frame (Visible cues), left out of the video
    const offFieldAt = useOffFieldAt();
    // The props, drawn at their size and turn as on the field (#1265); hidden ones left out
    const showItems = useShowFieldItems(beats);
    const videoItems = useMemo(
        () =>
            !showItems.isLoading && !showItems.hasError
                ? { data: showItems.data, labels: showItems.labels }
                : undefined,
        [
            showItems.isLoading,
            showItems.hasError,
            showItems.data,
            showItems.labels,
        ],
    );
    const fieldImage = useFieldImage();
    // Tempo mode: the offset in the show's history, else the workspace setting
    const audioOffsetSeconds = useAudioOffsetSeconds();
    const { data: selectedAudioFile } = useQuery({
        queryKey: ["selectedAudioFileDetails"],
        queryFn: async () =>
            (await AudioFile.getAudioFilesDetails()).find(
                (file) => file.selected,
            ) ?? null,
    });
    const { theme } = useTheme();
    const queryClient = useQueryClient();
    // The 2D field, or the 3D View filmed (fork #1522)
    const { cameras, failed: camerasFailed } = useVenueCameraNames(true);
    const chosenPicture = useExportOptionsStore((s) => s.videoPicture);
    const setPicture = useExportOptionsStore((s) => s.setVideoPicture);
    const { data: cameraCuts } = useQuery(cameraCutsQueryOptions());
    const picture = useMemo(
        // Cameras that can't load can't be filmed either: the 2D field
        () =>
            availablePicture(
                chosenPicture,
                camerasFailed ? [] : cameras,
                cameraCuts ?? null,
            ),
        [chosenPicture, cameras, camerasFailed, cameraCuts],
    );
    const camerasLoading = picture.kind === "camera" && cameras === null;
    const is3d = picture.kind !== "field";
    const [quality3d, setQuality3d] = useState<Quality3d>("full");

    const isTouch = useIsTouchMode();
    const videoOptions = useExportOptionsStore((s) => s.video);
    const setVideoOptions = useExportOptionsStore((s) => s.setVideoOptions);
    const setFieldFraming = useExportOptionsStore(
        (s) => s.setVideoFieldFraming,
    );
    const resolution =
        videoOptions.resolution ?? defaultVideoResolution(isWebBuild, isTouch);
    const setResolution = (next: string) =>
        setVideoOptions({ resolution: next as VideoResolutionLabel });
    const frameRate = videoOptions.frameRate;
    const setFrameRate = (next: VideoFrameRate) =>
        setVideoOptions({ frameRate: next });
    const selectedResolution =
        VIDEO_RESOLUTIONS.find((r) => r.label === resolution) ??
        VIDEO_RESOLUTIONS[0];
    // Web only: what this browser can encode, said before starting
    const encodingSupport = useEncodingSupport(
        selectedResolution.width,
        selectedResolution.height,
        isWebBuild,
    );
    /** Web only: the finished video, waiting for a tap to save it. */
    const [finishedVideo, setFinishedVideo] = useState<{
        path: string;
        silentBecause: SilentVideoReason | null;
    } | null>(null);
    const [savingVideo, setSavingVideo] = useState(false);
    const videoTheme: VideoTheme =
        videoOptions.videoTheme ?? (theme === "light" ? "light" : "dark");
    const setVideoTheme = (next: VideoTheme) =>
        setVideoOptions({ videoTheme: next });
    const showSetCounts = videoOptions.showSetCounts;
    const setShowSetCounts = (next: boolean) =>
        setVideoOptions({ showSetCounts: next });
    const showMeasures = videoOptions.showMeasures;
    const setShowMeasures = (next: boolean) =>
        setVideoOptions({ showMeasures: next });
    const showTempo = videoOptions.showTempo;
    const setShowTempo = (next: boolean) =>
        setVideoOptions({ showTempo: next });
    const showClock = videoOptions.showClock;
    const setShowClock = (next: boolean) =>
        setVideoOptions({ showClock: next });
    const placement = videoOptions.placement;
    const setPlacement = (next: typeof videoOptions.placement) =>
        setVideoOptions({ placement: next });
    const fieldFraming = videoOptions.fieldFraming;
    const viewFrom = videoOptions.viewFrom;
    const setViewFrom = (next: typeof videoOptions.viewFrom) =>
        setVideoOptions({ viewFrom: next });
    const [fieldRenderContext, setFieldRenderContext] =
        useState<VideoRenderContext | null>(null);
    // Why the new field couldn't start off screen for the preview, if it couldn't
    const [previewError, setPreviewError] = useState<
        "noWebGL" | "failed" | null
    >(null);
    const noWebGL = previewError === "noWebGL";
    const [isLoading, setIsLoading] = useState(false);
    const [progress, setProgress] = useState(0);
    const [currentStep, setCurrentStep] = useState("");
    // A 3D export is loading its scene: the step shows direction changes built so far
    const [loading3d, setLoading3d] = useState(false);
    // A 3D export filmed with some direction changes that didn't fit: they snap
    const [noRoomNote, setNoRoomNote] = useState<string | null>(null);
    const liveProgress = useLiveProgressStore();
    const progressRef = useRef<HTMLDivElement>(null);
    const isCancelled = useRef(false);
    const t = tolgee.t;

    // The preview's sampler; the export builds its own (it can cold-build a resolver)
    const previewSampler = useMemo(
        () =>
            storeResolver
                ? new ResolverFrameSampler(storeResolver, beats)
                : null,
        // The off-screen field reads the store's resolver at each frame, so an
        // update in place needs no new preview (a new field costs a WebGL context)
        [storeResolver, beats],
    );

    // On the web the finished video is saved from this dialog, so closing
    // it stops the export (in Electron it carries on and says when done).
    useEffect(() => {
        if (!isWebBuild) return;
        return () => {
            isCancelled.current = true;
        };
    }, []);

    // The video ends at the show's end, the last page's flag (endless counts rule 4), as the export does
    const durationSeconds = useMemo(() => {
        const last = pages[pages.length - 1];
        return last ? last.timestamp + last.duration : showEndTime(beats);
    }, [beats, pages]);

    useEffect(() => {
        if (!isLoading) return;

        const animationFrame = requestAnimationFrame(() => {
            progressRef.current?.focus({ preventScroll: false });
        });

        return () => cancelAnimationFrame(animationFrame);
    }, [isLoading]);

    useEffect(() => {
        let cancelled = false;

        async function setupPreviewContext() {
            setFieldRenderContext((prev) => {
                prev?.dispose();
                return null;
            });

            if (
                !fieldProperties ||
                !marchers?.length ||
                pages.length < 1 ||
                !previewSampler ||
                !fieldImage.loaded ||
                !appearanceSteps ||
                offFieldAt === undefined ||
                !videoItems
            ) {
                setPreviewError(null);
                return;
            }

            try {
                const ctx = await createVideoRenderContext({
                    fieldProperties,
                    marchers,
                    frameSampler: previewSampler,
                    appearanceSteps,
                    backgroundImage: fieldImage.image,
                    // The preview sizes it to its own canvas on the first frame
                    width: 1,
                    height: 1,
                    viewFrom,
                    offFieldAt,
                    items: videoItems,
                });
                if (cancelled) {
                    ctx.dispose();
                    return;
                }
                setPreviewError(null);
                setFieldRenderContext(ctx);
            } catch (error) {
                if (!cancelled)
                    setPreviewError(
                        error instanceof NoWebGLError ? "noWebGL" : "failed",
                    );
                if (!(error instanceof NoWebGLError))
                    console.error("Failed to initialize video preview:", error);
            }
        }

        void setupPreviewContext();

        return () => {
            cancelled = true;
            setFieldRenderContext((prev) => {
                prev?.dispose();
                return null;
            });
        };
    }, [
        fieldProperties,
        marchers,
        pages,
        previewSampler,
        appearanceSteps,
        offFieldAt,
        videoItems,
        fieldImage.loaded,
        fieldImage.image,
        viewFrom,
    ]);

    const previewLoading =
        !fieldRenderContext || !fieldProperties || !marchers?.length;

    const overlayOptions: OverlayOptions = useMemo(
        () => ({
            showSet: showSetCounts,
            showCounts: showSetCounts,
            showMeasures: showMeasures && measures.length > 0,
            showTempo,
            showClock,
            text: {
                set: (set) => t("exportCoordinates.videoOverlaySet", { set }),
                setTransition: (from, to) =>
                    t("exportCoordinates.videoOverlaySetTransition", {
                        from,
                        to,
                    }),
                count: (count, total) =>
                    t("exportCoordinates.videoOverlayCount", { count, total }),
                measure: (measure) =>
                    t("exportCoordinates.videoOverlayMeasure", { measure }),
                measureWithMark: (measure, mark) =>
                    t("exportCoordinates.videoOverlayMeasureWithMark", {
                        measure,
                        mark,
                    }),
                tempo: (bpm) =>
                    t("exportCoordinates.videoOverlayTempoValue", { bpm }),
            },
        }),
        [showSetCounts, showMeasures, measures.length, showTempo, showClock, t],
    );
    const overlayEnabled =
        overlayOptions.showSet ||
        overlayOptions.showMeasures ||
        overlayOptions.showTempo ||
        overlayOptions.showClock;

    // First frame of the show for an accurate field + overlay preview
    const previewState: OverlayState = useMemo(() => {
        if (pages.length > 0) {
            return new OverlayTimeline(pages, measures).getState(0);
        }
        return {
            previousSetName: "4",
            setName: "5",
            count: 7,
            totalCounts: 16,
            measureNumber: 23,
            rehearsalMark: "A",
            tempoBpm: 144,
            timeSeconds: 0,
            totalSeconds: 405,
            formatBounds: {
                countDigits: 2,
                measureDigits: 2,
                clockMinuteDigits: 1,
                tempoDigits: 3,
                setNumberDigits: 1,
                setSuffixChars: 0,
            },
        };
    }, [pages, measures]);

    const canExport3d =
        pages.length > 1 &&
        (picture.kind !== "director" || (cameraCuts?.length ?? 0) > 0) &&
        // Until the cameras load, the one chosen before may be gone
        !camerasLoading &&
        !noWebGL &&
        (!isWebBuild || encodingSupport.state === "ok");
    const canExport2d =
        !!(
            fieldProperties &&
            pages.length > 1 &&
            marchers &&
            marchers.length > 0 &&
            fieldImage.loaded &&
            // The video would draw every marcher in the theme's default look
            appearanceSteps &&
            // ...and everyone, off the field or not
            offFieldAt !== undefined &&
            // ...and without the props, or with them unturned
            videoItems &&
            !noWebGL
        ) &&
        (!isWebBuild || encodingSupport.state === "ok");
    const canExport = is3d ? canExport3d : canExport2d;

    // eslint-disable-next-line max-lines-per-function
    const handleExport = useCallback(async () => {
        isCancelled.current = false;
        setIsLoading(true);
        setProgress(0);
        setCurrentStep(t("exportCoordinates.videoRendering"));
        setFinishedVideo(null);
        setNoRoomNote(null);
        let finishedOnWeb = false;
        let noRoom: string | null = null;
        // Tablets dim and lock the screen, which stops the export
        const wakeLock = isWebBuild ? keepScreenAwake() : null;

        try {
            assert(marchersLoaded, t("exportCoordinates.marchersNotLoaded"));
            assert(
                fieldProperties,
                t("exportCoordinates.fieldPropertiesNotLoaded"),
            );

            const { width, height } = selectedResolution;

            const audioFile = await AudioFile.getSelectedAudioFile();
            assert(audioFile.data, t("exportCoordinates.videoAudioNoData"));
            // The 2D field's own resolver and beats, read in one snapshot (P7.8, #244)
            const frameSampler2d = async () => {
                const snapshot = await readExportSnapshot(db);
                return new ResolverFrameSampler(
                    snapshot.resolver,
                    snapshot.beats,
                );
            };

            const result = is3d
                ? await exportVideo3d({
                      picture,
                      quality: quality3d,
                      sortedPages: pages,
                      beats,
                      queryClient,
                      audioData: audioFile.data,
                      audioOffsetSeconds,
                      width,
                      height,
                      fps: frameRate,
                      videoTheme,
                      onProgress: (fraction) => setProgress(fraction * 100),
                      onNoRoom: (count, total) => {
                          // Frames draw once their changes are built; these had no room
                          noRoom = t("exportCoordinates.video3dNoRoom", {
                              count,
                              total,
                          });
                          setNoRoomNote(noRoom);
                      },
                      onLoading: (loading) => {
                          setLoading3d(loading);
                          setCurrentStep(
                              t(
                                  loading
                                      ? "exportCoordinates.video3dLoading"
                                      : "exportCoordinates.videoRendering",
                              ),
                          );
                      },
                      isCancelled: () => isCancelled.current,
                  })
                : await exportVideo({
                      fieldProperties,
                      marchers,
                      sortedPages: pages,
                      frameSampler: await frameSampler2d(),
                      appearanceSteps,
                      backgroundImage: fieldImage.image,
                      audioData: audioFile.data,
                      audioOffsetSeconds,
                      width,
                      height,
                      fps: frameRate,
                      videoTheme,
                      fieldFraming,
                      viewFrom,
                      offFieldAt,
                      items: videoItems,
                      overlay: overlayEnabled
                          ? { measures, options: overlayOptions, placement }
                          : undefined,
                      onProgress: (fraction) => setProgress(fraction * 100),
                      isCancelled: () => isCancelled.current,
                  });

            if (result.state === "cancelled") {
                setCurrentStep(t("exportCoordinates.cancelledByUser"));
                return;
            }

            setProgress(100);
            setCurrentStep(t("exportCoordinates.exportComplete"));
            reportMilestone("export finished", {
                kind: "video",
                audio: result.silentBecause === null,
            });
            if (isWebBuild) {
                // Saving needs a fresh tap (the share sheet won't open
                // this long after the Export tap): see "Save video" below
                finishedOnWeb = true;
                setFinishedVideo({
                    path: result.path,
                    silentBecause: result.silentBecause,
                });
                return;
            }
            toast.success(t("exportCoordinates.videoExported"), {
                description:
                    [
                        result.silentBecause === "music" &&
                            t("exportCoordinates.videoMusicNotLoaded"),
                        noRoom,
                    ]
                        .filter(Boolean)
                        .join(" ") || undefined,
                // Missing music stays up: an export can finish while nobody is looking
                ...(result.silentBecause === "music"
                    ? {
                          duration: Infinity,
                          cancel: {
                              label: t("field.quality.dismiss"),
                              onClick: () => {},
                          },
                      }
                    : { duration: ACTION_TOAST_DURATION_MS }),
                action: {
                    label: t("exportCoordinates.openVideo"),
                    onClick: () =>
                        void window.electron.openExportDirectory(result.path),
                },
            });
        } catch (error) {
            console.error("Video export failed:", error);
            reportMilestone("export failed", { kind: "video" });
            setCurrentStep(t("exportCoordinates.exportFailed"));
            toast.error(
                t("exportCoordinates.videoExportFailed", {
                    error:
                        error instanceof Error
                            ? error.message
                            : t("exportCoordinates.unknownError"),
                }),
            );
        } finally {
            setLoading3d(false);
            wakeLock?.release();
            if (finishedOnWeb) {
                isCancelled.current = false;
                setIsLoading(false);
            } else
                setTimeout(() => {
                    isCancelled.current = false;
                    setIsLoading(false);
                    setProgress(0);
                    setCurrentStep("");
                }, 1500);
        }
    }, [
        t,
        marchersLoaded,
        fieldProperties,
        selectedResolution,
        pages,
        marchers,
        appearanceSteps,
        offFieldAt,
        videoItems,
        fieldImage.image,
        audioOffsetSeconds,
        frameRate,
        videoTheme,
        measures,
        overlayEnabled,
        overlayOptions,
        placement,
        fieldFraming,
        viewFrom,
        is3d,
        picture,
        quality3d,
        queryClient,
        beats,
    ]);

    return (
        <div className="flex flex-col gap-16">
            <Form.Root className="grid grid-cols-2 gap-24">
                <PictureChoice
                    value={picture}
                    cameras={cameras}
                    onChange={setPicture}
                    className="col-span-2"
                />
                {is3d && (
                    <QualityChoice
                        value={quality3d}
                        onChange={setQuality3d}
                        className="col-span-2"
                    />
                )}
                <Form.Field
                    name="resolution"
                    className="flex w-full items-center justify-between gap-12"
                >
                    <Form.Label className="text-body">
                        <T keyName="exportCoordinates.videoResolution" />
                    </Form.Label>
                    <Select value={resolution} onValueChange={setResolution}>
                        <SelectTriggerButton
                            label={resolution}
                            className="w-[10rem] whitespace-nowrap"
                        />
                        <SelectContent>
                            {VIDEO_RESOLUTIONS.map((option) => (
                                <SelectItem
                                    key={option.label}
                                    value={option.label}
                                >
                                    {option.label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </Form.Field>

                <Form.Field
                    name="frameRate"
                    className="flex w-full items-center justify-between gap-12"
                >
                    <Form.Label className="text-body">
                        <T keyName="exportCoordinates.videoFrameRate" />
                    </Form.Label>
                    <Select
                        value={frameRate.toString()}
                        onValueChange={(value: string) =>
                            setFrameRate(parseInt(value) as VideoFrameRate)
                        }
                    >
                        <SelectTriggerButton
                            label={t("exportCoordinates.videoFrameRateValue", {
                                fps: frameRate,
                            })}
                            className="w-[10rem] whitespace-nowrap"
                        />
                        <SelectContent>
                            {VIDEO_FRAME_RATES.map((fps) => (
                                <SelectItem key={fps} value={fps.toString()}>
                                    {t(
                                        "exportCoordinates.videoFrameRateValue",
                                        { fps },
                                    )}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </Form.Field>

                {/* A 3D picture has its own sky and grass */}
                {!is3d && (
                    <Form.Field
                        name="videoTheme"
                        className="col-span-2 flex w-full items-center justify-between gap-12"
                    >
                        <Form.Label className="text-body">
                            <T keyName="exportCoordinates.videoBackground" />
                        </Form.Label>
                        <ToggleGroup.Root
                            type="single"
                            value={videoTheme}
                            onValueChange={(value) => {
                                if (value) setVideoTheme(value as VideoTheme);
                            }}
                            className="flex h-fit w-fit gap-8"
                        >
                            <ToggleGroup.Item
                                value="light"
                                className={EXPORT_TOGGLE_ITEM_CLASS}
                            >
                                <SunIcon size={20} />
                                <T keyName="settings.general.appearance.light" />
                            </ToggleGroup.Item>
                            <ToggleGroup.Item
                                value="dark"
                                className={EXPORT_TOGGLE_ITEM_CLASS}
                            >
                                <MoonIcon size={20} />
                                <T keyName="settings.general.appearance.dark" />
                            </ToggleGroup.Item>
                        </ToggleGroup.Root>
                    </Form.Field>
                )}
                {!is3d && (
                    <ViewFromChoice
                        value={viewFrom}
                        onChange={(next) => {
                            if (next === viewFrom) return;
                            // The field turns about the frame's center: keep the same part in view
                            setFieldFraming((framing) => ({
                                ...framing,
                                offsetX: -framing.offsetX,
                                offsetY: -framing.offsetY,
                            }));
                            setViewFrom(next);
                        }}
                        className="col-span-2"
                    />
                )}
            </Form.Root>

            {is3d && canExport3d && (
                <Picture3dPreview
                    picture={picture}
                    quality={quality3d}
                    beats={beats}
                    videoTheme={videoTheme}
                    showVersion={resolverVersion}
                    paused={isLoading}
                />
            )}

            {/* Overlay options; the 3D View's picture has none (fork #1522) */}
            {!is3d && (
                <div className="flex flex-col gap-8">
                    <h5 className="text-h5">
                        <T keyName="exportCoordinates.videoOverlay" />
                    </h5>
                    <OverlayPreview
                        state={previewState}
                        options={overlayOptions}
                        placement={placement}
                        onPlacementChange={setPlacement}
                        videoTheme={videoTheme}
                        fieldRenderContext={fieldRenderContext}
                        fieldFraming={fieldFraming}
                        onFieldFramingChange={setFieldFraming}
                        previewTimeSeconds={0}
                        durationSeconds={Math.max(durationSeconds, 0.001)}
                        isLoading={previewLoading}
                        redrawKey={resolverVersion}
                        loadingLabel={t(
                            previewError
                                ? "exportCoordinates.exportNotAvailable"
                                : "exportCoordinates.videoPreviewLoading",
                        )}
                    />
                    <div className="flex flex-col gap-12">
                        <h6 className="text-sub text-text/80">
                            <T keyName="exportCoordinates.videoFieldFraming" />
                        </h6>
                        <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-16 gap-y-12">
                            <span className="text-body whitespace-nowrap">
                                <T keyName="exportCoordinates.videoFieldScale" />
                            </span>
                            <Slider
                                value={[fieldFraming.scale]}
                                min={MIN_FIELD_SCALE}
                                max={MAX_FIELD_SCALE}
                                step={0.05}
                                onValueChange={([scale]) =>
                                    setFieldFraming(
                                        clampFieldFraming({
                                            ...fieldFraming,
                                            scale,
                                        }),
                                    )
                                }
                                aria-label={t(
                                    "exportCoordinates.videoFieldScale",
                                )}
                                className="relative flex h-5 w-full touch-none items-center select-none"
                            />
                            <span className="text-sub text-text/60 w-[3rem] text-right tabular-nums">
                                {formatFixed(fieldFraming.scale, 2)}×
                            </span>

                            <span className="text-body whitespace-nowrap">
                                <T keyName="exportCoordinates.videoFieldOffsetX" />
                            </span>
                            <Slider
                                value={[fieldFraming.offsetX]}
                                min={MIN_FIELD_OFFSET}
                                max={MAX_FIELD_OFFSET}
                                step={0.01}
                                onValueChange={([offsetX]) =>
                                    setFieldFraming(
                                        clampFieldFraming({
                                            ...fieldFraming,
                                            offsetX,
                                        }),
                                    )
                                }
                                aria-label={t(
                                    "exportCoordinates.videoFieldOffsetX",
                                )}
                                className="relative flex h-5 w-full touch-none items-center select-none"
                            />
                            <span className="text-sub text-text/60 w-[3rem] text-right tabular-nums">
                                {formatFixed(fieldFraming.offsetX, 2)}
                            </span>

                            <span className="text-body whitespace-nowrap">
                                <T keyName="exportCoordinates.videoFieldOffsetY" />
                            </span>
                            <Slider
                                value={[fieldFraming.offsetY]}
                                min={MIN_FIELD_OFFSET}
                                max={MAX_FIELD_OFFSET}
                                step={0.01}
                                onValueChange={([offsetY]) =>
                                    setFieldFraming(
                                        clampFieldFraming({
                                            ...fieldFraming,
                                            offsetY,
                                        }),
                                    )
                                }
                                aria-label={t(
                                    "exportCoordinates.videoFieldOffsetY",
                                )}
                                className="relative flex h-5 w-full touch-none items-center select-none"
                            />
                            <span className="text-sub text-text/60 w-[3rem] text-right tabular-nums">
                                {formatFixed(fieldFraming.offsetY, 2)}
                            </span>
                        </div>
                        <Button
                            type="button"
                            variant="secondary"
                            className="w-fit"
                            onClick={() =>
                                setFieldFraming(DEFAULT_FIELD_FRAMING)
                            }
                        >
                            <T keyName="exportCoordinates.videoFieldResetFraming" />
                        </Button>
                    </div>
                    {(overlayEnabled || !previewLoading) && (
                        <p className="text-sub text-text/60">
                            <T keyName="exportCoordinates.videoOverlayPreviewHint" />
                        </p>
                    )}
                    <Form.Root className="grid grid-cols-2 gap-y-16">
                        <Form.Field
                            name="overlaySetCounts"
                            className="flex w-full items-center gap-12"
                        >
                            <Form.Control asChild>
                                <Checkbox
                                    checked={showSetCounts}
                                    onCheckedChange={(checked: boolean) =>
                                        setShowSetCounts(checked)
                                    }
                                />
                            </Form.Control>
                            <Form.Label className="text-body">
                                <T keyName="exportCoordinates.videoOverlaySetCounts" />
                            </Form.Label>
                        </Form.Field>

                        <Form.Field
                            name="overlayMeasures"
                            className="flex w-full items-center gap-12"
                        >
                            <Form.Control asChild>
                                <Checkbox
                                    checked={
                                        showMeasures && measures.length > 0
                                    }
                                    disabled={measures.length === 0}
                                    onCheckedChange={(checked: boolean) =>
                                        setShowMeasures(checked)
                                    }
                                />
                            </Form.Control>
                            <Form.Label className="text-body">
                                <T keyName="exportCoordinates.videoOverlayMeasures" />
                            </Form.Label>
                        </Form.Field>

                        <Form.Field
                            name="overlayTempo"
                            className="flex w-full items-center gap-12"
                        >
                            <Form.Control asChild>
                                <Checkbox
                                    checked={showTempo}
                                    onCheckedChange={(checked: boolean) =>
                                        setShowTempo(checked)
                                    }
                                />
                            </Form.Control>
                            <Form.Label className="text-body">
                                <T keyName="exportCoordinates.videoOverlayTempo" />
                            </Form.Label>
                        </Form.Field>

                        <Form.Field
                            name="overlayClock"
                            className="flex w-full items-center gap-12"
                        >
                            <Form.Control asChild>
                                <Checkbox
                                    checked={showClock}
                                    onCheckedChange={(checked: boolean) =>
                                        setShowClock(checked)
                                    }
                                />
                            </Form.Control>
                            <Form.Label className="text-body">
                                <T keyName="exportCoordinates.videoOverlayClock" />
                            </Form.Label>
                        </Form.Field>
                    </Form.Root>
                </div>
            )}

            <p className="text-body text-text/75">
                {selectedAudioFile
                    ? t("exportCoordinates.videoAudioTrack", {
                          name: selectedAudioFile.nickname ?? "",
                      })
                    : t("exportCoordinates.videoNoAudio")}
            </p>

            {isWebBuild && <WebVideoNotes support={encodingSupport} />}

            {!canExport && !camerasLoading && (
                <div className="flex flex-col items-center justify-center gap-12 py-20">
                    <h4 className="text-h4">
                        <T keyName="exportCoordinates.exportNotAvailable" />
                    </h4>
                    <p className="text-body max-w-md text-center text-gray-600">
                        {noWebGL ? (
                            <T keyName="exportCoordinates.videoNoWebGL" />
                        ) : showItems.hasError ? (
                            <T keyName="exportCoordinates.videoPropsFailed" />
                        ) : (
                            <T keyName="exportCoordinates.exportNotAvailableDescription" />
                        )}
                    </p>
                </div>
            )}

            {/* Export Button (on the web, the progress row has Cancel) */}
            <div
                className={`flex w-full justify-end gap-8 ${isWebBuild && isLoading ? "hidden" : ""}`}
            >
                <Button
                    size="compact"
                    onClick={handleExport}
                    disabled={isLoading || !canExport}
                >
                    {isLoading
                        ? t("exportCoordinates.exporting")
                        : t("exportCoordinates.export")}
                </Button>
                <DialogClose>
                    <Button
                        size="compact"
                        variant="secondary"
                        onClick={() => (isCancelled.current = true)}
                    >
                        <T keyName="exportCoordinates.cancel" />
                    </Button>
                </DialogClose>
            </div>

            {isWebBuild && finishedVideo && (
                <WebFinishedVideo
                    video={finishedVideo}
                    note={noRoomNote}
                    saving={savingVideo}
                    setSaving={setSavingVideo}
                />
            )}

            {/* Progress Bar */}
            {isLoading && (
                <div
                    ref={progressRef}
                    tabIndex={-1}
                    className="flex flex-col gap-8"
                >
                    <div className="flex items-center justify-between gap-12">
                        <span className="text-body text-text/75">
                            {loading3d && liveProgress.waiting > 0
                                ? t(
                                      "exportCoordinates.video3dBuildingChanges",
                                      {
                                          built: liveProgress.built,
                                          total: liveTotal(liveProgress),
                                      },
                                  )
                                : currentStep}
                        </span>
                        <span className="flex items-center gap-12">
                            <span className="text-sub text-text/60">
                                {Math.round(progress)}%
                            </span>
                            {isWebBuild && (
                                <Button
                                    size="compact"
                                    variant="secondary"
                                    onClick={() => (isCancelled.current = true)}
                                >
                                    <T keyName="exportCoordinates.cancel" />
                                </Button>
                            )}
                        </span>
                    </div>
                    <div className="relative h-8 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700">
                        <div
                            className="bg-accent absolute top-0 left-0 h-full rounded-full transition-all duration-500 ease-out"
                            style={{ width: `${progress}%` }}
                        />
                        <div
                            className="absolute top-0 left-0 h-full w-full rounded-full bg-gradient-to-r from-transparent via-white/20 to-transparent"
                            style={{
                                animation:
                                    progress > 0 && progress < 100
                                        ? "shimmer 2s infinite"
                                        : "none",
                                transform: "translateX(-100%)",
                            }}
                        />
                    </div>
                    {noRoomNote && (
                        <p className="text-sub text-text/75">{noRoomNote}</p>
                    )}
                </div>
            )}
        </div>
    );
}

/** Web only: what this browser can do, and how to keep the export going. */
function WebVideoNotes({ support }: { support: EncodingSupport }) {
    const t = tolgee.t;
    return (
        <div className="text-body text-text/75 flex flex-col gap-8">
            {support.state === "checking" && (
                <p>{t("exportCoordinates.videoWebChecking")}</p>
            )}
            {support.state === "unsupported" && (
                <p className="text-red" role="alert">
                    {t("exportCoordinates.videoWebUnsupported")}
                </p>
            )}
            {support.state === "ok" && support.audio === "none" && (
                <p className="text-text" role="alert">
                    {t("exportCoordinates.videoWebSilent")}
                </p>
            )}
            {!hasOpfs() && <p>{t("exportCoordinates.videoWebInMemory")}</p>}
            <p>{t("exportCoordinates.videoWebKeepOpen")}</p>
        </div>
    );
}

/**
 * Web only: the finished video and its Save button. Saving opens the share
 * sheet on iPads (Save Video, Save to Files, AirDrop) and downloads
 * elsewhere (web/renderer/videoExport.ts).
 */
function WebFinishedVideo({
    video,
    note,
    saving,
    setSaving,
}: {
    video: { path: string; silentBecause: SilentVideoReason | null };
    /** Direction changes that didn't fit and snap in this video */
    note: string | null;
    saving: boolean;
    setSaving: (saving: boolean) => void;
}) {
    const t = tolgee.t;
    const save = () => {
        setSaving(true);
        // Called straight from the tap: the share sheet needs it
        const delivered = window.electron.openExportDirectory(
            video.path,
        ) as Promise<unknown>;
        void delivered
            .then((outcome) => {
                if (outcome === "saved")
                    toast.success(t("exportCoordinates.videoWebSaved"));
                else if (outcome === "missing")
                    toast.error(t("exportCoordinates.videoWebSaveMissing"));
            })
            .catch((error: unknown) => {
                console.error("Saving the video failed:", error);
                toast.error(t("exportCoordinates.videoWebSaveMissing"));
            })
            .finally(() => setSaving(false));
    };
    return (
        <div
            role="status"
            className="border-stroke bg-fg-1 rounded-6 flex flex-col gap-12 border p-16"
        >
            <p className="text-body">
                {t("exportCoordinates.videoWebReady", { name: video.path })}
            </p>
            {video.silentBecause && (
                <p className="text-sub text-text/75">
                    {video.silentBecause === "music"
                        ? t("exportCoordinates.videoMusicNotLoaded")
                        : t("exportCoordinates.videoWebReadySilent")}
                </p>
            )}
            {note && <p className="text-sub text-text/75">{note}</p>}
            {isAppleTouchDevice() && (
                <p className="text-sub text-text/75">
                    {t("exportCoordinates.videoWebSaveHintApple")}
                </p>
            )}
            <Button
                type="button"
                className="w-fit"
                onClick={save}
                disabled={saving}
            >
                {t("exportCoordinates.videoWebSave")}
            </Button>
        </div>
    );
}

/** What a finished-export card says, by its tolgee keys. */
interface WebFinishedExportText {
    ready: string;
    readyZip: string;
    save: string;
    saved: string;
    missing: string;
}

const DRILL_CHARTS_TEXT: WebFinishedExportText = {
    ready: "exportCoordinates.drillChartsWebReady",
    readyZip: "exportCoordinates.drillChartsWebReadyZip",
    save: "exportCoordinates.drillChartsWebSave",
    saved: "exportCoordinates.drillChartsWebSaved",
    missing: "exportCoordinates.drillChartsWebMissing",
};

const COORDINATE_SHEETS_TEXT: WebFinishedExportText = {
    ready: "exportCoordinates.coordinateSheetsWebReady",
    readyZip: "exportCoordinates.coordinateSheetsWebReadyZip",
    save: "exportCoordinates.coordinateSheetsWebSave",
    saved: "exportCoordinates.coordinateSheetsWebSaved",
    missing: "exportCoordinates.coordinateSheetsWebMissing",
};

/**
 * Web only: finished drill charts or coordinate sheets and their Save button.
 * Saving opens the share sheet on iPads (Save to Files, AirDrop, Mail) and
 * downloads elsewhere; several PDFs come as one zip
 * (web/renderer/drillChartExport.ts, web/renderer/coordinateSheetExport.ts).
 */
function WebFinishedExport({
    files,
    text,
}: {
    files: { exportDir: string; count: number };
    text: WebFinishedExportText;
}) {
    const t = tolgee.t;
    const [saving, setSaving] = useState(false);
    // The card appears below the dialog's fold: bring Save into view, also on coming back to
    // the tab
    const exportTab = useAppDialogStore((s) => s.exportTab);
    const cardRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        cardRef.current?.scrollIntoView({ block: "nearest" });
    }, [exportTab]);
    const save = () => {
        setSaving(true);
        // Called straight from the tap: the share sheet needs it
        const delivered = window.electron.openExportDirectory(
            files.exportDir,
        ) as Promise<unknown>;
        void delivered
            .then((outcome) => {
                if (outcome === "saved") toast.success(t(text.saved));
                else if (outcome === "missing") toast.error(t(text.missing));
            })
            .catch((error: unknown) => {
                console.error("Saving the PDFs failed:", error);
                toast.error(t(text.missing));
            })
            .finally(() => setSaving(false));
    };
    return (
        <div
            ref={cardRef}
            role="status"
            className="border-stroke bg-fg-1 rounded-6 flex flex-col gap-12 border p-16"
        >
            <p className="text-body">
                {files.count > 1
                    ? t(text.readyZip, { count: files.count })
                    : t(text.ready)}
            </p>
            {isAppleTouchDevice() && (
                <p className="text-sub text-text/75">
                    {t("exportCoordinates.drillChartsWebSaveHintApple")}
                </p>
            )}
            <Button
                type="button"
                className="w-fit"
                onClick={save}
                disabled={saving}
            >
                {t(text.save)}
            </Button>
        </div>
    );
}

function MobileExportOption({ onClick }: { onClick: () => void }) {
    return (
        <button
            type="button"
            onClick={onClick}
            className="border-stroke bg-fg-1 hover:border-accent hover:shadow-modal focus-visible:ring-accent rounded-6 group flex min-h-[28rem] w-full overflow-hidden border text-left outline-hidden duration-150 ease-out focus-visible:ring-2"
        >
            <div className="relative flex flex-1 items-center justify-center overflow-hidden">
                <img
                    src="https://assets.openmarch.com/desktop/otm-popup.webp"
                    alt={tolgee.t("exportCoordinates.mobilePreviewAlt")}
                    className="rounded-6 h-full w-full object-fill duration-150 ease-out group-hover:scale-[1.01]"
                    draggable={false}
                />
            </div>

            <div
                className="border-stroke relative hidden h-[28rem] w-[12rem] shrink-0 overflow-hidden border-l px-16 md:block"
                aria-hidden="true"
            >
                <div className="from-bg-1 pointer-events-none absolute top-0 right-0 left-0 z-10 h-48 bg-linear-to-b to-transparent" />
                <div className="from-bg-1 pointer-events-none absolute right-0 bottom-0 left-0 z-10 h-48 bg-linear-to-t to-transparent" />
                <div className="mobile-export-screenshot-carousel flex flex-col items-center gap-12 py-12">
                    {[
                        ...mobileExportScreenshotUrls,
                        ...mobileExportScreenshotUrls,
                    ].map((url, index) => (
                        <img
                            key={`${url}-${index}`}
                            src={url}
                            alt=""
                            className="border-stroke shadow-fg-1 rounded-20 aspect-[9/19.5] w-[10rem] shrink-0 border object-cover"
                            draggable={false}
                        />
                    ))}
                </div>
            </div>
        </button>
    );
}

const WEB_EXPORT_TABS: ExportTab[] = [
    "mobile",
    "coordinate-sheets",
    "drill-charts",
    "video",
];

function ExportModalContents({
    onMobileExportClick,
}: {
    onMobileExportClick: () => void;
}) {
    const { exportTab, setExportTab, keptTabs } = useAppDialogStore();
    // The web build has every export desktop has. Where it can't sign in
    // (examples, a branch's preview URL), the Mobile tab says so.
    if (isWebBuild)
        return (
            <Tabs
                value={
                    WEB_EXPORT_TABS.includes(exportTab) ? exportTab : "video"
                }
                onValueChange={(tab) => setExportTab(tab as ExportTab)}
                className="gap-12"
            >
                <TabsList>
                    <TabItem value="mobile">
                        <T keyName="exportCoordinates.mobile" />
                    </TabItem>
                    <TabItem value="coordinate-sheets">
                        <T keyName="exportCoordinates.coordinateSheets" />
                    </TabItem>
                    <TabItem value="drill-charts">
                        <T keyName="exportCoordinates.drillCharts" />
                    </TabItem>
                    <TabItem value="video">
                        <T keyName="exportCoordinates.video" />
                    </TabItem>
                </TabsList>
                <TabContent value="mobile">
                    {isSignInEnabled ? (
                        <MobileExportOption onClick={onMobileExportClick} />
                    ) : (
                        <WebMobileUnavailable />
                    )}
                </TabContent>
                <TabContent
                    value="coordinate-sheets"
                    forceMount={keptTabs["coordinate-sheets"] || undefined}
                    className="data-[state=inactive]:hidden"
                >
                    <MovesPastEndWarning />
                    <CoordinateSheetExport />
                </TabContent>
                <TabContent
                    value="drill-charts"
                    forceMount={keptTabs["drill-charts"] || undefined}
                    className="data-[state=inactive]:hidden"
                >
                    <MovesPastEndWarning />
                    <DrillChartExport />
                </TabContent>
                <TabContent value="video">
                    <VideoExport />
                </TabContent>
            </Tabs>
        );
    return (
        <Tabs
            value={exportTab}
            onValueChange={(tab) => setExportTab(tab as ExportTab)}
            className="gap-12"
        >
            <TabsList>
                <TabItem value="mobile">
                    <T keyName="exportCoordinates.mobile" />
                </TabItem>
                <TabItem value="coordinate-sheets">
                    <T keyName="exportCoordinates.coordinateSheets" />
                </TabItem>
                <TabItem value="drill-charts">
                    <T keyName="exportCoordinates.drillCharts" />
                </TabItem>
                <TabItem value="video">
                    <T keyName="exportCoordinates.video" />
                </TabItem>
            </TabsList>

            <TabContent value="mobile">
                <MobileExportOption onClick={onMobileExportClick} />
            </TabContent>

            {/* Exports end at the show's end; moves past it are left out (endless counts) */}
            <TabContent value="coordinate-sheets">
                <MovesPastEndWarning />
                <CoordinateSheetExport />
            </TabContent>

            <TabContent value="drill-charts">
                <MovesPastEndWarning />
                <DrillChartExport />
            </TabContent>

            <TabContent value="video">
                <MovesPastEndWarning />
                <VideoExport />
            </TabContent>
        </Tabs>
    );
}

/** The export dialog. Mount once; open it with the export actions. */
export default function ExportCoordinatesModal() {
    const { exportOpen: open, setExportOpen: setOpen } = useAppDialogStore();
    const { setContent, setOpen: setSidebarOpen } = useSidebarModalStore();
    const wasOpenRef = useRef(open);

    useEffect(() => {
        if (wasOpenRef.current && !open) {
            useExportOptionsStore.getState().reset();
        }
        wasOpenRef.current = open;
    }, [open]);

    const handleMobileExportClick = useCallback(() => {
        setOpen(false);
        setContent(<MobileExportModalContents />, "mobile-export");
        setSidebarOpen(true);
    }, [setContent, setSidebarOpen, setOpen]);

    return (
        <>
            <style>{`.export-coordinates-dialog + [data-radix-popper-content-wrapper],
                .export-coordinates-dialog ~ [data-radix-popper-content-wrapper]{z-index:10000 !important;}`}</style>
            <Dialog open={open} onOpenChange={setOpen}>
                {/* Dialog Setup */}
                <DialogContent className="export-coordinates-dialog touch:max-h-[calc(100dvh-2rem)]! max-h-[80vh] w-[48rem] overflow-y-auto">
                    <DialogTitle>
                        <T keyName="exportCoordinates.title" />
                    </DialogTitle>
                    <ExportModalContents
                        onMobileExportClick={handleMobileExportClick}
                    />
                </DialogContent>
            </Dialog>
        </>
    );
}
