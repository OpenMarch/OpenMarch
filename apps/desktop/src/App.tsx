import AddDrillDialog from "@/drillImport/AddDrillDialog";
import { threeZoomControls } from "@/field/three/fieldNavigation";
import { useRecordPathStore } from "@/pathways/recordPathStore";
import { reportWindowLoaded } from "@/analytics/usageEvents";
import {
    reportExtras,
    takeDrillImportReportOnLoad,
} from "@/drillImport/importReport";
import {
    checkDrillImport,
    DrillImportCheckCard,
    DrillImportFailedDialog,
} from "@/drillImport/DrillImportNotices";
import Toolbar, { PreviewToolbar } from "@/components/toolbar/Toolbar";
import Inspector from "@/components/inspector/Inspector";
import SidebarModal from "@/components/sidebar/SidebarModal";
import { SelectedPageProvider } from "@/context/SelectedPageContext";
import { SelectedMarchersProvider } from "@/context/SelectedMarchersContext";
import { IsPlayingProvider } from "@/context/IsPlayingContext";
import StateInitializer from "@/components/singletons/StateInitializer";
import { View3dPublisher } from "@/view3d/sync/useView3dPublisher";
import TimelineResolverHost from "@/timeline/TimelineResolverHost";
import LaunchPage from "@/components/launchpage/LaunchPage";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import CommandPalette from "@/shortcuts/palette/CommandPalette";
import LongPressGuard from "@/components/ui/LongPressGuard";
import ExportCoordinatesModal from "@/components/exporting/ExportCoordinatesModal";
import ShortcutDispatcher from "@/shortcuts/ShortcutDispatcher";
import ModelFileDrop from "@/components/items/modelImport/ModelFileDrop";
import { configureModelImportSession } from "@/showAssets/modelImport/review/modelImportSession";
import { appModelImportDeps } from "@/showAssets/modelImport/review/modelImportSessionApp";
import {
    EditorActionHandlers,
    FileActionHandlers,
    ShowFileActionHandlers,
} from "@/shortcuts/ActionHandlers";
import { startMenuShortcutsSync } from "@/shortcuts/menuShortcuts";
import TimelineContainer from "@/components/timeline/TimelineContainer";
import { TimelineSplitter } from "@/components/timeline/TimelineSplitter";
import clsx from "clsx";
import { useTempoModeStore } from "@/tempo/tempoModeStore";
import { SelectedAudioFileProvider } from "@/context/SelectedAudioFileContext";
import { TooltipProvider } from "@radix-ui/react-tooltip";
import WorkingCopyConflictDialog from "@/components/workingCopy/WorkingCopyConflictDialog";
import TitleBar from "@/components/titlebar/TitleBar";
import { useUiSettingsStore } from "./stores/UiSettingsStore";
import { useSnapOnWhenFileOpens } from "./hooks/useSnapOnWhenFileOpens";
import CanvasZoomControls from "@/components/canvas/CanvasZoomControls";
import FieldDisplayBar from "@/components/canvas/display/FieldDisplayBar";
import Sidebar from "@/components/sidebar/Sidebar";
import Toaster from "./components/ui/Toaster";
import SvgPreviewHandler from "./utilities/SvgPreviewHandler";
import { useIsPreviewMode } from "./stores/PreviewModeStore";
import { PreviewModeHost } from "./components/preview/PreviewMode";
import { useEditorModeStore } from "./stores/EditorModeStore";
import { useIsFieldEditMode } from "./field/editMode/fieldEditModeStore";
import ErrorBoundary from "./ErrorBoundary";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "./global/queryClient";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { resetTimelineChangeLog, setUpUndoTriggers } from "./db-functions";
import { resetHistorySteps } from "./db-functions/historySteps";
import { startAgentBridge } from "./agents/agentBridge";
import {
    nameOpenShow,
    showClosed,
    showNameFromPath,
    showOpened,
} from "./agents/openShow";
import { db } from "./global/database/db";
import {
    historyKeys,
    refreshAfterStoredCounts,
    rereadAfterRollbacks,
} from "./hooks/queries/useHistory";
import tolgee from "./global/singletons/Tolgee";
import { clearNewShowDialogSessionFlag } from "./utilities/openNewShowDialog";
import AlertModal from "./components/AlertModal";
import DeleteMarchersDialog from "./components/marcher/DeleteMarchersDialog";
import ConvertShowDialog from "./components/ConvertShowDialog";
import ShortcutsDialog from "./components/ShortcutsDialog";
import HelpDialog from "./components/help/HelpDialog";
import MusicXmlChecksDialog from "./components/music/MusicXmlChecksDialog";
import { MusicXmlImportFailedDialog } from "./components/music/MusicXmlImportNotices";
import WebWelcomeModal from "./components/WebWelcomeModal";
import WebSettingsSheet from "./components/WebSettingsSheet";
import { AuthEvents } from "./auth/useAuth";
import ReportDrawer, { ReportRecordingBar } from "./feedback/ReportDrawer";
import { canSendReports } from "./feedback/openReport";
import WebHomeScreenPrompt from "./components/web/WebHomeScreenPrompt";
import WebVersionsDialog from "./components/web/WebVersionsDialog";
import ExportFontsKeeper from "./components/web/ExportFontsKeeper";
import { hasUpdater, isWebBuild } from "./utilities/webBuild";
import { useLoadFileErrorHandler } from "./hooks/useLoadFileErrorHandler";
import { toast } from "sonner";
import { version as currentVersion } from "../package.json";
import CheckForUpdatesHandler from "@/updates/CheckForUpdatesHandler";
import { shouldShowUpdateNotification } from "./utilities/updateNotification";
import { shouldShowWelcomeFlow } from "./components/welcome/welcomeFlowSteps";
import WelcomeScreen from "./components/welcome/WelcomeScreen";
import { useAnalyticsQuestionStore } from "./stores/AnalyticsQuestionStore";
import { useIsTouchMode } from "./stores/InputModeStore";
import { useOnScreenKeyboard } from "./hooks/useOnScreenKeyboard";
import { startAudioUnlock } from "./utilities/audioUnlock";
import { audioContextRef } from "@/components/timeline/audio/AudioPlayer";
import { readOpeningMusic } from "@/components/timeline/audio/openingMusic";
import {
    inspectorLayout,
    type InspectorChoices,
} from "./utilities/inspectorLayout";
import InspectorDock from "@/components/layout/InspectorDock";
import WindowTooSmallNotice from "@/components/layout/WindowTooSmallNotice";
import { useWindowSize } from "./hooks/useWindowSize";
import { siteUrl } from "@/global/siteUrl";

