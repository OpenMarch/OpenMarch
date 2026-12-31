import { isDrillPackageBytes } from "@openmarch/drill-interop";
import { readDrillFile } from "@/drillImport/importDrill";
import {
    activityWithDrill,
    drillFloorImage,
    fieldWithDrill,
} from "@/drillImport/drillShowAssets";
import { indoorFloorOf } from "@/global/classes/fieldTemplates/indoorFloors";
import { isIndoorFloorActivity } from "@/global/classes/Activities";
import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogTitle,
    Button,
    Dialog,
    DialogContent,
    DialogTitle,
} from "@openmarch/ui";
import { T, useTranslate } from "@tolgee/react";
import { useQueryClient } from "@tanstack/react-query";
import NewShowModalLayout from "./newShow/NewShowModalLayout";
import StartStep from "./newShow/steps/StartStep";
import ProjectStep from "./newShow/steps/ProjectStep";
import EnsembleStep from "./newShow/steps/EnsembleStep";
import FieldStep from "./newShow/steps/FieldStep";
import PerformersStep from "./newShow/steps/PerformersStep";
import AudioStep from "./newShow/steps/AudioStep";
import FrontEnsembleStep from "./newShow/steps/FrontEnsembleStep";
import TempoStep from "./newShow/steps/TempoStep";
import SectionsStep from "./newShow/steps/SectionsStep";
import type { CastPicks } from "@/drillImport/castMapping";
import { useNewShowStepBlocker } from "./newShow/hooks/useNewShowValidation";
import { useSaveFolderProblem } from "./newShow/hooks/useSaveFolderProblem";
import { wizardKeyIntent } from "./newShow/wizardKeys";
import {
    DEFAULT_NEW_SHOW_WIZARD_STATE,
    hasNewShowProgress,
    getWizardSteps,
    type NewShowAudioData,
    type NewShowFrontEnsembleData,
    type NewShowEnsembleData,
    type NewShowFieldData,
    type NewShowPerformersData,
    type NewShowProjectData,
    type NewShowStepId,
    type NewShowTempoData,
    type NewShowWizardState,
    wizardStateToFormState,
} from "./newShowTypes";
import { invalidateDatabaseReadyQueries } from "@/hooks/useDatabaseReady";
import {
    completeNewShow,
    ensureHistoryTriggers,
    folderOfPath,
    NewShowError,
} from "./newShowCompletion";
import { conToastError } from "@/utilities/utils";
import {
    drillImportFailed,
    isOlderDrillFormat,
    joinSentences,
} from "@/drillImport/DrillImportNotices";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import { DEFAULT_ACTIVITY } from "@/global/classes/Activities";
import { FieldProperties } from "@openmarch/core";
import { appearanceModelRawToParsed } from "@/entity-components/appearance";
import type { NewSectionAppearanceArgs } from "@/db-functions";
import type { PreviousDotsSectionAppearanceImport } from "@om-electron/main/services/previous-dots-import-service";

function toNewSectionAppearanceArgs(
    appearance: PreviousDotsSectionAppearanceImport,
): NewSectionAppearanceArgs {
    const parsed = appearanceModelRawToParsed({
        fill_color: appearance.fill_color,
        outline_color: appearance.outline_color,
        shape_type: appearance.shape_type,
        visible: appearance.visible,
        label_visible: appearance.label_visible,
        equipment_name: appearance.equipment_name,
        equipment_state: appearance.equipment_state,
    });
    return {
        section: appearance.section,
        ...parsed,
    };
}

interface NewShowDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onCreated: () => void;
}

const STEP_COPY: Record<
    NewShowStepId,
    { titleKey: string; descriptionKey?: string }
