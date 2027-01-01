import type AudioFile from "@/global/classes/AudioFile";
import type {
    PerformerFigureRow,
    PerformerFiguresWrite,
} from "../database/performerFigures";
import type { ModifiedAudioFileArgs } from "@/global/classes/AudioFile";
import type Page from "@/global/classes/Page";
import type { PdfFontFace } from "@/components/exporting/utils/pdfFonts";
import type { CoordinateSheetExportRequest } from "@/components/exporting/utils/coordinateSheetFiles";
import {
    contextBridge,
    ipcRenderer,
    webFrame,
    type IpcRendererEvent,
    type SaveDialogOptions,
} from "electron";
import * as DbServices from "@om-electron/database/database.services";

import type { RecentFile } from "@om-electron/main/services/recent-files-service";
import {
    REPORT_RECORDING_CHANNELS,
    type RecordableWindows,
} from "@/feedback/recordingWindows";
import type {
    RecoverableShow,
    SaveOutcome,
    WorkingCopyConflictChoice,
    WorkingCopyStatus,
} from "@om-electron/database/workingCopy/WorkingCopySession";
import type { PreviousDotsImportResult } from "@om-electron/main/services/previous-dots-import-service";
import type {
    AuthState,
    AuthError,
    LoginResult,
    LogoutResult,
    AccessTokenResult,
} from "@om-electron/main/auth/types";
import { AUTH_IPC_CHANNELS } from "../../src/global/auth/constants";
import {
    MENU_ACTION_CHANNEL,
    MENU_CHECKED_CHANNEL,
} from "../../src/global/menuActions";
import {
    AGENTS_CALL_CHANNEL,
    AGENTS_CANCEL_CHANNEL,
    AGENTS_READY_CHANNEL,
    AGENTS_RESULT_CHANNEL,
    type AgentCall,
    type AgentCallResult,
    type AgentCancel,
    type AgentsReady,
} from "../../src/agents/protocol";
import {
    AGENTS_ACTIVITY_CHANNEL,
    AGENTS_CHOOSE_FOLDER_CHANNEL,
    AGENTS_CLIENT_SETUP_CHANNEL,
    AGENTS_INSTALL_CHANNEL,
    AGENTS_NEW_TOKEN_CHANNEL,
    AGENTS_STATUS_CHANGED_CHANNEL,
    AGENTS_STATUS_CHANNEL,
    type AgentsActivityEvent,
    type AgentsClientSetup,
    type AgentsInstallRequest,
    type AgentsStatus,
    type AgentsStatusResponse,
} from "../../src/agents/settingsProtocol";
import { THEME_SYNC_CHANNEL } from "../../src/global/themeSync";
import {
    SHORTCUTS_OPEN_FILE_CHANNEL,
    SHORTCUTS_SAVE_FILE_CHANNEL,
    type ShortcutsOpenResult,
    type ShortcutsSaveResult,
} from "../../src/shortcuts/shortcutsFileProtocol";
import {
    UPDATE_IPC_CHANNELS,
    type UpdateState,
} from "../../src/global/updates";
import { GPU_CRASHED_CHANNEL, GPU_PROCESS_GONE_CHANNEL } from "../main/gpu";
import { MACOS_12_NOTICE_CHANNEL } from "../main/macOS12Notice";
import type { HistoryResponse } from "@/db-functions";
import type { PendingConversion } from "@om-electron/database/convertOnOpenGate";
import type { CloudSyncService } from "@om-electron/main/cloudSyncFolder";
import type { FolderProblem } from "@om-electron/database/atomicFile";
import type {
    SqlBatchQuery,
    SqlExecBatchOptions,
    SqlExecStatement,
    SqlReadBatchResult,
} from "@om-electron/database/sqlProxy";
import type { ConvertProgress } from "@om-electron/database/convertOnOpenProtocol";
// Types only, so this preload doesn't share a chunk with the sandboxed 3D
// View preload.
import type {
    View3dPayloads,
    View3dPlaybackRequest,
    View3dPublishChannel,
    View3dVenueChangeRequest,
} from "../../src/view3d/sync/protocol";

const VIEW3D_PUBLISH_CHANNELS: readonly string[] = [
    "view3d:clock",
    "view3d:selection",
    "view3d:invalidate",
    "view3d:hidden-props",
    "view3d:camera-wanted",
    "view3d:camera-move",
    "view3d:director",
    "view3d:uniform-pack-result",
] satisfies View3dPublishChannel[];

function domReady(
    condition: DocumentReadyState[] = ["complete", "interactive"],
) {
    return new Promise((resolve) => {
        if (condition.includes(document.readyState)) {
            resolve(true);
        } else {
            document.addEventListener("readystatechange", () => {
                if (condition.includes(document.readyState)) {
                    resolve(true);
                }
            });
        }
    });
}

const safeDOM = {
    append(parent: HTMLElement, child: HTMLElement) {
        if (!Array.from(parent.children).find((e) => e === child)) {
            return parent.appendChild(child);
        }
    },
    remove(parent: HTMLElement, child: HTMLElement) {
        if (Array.from(parent.children).find((e) => e === child)) {
            return parent.removeChild(child);
        }
    },
};

