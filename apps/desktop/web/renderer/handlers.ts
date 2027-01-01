/* eslint-disable no-console */
/**
 * Main-process channels the web build answers in the page, because they need
 * the page: settings (kept in `localStorage`), file pickers in place of
 * native open dialogs, downloads in place of "Save As", and links.
 *
 * Electron features with no web equivalent answer the way the app expects
 * when they are unavailable (no recent files, signed out), and
 * window controls do nothing. Everything else goes to the worker.
 */
import { WEB_CHANNELS, type FlushResult } from "../protocol";
import type { UnsavedChanges } from "./appUpdates";
import {
    alreadyAgreed,
    flushOnceSettled,
    leaveDecision,
    leaveQuestion,
} from "./leave";
import { workerErrorText } from "./workerErrors";
import { emit, handleInPage, invokeWorker, listenInPage } from "./ipc";
import { STORAGE_NAMESPACE, storageKey } from "./channel";
import { createWebAuth } from "./auth";
import {
    WEB_CLERK_PUBLISHABLE_KEY,
    isSignInEnabled,
} from "../../src/global/auth/constants";
import { handOffShow } from "./handoff";
import { registerReportHandlers, rememberWebDrillFile } from "./report";
import { webChannel, webExampleShows } from "../../src/utilities/webBuild";
import { isStandalone } from "../../src/utilities/homeScreen";
import { GPU_CRASHED_CHANNEL } from "../../electron/main/gpu";
import {
    AGENTS_TURN_OFF_CHANNEL,
    ANALYTICS_SET_CONSENT_CHANNEL,
    SETTINGS_SET_FROM_AGENT_CHANNEL,
} from "../../src/settings/settingsChannels";
import { checkAudioBytes } from "../../electron/main/audioBytes";
import {
    SHORTCUTS_OPEN_FILE_CHANNEL,
    SHORTCUTS_SAVE_FILE_CHANNEL,
} from "../../src/shortcuts/shortcutsFileProtocol";
import { createShortcutsFileHandlers } from "./shortcutsFile";
import { useWebLibraryStore } from "../../src/stores/WebLibraryStore";
import { requestOpenSettings } from "../../src/utilities/settingsSheet";
import tolgee from "../../src/global/singletons/Tolgee";
import { toast } from "sonner";
import {
    audioFileProblem,
    isAppleTouchDevice,
    pickerAccept,
    shareFile,
    showFileProblem,
} from "./filePicking";
import {
    browserVideoExportDeps,
    createVideoExportHandlers,
} from "./videoExport";
import { explainLoadFailure } from "./exportCode";
import { createPdfFontStore } from "./pdfFontStore";
import {
    browserDrillChartExportDeps,
    createDrillChartExportHandlers,
    download,
    newExportId,
} from "./drillChartExport";
import { createCoordinateSheetExportHandlers } from "./coordinateSheetExport";
import type { CoordinateSheetExportRequest } from "../../src/components/exporting/utils/coordinateSheetFiles";

const SETTINGS_KEY = storageKey("settings");
/** Tells this build's other pages (e.g. the settings window) about a change. */
const settingsBroadcast =
    typeof BroadcastChannel === "function"
        ? new BroadcastChannel(SETTINGS_KEY)
        : null;

function loadSettings(): Map<string, unknown> {
    try {
        const saved = localStorage.getItem(SETTINGS_KEY);
        if (saved) return new Map(Object.entries(JSON.parse(saved)));
    } catch {
        // Private windows and blocked storage: settings last for the page only.
    }
    return new Map();
}

const settings = loadSettings();

function setSettings(values: Record<string, unknown>) {
    for (const [key, value] of Object.entries(values)) settings.set(key, value);
    try {
        localStorage.setItem(
            SETTINGS_KEY,
            JSON.stringify(Object.fromEntries(settings)),
        );
    } catch {
        // See loadSettings.
    }
    settingsBroadcast?.postMessage(values);
    // And this page, where the settings sheet changed them
    emit("settings:changed", values);
}

settingsBroadcast?.addEventListener(
    "message",
    (event: MessageEvent<Record<string, unknown>>) => {
        for (const [key, value] of Object.entries(event.data))
            settings.set(key, value);
        emit("settings:changed", event.data);
    },
);