> = {
    start: {
        titleKey: "launchpage.newShow.steps.start.title",
        descriptionKey: "launchpage.newShow.steps.start.description",
    },
    project: {
        titleKey: "launchpage.newShow.steps.project.title",
        descriptionKey: "launchpage.newShow.steps.project.description",
    },
    ensemble: {
        titleKey: "launchpage.newShow.steps.ensemble.title",
        descriptionKey: "launchpage.newShow.steps.ensemble.description",
    },
    field: {
        // The Field step comes up for a blank show or a drill, which pick their activity there too
        titleKey: "launchpage.newShow.steps.field.activityTitle",
        descriptionKey: "launchpage.newShow.steps.field.activityDescription",
    },
    sections: {
        titleKey: "launchpage.newShow.steps.sections.title",
        descriptionKey: "launchpage.newShow.steps.sections.description",
    },
    performers: {
        titleKey: "launchpage.newShow.steps.performers.title",
        descriptionKey: "launchpage.newShow.steps.performers.description",
    },
    frontEnsemble: {
        titleKey: "launchpage.newShow.steps.frontEnsemble.title",
        descriptionKey: "launchpage.newShow.steps.frontEnsemble.description",
    },
    audio: {
        titleKey: "launchpage.newShow.steps.audio.title",
        descriptionKey: "launchpage.newShow.steps.audio.description",
    },
    tempo: {
        titleKey: "launchpage.newShow.steps.tempo.title",
        descriptionKey: "launchpage.newShow.steps.tempo.description",
    },
};

