/* eslint-disable no-console */
import {
    MENU_ACTION_CHANNEL,
    MENU_CHECKED_CHANNEL,
    MENU_HISTORY_CHANNEL,
    MENU_SHORTCUTS_CHANNEL,
    parseMenuChecked,
    parseMenuHistory,
    parseMenuShortcuts,
    type MenuHistoryLabels,
    type MenuShortcuts,
} from "../../src/global/menuActions";
import {
    app,
    autoUpdater as nativeAutoUpdater,
    type BaseWindow,
    BrowserWindow,
    shell,
    ipcMain,
    Menu,
    dialog,
} from "electron";
import Store from "electron-store";
import { dialogDefaultPath, rememberDialogFolder } from "./dialogFolder";
import { closeActionFor } from "./close-window";
import { createLaunchFile } from "./launchFile";
import { showArgument } from "./showArgument";
import { createRefusedOpen } from "./refusedOpen";
import { startupShowToOpen } from "./startupShow";
import * as fs from "fs";
import { release } from "node:os";
import {
    GPU_CRASHED_CHANNEL,
    GPU_PROCESS_GONE_CHANNEL,
    isGpuCrash,
    isWindows7,
} from "./gpu";
import {
    MACOS_12_NOTICE_CHANNEL,
    shouldShowMacOS12Notice,
} from "./macOS12Notice";
import { randomUUID } from "node:crypto";
import {
    type FolderProblem,
    isSameFile,
    publishFile,
    settlePendingDeletes,
    removeWithRetry,
} from "../database/atomicFile";
import {
    WORKING_COPY_SETTING,
    createWorkingCopyHost,
    showsSaveNow,
    workingCopySavesEnabled,
    type RecoverChoice,
    type WorkingCopyOpen,
} from "./workingCopyHost";
import { describeLocation } from "./fileLocation";
import { withoutPaths } from "../database/logSafe";
import { cancelNewShowPlacement, placeNewShow } from "./placeNewShow";
import { folderAllowsOpen, newShowFolderProblem } from "./showFolderCheck";
import {
    NEW_SHOW_SAVE_STATUS,
    type NewShowSaveProblem,
} from "./newShowSaveStatus";
import {
    type RecoverableWorkingCopy,
    type SaveOutcome,
    type WorkingCopyConflictChoice,
    type WorkingCopySession,
    type WorkingCopyStatus,
    WorkingCopyStorageError,
    removeStaleTempFiles,
} from "../database/workingCopy/WorkingCopySession";
import {
    type PreviewDeps,
    isPreviewSvg,
    saveBeforeQuit,
    updatePreview,
} from "./saveBeforeQuit";
import { createWorkingCopyTelemetry } from "./workingCopyTelemetry";
import { DatabaseSync } from "node:sqlite";
import {
    decideFileVersion,
    PAGE_MODEL_USER_VERSION,
    readUserVersion,
} from "../database/fileVersion";
import { basename, dirname, join, resolve, sep } from "node:path";
import * as DatabaseServices from "../database/database.services";
import { VIEW3D_AUTO_OPEN_SETTING } from "../../src/view3d/sync/protocol";
import { THEME_SYNC_CHANNEL } from "../../src/global/themeSync";
import { buildApplicationMenu } from "./application-menu";
import { onMainLanguageChange, setMainLanguage, t } from "./i18n";
import { checkAudioBytes } from "./audioBytes";
import { audioInsertError, insertPickedAudio } from "./audioInsert";
import { registerShortcutsFileHandlers } from "./shortcutsFile";
import { connectDiscordIpc, discordIpcPaths } from "./discord/discordIpc";
import {
    createDiscordPresence,
    DISCORD_CLIENT_ID,
} from "./discord/discordPresence";
import {
    DISCORD_PRESENCE_SETTING,
    DISCORD_SHOW_NAME_SETTING,
    discordPresenceEnabled,
    discordShowNameEnabled,
} from "../../src/discord/discordPresenceSettings";
import { relaunchApp } from "./relaunch";
import { textContextMenuTemplate } from "./textContextMenu";
import {
    isSettingsWindowContents,
    openSettingsWindow,
} from "./settings-window";
import { singleDialog } from "./singleDialog";
import { createSettingsGate } from "./settingsGate";
import {
    AGENTS_TURN_OFF_CHANNEL,
    ANALYTICS_SET_CONSENT_CHANNEL,
    SETTINGS_SET_FROM_AGENT_CHANNEL,
    WORKING_COPY_SET_SAVES_CHANNEL,
} from "../../src/settings/settingsChannels";
import { registerReports, rememberDrillFile } from "./reports";
import { TRAFFIC_LIGHT_POSITION } from "./traffic-lights";
import { handleWindowOpen } from "./window-open-policy";
import type { CoordinateSheetExportRequest } from "../../src/components/exporting/utils/coordinateSheetFiles";
import { exportShowName } from "./services/exportFileName";
import {
    addRecentFile,
    getRecentFiles,
    removeRecentFile,
    clearRecentFiles,
    updateRecentFileSvgPreview,
    clearMissingRecentFiles,
    onRecentFilesChange,
} from "./services/recent-files-service";
import {
    init,
    captureException,
    captureMessage,
    makeElectronOfflineTransport,
    makeElectronTransport,
} from "@sentry/electron/main";
import { scrubUserPaths } from "@/utilities/scrubUserPaths";
import {
    consentGatedTransport,
    errorReportsAllowedFor,
} from "./errorReportConsent";

import {
    automaticUpdatesAreEnabled,
    createUpdateController,
    getAutoUpdater,
    type InstallAttempt,
    installsOnQuit,
    type UpdateController,
    updateUnsupportedReason,
} from "./update";
import {
    UPDATE_IPC_CHANNELS,
    type UpdateState,
} from "../../src/global/updates";
import { repairDatabase } from "../database/repair";
import {
    backupBeforeJournalRecovery,
    hasLeftoverJournal,
    isFolderAccessError,
    journalPathFor,
    LEFTOVER_JOURNAL_STATUS,
} from "../database/leftoverJournal";
import {
    JournalRecoveryError,
    recoverFromLeftoverJournal,
    SET_ASIDE_MARK,
} from "./leftoverJournalRecovery";
import { cloudSyncServiceFor } from "./cloudSyncFolder";
import { describeLeftoverJournal } from "./leftoverJournalDiagnostics";
import {
    diagnosticTags,
    stripDiagnosticBreadcrumbs,
} from "./privateDiagnostics";
import {
    NEEDS_CONVERSION_STATUS,
    OPEN_STOPPED_STATUS,
} from "../database/convertOnOpenGate";
import {
    createConversionQuestion,
    PENDING_CONVERSION_CHANNEL,
    pendingConversionFor,
} from "./conversionQuestion";
import { electronConvertOnOpenDialogs } from "./convertOnOpenDialogs";
import {
    conversionWorkersStopped,
    defaultConvertWorkerPath,
    stopConversionWorkersOnQuit,
} from "./convertWorkerHost";
import {
    queueOpen,
    openShowDatabase,
    openShowFile,
    resumeSqlProxyAfterReload,
    withOpenLock,
    type OpenShowDeps,
    type OpenShowResult,
    type OpenShowOptions,
} from "./openShow";
import { createNewShowRequest } from "./newShowRequest";
import { choosePreviousDotsFile } from "./services/previous-dots-import-service";
import {
    closeView3dWindow,
    getView3dWindow,
    initView3dWindow,
    VIEW3D_WINDOW_DEFAULTS,
    windowBackground,
} from "./view3dWindow";
import {
    displayListing,
    moveToChosenDisplay,
    placementSupported,
    rememberWindowState,
    showWhenReady,
    windowPlacement,
} from "./window-state";
import type { WindowDefaults } from "./window-placement";
import {
    LIST_DISPLAYS_CHANNEL,
    type DisplaysResponse,
} from "../../src/settings/windowPlacementSettings";
import { withAppCsp } from "./workerCsp";
import { DESKTOP_PAGE_CSP } from "../../src/security/appCsp";
import {
    APP_INDEX_URL,
    APP_ORIGIN,
    handleAppScheme,
    registerAppScheme,
} from "./appProtocol";
import {
    electronStorageMoveDeps,
    moveRendererStorage,
} from "./rendererStorageMove";
import { startAgentsHost, type AgentsHost } from "./agents/agentsHost";
import {
    initAuthBeforeReady,
    initAuthAfterReady,
    handleAuthSecondInstance,
} from "./auth";

// The built directory structure
//
// ├─┬ dist-electron
// │ ├─┬ main
// │ │ └── index.js    > Electron-Main
// │ └─┬ preload
// │   └── index.js    > Preload-Scripts
// ├─┬ dist
// │ └── index.html    > Electron-Renderer
//

let isQuitting = false;
/** Set while the window's close handler runs, so a second close request waits for it. */
let windowIsClosing = false;
const store = new Store();
const newShowRequest = createNewShowRequest(store);
/** No settings yet: a new install, or a test's fresh profile, with no old storage to move */
const isNewProfile = store.size === 0;
// Native dialogs follow the saved app language from the start, before the ready callback sets
// it again. A show asked for from outside before startup is held, not opened (`launchFile`)
setMainLanguage(store.get("language"));
/** The show a double-click asked for before startup chose one, opened by startup */
const launchFile = createLaunchFile();

/** Active new-show draft file in userData/new-show-drafts (not in recent files until finalized). */
let currentNewShowDraftPath: string | null = null;

function getNewShowDraftsDirectory(): string {
    return join(app.getPath("userData"), "new-show-drafts");
}

function isNewShowDraftPath(filePath: string): boolean {
    if (!filePath) return false;
    const draftsDir = getNewShowDraftsDirectory();
    return resolve(filePath).startsWith(resolve(draftsDir) + sep);
}

// Check if running in Playwright codegen mode
export const isCodegen = !!process.env.PLAYWRIGHT_CODEGEN;
const isMacOS = process.platform === "darwin";

/** Whether error reports may leave the app now (`errorReportsAllowedFor`); read at each send. */
const errorReportsAllowed = () =>
    errorReportsAllowedFor(process.env.NODE_ENV, store.get("optOutAnalytics"));
console.log("Sentry error reporting allowed:", errorReportsAllowed());

init({
    dsn: "https://72e6204c8e527c4cb7a680db2f9a1e0b@o4509010215239680.ingest.us.sentry.io/4509010222579712",
    // Enabled to catch crashes; nothing is sent until the person opts in. The gate sits under the
    // offline queue, so reports saved earlier and re-sent at launch are checked too.
    enabled: process.env.NODE_ENV !== "development",
    transport: makeElectronOfflineTransport(
        consentGatedTransport(makeElectronTransport, errorReportsAllowed),
    ),
    // The app's own diagnostics go without the console breadcrumbs, which name files, and event
    // text doesn't name the computer's user (paths under C:\Users\<name>, /Users/<name>,
    // /home/<name>). Crash dump attachments aren't scrubbed; they too wait for consent.
    beforeSend: (event) => scrubUserPaths(stripDiagnosticBreadcrumbs(event)),
});

/**
 * Whether the app may send its own diagnostics now. Read each time: the person can opt out of
 * analytics after launch.
 */
const diagnosticsAllowed = () =>
    errorReportsAllowed() && !process.env.PLAYWRIGHT_SESSION;

/** The person's Discord status (Settings > Privacy). Tests never touch a real Discord. */
const discordPresence = createDiscordPresence({
    clientId:
        process.env.PLAYWRIGHT_SESSION || process.env.CI
            ? ""
            : DISCORD_CLIENT_ID,
    connect: () =>
        connectDiscordIpc({
            clientId: DISCORD_CLIENT_ID,
            paths: discordIpcPaths(process.platform, process.env),
            pid: process.pid,
        }),
    isEnabled: () =>
        discordPresenceEnabled(store.get(DISCORD_PRESENCE_SETTING)),
    showsShowName: () =>
        discordShowNameEnabled(store.get(DISCORD_SHOW_NAME_SETTING)),
    t,
});
onMainLanguageChange(() => discordPresence.refresh());

const settingsGate = createSettingsGate<Electron.WebContents>({
    store,
    isSettingsWindow: (sender) => isSettingsWindowContents(sender),
    isEditorWindow: (sender) =>
        win !== null && !win.isDestroyed() && win.webContents === sender,
    broadcastToOthers: (sender, change) =>
        broadcastSettingsChanged(sender, change),
    broadcastToAll: (change) => broadcastSettingsChangedToAll(change),
    onEditorDisplayChanged: () =>
        moveToChosenDisplay(store, "editor", win, EDITOR_WINDOW_DEFAULTS),
    onView3dDisplayChanged: () =>
        moveToChosenDisplay(
            store,
            "view3d",
            getView3dWindow(),
            VIEW3D_WINDOW_DEFAULTS,
        ),
    onLanguageChanged: (language) => setMainLanguage(language),
    // Basic leaves Play On and Loop out of the Playback menu. Save Now follows the open show's
    // working copy, not this setting (see onSessionChange).
    onEditorModeChanged: () => showApplicationMenu(),
    // Turning working-copy saves off publishes the open show now. It keeps its working copy
    // until it closes; the next open edits in place. Unpublished changes from earlier sessions
    // are still offered (ADR 0018).
    onWorkingCopyDisabled: () =>
        void workingCopies.current?.flush("setting-off"),
    onAutomaticUpdatesChanged: (enabled) =>
        updates?.setAutomaticDownload(enabled),
    onDiscordSettingsChanged: () => discordPresence.refresh(),
    // The Agents switches (ADR 0022): off closes every agent connection at once
    onAgentsSettingsChanged: () => agents?.applySettings(),
    onRefused: (message) => console.warn(message),
});