function useLoading() {
    const styleContent = `
    @keyframes spin {
        0% { transform: rotate(0deg); }
        100% { transform: rotate(360deg); }
    }
    .loader > svg {
        width: 50px;
        height: 50px;
        fill: black;
        animation: spin 700ms linear infinite;
    }
    .app-loading-wrap {
        position: fixed;
        top: 0;
        left: 0;
        width: 100vw;
        height: 100vh;
        display: flex;
        align-items: center;
        justify-content: center;
        background: #ECEBF0;
        z-index: 9;
    }
    /* The app's theme (index.html sets it before the first paint), not the system's: a dark
       system with the light theme would otherwise show dark, then turn light */
    .dark .loader > svg {
        fill: white;
    }
    .dark .app-loading-wrap {
        background: #0F0E13;
    }
    `;
    const oStyle = document.createElement("style");
    const oDiv = document.createElement("div");

    oStyle.id = "app-loading-style";
    oStyle.innerHTML = styleContent;
    oDiv.className = "app-loading-wrap";
    oDiv.innerHTML = `<div class="loader"><svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 256 256"><path d="M232,128a104,104,0,0,1-208,0c0-41,23.81-78.36,60.66-95.27a8,8,0,0,1,6.68,14.54C60.15,61.59,40,93.27,40,128a88,88,0,0,0,176,0c0-34.73-20.15-66.41-51.34-80.73a8,8,0,0,1,6.68-14.54C208.19,49.64,232,87,232,128Z"></path></svg></div>`;

    return {
        appendLoading() {
            safeDOM.append(document.head, oStyle);
            safeDOM.append(document.body, oDiv);
        },
        removeLoading() {
            safeDOM.remove(document.head, oStyle);
            safeDOM.remove(document.body, oDiv);
        },
    };
}
// ----------------------------------------------------------------------

// eslint-disable-next-line react-hooks/rules-of-hooks
const { appendLoading, removeLoading } = useLoading();
void domReady().then(appendLoading);

window.onmessage = (ev) => {
    ev.data.payload === "removeLoading" && removeLoading();
};

setTimeout(removeLoading, 4999);

// ----------------------------------------------------------------------

/**
 *  The APP_API is how the renderer process (react) communicates with Electron.
 *  Everything implemented here must be done hard-coded and cannot be dynamically imported (I tried)
 *
 *  I.e. you must type `marchers:readAll` rather than `${table_name}:readAll` for the channel
 */
/** The saved theme, from main; undefined in the web build, whose `ipcRenderer` has no `sendSync` */
function readInitialTheme(): string | undefined {
    if (typeof ipcRenderer.sendSync !== "function") return undefined;
    try {
        return ipcRenderer.sendSync(THEME_SYNC_CHANNEL) as string;
    } catch {
        return undefined;
    }
}