let reloading = false;

/** Reloads into the show just opened or closed, as Electron reloads the window. */
export function reloadPage() {
    reloading = true;
    window.location.reload();
}

/**
 * Leaves for another page after the app already asked (`confirmLeave`), so
 * the browser doesn't ask again.
 */
function leavePage(url: string) {
    reloading = true;
    window.location.assign(url);
}

// Back from the page `leavePage` went to, out of the back-forward cache: the
// show is open again, so leaving should ask again.
window.addEventListener("pageshow", (event) => {
    if (event.persisted) reloading = false;
});

/**
 * Before Update now reloads the page: a stored show's latest changes are stored (asking if they
 * can't be), and a memory-only tab's show is handed to the next page.
 */
export async function prepareReload(
    agreed?: UnsavedChanges,
): Promise<{ go: boolean; losing?: UnsavedChanges }> {
    if (storedInBrowser) return confirmLeave(flushOnceSettled, agreed);
    const go =
        !(await invokeWorker<boolean>("database:isReady")) ||
        (await keepAcrossReload(changedInPage, !changedInPage));
    return { go };
}

const flushShow = () => invokeWorker<FlushResult>(WEB_CHANNELS.flush);

/** Whether the page is reloading itself, so leaving loses nothing. */
export const isReloadingOnPurpose = () => reloading;

const appleTouch = isAppleTouchDevice();

/**
 * Asks the person for one file, like the app's native open dialog. On iOS
 * the picker can't filter by extension (see ./filePicking.ts), so callers
 * check the file.
 */
export function pickFile(accept: string): Promise<File | null> {
    return new Promise((resolve) => {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = pickerAccept(accept, appleTouch);
        // In the page, hidden: iOS Safari may not report the choice from a
        // detached input.
        input.style.display = "none";
        document.body.append(input);
        const done = (file: File | null) => {
            input.remove();
            resolve(file);
        };
        input.addEventListener("change", () => done(input.files?.[0] ?? null));
        input.addEventListener("cancel", () => done(null));
        input.click();
    });
}

/**
 * Asks for a `.dots` file. Where the picker couldn't filter (iOS), a file
 * that isn't a show is turned down with a message, as if none was picked.
 */
async function pickShowFile(): Promise<File | null> {
    const file = await pickFile(".dots");
    if (!file || !appleTouch) return file;
    const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    const problem = showFileProblem(file.name, head);
    if (problem) {
        window.alert(problem);
        return null;
    }
    return file;
}

/** Whether to save through the share sheet: iPads and Android tablets. */
const shareFirst = appleTouch || /Android/i.test(navigator.userAgent);

/**
 * Saves `bytes` to the person's device: the share sheet on a tablet (Files,
 * Google Drive, email…), a download elsewhere or if sharing isn't possible.
 */