ipcMain.on("settings:set", (event, settings) => {
    settingsGate.setFromRenderer(event.sender, settings);
});

ipcMain.handle(SETTINGS_SET_FROM_AGENT_CHANNEL, (event, settings) => {
    return settingsGate.setFromAgent(event.sender, settings);
});

ipcMain.on(AGENTS_TURN_OFF_CHANNEL, (event) => {
    settingsGate.turnOffAgents(event.sender);
});

ipcMain.on(ANALYTICS_SET_CONSENT_CHANNEL, (event, optOut) => {
    settingsGate.setAnalyticsConsent(event.sender, optOut);
});

ipcMain.handle(WORKING_COPY_SET_SAVES_CHANNEL, (event, enabled) => {
    return settingsGate.setWorkingCopySaves(event.sender, enabled);
});

ipcMain.handle("settings:get", (_, key) => {
    return store.get(key);
});

ipcMain.handle(
    LIST_DISPLAYS_CHANNEL,
    (): DisplaysResponse => ({
        supported: placementSupported(),
        displays: displayListing(),
    }),
);

ipcMain.handle("env:get", () => {
    return {
        isCodegen: isCodegen,
        isCI: !!process.env.CI,
        isPlaywrightSession: !!process.env.PLAYWRIGHT_SESSION,
    };
});

ipcMain.handle("shell:openExternal", async (_, url: string) => {
    try {
        const parsedUrl = new URL(url);
        // Only allow http and https protocols
        if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
            throw new Error(`Unsafe URL protocol: ${parsedUrl.protocol}`);
        }
        await shell.openExternal(url);
    } catch (error) {
        console.error("Error opening external URL:", error);
        throw error;
    }
});

process.env.DIST_ELECTRON = join(__dirname, "../");
process.env.DIST = join(process.env.DIST_ELECTRON, "../dist");
process.env.VITE_PUBLIC = process.env.VITE_DEV_SERVER_URL
    ? join(process.env.DIST_ELECTRON, "../public")
    : process.env.DIST;

// Disable GPU Acceleration for Windows 7
if (isWindows7(process.platform, release())) app.disableHardwareAcceleration();

// The field draws with WebGL (ADR 0005 D-3): use the GPU even where Chromium's
// blocklist turns it off. If the GPU then crashes, the field drops to its
// low-quality mode for the rest of the session.
app.commandLine.appendSwitch("ignore-gpu-blocklist");
let gpuCrashed = false;
app.on("child-process-gone", (_event, details) => {
    if (!isGpuCrash(details)) return;
    console.warn("GPU process gone:", details.reason, details.exitCode);
    gpuCrashed = true;
    for (const window of BrowserWindow.getAllWindows())
        window.webContents.send(GPU_PROCESS_GONE_CHANNEL);
});
ipcMain.handle(GPU_CRASHED_CHANNEL, () => gpuCrashed);

// The launch page's note that updates for macOS 12 end (macOS12Notice.ts)
ipcMain.handle(MACOS_12_NOTICE_CHANNEL, () =>
    shouldShowMacOS12Notice({
        platform: process.platform,
        systemVersion: process.getSystemVersion(),
        osRelease: release(),
        isPackaged: app.isPackaged,
        env: process.env,
    }),
);

// Set application name for Windows 10+ notifications
if (process.platform === "win32") app.setAppUserModelId(app.getName());

// Initialize auth protocol handler before app is ready
initAuthBeforeReady();
// The packaged renderer's own scheme (appProtocol.ts)
registerAppScheme();

// Remove electron security warnings
// This warning only shows in development mode
// Read more on https://www.electronjs.org/docs/latest/tutorial/security
// process.env['ELECTRON_DISABLE_SECURITY_WARNINGS'] = 'true'

let win: BrowserWindow | null = null;

const EDITOR_WINDOW_DEFAULTS: WindowDefaults = {
    // Maximized the first time; this is its size when un-maximized
    maximized: true,
    size: (workArea) => ({
        width: Math.round(workArea.width * 0.8),
        height: Math.round(workArea.height * 0.8),
    }),
    // Fits a portrait tablet (iPad mini is 744 wide; Windows tablets in
    // portrait or split screen are ~768), where the Inspector folds away
    // (src/utilities/inspectorLayout.ts).
    min: { width: 768, height: 600 },
};

/** Until the editor's first window exists; only hidden windows may be open before it */
let startingUp = true;

// Here, you can also use other preload
const preload = join(__dirname, "../preload/index.js");
const view3dPreload = join(__dirname, "../preload/view3d.js");
const url = process.env.VITE_DEV_SERVER_URL;
// eslint-disable-next-line max-lines-per-function
async function createWindow(title?: string) {
    // Its display, size and maximized state, so it shows once, already in place
    const placement = windowPlacement(store, "editor", EDITOR_WINDOW_DEFAULTS);
    win = new BrowserWindow({
        title: title || "OpenMarch", // i18n-ignore: product name
        icon: join(process.env.VITE_PUBLIC, "favicon.ico"),
        ...placement.bounds,
        show: false,
        backgroundColor: windowBackground(store.get("theme", "light")),
        minWidth: EDITOR_WINDOW_DEFAULTS.min.width,
        minHeight: EDITOR_WINDOW_DEFAULTS.min.height,
        autoHideMenuBar: true,
        // Show frame in codegen mode for easier interaction
        frame: isCodegen,
        trafficLightPosition: TRAFFIC_LIGHT_POSITION,
        titleBarStyle: "hidden",
        webPreferences: {
            preload,
            // Warning: Enable nodeIntegration and disable contextIsolation is not secure in production
            // Consider using contextBridge.exposeInMainWorld
            // Read more on https://www.electronjs.org/docs/latest/tutorial/context-isolation
            nodeIntegration: false, // is default value after Electron v5
            contextIsolation: true, // protect against prototype pollution
            spellcheck: true,
        },
    });
    rememberWindowState(store, "editor", win);
    showWhenReady(win, placement);
    app.commandLine.appendSwitch("enable-features", "AudioServiceOutOfProcess");
    // Touch screens (Windows tablets) need nothing here: Chromium's touch
    // events are on whenever a touch screen is present ("touch-events" is
    // "automatic" by default), and Electron keeps pinch-to-zoom of the page
    // off (visual zoom limits 1–1, see webContents.setVisualZoomLevelLimits),
    // so a pinch reaches the field and the timeline instead of zooming the
    // window. Leave both as they are.

    // Initialize auth IPC handlers before renderer navigation to avoid startup
    // races where the renderer invokes auth channels before handlers exist.
    initAuthAfterReady(() => win);

    win.webContents.session.webRequest.onHeadersReceived(
        (details, callback) => {
            // The app's own scheme sends its headers itself (appProtocol.ts)
            if (details.url.startsWith(`${APP_ORIGIN}/`)) return callback({});
            callback({
                // Each listed worker's script gets its own policy (workerCsp.ts)
                responseHeaders: withAppCsp(
                    details.url,
                    details.responseHeaders,
                    DESKTOP_PAGE_CSP,
                ),
            });
        },
    );

    if (url) {
        // electron-vite-vue#298
        void win.loadURL(url);
        win.on("ready-to-show", () => {
            // Always open DevTools in codegen mode for debugging
            if (win && (isCodegen || process.env.NODE_ENV === "development")) {
                win.webContents.openDevTools();
            }
        });
    } else {
        void win.loadURL(APP_INDEX_URL);
    }

    // Agent calls go to this window's editor (ADR 0022 §4.3)
    agents?.attachWindow(win);

    // Test actively push message to the Electron-Renderer
    win.webContents.on("did-finish-load", () => {
        // Every open and close of a show reloads the page
        discordPresence.setScreen({
            showPath: DatabaseServices.getDbPath(),
            isNewShowDraft: !!currentNewShowDraftPath,
        });
        win?.webContents.send(
            "main-process-message",
            new Date().toLocaleString(),
        );
    });

    // A new page has replaced the last one and hasn't run yet
    win.webContents.on("did-navigate", () => refusedOpen.pageReplaced());

    win.webContents.on(
        "did-start-navigation",
        (_event, _url, _isInPlace, isMainFrame) => {
            if (!isMainFrame || !currentNewShowDraftPath) return;
            void withOpenLock(discardNewShowDraft).catch((error) => {
                console.error(
                    "Error discarding new show draft on navigation:",
                    error,
                );
            });
        },
    );

    win.on("close", async (event: Electron.Event) => {
        if (isQuitting) return;

        event.preventDefault();
        if (windowIsClosing) return;
        windowIsClosing = true;
        // A working copy publishes while the window is still visible, so a failed publish can
        // ask the person and they can cancel quitting (ADR 0018).
        if (workingCopies.current && !(await saveOpenShowBeforeQuit())) {
            windowIsClosing = false;
            // The person kept the app open: it isn't quitting after all
            appIsQuitting = false;
            return;
        }
        win!.hide(); // use non-null assertion now that we're inside the if-block
        closeView3dWindow();

        try {
            await closeCurrentFile({ isAppQuitting: true });
        } catch (e) {
            console.error("Error closing file:", e);
        }
        await finishPendingDeletes();

        isQuitting = true;
        win!.destroy();
        win = null;
        app.quit();
    });

    // Publish when the person switches away, so the show in its folder is current (ADR 0018).
    win.on("blur", () => {
        workingCopies.current?.publishAutomatically("blur");
    });

    // Make all links open with the browser, not with the application
    win.webContents.setWindowOpenHandler(({ url }) =>
        handleWindowOpen(url, (u) => void shell.openExternal(u)),
    );

    // Context menu with spellcheck suggestions and basic edit actions, built per popup so its
    // labels follow the app language
    win.webContents.on("context-menu", (_event, params) => {
        const template = textContextMenuTemplate(params, (suggestion) =>
            win?.webContents.replaceMisspelling(suggestion),
        );
        if (!template.length) return;

        const menu = Menu.buildFromTemplate(template);
        menu.popup({ window: win! });
    });
}

function resolveStartupShow(): { path: string; askedFor: boolean } {
    const {
        path: pathToOpen,
        forgetRemembered,
        askedFor,
    } = startupShowToOpen({
        remembered: store.get("databasePath") as string | undefined,
        fromLaunch:
            launchFile.takeAtStartup() ??
            showArgument(process.argv, process.cwd()),
        isPageEraFile,
    });
    // Just updated from 0.1: the launch page shows it in recent files instead
    if (forgetRemembered) store.delete("databasePath");
    console.log(
        "Show to open at startup:",
        pathToOpen ? `one in ${whereIs(pathToOpen)}` : "none",
    );
    if (pathToOpen && isNewShowDraftPath(pathToOpen)) {
        if (fs.existsSync(pathToOpen)) fs.unlinkSync(pathToOpen);
        store.delete("databasePath");
        return { path: "", askedFor: false };
    }
    return { path: pathToOpen, askedFor };
}

function getPlaywrightDefaultDocumentsPath(): string | undefined {
    if (
        process.env.PLAYWRIGHT_SESSION &&
        process.env.PLAYWRIGHT_NEW_FILE_PATH
    ) {
        return dirname(process.env.PLAYWRIGHT_NEW_FILE_PATH);
    }
    return undefined;
}

async function showSaveDialogHandler(options: Electron.SaveDialogOptions) {
    if (!win) return { canceled: true, filePath: "" };
    const playwrightPath = getPlaywrightDefaultDocumentsPath();
    if (playwrightPath && process.env.PLAYWRIGHT_NEW_FILE_PATH) {
        return {
            canceled: false,
            filePath: process.env.PLAYWRIGHT_NEW_FILE_PATH,
        };
    }
    const result = await dialog.showSaveDialog(win, {
        ...options,
        defaultPath:
            options.defaultPath ||
            dialogDefaultPath({ nearFile: DatabaseServices.getDbPath() }),
    });
    if (!result.canceled) rememberDialogFolder(result.filePath);
    return result;
}

/**
 * Lets the renderer explain a refused file (for example one from a newer release). Skips an open
 * that a main-process dialog already explained (convert on open), and a page-era file waiting for
 * the person to agree to convert it (the renderer asks), so no second dialog shows.
 */
const refusedOpen = createRefusedOpen(
    (status) => {
        if (win && !win.isDestroyed())
            win.webContents.send("load-file-response", status);
    },
    (status) =>
        status === OPEN_STOPPED_STATUS || status === NEEDS_CONVERSION_STATUS,
);

/** Loads the editor's page again. A show refused meanwhile is explained by the new page. */
function reloadPage() {
    if (!win || win.isDestroyed()) return;
    refusedOpen.pageLeaves();
    win.webContents.reload();
}