const APP_API = {
    // Titlebar
    minimizeWindow: () => ipcRenderer.send("window:minimize"),
    maximizeWindow: () => ipcRenderer.send("window:maximize"),
    closeWindow: () => ipcRenderer.send("window:close"),
    openMenu: () => ipcRenderer.send("menu:open"),
    openSettingsWindow: () => ipcRenderer.invoke("settings:open"),
    reloadMainWindow: () => ipcRenderer.send("main-window:reload"),
    /** Bug and feedback reports (fork #801) */
    report: {
        /** The open show's file name; null when no show is open */
        showInfo: () =>
            ipcRenderer.invoke("report:show-info") as Promise<{
                fileName: string;
            } | null>,
        /** The drill file last picked for importing; null when none, or it's gone */
        lastDrillFile: () =>
            ipcRenderer.invoke("report:last-drill-file") as Promise<{
                name: string;
                bytes: Uint8Array;
            } | null>,
        /** Keeps the MusicXML score just picked for importing, for a music import report */
        rememberScoreFile: (file: { name: string; bytes: Uint8Array }) =>
            ipcRenderer.invoke(
                "report:remember-score-file",
                file,
            ) as Promise<void>,
        /** The MusicXML score last picked for importing; null when none */
        lastScoreFile: () =>
            ipcRenderer.invoke("report:last-score-file") as Promise<{
                name: string;
                bytes: Uint8Array;
            } | null>,
        /** Sends the report: main scrubs the show and uploads it with the rest */
        submit: (request: {
            report: Record<string, unknown>;
            sendShowFile: boolean;
            expectedShowFileName?: string;
            includeAudio: boolean;
            /** Imported models' files (fork #1027); off by default */
            includeAssets?: boolean;
            recording?: {
                bytes: ArrayBuffer;
                mimeType: string;
                seconds: number;
            };
            /** The editor's recent actions and errors */
            diagnostics: readonly unknown[];
            /** Drill import reports: the drill, and charts to compare it with */
            drillFiles?: readonly {
                slot: "drill_file" | "coordinate_sheets" | "drill_charts";
                name: string;
                bytes: ArrayBuffer;
            }[];
            /** Music import reports: the score */
            scoreFile?: { name: string; bytes: ArrayBuffer };
        }) =>
            ipcRenderer.invoke("report:submit", request) as Promise<
                | { ok: true; id: number; showFileTooLarge: boolean }
                | { ok: false; status?: number; message: string }
            >,
        /** Which step of sending is under way */
        onProgress: (
            callback: (
                step:
                    | {
                          kind: "uploading";
                          slot:
                              | "recording"
                              | "show_file"
                              | "diagnostics"
                              | "drill_file"
                              | "coordinate_sheets"
                              | "drill_charts"
                              | "score_file";
                      }
                    | { kind: "creating" },
            ) => void,
        ) => {
            const listener = (
                _e: Electron.IpcRendererEvent,
                step: Parameters<typeof callback>[0],
            ) => callback(step);
            ipcRenderer.on("report:progress", listener);
            return () => {
                ipcRenderer.removeListener("report:progress", listener);
            };
        },
        /**
         * Recording every OpenMarch window (fork #1378): which windows are open
         * and which has focus, and which window the next screen request gets
         */
        recording: {
            /** Starts the window updates; returns the windows now */
            watch: (callback: (windows: RecordableWindows) => void) => {
                const listener = (
                    _e: Electron.IpcRendererEvent,
                    windows: RecordableWindows,
                ) => callback(windows);
                ipcRenderer.on(REPORT_RECORDING_CHANNELS.windows, listener);
                return {
                    windows: ipcRenderer.invoke(
                        REPORT_RECORDING_CHANNELS.watch,
                    ) as Promise<RecordableWindows | null>,
                    stop: () => {
                        ipcRenderer.removeListener(
                            REPORT_RECORDING_CHANNELS.windows,
                            listener,
                        );
                        ipcRenderer.send(REPORT_RECORDING_CHANNELS.unwatch);
                    },
                };
            },
            /** The next `getDisplayMedia` call records this window; false if it's gone */
            target: (windowId: number) =>
                ipcRenderer.invoke(
                    REPORT_RECORDING_CHANNELS.target,
                    windowId,
                ) as Promise<boolean>,
        },
    },

    onSettingsChanged: (
        callback: (change: Record<string, unknown>) => void,
    ) => {
        const listener = (
            _event: Electron.IpcRendererEvent,
            change: Record<string, unknown>,
        ) => callback(change);
        ipcRenderer.on("settings:changed", listener);
        return () => ipcRenderer.removeListener("settings:changed", listener);
    },
    /**
     * The desktop updater (fork #404, `electron/main/update.ts`). Null state means the main
     * process hasn't started it yet.
     */
    updates: {
        getState: () =>
            ipcRenderer.invoke(
                UPDATE_IPC_CHANNELS.getState,
            ) as Promise<UpdateState | null>,
        /** Calls `callback` with each new state; returns the unsubscribe */
        onState: (callback: (state: UpdateState) => void) => {
            const listener = (
                _event: Electron.IpcRendererEvent,
                state: UpdateState,
            ) => callback(state);
            ipcRenderer.on(UPDATE_IPC_CHANNELS.state, listener);
            return () =>
                ipcRenderer.removeListener(UPDATE_IPC_CHANNELS.state, listener);
        },
        /** Looks for an update now; resolves with the state once the check ends */
        check: () =>
            ipcRenderer.invoke(
                UPDATE_IPC_CHANNELS.check,
            ) as Promise<UpdateState | null>,
        download: () =>
            ipcRenderer.invoke(UPDATE_IPC_CHANNELS.download) as Promise<void>,
        /** Closes the show, installs the downloaded update and opens the app again */
        install: () =>
            ipcRenderer.invoke(UPDATE_IPC_CHANNELS.install) as Promise<void>,
        /** macOS: moves the app into Applications and opens it from there */
        moveToApplications: () =>
            ipcRenderer.invoke(
                UPDATE_IPC_CHANNELS.moveToApplications,
            ) as Promise<boolean>,
    },
    /**
     * Agent calls (ADR 0022 §4.3, Implementation notes > Calls). The editor window registers again
     * each time it loads, then says it is ready with its tool list.
     */
    agents: {
        /** Calls `callback` with each agent call; returns the unsubscribe */
        onCall: (callback: (call: AgentCall) => void) => {
            const listener = (_event: IpcRendererEvent, call: AgentCall) =>
                callback(call);
            ipcRenderer.on(AGENTS_CALL_CHANNEL, listener);
            return () =>
                ipcRenderer.removeListener(AGENTS_CALL_CHANNEL, listener);
        },
        /** Calls `callback` when main cancels a call; returns the unsubscribe */
        onCancel: (callback: (cancel: AgentCancel) => void) => {
            const listener = (_event: IpcRendererEvent, cancel: AgentCancel) =>
                callback(cancel);
            ipcRenderer.on(AGENTS_CANCEL_CHANNEL, listener);
            return () =>
                ipcRenderer.removeListener(AGENTS_CANCEL_CHANNEL, listener);
        },
        sendResult: (result: AgentCallResult) =>
            ipcRenderer.send(AGENTS_RESULT_CHANNEL, result),
        ready: (ready: AgentsReady) =>
            ipcRenderer.send(AGENTS_READY_CHANNEL, ready),
        /** The server's status, the socket's path and the URL token (Settings > Experimental) */
        status: () =>
            ipcRenderer.invoke(
                AGENTS_STATUS_CHANNEL,
            ) as Promise<AgentsStatusResponse>,
        /** How clients connect on this install: the relay command and the URL route */
        clientSetup: () =>
            ipcRenderer.invoke(
                AGENTS_CLIENT_SETUP_CHANNEL,
            ) as Promise<AgentsClientSetup>,
        /** Opens a client's own install dialog (Cursor, VS Code, Claude Desktop) */
        install: (request: AgentsInstallRequest) =>
            ipcRenderer.invoke(
                AGENTS_INSTALL_CHANNEL,
                request,
            ) as Promise<boolean>,
        /** Asks the person for a folder agents may read; null when they cancel */
        chooseFolder: () =>
            ipcRenderer.invoke(AGENTS_CHOOSE_FOLDER_CHANNEL) as Promise<
                string | null
            >,
        /** Makes a new URL token; the old one stops working at once */
        newToken: () =>
            ipcRenderer.invoke(AGENTS_NEW_TOKEN_CHANNEL) as Promise<
                string | null
            >,
        onStatus: (callback: (status: AgentsStatus) => void) => {
            const listener = (_event: IpcRendererEvent, status: AgentsStatus) =>
                callback(status);
            ipcRenderer.on(AGENTS_STATUS_CHANGED_CHANNEL, listener);
            return () =>
                ipcRenderer.removeListener(
                    AGENTS_STATUS_CHANGED_CHANNEL,
                    listener,
                );
        },
        onActivity: (callback: (event: AgentsActivityEvent) => void) => {
            const listener = (
                _event: IpcRendererEvent,
                activity: AgentsActivityEvent,
            ) => callback(activity);
            ipcRenderer.on(AGENTS_ACTIVITY_CHANNEL, listener);
            return () =>
                ipcRenderer.removeListener(AGENTS_ACTIVITY_CHANNEL, listener);
        },
    },
    /** Whether the GPU process crashed this session (ADR 0005 D-3) */
    gpuCrashed: () =>
        ipcRenderer.invoke(GPU_CRASHED_CHANNEL) as Promise<boolean>,
    /** Calls `callback` when the GPU process crashes; returns the unsubscribe */
    onGpuCrashed: (callback: () => void) => {
        const listener = () => callback();
        ipcRenderer.on(GPU_PROCESS_GONE_CHANNEL, listener);
        return () =>
            ipcRenderer.removeListener(GPU_PROCESS_GONE_CHANNEL, listener);
    },
    isMacOS: process.platform === "darwin",
    /** Whether to show the launch page's note that updates for macOS 12 end */
    showMacOS12Notice: () =>
        ipcRenderer.invoke(MACOS_12_NOTICE_CHANNEL) as Promise<boolean>,
    /** Page zoom (View → Zoom In/Out), so native-sized UI can undo it. */
    getZoomFactor: () => webFrame.getZoomFactor(),

    // Environment
    getEnv: () => ipcRenderer.invoke("env:get"),
    isCodegen: !!process.env.PLAYWRIGHT_CODEGEN,
    isPlaywrightSession: !!process.env.PLAYWRIGHT_SESSION,
    codegen: {
        clearMouseActions: () =>
            ipcRenderer.invoke("codegen:clear-mouse-actions"),
        addMouseAction: (action: string) =>
            ipcRenderer.send("codegen:add-mouse-action", action),
    },

    // Themes
    /** The saved theme when this page loaded, read before any page script so index.html can
     * set it before the first paint */
    initialTheme: readInitialTheme(),
    getTheme: () => ipcRenderer.invoke("get-theme"),
    setTheme: (theme: string) => ipcRenderer.invoke("set-theme", theme),

    // Language
    getLanguage: () => ipcRenderer.invoke("get-language"),
    setLanguage: (language: string) =>
        ipcRenderer.invoke("set-language", language),

    // Settings
    send: (channel: string, ...args: any[]) => {
        ipcRenderer.send(channel, ...args);
    },
    invoke: (channel: string, ...args: any[]) => {
        return ipcRenderer.invoke(channel, ...args);
    },

    // Database / file management
    databaseIsReady: () => ipcRenderer.invoke("database:isReady"),
    databaseGetPath: () => ipcRenderer.invoke("database:getPath"),
    databaseSave: () => ipcRenderer.invoke("database:save"),
    databaseLoad: () => ipcRenderer.invoke("database:load"),
    databaseCreate: () => ipcRenderer.invoke("database:create"),
    databaseCreateAtPath: (filePath: string) =>
        ipcRenderer.invoke("database:createAtPath", filePath),
    getDefaultDocumentsPath: () =>
        ipcRenderer.invoke("getDefaultDocumentsPath") as Promise<string>,
    getDefaultFilesDirectory: () =>
        ipcRenderer.invoke(
            "settings:getDefaultFilesDirectory",
        ) as Promise<string>,
    setDefaultFilesDirectory: (dir: string) =>
        ipcRenderer.invoke(
            "settings:setDefaultFilesDirectory",
            dir,
        ) as Promise<boolean>,
    selectDirectory: () =>
        ipcRenderer.invoke("dialog:selectDirectory") as Promise<string | null>,
    fileExists: (filePath: string) =>
        ipcRenderer.invoke("file:exists", filePath) as Promise<boolean>,
    /**
     * Repairs the file and opens the repaired copy. Resolves its path, or null when it didn't
     * open and the main process already showed a dialog saying why (convert on open, P9.3).
     */
    repairDatabase: (dbPath: string): Promise<string | null> =>
        ipcRenderer.invoke("database:repair", dbPath),
    /** `forNewShow`: the start page then opens the new-show dialog, if the show does close. */
    closeCurrentFile: (options?: { forNewShow?: boolean }) =>
        ipcRenderer.invoke("closeCurrentFile", options),
    // Saving through a working copy (ADR 0018)
    workingCopy: {
        /** The open show's save state, or null when it's edited in place. */
        getStatus: () =>
            ipcRenderer.invoke(
                "working-copy:get-status",
            ) as Promise<WorkingCopyStatus | null>,
        onStatus: (callback: (status: WorkingCopyStatus) => void) => {
            const listener = (
                _event: Electron.IpcRendererEvent,
                status: WorkingCopyStatus,
            ) => callback(status);
            ipcRenderer.on("working-copy:status", listener);
            return () =>
                ipcRenderer.removeListener("working-copy:status", listener);
        },
        /** Publishes the open show now (the title bar's Save Now). */
        saveNow: () =>
            ipcRenderer.invoke("working-copy:save-now") as Promise<void>,
        /** Asks for a new file and makes it the open show's file. */
        saveAs: () =>
            ipcRenderer.invoke("working-copy:save-as") as Promise<
                SaveOutcome | { ok: false; cancelled: true }
            >,
        resolveConflict: (choice: WorkingCopyConflictChoice) =>
            ipcRenderer.invoke(
                "working-copy:resolve-conflict",
                choice,
            ) as Promise<SaveOutcome | { ok: false; cancelled: true }>,
        /** Unpublished changes earlier sessions left, for the launch page. */
        listRecoverable: () =>
            ipcRenderer.invoke("working-copy:list-recoverable") as Promise<
                RecoverableShow[]
            >,
        recover: (id: string) =>
            ipcRenderer.invoke("working-copy:recover", id) as Promise<number>,
        discard: (id: string) =>
            ipcRenderer.invoke("working-copy:discard", id) as Promise<void>,
    },

    onLoadFileResponse: (callback: (value: number) => void) => {
        const listener = (_event: Electron.IpcRendererEvent, value: number) =>
            callback(value);
        ipcRenderer.on("load-file-response", listener);
        return () => ipcRenderer.removeListener("load-file-response", listener);
    },
    /**
     * The status of an open refused before this page loaded (at startup, or one that closed the
     * open show and so reloaded the page), or null. Taking it clears it; later ones are sent
     * (`onLoadFileResponse`).
     */
    takeLoadFileRefusal: () =>
        ipcRenderer.invoke("load-file:takeRefusal") as Promise<number | null>,
    /**
     * The file name of the leftover journal that stopped the last open (`LEFTOVER_JOURNAL_STATUS`),
     * or null.
     */
    getLeftoverJournal: () =>
        ipcRenderer.invoke("load-file:leftoverJournal") as Promise<
            string | null
        >,
    /**
     * Recovers the show from that leftover journal on copies, moves the journal into the
     * backups (never deletes it) and opens the show. Resolves the open's status; the main
     * process explains failures.
     */
    recoverLeftoverJournal: () =>
        ipcRenderer.invoke("load-file:recoverFromJournal") as Promise<number>,
    /**
     * The cloud sync app (OneDrive, iCloud Drive, Dropbox, Google Drive, Box) whose folder holds
     * the show a leftover journal stopped, or else the open show, and that show's path; null
     * for a local folder (`electron/main/cloudSyncFolder.ts`).
     */
    getCloudSyncFolder: () =>
        ipcRenderer.invoke("show:cloudSyncFolder") as Promise<{
            service: CloudSyncService;
            filePath: string;
        } | null>,

    // Converting a page-era show to timelines when it opens (ADR 0012 §6)
    /** The page-era file waiting for the person to agree to convert it, or null. */
    getPendingConversion: () =>
        ipcRenderer.invoke(
            "conversion:getPending",
        ) as Promise<PendingConversion | null>,
    /**
     * Closes the show that is open, then backs up, converts and opens the pending file. Resolves
     * the open's status (200 when it opened); the window reloads either way, and the main
     * process explains failures.
     */
    confirmConversion: () =>
        ipcRenderer.invoke("conversion:confirm") as Promise<number>,
    /** Forgets the pending file without writing to it; the show that is open stays open. */
    cancelConversion: () =>
        ipcRenderer.invoke("conversion:cancel") as Promise<void>,
    /**
     * Calls `callback` when the main process asks about another file, or forgets the question
     * (null) because another file opened or the show closed. Returns an unsubscribe.
     */
    onPendingConversion: (
        callback: (pending: PendingConversion | null) => void,
    ) => {
        const listener = (
            _event: Electron.IpcRendererEvent,
            pending: PendingConversion | null,
        ) => callback(pending);
        ipcRenderer.on("conversion:pending", listener);
        return () => {
            ipcRenderer.removeListener("conversion:pending", listener);
        };
    },
    /** Calls `callback` with the conversion's progress while it runs. Returns an unsubscribe. */
    onConversionProgress: (callback: (progress: ConvertProgress) => void) => {
        const listener = (
            _event: Electron.IpcRendererEvent,
            progress: ConvertProgress,
        ) => callback(progress);
        ipcRenderer.on("conversion:progress", listener);
        return () => {
            ipcRenderer.removeListener("conversion:progress", listener);
        };
    },

    // SVG Generation
    onGetSvgForClose: (callback: () => Promise<string>) => {
        ipcRenderer.on("get-svg-on-close", async (event, requestId) => {
            const result = await callback();
            ipcRenderer.send(`get-svg-response-${requestId}`, result);
        });
    },

    // Recent files
    getRecentFiles: () =>
        ipcRenderer.invoke("recent-files:get") as Promise<RecentFile[]>,
    removeRecentFile: (filePath: string) =>
        ipcRenderer.invoke("recent-files:remove", filePath),
    clearRecentFiles: () => ipcRenderer.invoke("recent-files:clear"),
    clearMissingRecentFiles: () =>
        ipcRenderer.invoke("recent-files:clear-missing"),
    openRecentFile: (filePath: string) =>
        ipcRenderer.invoke("recent-files:open", filePath),

    removeFetchListener: () => ipcRenderer.removeAllListeners("fetch:all"),

    showSaveDialog: (options: SaveDialogOptions) =>
        ipcRenderer.invoke("dialog:showSaveDialog", options),

    /** Saves a shortcuts file's text where the person chooses (ADR 0024) */
    saveShortcutsFile: (text: string) =>
        ipcRenderer.invoke(
            SHORTCUTS_SAVE_FILE_CHANNEL,
            text,
        ) as Promise<ShortcutsSaveResult>,
    /** Asks for a shortcuts file and answers with its text, unchecked (ADR 0024) */
    openShortcutsFile: () =>
        ipcRenderer.invoke(
            SHORTCUTS_OPEN_FILE_CHANNEL,
        ) as Promise<ShortcutsOpenResult>,

    getPendingNewShowDialog: () =>
        ipcRenderer.invoke("newShow:getPending") as Promise<boolean>,
    clearPendingNewShowDialog: () =>
        ipcRenderer.invoke("newShow:clearPending") as Promise<void>,
    /**
     * Which of the app menu's ticked items are on, by action (View ▸ Show on field); main
     * keeps only the menu's own (docs/adr/0003-menu-actions-ipc.md)
     */
    setMenuChecked: (checked: Record<string, boolean>) =>
        ipcRenderer.send(MENU_CHECKED_CHANNEL, checked),
    /** An app menu item chose a renderer action (docs/adr/0003-menu-actions-ipc.md) */
    onMenuAction: (callback: (action: unknown) => void) => {
        const listener = (_event: unknown, action: unknown) => callback(action);
        ipcRenderer.on(MENU_ACTION_CHANNEL, listener);
        return () => {
            ipcRenderer.removeListener(MENU_ACTION_CHANNEL, listener);
        };
    },
    onNewShowOpen: (callback: () => void) => {
        const listener = () => callback();
        ipcRenderer.on("new-show:open", listener);
        return () => {
            ipcRenderer.removeListener("new-show:open", listener);
        };
    },
    /** Why a new show can't be saved in a folder, or null when it can, found by trying */
    getNewShowFolderProblem: (folder: string) =>
        ipcRenderer.invoke(
            "newShow:folderProblem",
            folder,
        ) as Promise<FolderProblem | null>,
    createNewShowDraft: () =>
        ipcRenderer.invoke("newShow:createDraft") as Promise<
            { path: string } | number
        >,
    finalizeNewShowDraft: (targetPath: string, projectName: string) =>
        ipcRenderer.invoke(
            "newShow:finalizeDraft",
            targetPath,
            projectName,
        ) as Promise<number>,
    discardNewShowDraft: () =>
        ipcRenderer.invoke("newShow:discardDraft") as Promise<number>,
    getNewShowDraftPath: () =>
        ipcRenderer.invoke("newShow:getDraftPath") as Promise<string | null>,
    choosePreviousDotsFile: () =>
        ipcRenderer.invoke(
            "newShow:choosePreviousDotsFile",
        ) as Promise<PreviousDotsImportResult | null>,
    /** Asks for a drill file from another app and returns its bytes */
    chooseDrillFile: () =>
        ipcRenderer.invoke("newShow:chooseDrillFile") as Promise<{
            path: string;
            bytes: Uint8Array;
        } | null>,

    export: {
        /** Coordinate sheets: asks where to save them, then draws and writes them. */
        pdf: (params: CoordinateSheetExportRequest) =>
            ipcRenderer.invoke("export:pdf", params) as Promise<{
                success: boolean;
                /** The file or folder written; on the web, the export to save. */
                path: string;
                /** How many PDFs (the web, which saves them later). */
                files?: number;
                cancelled?: boolean;
                error?: string;
            }>,

        createExportDirectory: (
            defaultName: string,
            /** The field image, when the PDFs can't draw the show's as it is */
            fieldImage?: Uint8Array,
        ) =>
            ipcRenderer.invoke(
                "export:createExportDirectory",
                defaultName,
                fieldImage,
            ),

        generateDocForMarcher: (args: {
            svgPages: string[];
            drillNumber: string;
            marcherCoordinates: string[];
            pages: Page[];
            showName: string;
            exportDir: string;
            individualCharts: boolean;
            notesAppendixPages?: { pageName: string; notes: string }[];
            /** Fonts for text Helvetica can't draw (see `loadPdfFonts`) */
            fonts?: PdfFontFace[];
        }) => ipcRenderer.invoke("export:generateDocForMarcher", args),

        videoStart: (
            fileExtension: string,
        ): Promise<{ sessionId: string; filePath: string } | null> =>
            ipcRenderer.invoke("export:videoStart", fileExtension),
        videoChunk: (
            sessionId: string,
            data: Uint8Array,
            position: number,
        ): Promise<void> =>
            ipcRenderer.invoke("export:videoChunk", sessionId, data, position),
        videoEnd: (
            sessionId: string,
            success: boolean,
        ): Promise<string | null> =>
            ipcRenderer.invoke("export:videoEnd", sessionId, success),
    },

    getCurrentFilename: () => ipcRenderer.invoke("get-current-filename"),
    openExportDirectory: (exportDir: string) =>
        ipcRenderer.invoke("open-export-directory", exportDir),

    buffer: {
        from: (data: any) => Buffer.from(data),
    },

    // 3D View
    /**
     * Opens the 3D View window, or focuses it. With `background`, it opens
     * without taking focus and leaves an open window alone. Resolves false
     * when no show is open.
     */
    openView3d: (options?: { background?: boolean }) =>
        ipcRenderer.invoke("view3d:open", options) as Promise<boolean>,
    /** Whether a 3D View window is open now, for an editor that just (re)loaded. */
    isView3dOpen: () =>
        ipcRenderer.invoke("view3d:is-open") as Promise<boolean>,
    /** Sends a clock, selection, invalidate or hidden props to the 3D View, through main. */
    publishToView3d: <C extends View3dPublishChannel>(
        channel: C,
        payload: View3dPayloads[C],
    ) => {
        if (!VIEW3D_PUBLISH_CHANNELS.includes(channel))
            throw new Error(`Unknown 3D View channel ${String(channel)}`);
        ipcRenderer.send(channel, payload);
    },
    /** Main says whether a 3D View window is open. Returns an unsubscribe function. */
    onView3dWindowState: (callback: (open: boolean) => void) => {
        const listener = (_event: IpcRendererEvent, open: boolean) =>
            callback(open === true);
        ipcRenderer.on("view3d:window-state", listener);
        return () => {
            ipcRenderer.removeListener("view3d:window-state", listener);
        };
    },
    /** The 3D View window is ready for a fresh clock and selection. */
    onView3dHello: (callback: () => void) => {
        const listener = () => callback();
        ipcRenderer.on("view3d:hello", listener);
        return () => {
            ipcRenderer.removeListener("view3d:hello", listener);
        };
    },
    /** The 3D View asks for new venue settings. The payload is unchecked. */
    onView3dVenueChangeRequest: (
        callback: (request: View3dVenueChangeRequest) => void,
    ) => {
        const listener = (
            _event: IpcRendererEvent,
            request: View3dVenueChangeRequest,
        ) => callback(request);
        ipcRenderer.on("view3d:venue-change-request", listener);
        return () => {
            ipcRenderer.removeListener("view3d:venue-change-request", listener);
        };
    },
    /** The 3D View's camera moved. The payload is unchecked (`parseCameraPose`). */
    onView3dCamera: (callback: (pose: unknown) => void) => {
        const listener = (_event: IpcRendererEvent, pose: unknown) =>
            callback(pose);
        ipcRenderer.on("view3d:camera", listener);
        return () => {
            ipcRenderer.removeListener("view3d:camera", listener);
        };
    },
    /** The 3D View asks for a playback action. The payload is unchecked. */
    onView3dPlaybackRequest: (
        callback: (request: View3dPlaybackRequest) => void,
    ) => {
        const listener = (
            _event: IpcRendererEvent,
            request: View3dPlaybackRequest,
        ) => callback(request);
        ipcRenderer.on("view3d:playback-request", listener);
        return () => {
            ipcRenderer.removeListener("view3d:playback-request", listener);
        };
    },

    // History
    /** Activates on undo or redo. */
    onHistoryAction: (callback: (args: HistoryResponse) => void) =>
        ipcRenderer.on("history:action", (event, args: HistoryResponse) =>
            callback(args),
        ),
    removeHistoryActionListener: () =>
        ipcRenderer.removeAllListeners("history:action"),
    undo: () => ipcRenderer.invoke("history:undo"),
    redo: () => ipcRenderer.invoke("history:redo"),
    flattenUndoGroupsAbove: (group: number) =>
        ipcRenderer.invoke("history:flattenUndoGroupsAbove", group),
    getUndoStackLength: () => ipcRenderer.invoke("history:getUndoStackLength"),
    getRedoStackLength: () => ipcRenderer.invoke("history:getRedoStackLength"),

    // **** Timing Objects ****

    // Performer figures for the 2D field (ADR 0019): a cache; writing them isn't an edit
    readPerformerFigures: (fingerprints?: readonly string[]) =>
        ipcRenderer.invoke("figures:read", fingerprints ?? null) as Promise<
            PerformerFigureRow[]
        >,
    writePerformerFigures: (write: PerformerFiguresWrite) =>
        ipcRenderer.invoke("figures:write", write) as Promise<void>,

    // Audio File
    launchInsertAudioFileDialogue: () =>
        ipcRenderer.invoke(
            "audio:insert",
        ) as Promise<DbServices.AudioInsertResponse>,
    /**
     * Stores audio the renderer already holds (a drill's music) as the selected audio file, with
     * no file picker. `name` is a file's base name only, never a path.
     */
    insertAudioBytes: (audio: { name: string; data: Uint8Array }) =>
        ipcRenderer.invoke(
            "audio:insertBytes",
            audio,
        ) as Promise<DbServices.AudioInsertResponse>,
    getAudioFilesDetails: () =>
        ipcRenderer.invoke("audio:getAll") as Promise<AudioFile[]>,
    getSelectedAudioFile: () =>
        ipcRenderer.invoke("audio:getSelected") as Promise<AudioFile>,
    setSelectedAudioFile: (audioFileId: number) =>
        ipcRenderer.invoke("audio:select", audioFileId) as Promise<AudioFile>,
    updateAudioFiles: (modifiedAudioFileArgs: ModifiedAudioFileArgs[]) =>
        ipcRenderer.invoke("audio:update", modifiedAudioFileArgs) as Promise<
            AudioFile[]
        >,
    deleteAudioFile: (audioFileId: number) =>
        ipcRenderer.invoke(
            "audio:delete",
            audioFileId,
        ) as Promise<AudioFile | null>,

    // SQL Proxy for Drizzle
    sqlProxy: (
        sql: string,
        params: any[],
        method: "all" | "run" | "get" | "values",
    ) =>
        ipcRenderer.invoke("sql:proxy", sql, params, method) as Promise<{
            rows: any[] | any;
        }>,
    /**
     * Runs read-only statements as one consistent snapshot (#224). `busy` means a transaction was
     * open on the connection and nothing ran: try again.
     */
    sqlReadBatch: (queries: SqlBatchQuery[]) =>
        ipcRenderer.invoke(
            "sql:read-batch",
            queries,
        ) as Promise<SqlReadBatchResult>,
    /**
     * Runs several of an edit's statements in one call, inside the transaction already open
     * (ADR 0027). Use `batchInTransaction`, not this.
     */
    sqlExecBatch: (
        statements: SqlExecStatement[],
        options?: SqlExecBatchOptions,
    ) =>
        ipcRenderer.invoke("sql:exec-batch", statements, options) as Promise<
            { rows: any }[]
        >,
    /** Only needed for the triggers */
    unsafeSqlProxy: (sql: string) =>
        ipcRenderer.invoke("unsafeSql:proxy", sql) as Promise<{
            success: boolean;
            changes: number;
        }>,

    // Logging
    log: (
        level: "log" | "info" | "warn" | "error",
        message: string,
        ...args: any[]
    ) => ipcRenderer.invoke("log:print", level, message, ...args),

    // Shell
    openExternal: (url: string) =>
        ipcRenderer.invoke("shell:openExternal", url),
    // Authentication
    auth: {
        /** Initiates OAuth login flow - opens browser to Clerk */
        login: () =>
            ipcRenderer.invoke(AUTH_IPC_CHANNELS.LOGIN) as Promise<LoginResult>,

        /** Stops waiting for the browser sign-in started by `login` */
        cancelLogin: () =>
            ipcRenderer.invoke(AUTH_IPC_CHANNELS.CANCEL_LOGIN) as Promise<{
                success: boolean;
            }>,

        /** Logs out and clears all tokens */
        logout: () =>
            ipcRenderer.invoke(
                AUTH_IPC_CHANNELS.LOGOUT,
            ) as Promise<LogoutResult>,

        /** Gets the current authentication state */
        getState: () =>
            ipcRenderer.invoke(
                AUTH_IPC_CHANNELS.GET_STATE,
            ) as Promise<AuthState>,

        /** Gets a valid access token (auto-refreshes if needed) */
        getAccessToken: () =>
            ipcRenderer.invoke(
                AUTH_IPC_CHANNELS.GET_ACCESS_TOKEN,
            ) as Promise<AccessTokenResult>,

        /** Subscribes to auth state changes */
        onStateChanged: (callback: (state: AuthState) => void) => {
            const handler = (_event: IpcRendererEvent, state: AuthState) =>
                callback(state);
            ipcRenderer.on(AUTH_IPC_CHANNELS.STATE_CHANGED, handler);
            return () =>
                ipcRenderer.removeListener(
                    AUTH_IPC_CHANNELS.STATE_CHANGED,
                    handler,
                );
        },

        /** Subscribes to auth errors */
        onError: (callback: (error: AuthError) => void) => {
            const handler = (_event: IpcRendererEvent, error: AuthError) =>
                callback(error);
            ipcRenderer.on(AUTH_IPC_CHANNELS.ERROR, handler);
            return () =>
                ipcRenderer.removeListener(AUTH_IPC_CHANNELS.ERROR, handler);
        },
    },
};

contextBridge.exposeInMainWorld("electron", APP_API);

export type ElectronApi = typeof APP_API;