export default function NewShowDialog({
    open,
    onOpenChange,
    onCreated,
}: NewShowDialogProps) {
    const { t } = useTranslate();
    const queryClient = useQueryClient();
    const [wizardState, setWizardState] = useState<NewShowWizardState>(
        DEFAULT_NEW_SHOW_WIZARD_STATE,
    );
    const [currentStepIndex, setCurrentStepIndex] = useState(0);
    const [completedSteps, setCompletedSteps] = useState<ReadonlySet<number>>(
        () => new Set(),
    );
    /** Why the show couldn't be created, and where it was going */
    const [createError, setCreateError] = useState<{
        message: string;
        fileLocation: string | undefined;
        aboutFolder: boolean;
    } | null>(null);
    const [isCompleting, setIsCompleting] = useState(false);
    const [showExitConfirm, setShowExitConfirm] = useState(false);
    const [isCreatingDraft, setIsCreatingDraft] = useState(false);
    /** Counts closes, so a draft that finishes after the wizard closed is thrown away */
    const closeCountRef = useRef(0);

    const wizardSteps = useMemo(
        () => getWizardSteps(wizardState),
        [wizardState],
    );
    const currentStep = wizardSteps[currentStepIndex] ?? wizardSteps[0];
    const { problem: folderProblem, check: checkFolder } = useSaveFolderProblem(
        folderOfPath(wizardState.project?.fileLocation ?? ""),
        open && currentStep === "project",
    );
    const stepBlocker = useNewShowStepBlocker(wizardState, currentStep);
    const blocker =
        stepBlocker ??
        (currentStep === "project" && folderProblem
            ? "launchpage.newShow.blocked.folder"
            : null);
    const canGoNext = blocker === null;
    const isLastStep = currentStepIndex === wizardSteps.length - 1;
    const isFirstStep = currentStepIndex === 0;
    const canSkip = currentStep === "performers" || currentStep === "audio";

    const resetWizard = useCallback(() => {
        setCreateError(null);
        setWizardState(DEFAULT_NEW_SHOW_WIZARD_STATE);
        setCurrentStepIndex(0);
        setCompletedSteps(new Set());
    }, []);

    useEffect(() => {
        if (currentStepIndex >= wizardSteps.length) {
            setCurrentStepIndex(wizardSteps.length - 1);
        }
    }, [currentStepIndex, wizardSteps.length]);

    useEffect(() => {
        if (open) {
            resetWizard();
        }
    }, [open, resetWizard]);

    const closeAndReset = useCallback(async () => {
        closeCountRef.current += 1;
        if (wizardState.draftFilePath) {
            await window.electron.discardNewShowDraft();
            await invalidateDatabaseReadyQueries(queryClient);
        }
        resetWizard();
        onOpenChange(false);
    }, [wizardState.draftFilePath, queryClient, resetWizard, onOpenChange]);

    const requestClose = useCallback(() => {
        if (hasNewShowProgress(wizardState)) {
            setShowExitConfirm(true);
        } else {
            void closeAndReset();
        }
    }, [wizardState, closeAndReset]);

    const handleOpenChange = useCallback(
        (nextOpen: boolean) => {
            if (!nextOpen) {
                requestClose();
                return;
            }
            onOpenChange(true);
        },
        [requestClose, onOpenChange],
    );

    // The report drawer can't be used under the setup, so reporting a score that didn't import
    // leaves it first, asking (as closing does) when there's something to lose
    const reportAfterExit = useRef<(() => void) | null>(null);
    const leaveForReport = useCallback(
        (report: () => void) => {
            if (hasNewShowProgress(wizardState)) {
                reportAfterExit.current = report;
                setShowExitConfirm(true);
            } else {
                void closeAndReset().then(report);
            }
        },
        [wizardState, closeAndReset],
    );

    const confirmExit = useCallback(() => {
        const report = reportAfterExit.current;
        reportAfterExit.current = null;
        setShowExitConfirm(false);
        void closeAndReset().then(() => report?.());
    }, [closeAndReset]);

    const markStepComplete = useCallback(() => {
        setCompletedSteps((prev) => new Set(prev).add(currentStepIndex));
    }, [currentStepIndex]);

    const ensureDraftCreated = useCallback(async (): Promise<string | null> => {
        if (wizardState.draftFilePath) return wizardState.draftFilePath;
        const closeCount = closeCountRef.current;
        setIsCreatingDraft(true);
        try {
            const result = await window.electron.createNewShowDraft();
            if (typeof result === "number" || !result.path) {
                throw new Error("Failed to create draft file");
            }
            try {
                // The steps after this one write to the draft with undo history (a MusicXML import)
                await ensureHistoryTriggers();
            } catch (error) {
                await window.electron.discardNewShowDraft();
                await invalidateDatabaseReadyQueries(queryClient);
                throw error;
            }
            if (closeCountRef.current !== closeCount) {
                // The wizard closed while the draft was being made
                await window.electron.discardNewShowDraft();
                await invalidateDatabaseReadyQueries(queryClient);
                return null;
            }
            setWizardState((prev) => ({
                ...prev,
                draftFilePath: result.path,
            }));
            return result.path;
        } catch (error) {
            conToastError(t("launchpage.newShow.errors.createFailed"), error);
            return null;
        } finally {
            setIsCreatingDraft(false);
        }
    }, [wizardState.draftFilePath, t, queryClient]);

    const handleNext = useCallback(async (): Promise<boolean> => {
        if (!canGoNext || isCompleting || isCreatingDraft) return false;

        if (currentStep === "project") {
            // Asked again, in case the answer isn't in yet or Windows has changed its mind
            const closeCount = closeCountRef.current;
            setIsCreatingDraft(true);
            const canSave = await checkFolder();
            setIsCreatingDraft(false);
            if (!canSave || closeCountRef.current !== closeCount) return false;
            setCreateError((prev) => (prev?.aboutFolder ? null : prev));
            const draftFilePath = await ensureDraftCreated();
            if (!draftFilePath) return false;
        }

        markStepComplete();
        if (currentStepIndex < wizardSteps.length - 1) {
            setCurrentStepIndex((i) => i + 1);
            return true;
        }
        return false;
    }, [
        canGoNext,
        isCompleting,
        isCreatingDraft,
        currentStep,
        checkFolder,
        ensureDraftCreated,
        markStepComplete,
        currentStepIndex,
        wizardSteps.length,
    ]);

    const handleBack = useCallback(() => {
        if (currentStepIndex > 0) {
            setCurrentStepIndex((i) => i - 1);
        }
    }, [currentStepIndex]);

    const handleSkip = useCallback(() => {
        markStepComplete();
        if (currentStep === "performers") {
            setWizardState((prev) => ({
                ...prev,
                performers: { method: "skip", marchers: [] },
            }));
        } else if (currentStep === "audio") {
            setWizardState((prev) => ({
                ...prev,
                audio: { method: "skip" },
            }));
        }
        if (!isLastStep) {
            setCurrentStepIndex((i) => i + 1);
        }
    }, [currentStep, isLastStep, markStepComplete]);

    const handleStartBlank = useCallback(() => {
        setWizardState((prev) => ({
            ...prev,
            start: { mode: "blank" },
            previousDotsImport: undefined,
            drillImport: undefined,
            project: prev.project
                ? {
                      projectName: prev.project.projectName,
                      fileLocation: prev.project.fileLocation,
                  }
                : null,
            ensemble: null,
            field: null,
            performers: null,
        }));
        setCompletedSteps((prev) => {
            const next = new Set(prev);
            next.delete(0);
            return next;
        });
    }, []);

    const handleImportPrevious = useCallback(async (): Promise<boolean> => {
        setIsCreatingDraft(true);
        try {
            const result = await window.electron.choosePreviousDotsFile();
            if (!result) return false;

            const fieldTemplate = new FieldProperties(
                JSON.parse(result.fieldPropertiesJson),
            );
            const performers: NewShowPerformersData = {
                method: result.marchers.length > 0 ? "add" : "skip",
                marchers: result.marchers,
            };
            const fieldImage =
                result.fieldImage != null
                    ? result.fieldImage instanceof Uint8Array
                        ? result.fieldImage
                        : new Uint8Array(result.fieldImage)
                    : null;

            setWizardState((prev) => ({
                ...prev,
                start: { mode: "importPrevious" },
                project: {
                    projectName: prev.project?.projectName ?? "",
                    fileLocation: prev.project?.fileLocation ?? "",
                    designer: result.designer,
                    client: result.client,
                },
                ensemble: result.activity
                    ? { activity: result.activity }
                    : null,
                field: {
                    template: fieldTemplate,
                    isCustom: fieldTemplate.isCustom ?? false,
                },
                performers,
                drillImport: undefined,
                previousDotsImport: {
                    sourcePath: result.sourcePath,
                    field: {
                        template: fieldTemplate,
                        isCustom: fieldTemplate.isCustom ?? false,
                    },
                    fieldImage,
                    performers,
                    coordinates: result.coordinates,
                    sectionAppearances: result.sectionAppearances.map(
                        toNewSectionAppearanceArgs,
                    ),
                    tags: result.tags,
                    marcherTags: result.marcherTags,
                    pageNumberOffset: result.pageNumberOffset,
                },
            }));
            setCompletedSteps((prev) => {
                const next = new Set(prev);
                next.delete(0);
                return next;
            });
            return true;
        } catch (error) {
            conToastError(t("launchpage.newShow.errors.importFailed"), error);
            return false;
        } finally {
            setIsCreatingDraft(false);
        }
    }, [t]);

    const handleImportDrill = useCallback(async (): Promise<boolean> => {
        setIsCreatingDraft(true);
        let fileName: string | null = null;
        try {
            const file = await window.electron.chooseDrillFile();
            if (!file) return false;
            fileName = file.path.split(/[\\/]/).pop() ?? file.path;
            const show = await readDrillFile(file.path, file.bytes);
            // An indoor floor shows the drill's art in the floor picker, where it can be changed
            const drillField = fieldWithDrill(null, show.grid);
            const floorImage = drillFloorImage(show, drillField);
            setWizardState((prev) => {
                // Preset from the drill's grid; the field step can still change it. A field an
                // earlier pick's drill set, and its art, aren't this drill's
                const presetField = fieldWithDrill(
                    prev.drillImport ? null : prev.field,
                    show.grid,
                );
                // The drill's own field takes its art, or none: not a picture from an earlier pick
                const field =
                    drillField && presetField
                        ? { ...presetField, image: floorImage }
                        : presetField;
                return {
                    ...prev,
                    start: { mode: "importDrill" },
                    project: {
                        projectName:
                            prev.project?.projectName || (show.title ?? ""),
                        fileLocation: prev.project?.fileLocation ?? "",
                        designer: prev.project?.designer,
                        client: prev.project?.client,
                    },
                    // Known before the Field step opens, so its activity picker doesn't reset the
                    // drill's field to the activity's: a drill on an indoor floor is for an indoor one
                    ensemble: {
                        activity: activityWithDrill(
                            prev.ensemble?.activity,
                            field,
                            show,
                        ),
                    },
                    field,
                    // The drill brings the cast and the counts
                    performers: { method: "skip", marchers: [] },
                    tempo: { method: "skip" },
                    previousDotsImport: undefined,
                    drillImport: {
                        sourcePath: file.path,
                        show,
                        fromPackage: isDrillPackageBytes(file.bytes),
                        floorArt: floorImage,
                    },
                };
            });
            setCompletedSteps((prev) => {
                const next = new Set(prev);
                next.delete(0);
                return next;
            });
            return true;
        } catch (error) {
            console.error("Drill import failed", error);
            const olderFormat = isOlderDrillFormat(error);
            drillImportFailed({
                message: olderFormat
                    ? t("drillImport.failed.olderFormat")
                    : joinSentences(
                          t("launchpage.newShow.errors.drillImportFailed"),
                          error instanceof Error
                              ? error.message
                              : String(error),
                      ),
                fileName,
                olderFormat,
                source: "new show",
                // The report drawer can't be used under the wizard; nothing's been made yet
                beforeReport: () => void closeAndReset(),
            });
            return false;
        } finally {
            setIsCreatingDraft(false);
        }
    }, [t, closeAndReset]);

    const handleComplete = useCallback(async (): Promise<boolean> => {
        if (isCompleting) return false;
        const closeCount = closeCountRef.current;
        setIsCompleting(true);
        setCreateError(null);
        try {
            const withDefaults: NewShowWizardState = {
                ...wizardState,
                ensemble: wizardState.ensemble ?? {
                    activity: DEFAULT_ACTIVITY,
                },
                field: wizardState.field ?? {
                    template:
                        FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES,
                    isCustom: false,
                },
                performers: wizardState.performers ?? {
                    method: "skip",
                    marchers: [],
                },
                audio: wizardState.audio ?? { method: "skip" },
                tempo: wizardState.tempo ?? { method: "skip" },
            };

            const draftFilePath =
                withDefaults.draftFilePath ?? (await ensureDraftCreated());
            if (!draftFilePath) return false;

            const form = wizardStateToFormState({
                ...withDefaults,
                draftFilePath,
            });

            await completeNewShow(form, queryClient);
            resetWizard();
            onCreated();
            onOpenChange(false);
            return true;
        } catch (error) {
            // Only NewShowError messages are written for people; anything else is internal
            // detail ("Missing beat at position…"), only logged. Said in the dialog, which covers the
            // toasts' corner of the window
            console.error("Couldn't create the show:", error);
            // Discarded while it was being saved: there's nothing left to say it about
            if (closeCountRef.current !== closeCount) return false;
            setCreateError({
                message:
                    error instanceof NewShowError && error.message
                        ? error.message
                        : t("launchpage.newShow.errors.createFailed"),
                fileLocation: wizardState.project?.fileLocation,
                aboutFolder: error instanceof NewShowError && error.aboutFolder,
            });
            return false;
        } finally {
            setIsCompleting(false);
        }
    }, [
        isCompleting,
        wizardState,
        ensureDraftCreated,
        queryClient,
        t,
        resetWizard,
        onCreated,
        onOpenChange,
    ]);

    // Enter (or choosing a Start card with Enter) asks to go on; it runs once the press's own
    // changes have rendered, so it judges the step as it now is: a field that keeps its value
    // on blur, or a file just picked, counts
    const [advanceRequest, setAdvanceRequest] = useState(0);
    const [refusedEnterCount, setRefusedEnterCount] = useState(0);
    const blurredField = useRef<HTMLElement | null>(null);
    const requestAdvance = useCallback(
        () => setAdvanceRequest((n) => n + 1),
        [],
    );
    useEffect(() => {
        if (advanceRequest === 0) return;
        const field = blurredField.current;
        blurredField.current = null;
        // Focus goes back to the field Enter was pressed in whenever the dialog stays on its
        // step (refused, busy, or the show's file couldn't be made), so the keys go on working
        const refocusField = () => {
            const active = document.activeElement;
            if (
                field?.isConnected &&
                (active === null || active === document.body)
            )
                field.focus({ preventScroll: true });
        };
        if (isCompleting || isCreatingDraft) {
            refocusField();
            return;
        }
        if (!canGoNext) {
            // Next lights up and says why; the field stays where it was, to fix
            setRefusedEnterCount((n) => n + 1);
            refocusField();
            return;
        }
        // Only when it stayed: a new step moves focus itself, and refocusing the old field first
        // would have a screen reader read it out on the way
        void (isLastStep ? handleComplete() : handleNext()).then((movedOn) => {
            if (!movedOn) refocusField();
        });
        // Only a new request runs it
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [advanceRequest]);

    const handleDialogKeyDown = useCallback(
        (event: ReactKeyboardEvent<HTMLDivElement>) => {
            if (wizardKeyIntent(event) !== "next") return;
            event.preventDefault();
            if (isCompleting || isCreatingDraft) return;
            // As a click on Next would, the field gives up focus first, so one that keeps what
            // was typed on blur (the step size warning, the tempo) has kept it
            const active = document.activeElement;
            if (active instanceof HTMLInputElement) {
                blurredField.current = active;
                active.blur();
            }
            requestAdvance();
        },
        [isCompleting, isCreatingDraft, requestAdvance],
    );

    const handleProjectChange = useCallback((project: NewShowProjectData) => {
        setWizardState((prev) => ({ ...prev, project }));
    }, []);

    const handleEnsembleChange = useCallback(
        (ensemble: NewShowEnsembleData) => {
            setWizardState((prev) => ({ ...prev, ensemble }));
        },
        [],
    );

    const handleFieldChange = useCallback((field: NewShowFieldData) => {
        setWizardState((prev) => ({ ...prev, field }));
    }, []);

    const handleCastPicksChange = useCallback((castPicks: CastPicks) => {
        setWizardState((prev) =>
            prev.drillImport
                ? { ...prev, drillImport: { ...prev.drillImport, castPicks } }
                : prev,
        );
    }, []);

    const handlePerformersChange = useCallback(
        (performers: NewShowPerformersData) => {
            setWizardState((prev) => ({ ...prev, performers }));
        },
        [],
    );

    const handleFrontEnsembleChange = useCallback(
        (frontEnsemble: NewShowFrontEnsembleData) => {
            setWizardState((prev) => ({ ...prev, frontEnsemble }));
        },
        [],
    );

    const handleAudioChange = useCallback((audio: NewShowAudioData) => {
        setWizardState((prev) => ({ ...prev, audio }));
    }, []);

    const handleTempoChange = useCallback((tempo: NewShowTempoData) => {
        setWizardState((prev) => ({ ...prev, tempo }));
    }, []);

    const { drillImport } = wizardState;
    const drillFloor = useMemo(() => {
        if (!drillImport) return null;
        const field = fieldWithDrill(null, drillImport.show.grid);
        return field && indoorFloorOf(field.template) !== null
            ? { ...field, image: drillImport.floorArt ?? null }
            : null;
    }, [drillImport]);

    const stepContent = useMemo(() => {
        switch (currentStep) {
            case "start":
                return (
                    <StartStep
                        start={wizardState.start}
                        importedSourcePath={
                            wizardState.previousDotsImport?.sourcePath
                        }
                        importedPerformerCount={
                            wizardState.previousDotsImport?.performers.marchers
                                .length
                        }
                        onStartBlank={() => {
                            handleStartBlank();
                        }}
                        onImportPrevious={handleImportPrevious}
                        onImportDrill={handleImportDrill}
                        onContinue={requestAdvance}
                        drillSourcePath={wizardState.drillImport?.sourcePath}
                        drillPerformerCount={
                            wizardState.drillImport?.show.performers.length
                        }
                        drillSetCount={
                            wizardState.drillImport?.show.sets.length
                        }
                        isImporting={isCreatingDraft}
                    />
                );
            case "project":
                return (
                    <ProjectStep
                        project={wizardState.project}
                        onChange={handleProjectChange}
                        folderProblem={folderProblem}
                    />
                );
            case "ensemble":
                return (
                    <EnsembleStep
                        ensemble={wizardState.ensemble}
                        onChange={handleEnsembleChange}
                    />
                );
            case "field":
                return (
                    <FieldStep
                        ensemble={wizardState.ensemble}
                        field={wizardState.field}
                        onChange={handleFieldChange}
                        onEnsembleChange={handleEnsembleChange}
                        drillFloor={drillFloor}
                    />
                );
            case "sections":
                return wizardState.drillImport ? (
                    <SectionsStep
                        drill={wizardState.drillImport}
                        onChange={handleCastPicksChange}
                    />
                ) : null;
            case "performers":
                return (
                    <PerformersStep
                        performers={wizardState.performers}
                        onChange={handlePerformersChange}
                    />
                );
            case "frontEnsemble":
                return (
                    <FrontEnsembleStep
                        frontEnsemble={wizardState.frontEnsemble}
                        onChange={handleFrontEnsembleChange}
                    />
                );
            case "audio":
                return (
                    <AudioStep
                        audio={wizardState.audio}
                        onChange={handleAudioChange}
                    />
                );
            case "tempo":
                return (
                    <TempoStep
                        tempo={wizardState.tempo}
                        onChange={handleTempoChange}
                        leaveForReport={leaveForReport}
                    />
                );
            default:
                return null;
        }
    }, [
        currentStep,
        wizardState.start,
        wizardState.project,
        folderProblem,
        wizardState.ensemble,
        wizardState.field,
        wizardState.performers,
        wizardState.frontEnsemble,
        wizardState.audio,
        wizardState.tempo,
        wizardState.previousDotsImport,
        wizardState.drillImport,
        drillFloor,
        isCreatingDraft,
        handleStartBlank,
        handleImportPrevious,
        handleImportDrill,
        requestAdvance,
        handleProjectChange,
        handleEnsembleChange,
        handleFieldChange,
        handleCastPicksChange,
        handlePerformersChange,
        handleFrontEnsembleChange,
        handleAudioChange,
        handleTempoChange,
        leaveForReport,
    ]);

    const stepCopy = STEP_COPY[currentStep];
    // It stays on the way back to Project details, until the show gets another name or folder.
    // That step says what's wrong with the folder by itself, as it is now
    const shownCreateError =
        createError?.fileLocation === wizardState.project?.fileLocation &&
        !(currentStep === "project" && createError?.aboutFolder)
            ? createError?.message
            : undefined;

    return (
        <>
            <Dialog open={open} onOpenChange={handleOpenChange}>
                <DialogContent
                    className="touch:h-[min(85dvh,52rem)]! touch:max-h-[min(85dvh,52rem)]! flex h-[min(88dvh,50rem)]! max-h-[88dvh]! w-[64rem] max-w-[95vw] flex-col overflow-hidden"
                    onPointerDownOutside={(e) => {
                        if (isCompleting || isCreatingDraft) {
                            e.preventDefault();
                        }
                    }}
                    onEscapeKeyDown={(e) => {
                        e.preventDefault();
                        requestClose();
                    }}
                    onKeyDown={handleDialogKeyDown}
                >
                    <DialogTitle>
                        <T keyName="launchpage.newShow.title" />
                    </DialogTitle>
                    <NewShowModalLayout
                        currentStepIndex={currentStepIndex}
                        steps={wizardSteps}
                        stepTitle={t(stepCopy.titleKey)}
                        stepDescription={
                            currentStep === "field" &&
                            isIndoorFloorActivity(
                                wizardState.ensemble?.activity,
                            )
                                ? t(
                                      "launchpage.newShow.steps.field.indoorDescription",
                                  )
                                : stepCopy.descriptionKey
                                  ? t(stepCopy.descriptionKey)
                                  : undefined
                        }
                        onNext={() => void handleNext()}
                        onBack={handleBack}
                        canGoNext={canGoNext && !isCreatingDraft}
                        isLastStep={isLastStep}
                        isFirstStep={isFirstStep}
                        onComplete={() => void handleComplete()}
                        onSkip={canSkip ? handleSkip : undefined}
                        canSkip={canSkip}
                        isCompleting={isCompleting || isCreatingDraft}
                        completedSteps={completedSteps}
                        blockedReason={blocker ? t(blocker) : undefined}
                        refusedEnterCount={refusedEnterCount}
                        errorMessage={shownCreateError}
                    >
                        {stepContent}
                    </NewShowModalLayout>
                </DialogContent>
            </Dialog>

            <AlertDialog
                open={showExitConfirm}
                onOpenChange={(nextOpen) => {
                    // Kept editing: no report after all
                    if (!nextOpen) reportAfterExit.current = null;
                    setShowExitConfirm(nextOpen);
                }}
            >
                <AlertDialogContent>
                    <AlertDialogTitle>
                        <T keyName="launchpage.newShow.exitConfirm.title" />
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                        <T keyName="launchpage.newShow.exitConfirm.description" />
                    </AlertDialogDescription>
                    <div className="flex justify-end gap-8">
                        <AlertDialogCancel>
                            <Button
                                variant="secondary"
                                size="compact"
                                onClick={() => {
                                    reportAfterExit.current = null;
                                    setShowExitConfirm(false);
                                }}
                            >
                                <T keyName="launchpage.newShow.exitConfirm.cancel" />
                            </Button>
                        </AlertDialogCancel>
                        <AlertDialogAction>
                            <Button
                                variant="red"
                                size="compact"
                                onClick={confirmExit}
                            >
                                <T keyName="launchpage.newShow.exitConfirm.confirm" />
                            </Button>
                        </AlertDialogAction>
                    </div>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