/**
 * The file whose last open was refused for a leftover journal SQLite can't use
 * (`LEFTOVER_JOURNAL_STATUS`). The renderer offers to recover it
 * (`load-file:recoverFromJournal`); any other open forgets it.
 */
let leftoverJournalFile: string | null = null;

/**
 * Reports what the leftover journal that stopped an open looks like (no paths), so the cause of
 * repeat cases can be found. Never stops the open's answer.
 */
function reportLeftoverJournal(filePath: string) {
    try {
        const facts = describeLeftoverJournal(filePath);
        console.warn("A leftover journal stopped an open:", facts);
        if (!diagnosticsAllowed()) return;
        captureMessage("Leftover journal stopped an open", {
            level: "warning",
            tags: diagnosticTags({
                syncService: facts.syncService,
                journalOpenForWrite: facts.journalOpenForWrite,
            }),
            extra: { ...facts },
        });
    } catch (error) {
        console.error("Couldn't describe the leftover journal:", error);
    }
}

/** The renderer's questions about a leftover journal that stopped an open. */
function initLeftoverJournalIpcHandlers() {
    ipcMain.handle("load-file:leftoverJournal", () =>
        leftoverJournalFile
            ? basename(journalPathFor(leftoverJournalFile))
            : null,
    );
    ipcMain.handle("load-file:recoverFromJournal", async () =>
        recoverAndOpenLeftoverJournalFile(),
    );
    // The show a leftover journal stopped, else the open show.
    ipcMain.handle("show:cloudSyncFolder", () => {
        const filePath = leftoverJournalFile ?? DatabaseServices.getDbPath();
        const service = cloudSyncServiceFor(filePath);
        return service ? { service, filePath } : null;
    });
}

/**
 * Recovers the refused file from its leftover journal on copies (`leftoverJournalRecovery.ts`),
 * then opens it. Explains in a dialog when it can't.
 */
async function recoverAndOpenLeftoverJournalFile(): Promise<number> {
    const filePath = leftoverJournalFile;
    leftoverJournalFile = null;
    if (!filePath) return -1;
    const name = basename(journalPathFor(filePath));
    try {
        // Nothing may open the file while its journal moves and the recovered show replaces it.
        const result = await withOpenLock(async () =>
            recoverFromLeftoverJournal(filePath, backupDir()),
        );
        if (result.outcome === "damaged") {
            dialog.showErrorBox(
                t("fileDialog.leftoverJournal.damagedTitle"),
                t("fileDialog.leftoverJournal.damagedMessage", { name }),
            );
            return -1;
        }
        if (result.outcome === "recovered")
            console.log(
                `Recovered a show in ${whereIs(filePath)} (${result.from}); its journal is now in ${whereIs(result.journalKeptAt)}`,
            );
    } catch (error) {
        console.error(
            "Couldn't recover from the leftover journal:",
            withoutPaths(error),
        );
        captureException(error);
        const step =
            error instanceof JournalRecoveryError ? error.step : "stage";
        dialog.showErrorBox(
            t("fileDialog.leftoverJournal.failedTitle"),
            step === "move-journal"
                ? t("fileDialog.leftoverJournal.journalMoveFailedMessage", {
                      name,
                  })
                : step === "replace"
                  ? t("fileDialog.leftoverJournal.replaceFailedMessage")
                  : t("fileDialog.leftoverJournal.stageFailedMessage"),
        );
        return -1;
    }
    return openRecentFile(filePath);
}

/**
 * The page-era file waiting for the person to agree to convert it. Asked when an open returns
 * `NEEDS_CONVERSION_STATUS`; the renderer's `ConvertShowDialog` reads it when the window loads
 * and hears of each change, shows it over the show that is open (or the launch page), and
 * answers with `conversion:confirm` or `conversion:cancel`. Any other open, a new show or a
 * close forgets it.
 */
const conversionQuestion = createConversionQuestion((pending) => {
    if (win && !win.isDestroyed())
        win.webContents.send(PENDING_CONVERSION_CHANNEL, pending);
});

/** Closes the show that is open, then converts and opens the pending file: the person agreed. */
async function confirmPendingConversion(): Promise<number> {
    const pending = conversionQuestion.take();
    if (!pending) return -1;
    const resCode = await setActiveDb(pending.filePath, false, {
        conversionConfirmed: true,
        conversionBackupPath: pending.backupPath,
        explainRefusal: true,
    });
    if (resCode === 200) addRecentFile(pending.filePath, { keepPreview: true });
    return resCode;
}

async function openRecentFile(filePath: string) {
    // setActiveDb saves the path once the file opens; a page-era file only asks first, and the
    // show that is open stays the one to reopen.
    addRecentFile(filePath, { keepPreview: true });

    return setActiveDb(filePath, false, { explainRefusal: true });
}

// eslint-disable-next-line max-lines-per-function
function initDatabaseIpcHandlers() {
    ipcMain.handle("database:isReady", DatabaseServices.databaseIsReady);
    ipcMain.handle("database:getPath", () => DatabaseServices.getDbPath());
    ipcMain.handle(
        "working-copy:get-status",
        () => workingCopies.current?.status() ?? null,
    );
    ipcMain.handle("database:save", async () => saveFile());
    ipcMain.handle("database:load", async () => loadDatabaseFile());
    ipcMain.handle("database:create", async () => newFile());
    ipcMain.handle("database:createAtPath", async (_, filePath: string) =>
        createFileAtPath(filePath),
    );
    ipcMain.handle("dialog:showSaveDialog", async (_, options) =>
        showSaveDialogHandler(options),
    );
    ipcMain.handle("getDefaultDocumentsPath", () => {
        return getPlaywrightDefaultDocumentsPath() ?? app.getPath("documents");
    });
    ipcMain.handle("file:exists", (_, filePath: string) => {
        if (!filePath) return false;
        const pathToCheck = filePath.endsWith(".dots")
            ? filePath
            : `${filePath}.dots`;
        return fs.existsSync(pathToCheck);
    });
    ipcMain.handle("newShow:getPending", () => {
        return newShowRequest.pending();
    });
    ipcMain.handle("newShow:clearPending", () => {
        newShowRequest.forget();
    });
    ipcMain.handle("newShow:folderProblem", async (_, folder: string) =>
        newShowFolderProblem(folder),
    );
    ipcMain.handle("newShow:createDraft", async () => createNewShowDraft());
    ipcMain.handle(
        "newShow:finalizeDraft",
        async (_, targetPath: string, projectName: string) =>
            finalizeNewShowDraft(targetPath, projectName),
    );
    // Changes the active file, so it waits for any open (P9.8: a conversion no longer blocks).
    ipcMain.handle("newShow:discardDraft", async () =>
        withOpenLock(discardNewShowDraft),
    );
    ipcMain.handle("newShow:getDraftPath", () => currentNewShowDraftPath);
    ipcMain.handle("newShow:choosePreviousDotsFile", async () =>
        choosePreviousDotsFile(
            win,
            showFileDialogFilters(),
            dialogDefaultPath(),
            rememberDialogFolder,
        ),
    );
    // A drill from another drill-design app: the renderer reads it (@openmarch/drill-interop)
    ipcMain.handle("newShow:chooseDrillFile", async () => {
        if (!win) return null;
        const result = await dialog.showOpenDialog(win, {
            defaultPath: dialogDefaultPath(),
            filters: [
                {
                    name: t("fileDialog.filters.drillFile"),
                    extensions: ["drl", "3dz"],
                },
                { name: t("fileDialog.filters.allFiles"), extensions: ["*"] },
            ],
            properties: ["openFile"],
        });
        const filePath = result.filePaths[0];
        if (result.canceled || !filePath) return null;
        rememberDialogFolder(filePath);
        // A drill import report can send it later, even after the window reloads
        rememberDrillFile(filePath);
        return {
            path: filePath,
            bytes: new Uint8Array(await fs.promises.readFile(filePath)),
        };
    });
    ipcMain.handle("database:repair", async (_, dbPath: string) => {
        try {
            // Repair reads the show file, so it must hold the latest changes (ADR 0018).
            if (!(await endWorkingCopy("repair"))) return null;
            DatabaseServices.closePersistentConnection();
            const newPath = await repairDatabase(dbPath);
            const resCode = await setActiveDb(newPath);
            if (resCode === 200) return newPath;
            // A main-process dialog already explained why it didn't open, or the renderer asks
            // the person before converting the repaired copy.
            if (
                resCode === OPEN_STOPPED_STATUS ||
                resCode === NEEDS_CONVERSION_STATUS
            )
                return null;
            throw new Error(
                t("settings.repairDotsFile.reopenFailed", {
                    path: newPath,
                    status: resCode,
                }),
            );
        } catch (error) {
            console.error("Error repairing database:", error);
            throw error;
        }
    });
    ipcMain.handle("audio:insert", async () => {
        try {
            return await insertAudioFile();
        } finally {
            DatabaseServices.noteDatabaseActivity();
        }
    });
    ipcMain.handle("audio:insertBytes", async (_, audio: unknown) => {
        try {
            return await insertAudioBytes(audio);
        } finally {
            DatabaseServices.noteDatabaseActivity();
        }
    });
    ipcMain.handle("conversion:getPending", () => conversionQuestion.current());
    ipcMain.handle("load-file:takeRefusal", () => refusedOpen.take());
    ipcMain.handle("conversion:confirm", async () =>
        confirmPendingConversion(),
    );
    // The show that is open (if any) was never touched, so the person is back where they were.
    ipcMain.handle("conversion:cancel", () => conversionQuestion.forget());
}

function initRecentFilesIpcHandlers() {
    ipcMain.handle("recent-files:get", getRecentFiles);
    ipcMain.handle("recent-files:remove", (_, filePath) =>
        removeRecentFile(filePath),
    );
    ipcMain.handle("recent-files:clear", clearRecentFiles);
    ipcMain.handle("recent-files:clear-missing", clearMissingRecentFiles);
    ipcMain.handle("recent-files:open", async (_, filePath) =>
        openRecentFile(filePath),
    );
}

function initIpcHandlers() {
    initDatabaseIpcHandlers();
    initWorkingCopyIpcHandlers();
    initLeftoverJournalIpcHandlers();
    initRecentFilesIpcHandlers();
    // Settings › Keyboard shortcuts: Export… and Import… (ADR 0024)
    registerShortcutsFileHandlers();
}

const startup = app.whenReady().then(async () => {
    app.setName("OpenMarch");
    clearSaveScratch();
    console.log("NODE:", process.versions.node);

    if (isCodegen) {
        console.log("🎭 Running in Playwright Codegen mode");
    } else {
        console.log("Not running in codegen mode");
    }

    // The menu and native dialogs follow the app language the renderer saves
    setMainLanguage(store.get("language"));

    // Agents (ADR 0022): off until the person turns it on in Settings. Started before a show
    // opens, so a question at startup doesn't hold up the relay's "turn on Agents" answer
    agents = startAgentsHost({
        userData: app.getPath("userData"),
        version: app.getVersion(),
        getSetting: (key) => store.get(key),
    });
    showApplicationMenu();
    onMainLanguageChange(showApplicationMenu);

    // Working copies a crash left (ADR 0018). Opening one of their shows offers recovery first.
    workingCopies.scanAtStartup();
    const startupShow = resolveStartupShow();
    if (startupShow.path) {
        await setActiveDb(startupShow.path, false, {
            // Double-clicked or passed on the command line, so say why it didn't open
            explainRefusal: startupShow.askedFor,
        });
    }
    DatabaseServices.initHandlers();

    console.log(
        "Open show: " +
            (DatabaseServices.getDbPath()
                ? `in ${whereIs(DatabaseServices.getDbPath())}`
                : "none"),
    );

    initIpcHandlers();
    initGetters();
    initView3dWindow({
        preload: view3dPreload,
        devServerUrl: url,
        appIndexUrl: APP_INDEX_URL,
        icon: join(process.env.VITE_PUBLIC, "favicon.ico"),
        frame: isCodegen,
        getTheme: () => store.get("theme", "light") as string,
        getLanguage: () => store.get("language", "en") as string,
        getEditorWindow: () => win,
        store,
        // A Playwright session never asks, so the question doesn't sit over every test
        getAutoOpen: () =>
            process.env.PLAYWRIGHT_SESSION
                ? null
                : store.get(VIEW3D_AUTO_OPEN_SETTING),
        // Every other window hears it, so an open Settings window follows the answer
        setAutoOpen: (autoOpen, sender) => {
            store.set(VIEW3D_AUTO_OPEN_SETTING, autoOpen);
            broadcastSettingsChanged(sender, {
                [VIEW3D_AUTO_OPEN_SETTING]: autoOpen,
            });
        },
    });

    if (!url) {
        handleAppScheme(process.env.DIST);
        // Settings the renderer kept under `file://` (rendererStorageMove.ts); gives up after
        // 10 s so startup goes on
        await moveRendererStorage(electronStorageMoveDeps(store, isNewProfile));
    }

    // i18n-ignore: the product name and a file path, the same in every language
    try {
        await createWindow("OpenMarch - " + store.get("databasePath"));
    } finally {
        startingUp = false;
    }

    updates = startUpdates();
});
// A startup that failed before choosing its show still lets later files open (`launchFile`);
// after a normal startup this does nothing
void startup.finally(() => launchFile.takeAtStartup());