async function saveToDevice(
    bytes: Uint8Array,
    name: string,
): Promise<"shared" | "downloaded" | "cancelled" | "expired"> {
    if (shareFirst) {
        const shared = await shareFile(
            new File([bytes as BlobPart], name, {
                type: "application/octet-stream",
            }),
        );
        if (shared !== "unavailable") return shared;
    }
    const url = URL.createObjectURL(
        new Blob([bytes as BlobPart], { type: "application/octet-stream" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return "downloaded";
}

/** "tapAgain": the file is ready but needs a fresh tap (see offerBackupTap) */
export type BackupResult =
    | "shared"
    | "downloaded"
    | "cancelled"
    | "tapAgain"
    | "nothing";

/** Records a backup that was shared or downloaded. */
async function finishBackup(target: string | null | undefined) {
    if (!target || target === useWebLibraryStore.getState().library?.openId)
        markDownloaded();
    if (target) await invokeWorker(WEB_CHANNELS.recordBackup, target);
}

/**
 * The share sheet only opens soon after a tap, and reading a big show can
 * take longer. Rather than fall back to a download that may never happen
 * (and record a backup that doesn't exist), offer a button that shares the
 * file from a fresh tap.
 */
function offerBackupTap(
    bytes: Uint8Array,
    name: string,
    target: string | null | undefined,
) {
    toast.info(tolgee.t("web.backUpReady", { name }), {
        duration: 60_000,
        action: {
            label: tolgee.t("web.backUpSave"),
            onClick: () =>
                void (async () => {
                    const result = await saveToDevice(bytes, name);
                    if (result === "expired")
                        return offerBackupTap(bytes, name, target);
                    if (result === "cancelled") return;
                    await finishBackup(target);
                    toast.success(tolgee.t("web.backUpDone", { name }));
                })().catch((error) =>
                    toast.error(
                        tolgee.t("web.backUpFailed", {
                            name,
                            message:
                                error instanceof Error
                                    ? error.message
                                    : String(error),
                        }),
                    ),
                ),
        },
    });
}

/**
 * Backs up a show: shares or downloads its `.dots` file and records when.
 * `id` is a show in the library; without one, the open show.
 */
export async function backUpShow(id?: string | null): Promise<BackupResult> {
    const target =
        id ??
        (storedInBrowser
            ? useWebLibraryStore.getState().library?.openId
            : null);
    const show = target
        ? await invokeWorker<{ name: string; bytes: Uint8Array }>(
              WEB_CHANNELS.exportStored,
              target,
          )
        : await invokeWorker<{ name: string; bytes: Uint8Array } | null>(
              WEB_CHANNELS.exportShow,
          );
    if (!show) return "nothing";
    const result = await saveToDevice(show.bytes, show.name);
    if (result === "cancelled") return result;
    if (result === "expired") {
        offerBackupTap(show.bytes, show.name, target);
        return "tapAgain";
    }
    await finishBackup(target);
    return result;
}

/**
 * Runs `operation` once the edits asked for so far are over. Loads the edits' queue here because
 * the database code reads `window.electron`, which is set after this module.
 */
async function betweenEdits<T>(operation: () => Promise<T>): Promise<T> {
    const { withTimelineWriteLock } =
        await import("../../src/db-functions/history");
    return withTimelineWriteLock(operation);
}

/**
 * Opens `file` as the show and reloads into it, as `setActiveDb` does.
 * `force`: the person chose to replace the open show even though its latest
 * changes couldn't be stored.
 */
export async function openShowFile(file: File, force = false): Promise<number> {
    let status: number;
    try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        status = await betweenEdits(() =>
            invokeWorker<number>(
                WEB_CHANNELS.openShow,
                bytes,
                file.name,
                force,
                // A file the person picked: that file is their backup.
                true,
            ),
        );
    } catch (error) {
        window.alert(
            tolgee.t("web.fileNotOpened", { message: errorText(error) }),
        );
        return 0;
    }
    if (status !== 200) {
        emit("load-file-response", status);
        return status;
    }
    markDownloaded();
    if (!(await keepAcrossReload(false, true))) return 500;
    reloadPage();
    return status;
}

let storedInBrowser = false;

/** Whether the worker keeps the show in browser storage, from its status. */
export function setStoredInBrowser(stored: boolean) {
    storedInBrowser = stored;
}

/**
 * Storage failed (see `storeNewShow` in the worker): from now on the tab
 * keeps its show in memory only.
 */
export function storageLost() {
    storedInBrowser = false;
}

/**
 * Before reloading into a show just opened or created: a stored show comes
 * back from storage, and a memory-only one is handed off (see ./handoff.ts).
 * False, after telling the person, if it can't be.
 */
async function keepAcrossReload(
    changed: boolean,
    backedUp: boolean,
): Promise<boolean> {
    if (storedInBrowser) return true;
    try {
        const show = await invokeWorker<{
            name: string;
            bytes: Uint8Array;
        } | null>(WEB_CHANNELS.exportShow);
        if (!show) return false;
        await handOffShow({ ...show, changed, backedUp });
        return true;
    } catch (error) {
        console.error("Couldn't keep the show across the reload:", error);
        window.alert(tolgee.t("web.cantKeepForReload"));
        return false;
    }
}

/**
 * Whether a memory-only tab's show changed since its last download, so its
 * only copy of those changes is this page. A stored show is saved as it
 * changes, so closing or reloading loses nothing.
 */
let changedInPage = false;
export function markChanged() {
    changedInPage = true;
}
function markDownloaded() {
    changedInPage = false;
}
/**
 * Whether leaving the page now could lose changes: a memory-only tab's
 * changes since the last download, or a stored show whose latest save is
 * pending or failed.
 */
export function changedSinceDownload() {
    if (!storedInBrowser) return changedInPage;
    const state = useWebLibraryStore.getState().saveStatus?.state;
    return state === "saving" || state === "error";
}

const errorText = (error: unknown) =>
    (error instanceof Error ? error.message : String(error)).replace(
        /^Error invoking remote method '[^']+': /,
        "",
    );

/**
 * Before the open show is closed or replaced: stores its latest changes,
 * and asks if that isn't possible (or, in a memory-only tab, if it has
 * changes since the last download), unless they `agreed` to lose exactly
 * those. `go`: whether to go ahead; `losing`: the changes the person chose
 * to go on without.
 */
async function confirmLeave(
    store: (flush: typeof flushShow) => Promise<FlushResult> = (flush) =>
        flush(),
    agreed?: UnsavedChanges,
): Promise<{ go: boolean; losing?: UnsavedChanges }> {
    let flush: FlushResult | null = null;
    try {
        flush = await store(flushShow);
    } catch (error) {
        console.error("Couldn't store the show's latest changes:", error);
    }
    const question = leaveQuestion(
        leaveDecision({ storedInBrowser, changedInPage, flush }),
    );
    if (!question) return { go: true };
    if (!alreadyAgreed(agreed, flush) && !window.confirm(question))
        return { go: false };
    return { go: true, losing: { count: flush?.changes ?? null } };
}

/**
 * Sign-in (for Mobile export): Clerk's hosted pages in a new tab, see
 * `./auth.ts`. Builds or sites that can't sign in (examples, dev without a
 * development key, a branch's URL off openmarch.com) stay signed out, as
 * does the Settings tab, which has no Mobile export.
 */
function registerAuthHandlers(isSettingsTab: boolean) {
    if (!isSignInEnabled || isSettingsTab) {
        handleInPage("auth:get-state", () => ({
            isAuthenticated: false,
            isLoading: false,
            user: null,
            error: null,
        }));
        handleInPage("auth:get-access-token", () => ({ token: null }));
        return;
    }
    const doneUrl = new URL(
        `${import.meta.env.BASE_URL}auth-done.html`,
        window.location.href,
    );
    doneUrl.searchParams.set("channel", STORAGE_NAMESPACE);
    const handlers = createWebAuth({
        publishableKey: WEB_CLERK_PUBLISHABLE_KEY,
        namespace: STORAGE_NAMESPACE,
        emit,
        doneUrl: doneUrl.href,
        confirmLeave: async () => (await confirmLeave()).go,
        leave: leavePage,
        sameTabOnly: isStandalone(),
        // The lab's feedback widget loads the same ClerkJS.
        sharedLoad: webChannel === "lab",
    });
    for (const [channel, handler] of Object.entries(handlers))
        handleInPage(channel, handler);
}

function askForNewShowAfterReload() {
    try {
        sessionStorage.setItem("openmarch:openNewShowDialog", "1");
    } catch {
        // Blocked storage: the start page opens without the dialog.
    }
}

async function closeShow({ forNewShow = false } = {}) {
    const { go, losing } = await confirmLeave();
    if (!go) return 0;
    try {
        await invokeWorker(WEB_CHANNELS.closeShow, !!losing);
    } catch (error) {
        window.alert(
            tolgee.t("web.showStaysOpen", { message: errorText(error) }),
        );
        return 0;
    }
    markDownloaded();
    // Only now that the show is closed: the start page opens the dialog
    // after the reload (see src/utilities/openNewShowDialog.ts).
    if (forNewShow) askForNewShowAfterReload();
    reloadPage();
    return 200;
}

/** Opens one of an examples build's example shows. 404 if `path` isn't one. */
async function openExampleShow(path: string): Promise<number> {
    const example = webExampleShows.find((show) => show.file === path);
    if (!example) return 404;
    const response = await fetch(example.file);
    if (!response.ok) return response.status;
    const name = example.file.split("/").pop() ?? `${example.id}.dots`;
    return openShowFile(new File([await response.blob()], name));
}

/** Stores audio as the selected audio file, in the worker; worded for the page */
async function insertAudio(data: ArrayBuffer, name: string) {
    const response = await invokeWorker<{
        success: boolean;
        error?: { message?: string };
    }>(WEB_CHANNELS.insertAudio, data, name);
    // The worker sends a key for the page to word (`WORKER_ERRORS`)
    const message = response.error?.message;
    return message === undefined
        ? response
        : {
              ...response,
              error: {
                  ...response.error,
                  message: workerErrorText(message),
              },
          };
}

// eslint-disable-next-line max-lines-per-function
export function registerPageHandlers({ isSettingsTab = false } = {}) {
    // Settings, theme and language, from electron/main/index.ts.
    handleInPage("settings:get", (key: string) =>
        // No analytics on the web, so there's nothing to ask about.
        key === "optOutAnalytics" ? true : settings.get(key),
    );
    listenInPage("settings:set", (values: Record<string, unknown>) =>
        setSettings(values),
    );
    listenInPage(AGENTS_TURN_OFF_CHANNEL, () => {});
    listenInPage(ANALYTICS_SET_CONSENT_CHANNEL, () => {});
    handleInPage(SETTINGS_SET_FROM_AGENT_CHANNEL, () => ({
        ok: false,
        code: "setting_protected",
        rejectedKeys: [],
    }));
    handleInPage("get-theme", () => settings.get("theme") ?? "light");
    handleInPage("set-theme", (theme: string) => setSettings({ theme }));
    handleInPage("get-language", () => settings.get("language") ?? "en");
    handleInPage("set-language", (language: string) =>
        setSettings({ language }),
    );
    handleInPage("env:get", () => ({
        isCodegen: false,
        isCI: false,
        isPlaywrightSession: false,
    }));
    // The browser owns its GPU process: the field reads the GL renderer itself
    handleInPage(GPU_CRASHED_CHANNEL, () => false);
    handleInPage("log:print", (level: string, ...rest: unknown[]) => {
        if (level === "error" || level === "warn")
            console[level]("[Renderer]", ...rest);
    });
    handleInPage("shell:openExternal", (url: string) => {
        const { protocol } = new URL(url);
        if (protocol !== "http:" && protocol !== "https:")
            throw new Error(`Unsafe URL protocol: ${protocol}`);
        window.open(url, "_blank", "noopener,noreferrer");
    });

    // Windows: the browser owns them. Settings open in a pop-up window of
    // their own, centered on the editor, as they open in Electron.
    for (const channel of ["window:minimize", "window:maximize", "menu:open"])
        listenInPage(channel, () => {});
    listenInPage("window:close", () => window.close());
    listenInPage("main-window:reload", () => reloadPage());
    // Settings open in a sheet over the app (components/WebSettingsSheet.tsx)
    // rather than in their own tab, as Electron opens a window: a second tab
    // is easy to lose, Safari may block opening it after the menu's await,
    // and a home-screen app on an iPad has no tabs. The settings tab still
    // works when visited at #settings.
    handleInPage("settings:open", () => requestOpenSettings());

    // Electron-only features, answered as when they are unavailable.
    handleInPage("recent-files:get", () => []);
    for (const channel of [
        "recent-files:remove",
        "recent-files:clear",
        "recent-files:clear-missing",
    ])
        handleInPage(channel, () => undefined);
    // An examples build's start page opens its example shows by path, the
    // way a recent file opens (see ExampleShows.tsx).
    handleInPage("recent-files:open", (path: string) =>
        isSettingsTab ? 404 : openExampleShow(path),
    );
    handleInPage("newShow:getPending", () => false);
    handleInPage("newShow:clearPending", () => undefined);
    registerAuthHandlers(isSettingsTab);

    // Settings › Keyboard shortcuts (ADR 0024), in the sheet or the settings tab: a download
    // (or the share sheet on a tablet) and a file picker (./shortcutsFile.ts).
    const shortcutsFile = createShortcutsFileHandlers({
        save: saveToDevice,
        pick: pickFile,
        offerTap: (retry) =>
            toast.info(tolgee.t("web.shortcutsReady"), {
                duration: 60_000,
                action: {
                    label: tolgee.t("web.shortcutsSave"),
                    onClick: () =>
                        void retry().catch(() =>
                            toast.error(
                                tolgee.t("settings.shortcuts.exportFailed"),
                            ),
                        ),
                },
            }),
        saved: (name) =>
            toast.success(tolgee.t("settings.shortcuts.exported", { name })),
    });
    handleInPage(SHORTCUTS_SAVE_FILE_CHANNEL, shortcutsFile.save);
    handleInPage(SHORTCUTS_OPEN_FILE_CHANNEL, shortcutsFile.open);

    if (isSettingsTab) return;

    // Bug reports (fork #801): a sheet over the editor, sent from the page
    if (isSignInEnabled) registerReportHandlers();

    // Files: there is one show, kept in this browser. Opening one is a file
    // picker, saving is a download, and the new-show wizard's file location
    // is just the show's name.
    handleInPage("database:load", async () => {
        // The picker first: Safari opens it only right after the tap.
        const file = await pickShowFile();
        if (!file) return 0;
        const { go, losing } = await confirmLeave();
        return go ? openShowFile(file, !!losing) : 0;
    });
    // Saving is a backup: the show is already saved in the browser.
    handleInPage("database:save", async () => {
        const result = await backUpShow();
        return result === "shared" || result === "downloaded" ? 200 : 0;
    });
    handleInPage("web:backUp", (id?: string) => backUpShow(id));
    // Both reload into the show, as opening a file does.
    handleInPage(WEB_CHANNELS.openStored, async (id: string) => {
        const status = await invokeWorker<number>(WEB_CHANNELS.openStored, id);
        if (status === 200) reloadPage();
        return status;
    });
    handleInPage(
        WEB_CHANNELS.restoreVersion,
        async (id: string, versionId: string) => {
            const wasOpen = await invokeWorker<boolean>(
                WEB_CHANNELS.restoreVersion,
                id,
                versionId,
            );
            if (wasOpen) reloadPage();
            return wasOpen;
        },
    );
    handleInPage("closeCurrentFile", (options?: { forNewShow?: boolean }) =>
        closeShow(options),
    );
    handleInPage("newShow:choosePreviousDotsFile", async () => {
        const file = await pickShowFile();
        if (!file) return null;
        return invokeWorker(
            WEB_CHANNELS.readPreviousDots,
            new Uint8Array(await file.arrayBuffer()),
        );
    });
    // A drill from another app: the renderer reads it (@openmarch/drill-interop)
    handleInPage("newShow:chooseDrillFile", async () => {
        const file = await pickFile(".drl,.3dz");
        if (!file) return null;
        const bytes = new Uint8Array(await file.arrayBuffer());
        // A drill import report can send it later
        rememberWebDrillFile({ name: file.name, bytes });
        return { path: file.name, bytes };
    });
    // The wizard needs a location to be valid; the worker names the show
    // from its title, so any will do, and the wizard doesn't show it.
    handleInPage("getDefaultDocumentsPath", () => "/");
    // No folder to choose in a browser
    handleInPage("settings:getDefaultFilesDirectory", () => "");
    handleInPage("file:exists", () => false);
    handleInPage("newShow:folderProblem", () => null);
    handleInPage(
        "dialog:showSaveDialog",
        (options: { defaultPath?: string }) => ({
            canceled: false,
            filePath: options.defaultPath ?? "",
        }),
    );
    // The page goes on into the draft, so an edit of the show it replaces must be over first
    handleInPage("newShow:createDraft", () =>
        betweenEdits(() => invokeWorker("newShow:createDraft")),
    );
    handleInPage(
        "newShow:finalizeDraft",
        async (targetPath: string, projectName: string) => {
            const status = await invokeWorker<number>(
                "newShow:finalizeDraft",
                targetPath,
                projectName,
            );
            if (status !== 200) return status;
            // Never downloaded.
            markChanged();
            // A new show: never backed up.
            if (!(await keepAcrossReload(true, false))) return 500;
            reloadPage();
            return status;
        },
    );
    handleInPage("audio:insert", async () => {
        let file = await pickFile(
            "audio/*,.mp3,.wav,.ogg,.m4a,.aac,.webm,.flac",
        );
        if (file && appleTouch) {
            const problem = audioFileProblem(file.name, file.type);
            if (problem) {
                window.alert(problem);
                file = null;
            }
        }
        if (!file) return { success: false, cancelled: true };
        const { name } = file;
        const data = await file.arrayBuffer();
        // Never while the picker is up, when edits must still save
        return betweenEdits(() => insertAudio(data, name));
    });
    // A drill's music, already in the page: no picker. Refused as on desktop
    // (`checkAudioBytes`), in the same error shape. Its caller holds the write lock
    handleInPage("audio:insertBytes", (audio: unknown) => {
        const checked = checkAudioBytes(audio);
        if (!checked.ok)
            return {
                success: false,
                error: {
                    message: tolgee.t(checked.messageKey, checked.params),
                },
            };
        return insertAudio(checked.data.slice().buffer, checked.name);
    });
    // Video export: the renderer encodes, the file goes to browser storage
    // and is saved from a tap (see ./videoExport.ts).
    const video = createVideoExportHandlers(
        browserVideoExportDeps({
            appleTouch,
            share: shareFile,
            showName: () => invokeWorker<string>("get-current-filename"),
        }),
    );
    // Leftovers from a tab that was closed or reloaded mid-export, or a
    // video that was never saved, would otherwise wait for the next export
    void video.sweepLeftovers();
    handleInPage("export:videoStart", (extension: string) =>
        video.start(extension),
    );
    handleInPage(
        "export:videoChunk",
        (sessionId: string, data: Uint8Array, position: number) =>
            video.chunk(sessionId, data, position),
    );
    handleInPage("export:videoEnd", (sessionId: string, success: boolean) =>
        video.end(sessionId, success),
    );
    // Fonts for the exports' text, some kept on the device (see ./pdfFontStore.ts)
    const pdfFonts = createPdfFontStore({
        load: () => import("../../src/components/exporting/utils/pdfFontFiles"),
        caches: globalThis.caches,
        fetch: (...args) => fetch(...args),
        scope: new URL(import.meta.env.BASE_URL, window.location.href).href,
        explainLoadFailure,
    });
    handleInPage(WEB_CHANNELS.loadPdfFonts, pdfFonts.loadPdfFonts);
    handleInPage(WEB_CHANNELS.keepPdfFonts, pdfFonts.keepPdfFonts);
    // Drill charts: drawn in the page, kept in memory and saved from a tap
    // (see ./drillChartExport.ts).
    const drillCharts = createDrillChartExportHandlers(
        browserDrillChartExportDeps({ appleTouch, share: shareFile }),
    );
    handleInPage(
        "export:createExportDirectory",
        (defaultName: string, fieldImage?: Uint8Array) =>
            drillCharts.createExportDirectory(defaultName, fieldImage),
    );
    handleInPage(
        "export:generateDocForMarcher",
        (args: Parameters<typeof drillCharts.generateDocForMarcher>[0]) =>
            drillCharts.generateDocForMarcher(args),
    );
    // Coordinate sheets: drawn in the page, kept in memory and saved from a
    // tap (see ./coordinateSheetExport.ts).
    const coordinateSheets = createCoordinateSheetExportHandlers({
        load: () => import("./coordinateSheetRender"),
        explainLoadFailure,
        download,
        newId: newExportId,
        appleTouch,
        share: shareFile,
    });
    handleInPage(WEB_CHANNELS.prepareCoordinateSheets, () =>
        coordinateSheets.prepare(),
    );
    handleInPage(WEB_CHANNELS.cancelCoordinateSheets, () =>
        coordinateSheets.cancel(),
    );
    handleInPage("export:pdf", (request: CoordinateSheetExportRequest) =>
        coordinateSheets.exportSheets(request),
    );
    // "Open the exported file" in Electron; here, save the finished file
    handleInPage("open-export-directory", (path: string) => {
        if (drillCharts.owns(path)) return drillCharts.deliver(path);
        if (coordinateSheets.owns(path)) return coordinateSheets.deliver(path);
        return video.deliver(path);
    });

    handleInPage("database:repair", () => {
        throw new Error(tolgee.t("web.repairUnavailable"));
    });
}