// The field's own chunk, so the launch page doesn't load three.js
const ThreeField = lazy(() => import("@/field/three/ThreeField"));

// The Props panel's model import (fork #999) runs in a worker and saves through this client
configureModelImportSession(appModelImportDeps(queryClient));

function App() {
    useLoadFileErrorHandler();
    const [databaseIsReady, setDatabaseIsReady] = useState(false);
    /** Whether the window knows if a show is open: agents' calls wait for it (`app_closed`) */
    const [showStateKnown, setShowStateKnown] = useState(false);
    /** Whether asking for that failed: the start page shows, as with no show open */
    const [showStateFailed, setShowStateFailed] = useState(false);
    /** Whether a show was open as this window loaded, rather than opened in it since */
    const [showOpenAtLoad, setShowOpenAtLoad] = useState(false);
    const editorModeLoaded = useEditorModeStore((s) => s.loaded);
    const editorMode = useEditorModeStore((s) => s.mode);
    const analyticsQuestion = useAnalyticsQuestionStore((s) => s.status);
    // Setup isn't finished (no mode, or the analytics question unanswered) but
    // a show opened at launch: the welcome flow comes first (desktop only; the
    // launch page shows it when no show is open).
    const welcomeBeforeShow =
        !isWebBuild &&
        databaseIsReady &&
        shouldShowWelcomeFlow({
            loaded: editorModeLoaded,
            mode: editorMode,
            analytics: analyticsQuestion,
        });
    const fetchUiSettings = useUiSettingsStore((s) => s.fetchUiSettings);
    // Preview watches the show: no toolbar, sidebar or inspector
    const preview = useIsPreviewMode();
    const isTouchMode = useIsTouchMode();
    const windowSize = useWindowSize();
    const [inspectorChoices, setInspectorChoices] = useState<InspectorChoices>({
        side: null,
        drawer: false,
    });
    const inspector = inspectorLayout(
        windowSize.width,
        windowSize.height,
        isTouchMode,
        inspectorChoices,
    );
    const drawerShown = inspector.presentation === "drawer";
    const setInspectorOpen = useCallback(
        (open: boolean) =>
            setInspectorChoices((choices) =>
                drawerShown
                    ? { ...choices, drawer: open }
                    : { ...choices, side: open },
            ),
        [drawerShown],
    );

    useOnScreenKeyboard();

    // iPads and phones: audio may only start during a press.
    useEffect(() => startAudioUnlock(() => [audioContextRef]), []);

    // Check if running in codegen mode
    const isCodegen = window.electron.isCodegen;
    if (isCodegen) {
        // eslint-disable-next-line no-console
        console.log("🎭 React app running in Playwright Codegen mode");
    }

    useEffect(() => {
        // Check if database is ready
        window.electron
            .databaseIsReady()
            .then((result: boolean) => {
                // A show opened instead of the start page that would have opened the dialog
                if (result) {
                    clearNewShowDialogSessionFlag();
                    readOpeningMusic();
                }
                setDatabaseIsReady(result);
                setShowStateKnown(true);
                setShowOpenAtLoad(result);
                // Only here, as the window loads: opening, creating or closing a show reloads it,
                // and the page being left must not report the show it hands over
                reportWindowLoaded(result);
            })
            .catch((error: unknown) => {
                console.error("Couldn't tell whether a show is open:", error);
                setShowStateFailed(true);
            });
    }, []);

    useEffect(() => {
        const previousVersion = localStorage.getItem("openmarch:lastVersion");
        localStorage.setItem("openmarch:lastVersion", currentVersion);

        if (shouldShowUpdateNotification(previousVersion, currentVersion)) {
            toast.info(tolgee.t("app.updated", { version: currentVersion }), {
                duration: 10_000,
                action: {
                    label: tolgee.t("app.releaseNotes"),
                    onClick: () =>
                        window.electron.openExternal(
                            siteUrl("/download/#releases"),
                        ),
                },
            });
        }
    }, []);

    useEffect(() => {
        fetchUiSettings();
    }, [fetchUiSettings]);

    // A show just made from another app's drill: say once which pages to check, in the window
    // the show loads in (the wizard's own window reloads once the show is saved)
    useEffect(() => {
        const report = takeDrillImportReportOnLoad(showOpenAtLoad);
        if (!report) return;
        const shown = report.pages.slice(0, 12);
        const lead =
            report.notices === 0
                ? tolgee.t("app.drillImportedClean")
                : // Every notice is about the whole show: no page to name
                  report.pages.length === 0
                  ? tolgee.t("app.drillImportedShow", { count: report.notices })
                  : tolgee.t("app.drillImported", {
                        count: report.notices,
                        pages:
                            shown.join(", ") +
                            (report.pages.length > shown.length ? ", …" : ""),
                    });
        const extras = reportExtras(report, (key, params) =>
            tolgee.t(key, params as Record<string, string | number>),
        );
        checkDrillImport({ lines: [lead, ...extras], source: "new show" });
    }, [showOpenAtLoad]);

    // A forgotten Snap toggle doesn't carry into the file just opened or made
    useSnapOnWhenFileOpens(databaseIsReady);

    /**
     * Invalidate history queries when a mutation is added.
     * This is to keep the UI fresh for when an undo/redo is available.
     */
    useEffect(() => {
        const unsubscribe = queryClient
            .getMutationCache()
            .subscribe((event) => {
                if (event?.type === "updated") {
                    void queryClient.invalidateQueries({
                        queryKey: historyKeys.all(),
                    });
                }
            });
        return () => unsubscribe();
    }, [databaseIsReady]);

    useEffect(() => refreshAfterStoredCounts(queryClient), [databaseIsReady]);

    useEffect(() => rereadAfterRollbacks(queryClient), []);

    useEffect(() => {
        if (databaseIsReady)
            setUpUndoTriggers(db).catch((error) => {
                console.error("Error creating undo triggers:", error);
            });
    }, [databaseIsReady]);

    // Who made each undo step is kept for the open show only: steps from before an open count as
    // the person's, and an agent's step ids from another show are unknown (ADR 0022 §5)
    useEffect(() => resetHistorySteps(), [databaseIsReady]);

    // Each open gives the show a new id for agents (ADR 0022 §4 "Which show")
    useEffect(() => {
        if (!databaseIsReady) {
            showClosed();
            return;
        }
        const { id } = showOpened();
        void window.electron
            ?.databaseGetPath?.()
            .then((path: string | null | undefined) =>
                nameOpenShow(id, showNameFromPath(path)),
            )
            .catch(() => undefined);
    }, [databaseIsReady]);

    // Agents' calls (ADR 0022): the server is in main and off unless turned on in Settings. The
    // editor says it is ready only once it knows whether a show is open; until then main answers
    // `app_closed`, not `no_show_open`
    useEffect(
        () => (isWebBuild || !showStateKnown ? undefined : startAgentBridge()),
        [showStateKnown],
    );

    // The app menu shows each item's key as the user has it (ADR 0003, fork #1494)
    useEffect(
        () =>
            isWebBuild
                ? undefined
                : startMenuShortcutsSync(window.electron?.setMenuShortcuts),
        [],
    );

    useEffect(() => {
        // A file was just opened (the window reloads on every open): drop change-log rows left by
        // writes outside the wrapper, such as migrations or repair, and have listeners cold-build
        if (databaseIsReady)
            resetTimelineChangeLog(db).catch((error) => {
                console.error("Error clearing the timeline change log:", error);
            });
    }, [databaseIsReady]);

    // Inject Tolgee API key
    useEffect(() => {
        async function injectTolgeeApiKey() {
            const tolgeeDevTools = await window.electron.invoke(
                "settings:get",
                "tolgeeDevTools",
            );
            const tolgeeApiKey = await window.electron.invoke(
                "settings:get",
                "tolgeeApiKey",
            );
            if (tolgeeDevTools && tolgeeApiKey) {
                tolgee.updateOptions({
                    apiKey: tolgeeApiKey,
                });
                // Loaded only here: it is 880 KiB that nearly nobody turns on
                const { InContextTools } = await import("@tolgee/web/tools");
                tolgee.addPlugin(InContextTools());
            }
        }
        void injectTolgeeApiKey();
    }, []);

    // Tempo mode: the tempo lanes are the only thing in focus; the rest steps back and
    // takes no input until tempo mode is done
    const tempoMode = useTempoModeStore((s) => s.on);
    const fieldEditing = useIsFieldEditMode();
    const tempoModeClass = clsx(
        "transition-opacity duration-200",
        tempoMode && "pointer-events-none opacity-30 select-none",
    );
    // Record mode (Record path, owner 2026-12-03): only the field and its Record bar take input;
    // the rest is shaded and inert until Done, so it's plain takes are still being recorded. The
    // timeline is shaded less: its red band is where the takes record.
    const recordMode = useRecordPathStore((s) => s.phase !== "idle");
    const recordModeClass = clsx(
        "transition-opacity duration-200",
        recordMode && "pointer-events-none opacity-30 select-none",
    );

    return (
        <ErrorBoundary>
            <QueryClientProvider client={queryClient}>
                {/* Sign-in results land even while no sign-in panel is open */}
                <AuthEvents />
                {process.env.NODE_ENV !== "production" && (
                    <ReactQueryDevtools initialIsOpen={false} />
                )}
                <main className="app-frame bg-bg-1 text-text outline-accent fixed inset-0 flex min-h-0 min-w-0 flex-col overflow-hidden font-sans">
                    {/* Codegen mode indicator */}
                    {isCodegen && (
                        <div className="bg-yellow px-16 py-8 text-center font-bold text-black">
                            {tolgee.t("app.codegenBanner")}
                        </div>
                    )}
                    <AlertModal />
                    {isWebBuild && <WebWelcomeModal />}
                    <ConvertShowDialog />
                    {isWebBuild && <WebSettingsSheet />}
                    {canSendReports && <ReportRecordingBar />}
                    {canSendReports && (
                        <ReportDrawer
                            placement={drawerShown ? "sheet" : "overlay"}
                        />
                    )}
                    {isWebBuild && <WebHomeScreenPrompt />}
                    {isWebBuild && <WebVersionsDialog />}
                    <ShortcutDispatcher />
                    <ShowFileActionHandlers />
                    {hasUpdater && <CheckForUpdatesHandler />}
                    <CommandPalette />
                    <ShortcutsDialog />
                    <HelpDialog />
                    {databaseIsReady && <AddDrillDialog />}
                    <DrillImportFailedDialog />
                    {databaseIsReady && <DrillImportCheckCard />}
                    <MusicXmlChecksDialog />
                    <MusicXmlImportFailedDialog />
                    <LongPressGuard />
                    <WindowTooSmallNotice size={windowSize} />
                    {/* The start page only once it's known that no show is open: drawing it first
                        for every show delayed the editor, and it flashed by */}
                    {!databaseIsReady &&
                    !showStateKnown &&
                    !showStateFailed ? null : !databaseIsReady ? (
                        <SelectedAudioFileProvider>
                            <FileActionHandlers />
                            <LaunchPage
                                setDatabaseIsReady={setDatabaseIsReady}
                            />
                        </SelectedAudioFileProvider>
                    ) : welcomeBeforeShow ? (
                        <WelcomeScreen />
                    ) : (
                        <TooltipProvider
                            delayDuration={500}
                            skipDelayDuration={500}
                        >
                            <IsPlayingProvider>
                                <SelectedPageProvider>
                                    <SelectedMarchersProvider>
                                        <SelectedAudioFileProvider>
                                            <StateInitializer />
                                            <FileActionHandlers />
                                            <EditorActionHandlers />
                                            <DeleteMarchersDialog />
                                            <ModelFileDrop />
                                            <ExportCoordinatesModal />
                                            {isWebBuild && hasUpdater && (
                                                <ExportFontsKeeper />
                                            )}
                                            {/* Below SelectedMarchersProvider: its page bridge moves the
                                                playhead to a page in the same commit before the provider
                                                drops hidden marchers (fork #1552) */}
                                            <TimelineResolverHost />
                                            <View3dPublisher />
                                            <SvgPreviewHandler />
                                            <PreviewModeHost />
                                            <TitleBar showControls />
                                            <WorkingCopyConflictDialog />
                                            <>
                                                <div
                                                    id="app"
                                                    className="relative flex h-full min-h-0 w-full gap-8 px-8 pb-8"
                                                >
                                                    <div
                                                        id="workspace"
                                                        className="relative flex h-full min-h-0 w-full min-w-0 flex-col gap-8"
                                                    >
                                                        {preview ? (
                                                            // Only the workspace switch, to go back, and the 3D View
                                                            <PreviewToolbar />
                                                        ) : (
                                                            <div
                                                                className={clsx(
                                                                    tempoModeClass,
                                                                    recordModeClass,
                                                                )}
                                                                inert={
                                                                    tempoMode ||
                                                                    recordMode
                                                                }
                                                            >
                                                                <Toolbar
                                                                    tempoMode={
                                                                        tempoMode
                                                                    }
                                                                    tempoModeClass={
                                                                        tempoModeClass
                                                                    }
                                                                />
                                                            </div>
                                                        )}
                                                        <div
                                                            className={clsx(
                                                                "relative flex h-full min-h-0 min-w-0 gap-8",
                                                                tempoModeClass,
                                                                // the taller tempo pane can leave the sidebar short
                                                                tempoMode &&
                                                                    "overflow-hidden",
                                                            )}
                                                            inert={tempoMode}
                                                        >
                                                            {!preview && (
                                                                <div
                                                                    className={clsx(
                                                                        "flex h-full min-h-0 shrink-0",
                                                                        recordModeClass,
                                                                    )}
                                                                    inert={
                                                                        recordMode
                                                                    }
                                                                >
                                                                    <Sidebar />
                                                                    <SidebarModal />
                                                                </div>
                                                            )}
                                                            <Suspense>
                                                                <ThreeField />
                                                            </Suspense>
                                                            {/* The Edit field mode holds the view still, fitted inside its rulers */}
                                                            {!fieldEditing && (
                                                                <>
                                                                    <CanvasZoomControls
                                                                        canvas={
                                                                            threeZoomControls
                                                                        }
                                                                    />
                                                                    <FieldDisplayBar />
                                                                </>
                                                            )}
                                                        </div>
                                                        <TimelineSplitter>
                                                            <div
                                                                className={clsx(
                                                                    "flex min-h-0 flex-1 flex-col transition-opacity duration-200",
                                                                    recordMode &&
                                                                        "pointer-events-none opacity-60 select-none",
                                                                )}
                                                                inert={
                                                                    recordMode
                                                                }
                                                            >
                                                                <TimelineContainer />
                                                            </div>
                                                        </TimelineSplitter>
                                                    </div>
                                                    {!preview && (
                                                        <InspectorDock
                                                            layout={inspector}
                                                            onOpenChange={
                                                                setInspectorOpen
                                                            }
                                                            className={clsx(
                                                                tempoModeClass,
                                                                recordModeClass,
                                                            )}
                                                            inert={
                                                                tempoMode ||
                                                                recordMode
                                                            }
                                                        >
                                                            <Inspector />
                                                        </InspectorDock>
                                                    )}
                                                </div>
                                            </>
                                            <Toaster />
                                        </SelectedAudioFileProvider>
                                    </SelectedMarchersProvider>
                                </SelectedPageProvider>
                            </IsPlayingProvider>
                        </TooltipProvider>
                    )}
                </main>
            </QueryClientProvider>
        </ErrorBoundary>
    );
}

export default App;