/** Set once the app is ready (fork #404): the updater the title bar and Settings drive */
let updates: UpdateController | null = null;
/** Set once the app is ready: the agents server (ADR 0022), off unless its setting is on */
let agents: AgentsHost | null = null;
const INSTALL_ATTEMPT_KEY = "updateInstallAttempt";

/** Set once the app starts quitting, for whatever reason */
let appIsQuitting = false;
app.on("before-quit", () => {
    appIsQuitting = true;
});
// Not before-quit: a quit can still be cancelled then, and the status would be gone
app.on("will-quit", () => {
    discordPresence.stop();
    void agents?.close();
});
/** Linux: where the update put the new AppImage, if it named it differently */
let installedAppImage: string | undefined;

/** Linux: "deb" when installed from our .deb (electron-builder writes `resources/package-type`) */
function linuxPackageType(): string | null {
    if (process.platform !== "linux" || !app.isPackaged) return null;
    try {
        return fs
            .readFileSync(join(process.resourcesPath, "package-type"), "utf8")
            .trim();
    } catch {
        return null;
    }
}

function startUpdates(): UpdateController {
    getAutoUpdater().on("appimage-filename-updated", (path: string) => {
        installedAppImage = path;
    });
    const broadcast = (state: UpdateState) => {
        for (const window of BrowserWindow.getAllWindows())
            window.webContents.send(UPDATE_IPC_CHANNELS.state, state);
    };
    const packageType = linuxPackageType();
    const controller = createUpdateController({
        updater: getAutoUpdater(),
        currentVersion: app.getVersion(),
        unsupportedReason: updateUnsupportedReason({
            isPackaged: app.isPackaged,
            platform: process.platform,
            env: process.env,
            hasFeed:
                app.isPackaged &&
                fs.existsSync(join(process.resourcesPath, "app-update.yml")),
            packageType,
        }),
        installOnQuit: installsOnQuit({
            platform: process.platform,
            env: process.env,
            packageType,
        }),
        needsMoveToApplications: () => isMacOS && !app.isInApplicationsFolder(),
        automaticDownload: automaticUpdatesAreEnabled(
            store.get("automaticUpdates"),
        ),
        onChange: broadcast,
        takeInstallAttempt: () => {
            const attempt = store.get(INSTALL_ATTEMPT_KEY) as
                | InstallAttempt
                | undefined;
            store.delete(INSTALL_ATTEMPT_KEY);
            return attempt ?? null;
        },
        saveInstallAttempt: (attempt) =>
            store.set(INSTALL_ATTEMPT_KEY, attempt),
        prepareToQuit: closeShowForRestart,
        nativeStaging: isMacOS ? nativeAutoUpdater : undefined,
        // Linux opens the installed app itself, never through electron-updater's
        // `app.relaunch` (`relaunchApp`): an AppImage its new file, a .deb the same path
        relaunchAfterInstall:
            process.platform === "linux"
                ? () =>
                      relaunchApp(
                          process.env.APPIMAGE
                              ? {
                                    execPath:
                                        installedAppImage ??
                                        process.env.APPIMAGE,
                                    args: [],
                                }
                              : {},
                      )
                : undefined,
        relaunch: () => {
            // Quitting already, just slowly (a conversion worker stopping): the installer
            // reopens the app, so don't open a second one
            if (appIsQuitting) return;
            relaunchApp();
            app.exit(0);
        },
    });
    // The window asked before the updater existed: tell it now
    broadcast(controller.getState());
    controller.start();
    return controller;
}

/**
 * Before quitting: gives temp files a sync app still holds up to 10 s to be deleted, so they
 * aren't left beside the show until it next opens. Quitting goes on at the cap (ADR 0018).
 */
async function finishPendingDeletes() {
    const { settled } = await settlePendingDeletes(10_000);
    if (!settled)
        console.warn("Quitting with temp files still held by another program");
}

/**
 * Before a restart for an update or a move to Applications: close the show the way quitting
 * does, but keep it as the file to open on the next launch. A new show that was never saved is
 * discarded, as on quit.
 */
async function closeShowForRestart(): Promise<boolean> {
    const reopen = currentNewShowDraftPath ? "" : DatabaseServices.getDbPath();
    // A working copy publishes while the window is still visible, so a failed publish can ask
    // the person, and they can keep the show open instead (ADR 0018).
    if (!(await saveOpenShowBeforeQuit())) return false;
    // Out of sight, as quitting does: nothing typed now could be saved
    win?.hide();
    try {
        await closeCurrentFile({ isAppQuitting: true });
    } catch (error) {
        console.error("Error closing file before restarting:", error);
    }
    await finishPendingDeletes();
    if (reopen) store.set("databasePath", reopen);
    // The windows close without asking again
    isQuitting = true;
    return true;
}

ipcMain.handle(UPDATE_IPC_CHANNELS.getState, () => updates?.getState() ?? null);
// The renderer asks only when the person does (Check for updates)
ipcMain.handle(
    UPDATE_IPC_CHANNELS.check,
    () => updates?.check({ manual: true }) ?? null,
);
ipcMain.handle(UPDATE_IPC_CHANNELS.download, () => updates?.download());
ipcMain.handle(UPDATE_IPC_CHANNELS.install, () => updates?.install());
ipcMain.handle(UPDATE_IPC_CHANNELS.moveToApplications, async () => {
    if (!isMacOS || app.isInApplicationsFolder()) return false;
    if (!(await closeShowForRestart())) return false;
    let moved = false;
    try {
        // Quits and opens the moved copy when it works
        moved = app.moveToApplicationsFolder();
    } catch (error) {
        console.error("Unable to move OpenMarch to Applications:", error);
    }
    // The show is closed: open this copy again with it
    if (!moved) {
        app.relaunch();
        app.exit(0);
    }
    return moved;
});

// Loaded at the first export rather than at launch: the PDF writer and HTML sanitizer are large
const pdfExport = async () =>
    (await import("./services/export-service")).PDFExportService;
const videoExport = async () =>
    (await import("./services/video-export-service")).VideoExportService;

function initGetters() {
    // Exports
    ipcMain.handle(
        "export:pdf",
        async (_, params: CoordinateSheetExportRequest) => {
            await publishBeforeExport();
            return await (await pdfExport()).export(params);
        },
    );

    // Create Export Directory
    ipcMain.handle(
        "export:createExportDirectory",
        async (_, defaultName: string, fieldImage?: Uint8Array) => {
            await publishBeforeExport();
            return await (
                await pdfExport()
            ).createExportDirectory(defaultName, fieldImage);
        },
    );

    // Export SVG pages to PDF
    ipcMain.handle("export:generateDocForMarcher", async (_, args) => {
        return await (await pdfExport()).generateDocForMarcher(args);
    });

    // Video export (streamed file writing)
    ipcMain.handle(
        "export:videoStart",
        async (event, fileExtension: string) => {
            await publishBeforeExport();
            return await (
                await videoExport()
            ).start(fileExtension, event.sender);
        },
    );
    ipcMain.handle(
        "export:videoChunk",
        async (_, sessionId: string, data: Uint8Array, position: number) => {
            return await (
                await videoExport()
            ).writeChunk(sessionId, data, position);
        },
    );
    ipcMain.handle(
        "export:videoEnd",
        async (_, sessionId: string, success: boolean) => {
            return await (await videoExport()).end(sessionId, success);
        },
    );

    // Get current filename
    ipcMain.handle("get-current-filename", async () => {
        return exportShowName();
    });

    // Opens the export directory
    ipcMain.handle("open-export-directory", async (_, exportDir: string) => {
        return (await pdfExport()).openExportDirectory(exportDir);
    });

    // Export Full Charts
    // ipcMain.handle(

    //    "send:exportCanvas",
    //   async (_, dataUrl: string) =>
    //       await exportCanvas(dataUrl)
    //);
}

// A conversion running in its worker (P9.8) is stopped, and so rolled back, before the app quits.
stopConversionWorkersOnQuit(app);

// Close the show's connection on the way out, so nothing is left open on the file (ADR 0018).
app.on("will-quit", () => {
    DatabaseServices.closeDatabase();
});

app.on("window-all-closed", async () => {
    // The storage move's hidden windows close before the editor's opens
    if (startingUp) return;
    win = null;
    if (process.platform !== "darwin") app.quit();
    // No editor to run Open's and New's keys: the menu registers them
    else followKeyFocus();
});

/** Opens a show asked for from outside the app: a double-click on its file */
async function openShowFromOutside(path: string) {
    // The one that launched the app: startup opens it (`launchFile`)
    if (launchFile.holdForStartup(path)) return;
    // On its way out: the show would close again with the app
    if (windowIsClosing || isQuitting) return;
    const resCode = await setActiveDb(path, false, {
        keepIfOpen: true,
        explainRefusal: true,
    });
    if (resCode === 200) addRecentFile(path, { keepPreview: true });
}

app.on("open-file", (event, path) => {
    event.preventDefault();
    void openShowFromOutside(path);
});

// Another OpenMarch process was started and quit: `start.ts` takes the single-instance lock before
// this module loads, so only the running app gets here
app.on("second-instance", (_event, commandLine, workingDirectory) => {
    // First check if this is an auth callback (Windows/Linux)
    if (handleAuthSecondInstance(commandLine, () => win)) return;

    if (win) {
        if (win.isMinimized()) win.restore();
        // Still hidden while it starts: it shows itself, in place, in a moment
        if (win.isVisible()) win.focus();
    }
    // Windows and Linux open a double-clicked show by launching the app again with it
    const show = showArgument(commandLine, workingDirectory);
    if (show) void openShowFromOutside(show);
});

// Custom title bar buttons

ipcMain.on("window:minimize", (event) => {
    BrowserWindow.fromWebContents(event.sender)?.minimize();
});

ipcMain.on("window:maximize", (event) => {
    const sender = BrowserWindow.fromWebContents(event.sender);
    if (sender?.isMaximized()) {
        sender.unmaximize();
    } else {
        sender?.maximize();
    }
});

ipcMain.on("window:close", (event) => {
    const sender = BrowserWindow.fromWebContents(event.sender);
    if (sender && sender === win) void closeCurrentFile();
    sender?.close();
});

/** Opens the Settings window, or brings it to the front: from the editor or Settings… in the menu */
export function openSettings() {
    openSettingsWindow({
        store,
        parent: win,
        preload,
        frame: isCodegen,
        load: (settings) =>
            url
                ? void settings.loadURL(`${url}#settings`)
                : void settings.loadURL(`${APP_INDEX_URL}#settings`),
    });
}

ipcMain.handle("settings:open", () => openSettings());

/**
 * File ▸ Close (Cmd+W, Ctrl+W elsewhere): closes the window in front, or in the editor the show,
 * since closing the editor quits the app (`closeActionFor`).
 */
export function closeFromMenu(focused: BaseWindow | undefined) {
    const action = closeActionIn(focused);
    if (action === "closeShow") void closeCurrentFile();
    else if (action === "closeWindow") focused?.close();
}

/** What File ▸ Close would do in `window`: "nothing" greys it out */
function closeActionIn(window: BaseWindow | null | undefined) {
    if (!window || window.isDestroyed()) return "nothing";
    return closeActionFor({
        isEditor: window === win,
        showOpen: DatabaseServices.databaseIsReady(),
        newShowDraft: !!currentNewShowDraftPath,
    });
}

/** File ▸ Open Recent: opens the show as the launch page's recent shows do */
export function openRecentFromMenu(filePath: string) {
    return openRecentFile(filePath);
}

registerReports({ getMainWindow: () => win });

ipcMain.on("main-window:reload", reloadPage);

/** Tells every window except the one that made the change. */
function broadcastSettingsChanged(
    sender: Electron.WebContents,
    change: Record<string, unknown>,
) {
    for (const other of BrowserWindow.getAllWindows()) {
        if (other.webContents !== sender)
            other.webContents.send("settings:changed", change);
    }
}

/** Tells every open window, including the sender (used for agent setting writes). */
function broadcastSettingsChangedToAll(change: Record<string, unknown>) {
    for (const window of BrowserWindow.getAllWindows()) {
        if (!window.isDestroyed())
            window.webContents.send("settings:changed", change);
    }
}

/** The application menu, in the current app language. */
let applicationMenu: Menu | null = null;
/** Which of the menu's ticked items are on, as the editor last said (`MENU_CHECKED_CHANNEL`) */
let menuChecked: Record<string, boolean> = {};
/** What Undo and Redo would do, as the editor last said (`MENU_HISTORY_CHANNEL`) */
let menuHistory: MenuHistoryLabels = { undo: null, redo: null };
/** Each menu item's key as the user has it, as the editor last said (`MENU_SHORTCUTS_CHANNEL`) */
let menuShortcuts: MenuShortcuts = {};
/**
 * The editor window is the focused one, so its shortcut registry runs Open's and New's keys and
 * the menu only shows them. Any other time (the Settings or 3D View window in front, or no window
 * at all) the menu registers them, so they fire once wherever they work (ADR 0003, fork #1494).
 */
let editorHasKeys = false;
/**
 * File ▸ Open Recent's shows, read again only when the list changes: the menu is built after every
 * edit (Undo's name), and reading the list checks each file on disk.
 */
let menuRecentFiles: ReturnType<typeof getRecentFiles> | null = null;

function showApplicationMenu() {
    applicationMenu = buildApplicationMenu({
        basic: store.get("editorMode") === "basic",
        saveNow: showsSaveNow(workingCopies),
        checked: menuChecked,
        history: menuHistory,
        shortcuts: menuShortcuts,
        editorHasKeys,
        recentFiles: (menuRecentFiles ??= getRecentFiles()),
        closeEnabled: () =>
            closeActionIn(BrowserWindow.getFocusedWindow()) !== "nothing",
        // Reloading the editor deletes the draft of a new show being set up
        reloadEnabled: () =>
            !currentNewShowDraftPath ||
            BrowserWindow.getFocusedWindow() !== win,
    });
    Menu.setApplicationMenu(applicationMenu);
}

/** Builds the menu again when the editor window gains or loses the keys (`editorHasKeys`) */
function followKeyFocus() {
    const next =
        !!win && !win.isDestroyed() && BrowserWindow.getFocusedWindow() === win;
    if (next === editorHasKeys) return;
    editorHasKeys = next;
    showApplicationMenu();
}
app.on("browser-window-focus", followKeyFocus);
app.on("browser-window-blur", followKeyFocus);

// The editor sends each menu item's key as the user has it (fork #1494); the menu is built again
// when one changes. The registry still owns the keys, so items only show them, except Open's and
// New's, which the menu registers while the editor isn't focused (`editorHasKeys`).
ipcMain.on(MENU_SHORTCUTS_CHANNEL, (event, payload: unknown) => {
    if (!win || event.sender !== win.webContents) return;
    const next = parseMenuShortcuts(payload);
    if (!next) return;
    const merged = { ...menuShortcuts, ...next };
    if (JSON.stringify(merged) === JSON.stringify(menuShortcuts)) return;
    menuShortcuts = merged;
    showApplicationMenu();
});

// File ▸ Open Recent follows the recent shows
onRecentFilesChange(() => {
    menuRecentFiles = null;
    if (app.isReady()) showApplicationMenu();
});

// The editor names the step Undo and Redo would take back (ADR 0022 §2); the menu is built again
ipcMain.on(MENU_HISTORY_CHANNEL, (event, payload: unknown) => {
    if (win && event.sender !== win.webContents) return;
    const next = parseMenuHistory(payload);
    if (next.undo === menuHistory.undo && next.redo === menuHistory.redo)
        return;
    menuHistory = next;
    showApplicationMenu();
});

// The editor says which View ▸ Show on field items are on; the menu is built again when one changes
ipcMain.on(MENU_CHECKED_CHANNEL, (_event, payload: unknown) => {
    const next = parseMenuChecked(payload);
    if (JSON.stringify(next) === JSON.stringify(menuChecked)) return;
    menuChecked = next;
    showApplicationMenu();
});

ipcMain.on(`menu:open`, () => {
    if (!isMacOS) {
        applicationMenu?.popup();
    }
});

// Theme stores

ipcMain.handle("get-theme", () => {
    return store.get("theme", "light");
});

// For the preload, before the page's first paint (index.html)
ipcMain.on(THEME_SYNC_CHANNEL, (event) => {
    event.returnValue = store.get("theme", "light");
});

ipcMain.handle("set-theme", (event, theme) => {
    store.set("theme", theme);
    broadcastSettingsChanged(event.sender, { theme });
});

// Language stores

ipcMain.handle("get-language", () => {
    return store.get("language", "en");
});

ipcMain.handle("set-language", (event, language) => {
    store.set("language", language);
    broadcastSettingsChanged(event.sender, { language });
    setMainLanguage(language);
});

// file management

ipcMain.handle("closeCurrentFile", (_, options?: { forNewShow?: boolean }) => {
    void closeCurrentFile({ forNewShow: options?.forNewShow === true });
});

// Log handler - allows renderer to send logs to main process
ipcMain.handle(
    "log:print",
    (
        _,
        level: "log" | "info" | "warn" | "error",
        message: string,
        ...args: any[]
    ) => {
        const timestamp = new Date().toISOString();
        const prefix = `[Renderer ${timestamp}]`;

        switch (level) {
            case "log":
                console.log(prefix, message, ...args);
                break;
            case "info":
                console.info(prefix, message, ...args);
                break;
            case "warn":
                console.warn(prefix, message, ...args);
                break;
            case "error":
                console.error(prefix, message, ...args);
                break;
            default:
                console.log(prefix, message, ...args);
        }
    },
);

app.on("activate", () => {
    // Startup opens the editor itself (the storage move's windows are hidden)
    if (startingUp) return;
    const allWindows = BrowserWindow.getAllWindows();
    if (win && !win.isDestroyed()) {
        // Still hidden while it starts: it shows itself, in place, in a moment
        if (win.isVisible()) win.focus();
    } else if (allWindows.length) {
        allWindows[0].focus();
    } else {
        void createWindow();
    }
});

/************************************** FILE SYSTEM INTERACTIONS **************************************/
/**
 * Creates a new database file at the specified path.
 *
 * @param filePath The path where the file should be created
 * @returns 200 for success, -1 for failure
 */
async function createFileAtPath(filePath: string) {
    console.log(`Creating a show in ${whereIs(filePath)}`);

    if (!filePath) return -1;

    if (!filePath.endsWith(".dots")) {
        filePath = `${filePath}.dots`;
    }

    if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
    }
    await setActiveDb(filePath, true);

    addRecentFile(filePath);

    return 200;
}

/**
 * Opens a new .dots file at path without reloading the window (for new-show wizard draft).
 */
async function openDatabaseAtPathWithoutReload(
    filePath: string,
    isNewFile: boolean,
): Promise<number> {
    if (!filePath || !win) return -1;

    if (!filePath.endsWith(".dots")) {
        filePath = `${filePath}.dots`;
    }

    if (isNewFile && fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
    }

    try {
        // Shares the open path (and its lock) with setActiveDb, so both ways of
        // making a new file give the same result.
        const result = await openShowFile(filePath, isNewFile, openShowDeps());
        result.db?.close();
        // A draft is a new file: it never suspends the renderer's SQL.
        if (result.sqlSuspension !== undefined)
            DatabaseServices.resumeSqlProxy(result.sqlSuspension);
        if (result.status !== 200) {
            return result.status === OPEN_STOPPED_STATUS ||
                result.status === NEEDS_CONVERSION_STATUS
                ? result.status
                : -1;
        }

        store.set("databasePath", filePath);
        win?.setTitle("OpenMarch - " + filePath); // i18n-ignore: product name and path
        conversionQuestion.forget();
        return 200;
    } catch (error) {
        captureException(error);
        store.delete("databasePath");
        DatabaseServices.closeDatabase();
        console.error("Error opening database without reload:", error);
        return -1;
    }
}

/**
 * Creates a draft .dots under userData/new-show-drafts for the new-show wizard.
 */
export async function createNewShowDraft(): Promise<{ path: string } | number> {
    const draftsDir = getNewShowDraftsDirectory();
    if (!fs.existsSync(draftsDir)) {
        fs.mkdirSync(draftsDir, { recursive: true });
    }

    const draftPath = join(draftsDir, `${randomUUID()}.dots`);
    const result = await openDatabaseAtPathWithoutReload(draftPath, true);
    if (result !== 200) {
        return -1;
    }

    currentNewShowDraftPath = draftPath;
    return { path: draftPath };
}

const sanitizeNewShowFilename = (name: string): string =>
    name.trim().replace(/[<>:"/\\|?*]/g, "_");

function resolveFinalizeTargetPath(
    projectName: string,
    targetPath: string,
): string {
    const trimmed = targetPath.trim();
    const normalizedPath = trimmed.replace(/\\/g, "/");
    const pathParts = normalizedPath.split("/");
    const sanitized = sanitizeNewShowFilename(projectName) || "Untitled";
    const lastPart = pathParts[pathParts.length - 1] || "";

    if (!lastPart.endsWith(".dots")) {
        pathParts[pathParts.length - 1] = `${sanitized}.dots`;
        return pathParts.join("/");
    }

    if (!lastPart.startsWith(sanitizeNewShowFilename(projectName))) {
        pathParts[pathParts.length - 1] = `${sanitized}.dots`;
        return pathParts.join("/");
    }

    return trimmed;
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function unlinkFileWithRetry(filePath: string): Promise<void> {
    const resolvedPath = resolve(filePath);
    const maxAttempts = 5;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
        try {
            fs.unlinkSync(resolvedPath);
            return;
        } catch (err: unknown) {
            const code =
                err && typeof err === "object" && "code" in err
                    ? (err as NodeJS.ErrnoException).code
                    : undefined;

            if (code === "EBUSY" && attempt < maxAttempts - 1) {
                await sleep(25 * (attempt + 1));
                continue;
            }

            throw err;
        }
    }
}

/** The problems saving a new show already reported since the app started. */
const reportedNewShowProblems = new Set<NewShowSaveProblem>();

/**
 * Counts people whose new show couldn't be saved for a reason OpenMarch can't fix, without paths
 * or names. Once per problem while the app runs: people try again many times.
 */
function reportNewShowNotSaved(
    problem: NewShowSaveProblem,
    facts: {
        step: string;
        errorCode: string;
        replacing: boolean;
        syncService: string;
    },
) {
    if (reportedNewShowProblems.has(problem) || !diagnosticsAllowed()) return;
    reportedNewShowProblems.add(problem);
    captureMessage("New show not saved", {
        level: "warning",
        tags: diagnosticTags({ problem, ...facts }),
    });
}

/**
 * Puts the draft file at the user's chosen path and reloads into the editor.
 *
 * @returns 200, one of `NEW_SHOW_SAVE_STATUS`, -1, or the status of a show that didn't open.
 */
export async function finalizeNewShowDraft(
    targetPath: string,
    projectName?: string,
): Promise<number> {
    if (!currentNewShowDraftPath || !win) return -1;

    const draftPath = resolve(currentNewShowDraftPath);
    const finalPath = resolve(
        projectName
            ? resolveFinalizeTargetPath(projectName, targetPath)
            : targetPath.endsWith(".dots")
              ? targetPath
              : `${targetPath}.dots`,
    );

    DatabaseServices.closePersistentConnection();

    // The draft stays when this fails, so the person can pick another folder and try again.
    const replacing = fs.existsSync(finalPath);
    const placed = await placeNewShow(draftPath, finalPath);
    // Discarded meanwhile: `discardNewShowDraft` cleans up, and nothing opens. When it was too
    // late to stop, the show is saved all the same, so Recent Files lists it.
    if (!placed.ok && placed.cancelled) {
        if (placed.saved) addRecentFile(finalPath);
        return -1;
    }
    if (!placed.ok) {
        console.error(
            `Couldn't save the new show in ${whereIs(finalPath)} (${placed.step}):`,
            withoutPaths(placed.error),
        );
        if (!placed.problem) {
            captureException(placed.error);
            return -1;
        }
        reportNewShowNotSaved(placed.problem, {
            step: placed.step,
            errorCode: placed.errorCode,
            replacing,
            syncService: cloudSyncServiceFor(finalPath) ?? "none",
        });
        return NEW_SHOW_SAVE_STATUS[placed.problem];
    }

    currentNewShowDraftPath = null;
    // Before it opens, so a show it replaced doesn't leave its thumbnail when opening fails
    addRecentFile(finalPath);

    const resCode = await setActiveDb(finalPath, false);
    if (resCode !== 200) return resCode;

    return 200;
}

/**
 * Deletes the draft file and clears the DB connection without reloading.
 */
export async function discardNewShowDraft(): Promise<number> {
    const draftPath = currentNewShowDraftPath
        ? resolve(currentNewShowDraftPath)
        : null;
    currentNewShowDraftPath = null;

    if (!draftPath) {
        return 200;
    }

    await cancelNewShowPlacement();
    DatabaseServices.closeDatabase();

    const storedPath = store.get("databasePath") as string | undefined;
    if (storedPath === draftPath) {
        store.delete("databasePath");
    }

    if (fs.existsSync(draftPath)) {
        await unlinkFileWithRetry(draftPath);
    }

    return 200;
}

/**
 * Deletes the new-show draft after another show opened in its place. The DB connection already
 * points at `openedPath`, so unlike `discardNewShowDraft` this leaves it alone.
 */
async function forgetReplacedNewShowDraft(openedPath: string): Promise<void> {
    if (!currentNewShowDraftPath) return;
    const draftPath = resolve(currentNewShowDraftPath);
    if (draftPath === resolve(openedPath)) return;
    currentNewShowDraftPath = null;
    await cancelNewShowPlacement();
    try {
        if (fs.existsSync(draftPath)) await unlinkFileWithRetry(draftPath);
    } catch (error) {
        // An orphan draft is harmless; the drafts folder only holds throwaway files.
        console.error("Error deleting replaced new show draft:", error);
    }
}

/** Runs a renderer action chosen in the app menu (docs/adr/0003-menu-actions-ipc.md) */
export function sendMenuAction(action: string) {
    win?.webContents.send(MENU_ACTION_CHANNEL, action);
}

/**
 * Creates a new database file path to connect to.
 *
 * @returns 200 for success, -1 for failure
 */
/**
 * Opens the new-show dialog in the renderer (LaunchPage modal).
 * If a file is open, closes it; once it has closed, the dialog opens after the reload.
 */
export async function requestNewShowFromMenu() {
    if (!win) return -1;

    const dbPath = DatabaseServices.getDbPath();
    if (dbPath && dbPath.length > 0) {
        return closeCurrentFile({ forNewShow: true });
    }

    win.webContents.send("new-show:open");
    return 200;
}

// A held Open or New key can reach main again while its dialog is up
const newShowDialog = singleDialog();
const openShowDialog = singleDialog();

export async function newFile() {
    console.log("newFile");

    const parent = win;
    if (!parent) return -1;

    let filePath: string | undefined;

    // In Playwright test mode, use the provided test file path instead of showing dialog
    if (
        process.env.PLAYWRIGHT_SESSION &&
        process.env.PLAYWRIGHT_NEW_FILE_PATH
    ) {
        console.log(
            "Using test file path:",
            process.env.PLAYWRIGHT_NEW_FILE_PATH,
        );
        filePath = process.env.PLAYWRIGHT_NEW_FILE_PATH;
    } else {
        const dialogResult = await newShowDialog(parent, () =>
            dialog.showSaveDialog(parent, {
                buttonLabel: t("fileDialog.newShow.button"),
                defaultPath: dialogDefaultPath({
                    nearFile: DatabaseServices.getDbPath(),
                }),
                filters: [
                    {
                        name: t("fileDialog.filters.openMarchFile"),
                        extensions: ["dots"],
                    },
                ],
            }),
        );
        if (!dialogResult || dialogResult.canceled || !dialogResult.filePath)
            return;
        filePath = dialogResult.filePath;
        rememberDialogFolder(filePath);
    }

    return createFileAtPath(filePath);
}

// Database (main file)

/**
 * Opens a dialog to create a new database file path to connect to with the data of the current database.
 * I.e. Save As..
 * OpenMarch automatically saves changes to the database, so this is not a save function.
 *
 * @returns 200 for success, -1 for failure
 */
export async function saveFile() {
    console.log("saveFile");

    if (!win) return -1;

    try {
        const result = await dialog.showSaveDialog(win, {
            buttonLabel: t("fileDialog.saveCopy.button"),
            defaultPath: dialogDefaultPath({
                nearFile: DatabaseServices.getDbPath(),
            }),
            filters: [
                {
                    name: t("fileDialog.filters.openMarchFile"),
                    extensions: ["dots"],
                },
            ],
        });
        if (result.canceled || !result.filePath) return 0;
        rememberDialogFolder(result.filePath);
        const target = resolve(result.filePath);

        // A copy over the open show would replace the file under its own connection, and the
        // show already holds these contents: nothing to do. The same file can be spelled
        // differently (case on Windows and macOS, a symbolic link), so compare the files.
        if (isSameFile(target, DatabaseServices.getDbPath())) {
            // With a working copy, the file can be a few seconds behind: write it now.
            const outcome = await workingCopies.current?.flush("save-copy");
            return outcome && !outcome.ok ? -1 : 200;
        }

        await writeSnapshotTo(target);
        addRecentFile(target);
        return 200;
    } catch (err) {
        console.log(err);
        captureException(err);
        return -1;
    }
}

/** A private folder for files a save builds before they go beside the show (ADR 0018). */
const saveScratchPath = () => join(app.getPath("userData"), "save-scratch");

function saveScratchDirectory(): string {
    const directory = saveScratchPath();
    fs.mkdirSync(directory, { recursive: true });
    return directory;
}

/**
 * Deletes snapshots a save left in the scratch folder when the app crashed or was killed during
 * it. Call at startup: the single-instance lock means no other run is saving.
 */
function clearSaveScratch() {
    try {
        fs.rmSync(saveScratchPath(), { recursive: true, force: true });
    } catch (error) {
        console.warn("Couldn't clear the save scratch folder:", error);
    }
}

/**
 * Writes a consistent copy of the open show to `target`. The snapshot is built in the app's
 * user data; only the finished file goes beside `target`, and replaces any file there in one
 * rename (ADR 0018).
 */
async function writeSnapshotTo(target: string) {
    const snapshot = join(saveScratchDirectory(), `${randomUUID()}.dots`);
    try {
        const db = DatabaseServices.connect();
        try {
            db.prepare("VACUUM INTO ?").run(snapshot);
        } finally {
            db.close();
        }
        await publishFile(snapshot, target);
    } finally {
        await removeWithRetry(snapshot);
    }
}

/** Open-dialog filters for a show file, in the app language. */
const showFileDialogFilters = (): Electron.FileFilter[] => [
    { name: t("fileDialog.filters.openMarchFile"), extensions: ["dots"] },
    { name: t("fileDialog.filters.allFiles"), extensions: ["*"] },
];

/**
 * Opens a dialog to load a database file path to connect to.
 *
 * @returns 200 for success, -1 for failure
 */
export async function loadDatabaseFile() {
    console.log("loadDatabaseFile");

    const parent = win;
    if (!parent) return -1;

    // If there is no previous path, open a dialog
    openShowDialog(parent, () =>
        dialog.showOpenDialog(parent, {
            defaultPath: dialogDefaultPath({
                nearFile: DatabaseServices.getDbPath(),
            }),
            filters: showFileDialogFilters(),
        }),
    )
        .then(async (path) => {
            if (!path || path.canceled) return -1;
            rememberDialogFolder(path.filePaths[0]);

            // setActiveDb saves the path once the file opens; a page-era file only asks first.
            // Add to recent files
            addRecentFile(path.filePaths[0], { keepPreview: true });

            return setActiveDb(path.filePaths[0], false, {
                explainRefusal: true,
            });
        })
        .catch((err) => {
            console.log(err);
            return -1;
        });
}

// Custom function to send request and wait for response
function requestSvgBeforeClose(win: BrowserWindow): Promise<string> {
    return new Promise((resolve, reject) => {
        const requestId = `get-svg-${Date.now()}`;
        const responseChannel = `get-svg-response-${requestId}`;

        const cleanup = (
            handler?: (event: Electron.IpcMainEvent, svg: string) => void,
        ) => {
            if (handler) {
                ipcMain.removeListener(responseChannel, handler);
            }
            clearTimeout(timeoutId);
        };

        const handler = (event: Electron.IpcMainEvent, svg: string) => {
            cleanup(handler);
            resolve(svg);
        };

        ipcMain.once(responseChannel, handler);

        win.webContents.send("get-svg-on-close", requestId);

        // Optional timeout to avoid hanging
        const timeoutId = setTimeout(() => {
            cleanup(handler);
            reject(new Error("Timeout waiting for SVG response"));
        }, 5000);
    });
}

interface CloseOptions {
    isAppQuitting?: boolean;
    forNewShow?: boolean;
}

/**
 * Closes the current database file.
 *
 * @param options.isAppQuitting The app is quitting, so the window isn't reloaded
 * @param options.forNewShow The person asked for a new show: once this one has closed, the start
 *   page opens the new-show dialog
 * @returns 200 for success, -1 for failure
 */
export function closeCurrentFile(options: CloseOptions = {}): Promise<number> {
    // Closing changes the active file, so it waits for an open that is running (P9.8: the main
    // process stays responsive while a file converts, so "Close File" can arrive meanwhile).
    return withOpenLock(() => closeCurrentFileNow(options));
}

async function closeCurrentFileNow({
    isAppQuitting = false,
    forNewShow = false,
}: CloseOptions) {
    console.log("closeCurrentFile called. isAppQuitting:", isAppQuitting);
    // console.trace();

    if (!win) return -1;

    closeView3dWindow();
    // A question about converting another file is stale once the person closes the show.
    conversionQuestion.forget();

    if (currentNewShowDraftPath) {
        await discardNewShowDraft();
        newShowRequest.showClosed(forNewShow);
        if (!isAppQuitting) {
            reloadPage();
        }
        return 200;
    }

    // On quit a working copy has ended already, with its thumbnail (`saveBeforeQuit`)
    if (DatabaseServices.getDbPath()) {
        try {
            const svgResult = await requestSvgBeforeClose(win);
            if (isPreviewSvg(svgResult))
                updateRecentFileSvgPreview(
                    DatabaseServices.getDbPath(),
                    svgResult,
                );
        } catch (error) {
            console.error("Error getting SVG on close:", error);
        }
    }

    // Publish and release a working copy (ADR 0018); the person may cancel if that fails.
    if (!(await endWorkingCopy(isAppQuitting ? "quit" : "close"))) return 0;

    // Close the current file
    DatabaseServices.closeDatabase();
    // A conversion the quit stopped keeps its file as the one to reopen on the next launch.
    if (!(isAppQuitting && conversionWorkersStopped()))
        store.set("databasePath", "");
    // Only once it has closed: the person may have cancelled, or closing may have failed
    newShowRequest.showClosed(forNewShow);

    // Only reload if we're NOT quitting the app
    if (!isAppQuitting) {
        reloadPage();
    }

    return 200;
}

// Audio files

/** Built when the dialog opens, so the names follow the app language. */
const audioFileDialogFilters = (): Electron.FileFilter[] => [
    {
        name: t("fileDialog.filters.audioFile"),
        extensions: ["mp3", "wav", "ogg", "m4a", "aac", "webm"],
    },
    { name: t("fileDialog.filters.allFiles"), extensions: ["*"] },
];

async function pickAudioFilePath(): Promise<string | null> {
    if (!win) return null;
    const result = await dialog.showOpenDialog(win, {
        defaultPath: dialogDefaultPath({
            nearFile: DatabaseServices.getDbPath(),
        }),
        filters: audioFileDialogFilters(),
    });
    if (result.canceled || !result.filePaths[0]) return null;
    rememberDialogFolder(result.filePaths[0]);
    return result.filePaths[0];
}

async function readAudioFileBuffer(filePath: string): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        fs.readFile(filePath, (err, data) => {
            if (err) reject(err);
            else resolve(data);
        });
    });
}

/** Opens a dialog to pick an audio file and stores it in the open show. */
export async function insertAudioFile(): Promise<DatabaseServices.AudioInsertResponse> {
    if (!win) return audioInsertError("insertAudioFile: window not loaded");
    return insertPickedAudio({
        pick: pickAudioFilePath,
        read: readAudioFileBuffer,
    });
}

/**
 * Stores audio the renderer already holds (a drill's music) as the selected audio file, without
 * a file picker. Only the name's base name is kept, so no path reaches the show. Refuses what
 * `checkAudioBytes` refuses (not a name and bytes, or over `MAX_AUDIO_BYTES`) without throwing.
 */
export async function insertAudioBytes(
    audio: unknown,
): Promise<DatabaseServices.AudioInsertResponse> {
    const checked = checkAudioBytes(audio);
    if (!checked.ok) {
        console.error(`insertAudioBytes: refused (${checked.messageKey})`);
        return audioInsertError(t(checked.messageKey, checked.params));
    }
    const { name, data } = checked;
    if (!DatabaseServices.databaseIsReady()) {
        console.error("insertAudioBytes: Database is not ready");
        return audioInsertError(t("audio.insert.noFileOpen"));
    }
    try {
        const fileName = basename(name.replace(/\\/g, "/"));
        return await DatabaseServices.insertAudioFile({
            data,
            path: fileName,
            nickname: fileName,
            selected: true,
        });
    } catch (err) {
        console.error("Error inserting audio bytes:", err);
        return audioInsertError(
            err instanceof Error ? err.message : String(err),
        );
    }
}

/** Where the migration files are, in development and in a packaged build. */
const migrationsFolderPath = () =>
    join(app.getAppPath(), "electron", "database", "migrations");

/** The folder the app keeps backups of show files in. */
const backupDir = () => join(app.getPath("userData"), "backups");

/**
 * Copies a file and its leftover journal into the backups before SQLite plays the journal back
 * (`leftoverJournal.ts`). A failed copy doesn't stop the open: it goes ahead as it always did.
 */
function backupLeftoverJournal(path: string) {
    try {
        const backup = backupBeforeJournalRecovery(path, backupDir());
        if (backup)
            console.log(
                `Leftover journal next to a show in ${whereIs(path)}: copied the file to ${whereIs(backup.showCopy)}` +
                    (backup.journalCopy ? " with its journal" : ""),
            );
    } catch (error) {
        console.error(
            "Couldn't back up a file with a leftover journal:",
            error,
        );
        captureException(error);
    }
}

/** Backs a file up to userData/backups before migrations, and prunes backups older than 30 days. */
function backupBeforeMigrations(path: string) {
    const backupDir = join(app.getPath("userData"), "backups");
    if (!fs.existsSync(backupDir)) {
        fs.mkdirSync(backupDir);
    }
    const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
    const originalName = path.split(/[\\/]/).pop();
    const backupPath = join(backupDir, `backup_${timestamp}_${originalName}`);
    console.log(`Creating a backup of the show in ${whereIs(backupPath)}`);
    fs.copyFileSync(path, backupPath);

    console.log("Deleting backups older than 30 days");
    const files = fs.readdirSync(backupDir);
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    files.forEach((file) => {
        // A journal set aside keeps its original date when moved, so age says nothing; the
        // recovery dialog promised it isn't deleted.
        if (
            file.endsWith(SET_ASIDE_MARK) ||
            file.endsWith(`${SET_ASIDE_MARK}-journal`)
        )
            return;
        const filePath = join(backupDir, file);
        const stats = fs.statSync(filePath);
        if (stats.birthtime < thirtyDaysAgo) {
            fs.unlinkSync(filePath);
        }
    });
}

/************************************** WORKING COPY **************************************/
// Saving through a private working copy (ADR 0018). On unless the "workingCopySaves" setting
// is turned off; OPENMARCH_WORKING_COPY=1 / =0 forces it.

const workingCopyRoot = () => join(app.getPath("userData"), "working-copies");

/** The sync app whose folder holds a show, cached per path (it only reads folder names). */
const syncServiceCache = new Map<string, string | null>();
function syncServiceOf(showPath: string): string | null {
    if (!syncServiceCache.has(showPath))
        syncServiceCache.set(showPath, cloudSyncServiceFor(showPath));
    return syncServiceCache.get(showPath) ?? null;
}

/** Where a file is, for log lines: the kind of folder, never the path (logSafe.ts). */
const whereIs = (filePath: string) =>
    describeLocation(filePath, app.getPath("userData"));

function reportWorkingCopyStatus(status: WorkingCopyStatus) {
    if (!win || win.isDestroyed()) return;
    win.webContents.send("working-copy:status", {
        ...status,
        syncService: syncServiceOf(status.showPath),
    } satisfies WorkingCopyStatus);
    if (isMacOS)
        win.setDocumentEdited(
            status.state !== "saved" && status.state !== "closed",
        );
}

/**
 * Runs `ask` (a working-copy question or the Save As dialog) with the open show's automatic
 * publishes held: no retry, idle or blur publish writes a temp file behind it, and the title bar
 * keeps showing why the last one failed. What the person then chooses publishes at once.
 */
async function withAutomaticPublishesHeld<T>(
    ask: () => Promise<T>,
): Promise<T> {
    const release = workingCopies.current?.holdAutomaticPublishes();
    try {
        return await ask();
    } finally {
        release?.();
    }
}

/** Shows a working-copy question over the window, with automatic publishes held. */
function askWorkingCopyQuestion(
    options: Electron.MessageBoxOptions,
): Promise<Electron.MessageBoxReturnValue> {
    return withAutomaticPublishesHeld(() =>
        win && !win.isDestroyed()
            ? dialog.showMessageBox(win, options)
            : dialog.showMessageBox(options),
    );
}

/** Asks whether to recover a show's unpublished changes before it opens. */
async function askRecoverOnOpen(
    entry: RecoverableWorkingCopy,
): Promise<RecoverChoice> {
    const choices: RecoverChoice[] = ["recover", "discard", "cancel"];
    const edited = entry.manifest.lastEditAt
        ? new Date(entry.manifest.lastEditAt).toLocaleString()
        : "";
    const options: Electron.MessageBoxOptions = {
        type: "warning",
        message: t("fileDialog.recoverOnOpen.message", {
            name: basename(entry.manifest.showPath),
        }),
        detail: t("fileDialog.recoverOnOpen.detail", { time: edited }),
        buttons: [
            t("fileDialog.recoverOnOpen.recover"),
            t("fileDialog.recoverOnOpen.discard"),
            t("fileDialog.recoverOnOpen.cancel"),
        ],
        defaultId: 0,
        cancelId: 2,
        noLink: true,
    };
    // A Playwright run can't answer a native dialog: recover, as the safe choice.
    if (process.env.PLAYWRIGHT_SESSION) return "recover";
    const { response } = await askWorkingCopyQuestion(options);
    return choices[response] ?? "cancel";
}

const workingCopies = createWorkingCopyHost({
    sessionOptions: () => ({
        workingRoot: workingCopyRoot(),
        appVersion: app.getVersion(),
        platform: process.platform,
        onStatus: reportWorkingCopyStatus,
        onPublish: (event) => workingCopyTelemetry.publish(event),
    }),
    askRecover: async (entry) => {
        workingCopyTelemetry.recoveryOffered();
        const choice = await askRecoverOnOpen(entry);
        if (choice === "recover") workingCopyTelemetry.recoveryTaken();
        return choice;
    },
    askUnpublished: askAboutUnpublishedChanges,
    // Chosen on the launch page already
    approvedRecoveryId: () => approvedRecoveryId,
    onSessionChange: (session) => {
        if (session)
            workingCopyTelemetry.sessionStarted(
                syncServiceOf(session.showPath),
            );
        else workingCopyTelemetry.sessionEnded();
        // File ▸ Save Now is there while the open show saves through a working copy
        showApplicationMenu();
    },
});

/** Non-identifying publish numbers for Sentry, respecting the analytics opt-out (ADR 0018). */
const workingCopyTelemetry = createWorkingCopyTelemetry({
    enabled: diagnosticsAllowed,
    platform: process.platform,
    appVersion: app.getVersion(),
});

type UnpublishedAnswer = "retry" | "overwrite" | "saveAs" | "close" | "cancel";

/** Why the open show's latest changes aren't in its file, for the question on closing. */
function whyUnpublished(
    outcome: Extract<SaveOutcome, { ok: false }>,
    name: string,
    service: string | null,
): string {
    if (outcome.state === "conflict")
        return t("fileDialog.unpublished.conflictDetail", { name });
    if (outcome.state === "readOnly")
        return t("fileDialog.unpublished.readOnlyDetail", { name });
    if (outcome.folderProblem === "blockedByWindows")
        return t("fileDialog.unpublished.blockedByWindowsDetail", { name });
    if (outcome.folderProblem === "folderNotWritable")
        return t("fileDialog.unpublished.folderNotWritableDetail", { name });
    return service
        ? t("fileDialog.unpublished.busySyncDetail", { name, service })
        : t("fileDialog.unpublished.busyDetail", { name });
}

/** Asks what to do when the publish before closing or quitting failed (ADR 0018). */
async function askAboutUnpublishedChanges(
    session: WorkingCopySession,
    outcome: Extract<SaveOutcome, { ok: false }>,
): Promise<"close" | "cancel" | "retried"> {
    const name = basename(session.showPath);
    const choices: { label: string; answer: UnpublishedAnswer }[] =
        outcome.state === "conflict"
            ? [
                  {
                      label: t("fileDialog.unpublished.keepMine"),
                      answer: "overwrite",
                  },
                  {
                      label: t("fileDialog.unpublished.saveAs"),
                      answer: "saveAs",
                  },
              ]
            : outcome.state === "readOnly"
              ? [
                    {
                        label: t("fileDialog.unpublished.saveAs"),
                        answer: "saveAs",
                    },
                ]
              : [
                    {
                        label: t("fileDialog.unpublished.retry"),
                        answer: "retry",
                    },
                    {
                        label: t("fileDialog.unpublished.saveAs"),
                        answer: "saveAs",
                    },
                ];
    // Trying again can't help while the folder refuses new files: Save As comes first
    if (outcome.folderProblem) choices.reverse();
    choices.push(
        { label: t("fileDialog.unpublished.closeAnyway"), answer: "close" },
        { label: t("fileDialog.unpublished.cancel"), answer: "cancel" },
    );
    const options: Electron.MessageBoxOptions = {
        type: "warning",
        message: t("fileDialog.unpublished.message", { name }),
        detail: [
            whyUnpublished(outcome, name, syncServiceOf(session.showPath)),
            t("fileDialog.unpublished.keptDetail"),
        ].join("\n\n"),
        buttons: choices.map((choice) => choice.label),
        defaultId: 0,
        cancelId: choices.length - 1,
        noLink: true,
    };
    // A Playwright run can't answer: close and keep the changes for recovery.
    if (process.env.PLAYWRIGHT_SESSION) return "close";
    const { response } = await askWorkingCopyQuestion(options);
    const answer = choices[response]?.answer ?? "cancel";
    if (answer === "cancel" || answer === "close") return answer;
    if (answer === "overwrite") await session.overwriteShow();
    else if (answer === "saveAs") {
        const target = await chooseWorkingCopyTarget(
            session.showPath,
            outcome.folderProblem,
        );
        if (target) await saveWorkingCopyAs(session, target);
    }
    return "retried";
}

/**
 * Asks where to save the open show as a new file. Starts beside the show, or, when its folder
 * takes no new files, in the person's home folder, which Windows doesn't protect.
 */
async function chooseWorkingCopyTarget(
    showPath: string,
    folderProblem?: FolderProblem,
): Promise<string | null> {
    const name = basename(showPath).replace(/\.dots$/i, "");
    const defaultPath = folderProblem
        ? join(app.getPath("home"), basename(showPath))
        : join(dirname(showPath), `${name} (2).dots`);
    const result = await withAutomaticPublishesHeld(() =>
        showSaveDialogHandler({
            buttonLabel: t("fileDialog.saveAs.button"),
            defaultPath,
            filters: [
                {
                    name: t("fileDialog.filters.openMarchFile"),
                    extensions: ["dots"],
                },
            ],
        }),
    );
    if (result.canceled || !result.filePath) return null;
    return result.filePath.endsWith(".dots")
        ? result.filePath
        : `${result.filePath}.dots`;
}

/**
 * Makes `newShowPath` the open show's file and publishes to it (Save As). Does nothing when the
 * show was closed while its save dialog was up: double-clicking another show opens that one.
 */
async function saveWorkingCopyAs(
    session: WorkingCopySession,
    newShowPath: string,
): Promise<SaveOutcome> {
    if (workingCopies.current !== session)
        return { ok: false, state: "closed", message: "The show was closed" };
    const outcome = await session.retarget(newShowPath);
    addRecentFile(session.showPath);
    // Another show may have opened while this one was being saved
    if (workingCopies.current !== session) return outcome;
    DatabaseServices.setWorkingCopyShowPath(session.showPath);
    store.set("databasePath", session.showPath);
    win?.setTitle("OpenMarch - " + session.showPath); // i18n-ignore: product name and path
    if (isMacOS) win?.setRepresentedFilename(session.showPath);
    reportWorkingCopyStatus(session.status());
    return outcome;
}

/** Recovery the person already chose on the launch page, so opening doesn't ask again. */
let approvedRecoveryId: string | null = null;

function initWorkingCopyIpcHandlers() {
    ipcMain.handle("working-copy:save-now", () => publishNow());
    ipcMain.handle("working-copy:save-as", async () => {
        const session = workingCopies.current;
        if (!session)
            return { ok: false, state: "closed", message: "No show is open" };
        const target = await chooseWorkingCopyTarget(
            session.showPath,
            session.status().folderProblem,
        );
        if (!target) return { ok: false, cancelled: true };
        return saveWorkingCopyAs(session, target);
    });
    ipcMain.handle(
        "working-copy:resolve-conflict",
        async (_, choice: WorkingCopyConflictChoice) => {
            const session = workingCopies.current;
            if (!session)
                return {
                    ok: false,
                    state: "closed",
                    message: "No show is open",
                };
            if (choice === "keepMine") return session.overwriteShow();
            if (choice === "keepTheirs") {
                // Drop the working copy and reopen the show as it is on disk.
                const showPath = session.showPath;
                await workingCopies.discardCurrent(() =>
                    DatabaseServices.closeDatabase(),
                );
                const resCode = await setActiveDb(showPath);
                return resCode === 200
                    ? { ok: true }
                    : { ok: false, state: "closed", message: String(resCode) };
            }
            const target = await chooseWorkingCopyTarget(session.showPath);
            if (!target) return { ok: false, cancelled: true };
            return saveWorkingCopyAs(session, target);
        },
    );
    ipcMain.handle("working-copy:list-recoverable", () =>
        workingCopies.listRecoverable(),
    );
    ipcMain.handle("working-copy:recover", async (_, id: string) => {
        const entry = workingCopies.findRecoverable(id);
        if (!entry) return 404;
        approvedRecoveryId = id;
        workingCopyTelemetry.recoveryOffered();
        workingCopyTelemetry.recoveryTaken();
        try {
            const resCode = await setActiveDb(entry.manifest.showPath);
            if (resCode === 200)
                addRecentFile(entry.manifest.showPath, { keepPreview: true });
            return resCode;
        } finally {
            approvedRecoveryId = null;
        }
    });
    ipcMain.handle("working-copy:discard", (_, id: string) => {
        workingCopies.discard(id);
    });
}

/** Publishes and releases the open working copy; false if the person cancelled. */
function endWorkingCopy(
    reason: string,
    beforeRelease?: (session: WorkingCopySession) => Promise<void>,
): Promise<boolean> {
    return workingCopies.end(
        reason,
        () => DatabaseServices.closeDatabase(),
        beforeRelease,
    );
}

/** The open show's Recent Files thumbnail: the window draws it. */
const previewDeps: PreviewDeps = {
    requestPreview: () =>
        win && !win.isDestroyed()
            ? requestSvgBeforeClose(win)
            : Promise.reject(new Error("No window to draw it")),
    recordPreview: updateRecentFileSvgPreview,
};

/**
 * Before quitting or restarting, while the window is still visible: publishes the open show,
 * updates its Recent Files thumbnail and releases its working copy. False if the person
 * cancelled.
 */
function saveOpenShowBeforeQuit(): Promise<boolean> {
    return saveBeforeQuit({
        endWorkingCopy: (beforeRelease) =>
            endWorkingCopy("quit", beforeRelease),
        ...previewDeps,
    });
}

/** Publishes the open show now (File ▸ Save Now, Ctrl/Cmd+S). */
export async function publishNow() {
    await workingCopies.current?.flush("shortcut");
}

/** Publishes the open show before an export reads it from disk or shares it. */
async function publishBeforeExport() {
    const outcome = await workingCopies.current?.flush("export");
    if (outcome && !outcome.ok)
        console.warn(
            "Exporting before the show could be saved:",
            outcome.state,
        );
}

/**
 * Whether `path` can open through a working copy: an existing timeline-era file this build
 * opens as it is. A page-era file converts in place first (the convert-on-open flow), and a
 * file this build refuses is refused by the usual open, which writes nothing.
 *
 * A leftover journal is played back here, after the usual backup, exactly as the usual open
 * would; when SQLite can't use it, the open stops with `LEFTOVER_JOURNAL_STATUS`.
 */
function checkWorkingCopyOpen(
    path: string,
): "working-copy" | "in-place" | number {
    if (!fs.existsSync(path)) return "in-place";
    if (hasLeftoverJournal(path)) {
        backupLeftoverJournal(path);
        let db: DatabaseSync | undefined;
        try {
            db = new DatabaseSync(path);
            db.prepare("SELECT count(*) FROM sqlite_master").get();
        } catch (error) {
            if (isFolderAccessError(error)) return LEFTOVER_JOURNAL_STATUS;
            return "in-place";
        } finally {
            db?.close();
        }
    }
    let version: number;
    let db: DatabaseSync | undefined;
    try {
        db = new DatabaseSync(path, { readOnly: true });
        version = readUserVersion(db);
    } catch {
        return "in-place";
    } finally {
        db?.close();
    }
    const { action } = decideFileVersion(version, false);
    if (action !== "accept" && action !== "downgrade") return "in-place";
    if (version === PAGE_MODEL_USER_VERSION) return "in-place";
    try {
        fs.accessSync(path, fs.constants.R_OK | fs.constants.W_OK);
    } catch {
        return 403;
    }
    return folderAllowsOpen(path) ? "working-copy" : 403;
}

/** Whether `path` is a page-era (version 7) show, which asks whether to convert it before it opens. */
function isPageEraFile(path: string): boolean {
    let db: DatabaseSync | undefined;
    try {
        db = new DatabaseSync(path, { readOnly: true });
        return readUserVersion(db) === PAGE_MODEL_USER_VERSION;
    } catch {
        return false;
    } finally {
        db?.close();
    }
}

/**
 * The open itself: through a working copy when working-copy saves are on (or to continue a
 * recovered one), otherwise in place. A new show is created in place, then reopened through a
 * working copy.
 */
async function openShowWithSaveMode(
    path: string,
    isNewFile: boolean,
    options: OpenShowOptions,
    recover?: RecoverableWorkingCopy,
): Promise<OpenShowResult> {
    // The caller (setActiveDbNow) has published and released the show that was open, unless
    // this file only asks whether to convert it first.
    const enabled =
        workingCopySavesEnabled(store.get(WORKING_COPY_SETTING)) &&
        !isNewShowDraftPath(path);
    if (!recover && !enabled) {
        // Temp files a working-copy publish or Save As Copy left beside it (a sync app held
        // them), now that it's edited in place.
        if (!isNewFile) void removeStaleTempFiles(path);
        return openShowDatabase(path, isNewFile, openShowDeps(), options);
    }

    if (isNewFile) {
        const created = await openShowDatabase(path, true, openShowDeps());
        created.db?.close();
        if (created.sqlSuspension !== undefined)
            DatabaseServices.resumeSqlProxy(created.sqlSuspension);
        DatabaseServices.closeDatabase();
        if (created.status !== 200) return created;
    }

    if (!recover) {
        const check = checkWorkingCopyOpen(path);
        if (typeof check === "number") return { status: check };
        if (check === "in-place") {
            void removeStaleTempFiles(path);
            return openShowDatabase(path, false, openShowDeps(), options);
        }
    }

    const showPath = recover?.manifest.showPath ?? resolve(path);
    let opened: WorkingCopyOpen<OpenShowResult>;
    try {
        opened = await workingCopies.open(showPath, {
            recover,
            migrate: async (workingPath) => {
                const result = await openShowDatabase(
                    workingPath,
                    false,
                    {
                        ...openShowDeps(),
                        // The backup is of the show, under its own name.
                        beforeMigrations: () =>
                            backupBeforeMigrations(showPath),
                        beforeJournalRecovery: undefined,
                    },
                    options,
                );
                result.db?.close();
                return { ...result, db: undefined };
            },
            connect: (session) =>
                DatabaseServices.connectToWorkingCopy({
                    showPath: session.showPath,
                    workingPath: session.workingPath,
                    onActivity: () => session.noteActivity(),
                    quietly: (write) => session.quietly(write),
                }),
        });
    } catch (error) {
        // Only when OpenMarch's own folder can't hold a copy (full, read-only), and before a
        // session took over. Anything about the show itself, such as a sync app writing it while
        // it's copied, is reported as usual: editing it in place is what goes wrong in synced
        // folders. Edit in place, as before working-copy saves, rather than refuse the show.
        if (
            recover ||
            workingCopies.current ||
            !(error instanceof WorkingCopyStorageError)
        )
            throw error;
        console.error(
            "Couldn't open through a working copy, editing in place:",
            withoutPaths(error),
        );
        void removeStaleTempFiles(path);
        return openShowDatabase(path, false, openShowDeps(), options);
    }
    if (opened.session)
        workingCopyTelemetry.tempFilesFound(opened.staleTempFiles);
    if (opened.session)
        console.log(
            `Editing a show in ${whereIs(opened.session.showPath)} through a working copy in ${whereIs(opened.session.workingPath)}` +
                (opened.staleTempFiles
                    ? ` (removed ${opened.staleTempFiles} leftover temp files)`
                    : ""),
        );
    return opened.result;
}

/** The dependencies of `openShowDatabase` in the running app. */
const openShowDeps = (): OpenShowDeps => ({
    migrationsFolder: migrationsFolderPath(),
    beforeMigrations: backupBeforeMigrations,
    beforeJournalRecovery: backupLeftoverJournal,
    dialogs: () => electronConvertOnOpenDialogs(win),
    // The backup and conversion run in a worker thread, off this event loop (P9.8).
    convertWorker: { workerPath: defaultConvertWorkerPath(__dirname) },
});

/** The window's navigation events, for resuming the renderer's SQL after a reload. */
const reloadEvents = () => (win && !win.isDestroyed() ? win.webContents : null);

/**
 * Sets the active database path and reloads the window. Opens are serialized:
 * one that starts while another runs (for example while a file converts)
 * waits for it, and a second open of a file that is already queued or waiting
 * on a dialog returns that open's result instead of opening it again.
 *
 * @param path path to the database file
 * @param isNewFile True if this is a new file, false if it is an existing file
 * @param options `explainRefusal`: the page says why the show didn't open, if it doesn't
 * @returns 200, a refusal code, `OPEN_STOPPED_STATUS` when a main-process
 *   dialog already explained why nothing opened, or `NEEDS_CONVERSION_STATUS`
 *   when the renderer must first ask to convert a page-era file
 */
function setActiveDb(
    path: string,
    isNewFile = false,
    {
        explainRefusal,
        ...options
    }: OpenShowOptions & { explainRefusal?: boolean } = {},
): Promise<number> {
    // Get the current path from the store if the path is "."
    // I.e. last opened file
    if (path === ".") path = store.get("databasePath") as string;
    return queueOpen(
        path,
        () => setActiveDbNow(path, isNewFile, options),
        explainRefusal ? refusedOpen.answer : undefined,
    );
}

// eslint-disable-next-line max-lines-per-function
async function setActiveDbNow(
    path: string,
    isNewFile: boolean,
    options: OpenShowOptions,
) {
    // This open supersedes any question about converting another file (Confirm already took
    // its file); a page-era file asks again below.
    conversionQuestion.forget();
    // Checked here, in the queue, because an open before this one may have replaced that show
    if (options.keepIfOpen && isSameFile(path, DatabaseServices.getDbPath()))
        return OPEN_STOPPED_STATUS;
    newShowRequest.forget();
    refusedOpen.forget();
    leftoverJournalFile = null;
    const hadShowOpen = DatabaseServices.getDbPath() !== "";
    try {
        // Publish and release the open show first (ADR 0018); the person may cancel if that
        // fails. Then unpublished changes from an earlier session are offered before anything
        // opens, whichever way the show is being opened, including changes closing the open
        // show just left behind. A page-era file first asks whether to convert it, over the
        // open show, as with working-copy saves off: only Confirm closes the open show.
        const closeConnections = () => DatabaseServices.closeDatabase();
        // The show being left gets its thumbnail, and the page saves what is still being typed,
        // as on a quit
        const beforeRelease = (leaving: WorkingCopySession) =>
            updatePreview(leaving, previewDeps);
        const recover = isNewFile
            ? (await endWorkingCopy("switch", beforeRelease))
                ? null
                : "cancel"
            : await workingCopies.prepareOpen(path, {
                  closeConnections,
                  beforeRelease,
                  keepCurrentOpen:
                      !options.conversionConfirmed && isPageEraFile(path),
              });
        if (recover === "cancel") return OPEN_STOPPED_STATUS;

        // The 3D View shows one show; a confirmed conversion is about to replace it.
        if (options.conversionConfirmed) closeView3dWindow();

        const result = await openShowWithSaveMode(
            path,
            isNewFile,
            options,
            recover ?? undefined,
        );
        result.db?.close();
        const token = result.sqlSuspension;
        // The renderer offers to open it without the journal (`load-file:recoverFromJournal`).
        if (result.status === LEFTOVER_JOURNAL_STATUS) {
            leftoverJournalFile = path;
            reportLeftoverJournal(path);
        }

        if (result.status === NEEDS_CONVERSION_STATUS && result.backupPath) {
            if (token !== undefined) DatabaseServices.resumeSqlProxy(token);
            // A page-era file: nothing was written, and the show that is open stays open and
            // saved as the one to reopen. The renderer asks the person over it whether to
            // convert the file; only Confirm closes it.
            conversionQuestion.ask(
                pendingConversionFor(path, result.backupPath),
            );
            if (!DatabaseServices.getDbPath()) {
                // No show is open (at launch, or an open that got as far as closing it): ask
                // over the launch page.
                store.delete("databasePath");
                win?.setTitle("OpenMarch"); // i18n-ignore: product name
                if (token !== undefined) reloadPage();
            }
            return result.status;
        }

        // Any other answer may close the show that is open; the 3D View shows one show.
        closeView3dWindow();

        if (result.status !== 200) {
            if (token !== undefined) DatabaseServices.resumeSqlProxy(token);
            if (
                result.status === OPEN_STOPPED_STATUS &&
                conversionWorkersStopped()
            ) {
                // The app is quitting and stopped this file's conversion (rolled back): reopen,
                // and so convert, it on the next launch.
                store.set("databasePath", path);
                return result.status;
            }
            store.delete("databasePath");
            if (result.status === OPEN_STOPPED_STATUS) {
                // Convert on open: a dialog already told the person why the file didn't open.
                // Open nothing.
                win?.setTitle("OpenMarch"); // i18n-ignore: product name
                reloadPage();
            } else {
                console.error(
                    `Error loading database file [code=${result.status}] [in ${whereIs(path)}]`,
                );
                if (hadShowOpen && !DatabaseServices.getDbPath()) {
                    // The refusal closed the show that was open: go to the launch page, which
                    // explains why the file didn't open.
                    win?.setTitle("OpenMarch"); // i18n-ignore: product name
                    reloadPage();
                    refusedOpen.answer(result.status);
                }
            }
            return result.status;
        }

        // Another show replaced a new-show draft: delete the draft now, so the reload's
        // navigation doesn't discard it and close the show that just opened.
        await forgetReplacedNewShowDraft(path);

        win?.setTitle("OpenMarch - " + path); // i18n-ignore: product name and path
        store.set("databasePath", path); // Save current db path
        reloadPage();
        // Only once the reloaded page has navigated may it query the file. Another open can
        // start meanwhile; it takes the suspension over, and this resume then leaves it be.
        if (token !== undefined)
            void resumeSqlProxyAfterReload(token, reloadEvents());

        return result.status;
    } catch (error) {
        captureException(error);
        store.delete("databasePath"); // Reset database path
        DatabaseServices.closeDatabase();
        dialog.showErrorBox(
            t("fileDialog.openFailed.title"),
            (error as Error).message,
        );
        reloadPage();
        throw error;
    }
}
