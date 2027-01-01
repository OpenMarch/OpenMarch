/**
 * The web build's entry, in place of Electron starting the app: start the
 * worker that stands in for the main process, which reopens the show from
 * before a reload, and load the app's own preload and renderer, in that
 * order, as Electron loads them. The app's code loads while the worker
 * starts; the editor mounts once the show is open (`holdEditorStart`).
 *
 * The settings window (`#settings`, as in Electron) needs no show,
 * so it runs without a worker. Nor does the 3D View window (`?view=3d`),
 * which reads the show through the editor tab that opened it (./view3d.ts).
 */
import {
    registerPageHandlers,
    changedSinceDownload,
    isReloadingOnPurpose,
    markChanged,
    prepareReload,
    reloadPage,
    setStoredInBrowser,
    storageLost,
} from "./handlers";
import {
    forgetHandedOffShow,
    openShowArgs,
    takeHandedOffShow,
} from "./handoff";
import { useWebLibraryStore } from "../../src/stores/WebLibraryStore";
import {
    HOME_SCREEN_PROMPT_KEY,
    isStandalone,
    shouldOfferHomeScreen,
} from "../../src/utilities/homeScreen";
import { isAppleTouchDevice } from "./filePicking";
import { startTouchGestureGuard } from "./touchGestures";
import tolgee from "../../src/global/singletons/Tolgee";
import { useWebWelcomeStore } from "../../src/stores/WebWelcomeStore";
import { storageKey, WEB_CHANNEL } from "./channel";
import {
    createAppUpdates,
    siteServesApp,
    registerUpdateHandlers,
    removeStoredApp,
    type AppUpdates,
} from "./appUpdates";
import { forgetFull, UPDATE_FULL } from "../offline/room";
import { dropped3dChannel, store3dFiles } from "../offline/threeD";
import { runningBuild } from "../offline/runningBuild";
import { UPDATE_IPC_CHANNELS } from "../../src/global/updates";
import {
    emit,
    handleInPage,
    invokeWorker,
    ipcRenderer,
    startWorker,
} from "./ipc";
import { holdEditorStart } from "../../src/utilities/editorStart";
import { installView3dApi, registerView3dHost } from "./view3d";
import { initVariants, mountVariantSwitch } from "../variants";
import { isLabBuild, keepLabWidgetOut, startLabBuild } from "./lab";
import {
    WEB_CHANNELS,
    WEB_EVENTS,
    type LibraryState,
    type SaveStatus,
    type WorkerStatus,
} from "../protocol";

declare global {
    interface Window {
        /** Read by the preload as `process.platform`, for the shortcut keys. */
        __openmarchPlatform: string;
    }
}

function detectPlatform(): string {
    const nav = navigator as Navigator & {
        userAgentData?: { platform?: string };
    };
    const platform = (
        nav.userAgentData?.platform ||
        navigator.platform ||
        navigator.userAgent
    ).toLowerCase();
    if (platform.includes("mac")) return "darwin";
    if (platform.includes("win")) return "win32";
    return "linux";
}

/**
 * Electron shows no context menu of its own; a browser does, so right-drag
 * panning on the canvas would end on "Save image as". Listening on the window
 * in the bubble phase runs after the app's handlers, so its own context menus
 * (which bail out on an already-prevented event) still open. Text fields keep
 * the browser's menu for copy and paste.
 */
function suppressBrowserContextMenu() {
    window.addEventListener("contextmenu", (event) => {
        const target = event.target as HTMLElement | null;
        if (target?.closest?.("input, textarea, [contenteditable='true']"))
            return;
        event.preventDefault();
    });
}

/**
 * A bar along the bottom of the page, for problems the person should know about. Call it once the
 * translations have started (`showTranslatedNotice`).
 */
function showNotice(text: string) {
    // Said already, and still there
    for (const shown of document.querySelectorAll<HTMLElement>("[data-notice]"))
        if (shown.dataset.notice === text) return;
    const bar = document.createElement("div");
    bar.dataset.notice = text;
    bar.setAttribute("role", "status");
    bar.style.cssText =
        "position:fixed;left:50%;bottom:12px;transform:translateX(-50%);z-index:2147483000;" +
        "max-width:min(640px,calc(100vw - 32px));padding:8px 36px 8px 14px;border-radius:6px;" +
        "background:#3b2a00;color:#ffe7a3;font:13px/1.4 system-ui,sans-serif;box-shadow:0 2px 8px #0005";
    bar.textContent = text;
    const close = document.createElement("button");
    close.textContent = "×";
    close.setAttribute("aria-label", tolgee.t("web.noticeDismiss"));
    close.style.cssText =
        "position:absolute;right:8px;top:4px;background:none;border:0;color:inherit;font-size:18px;cursor:pointer";
    close.onclick = () => bar.remove();
    bar.append(close);
    document.body.append(bar);
}

/**
 * A notice in the current language. These can come before the app (which
 * starts the translations) has loaded, so the translations are started here.
 */
function showTranslatedNotice(key: string) {
    void tolgee
        .run()
        .catch((error) =>
            console.error("Couldn't load the translations:", error),
        )
        .then(() => showNotice(tolgee.t(key)));
}

/**
 * What the page says when the app can't start: in the app's language, once the translations
 * load, or in English when they can't.
 */
async function startFailedText(error: string): Promise<string> {
    try {
        await tolgee.run();
        return tolgee.t("web.startFailed", { error });
    } catch (translationError) {
        console.error("Couldn't load the translations:", translationError);
        // i18n-ignore: the translations failed to load, so English is the only text there is
        return `OpenMarch couldn't start in this browser: ${error}`;
    }
}

/**
 * Keeps the page's view of the library and the save status current (the
 * show list and title bar read it), and asks the browser to keep the shows.
 */
function followLibrary(status: WorkerStatus) {
    const store = useWebLibraryStore.getState();
    store.set({
        storage:
            status.storage === "opfs"
                ? { kind: "opfs" }
                : {
                      kind: "memory",
                      problem: status.storageProblem ?? "unsupported",
                  },
    });
    ipcRenderer.on(WEB_EVENTS.library, (_event, library: LibraryState) =>
        useWebLibraryStore.getState().set({ library }),
    );
    ipcRenderer.on(WEB_EVENTS.saveStatus, (_event, saveStatus: SaveStatus) =>
        useWebLibraryStore.getState().set({ saveStatus }),
    );
    if (status.storage !== "opfs") return;
    void invokeWorker<LibraryState>(WEB_CHANNELS.library)
        .then((library) => useWebLibraryStore.getState().set({ library }))
        .catch((error) => console.error("Couldn't list the shows:", error));
    // Ask the browser not to clear the shows when space runs low. Safari
    // agrees for a Home Screen app.
    void (async () => {
        try {
            const persisted =
                (await navigator.storage?.persisted?.()) ||
                (await navigator.storage?.persist?.()) ||
                false;
            useWebLibraryStore.getState().set({ persisted });
        } catch {
            useWebLibraryStore.getState().set({ persisted: false });
        }
    })();
}

/**
 * Says once per browser session what the web editor is (or, the first time
 * in Safari on an iPad or iPhone, how to add it to the Home Screen), and warns when
 * shows can't be kept. A memory-only tab asks before closing with changes
 * that haven't been downloaded.
 */
function warnAboutStorage(status: WorkerStatus) {
    window.addEventListener("beforeunload", (event) => {
        if (changedSinceDownload() && !isReloadingOnPurpose())
            event.preventDefault();
    });
    if (status.storage === "opfs") {
        const remindedKey = storageKey("reminded");
        const welcomeSeenKey = storageKey("welcomeSeen");
        try {
            // A lab test build opens straight into its show (./lab.ts).
            const offerHomeScreen =
                !isLabBuild &&
                shouldOfferHomeScreen({
                    appleTouch: isAppleTouchDevice(),
                    standalone: isStandalone(),
                    alreadyShown: !!localStorage.getItem(
                        HOME_SCREEN_PROMPT_KEY,
                    ),
                });
            if (offerHomeScreen) {
                localStorage.setItem(HOME_SCREEN_PROMPT_KEY, "1");
                sessionStorage.setItem(remindedKey, "1");
                useWebLibraryStore
                    .getState()
                    .set({ homeScreenPromptOpen: true });
            } else if (!isLabBuild && !localStorage.getItem(welcomeSeenKey)) {
                // Once per device: a Home Screen app starts a new session
                // on every launch. The "Web" badge reopens it any time.
                localStorage.setItem(welcomeSeenKey, "1");
                useWebWelcomeStore.getState().setOpen(true);
            }
        } catch {
            // Storage blocked: the browser keeps nothing anyway (see below).
        }
        // Copy the latest edits now, in case the tab is about to close.
        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "hidden")
                void invokeWorker(WEB_CHANNELS.flush).catch(() => {});
        });
        return;
    }
    showTranslatedNotice(
        status.storageProblem === "other-tab"
            ? "web.storageNotice.otherTab"
            : status.storageProblem === "newer-format"
              ? "web.storageNotice.newerFormat"
              : "web.storageNotice.notKept",
    );
}

/**
 * A memory-only tab, or one whose storage failed, hands its show off before
 * reloading into it (see ./handoff.ts); opens it again before the app asks
 * for it.
 */
async function reopenHandedOffShow() {
    let show;
    try {
        show = await takeHandedOffShow();
    } catch (error) {
        console.error(
            "Couldn't take back the show from before the reload:",
            error,
        );
        return;
    }
    if (!show) return;
    const status = await invokeWorker<number>(
        WEB_CHANNELS.openShow,
        ...openShowArgs(show),
    );
    if (status !== 200) {
        // Still kept in the browser: the next reload tries again
        console.error(`Couldn't reopen the show after the reload (${status})`);
        showTranslatedNotice("web.reopenFailed");
        return;
    }
    if (show.changed) markChanged();
    await forgetHandedOffShow().catch((error) =>
        console.error("Couldn't clear the reopened show:", error),
    );
}

const isOfflineBuild = import.meta.env.VITE_PUBLIC_WEB_OFFLINE === "true";

/**
 * The updater, for a build that keeps itself on this device (ADR 0028). Null where it can't: a
 * dev server, or a page that isn't on HTTPS, which has no service workers.
 */
function createUpdates(): AppUpdates | null {
    const running = runningBuild();
    if (!isOfflineBuild || !running || !navigator.serviceWorker) return null;
    const scope = new URL(import.meta.env.BASE_URL, window.location.href).href;
    return createAppUpdates({
        serviceWorkers: navigator.serviceWorker,
        scope,
        running,
        channel: WEB_CHANNEL === "nightly" ? "nightly" : "stable",
        onState: (state) => emit(UPDATE_IPC_CHANNELS.state, state),
        prepareReload,
        siteAnswers: async () => {
            const answered = await siteServesApp(scope);
            if (!answered) showTranslatedNotice("updates.toast.checkFailed");
            return answered;
        },
        reload: reloadPage,
        store3d: (files, onProgress) =>
            store3dFiles(
                {
                    caches,
                    // The person may be working: their own requests go first
                    fetch: (url, init) =>
                        fetch(url, { ...init, priority: "low" }),
                    scope,
                    storage: navigator.storage,
                    locks: navigator.locks,
                },
                files,
                onProgress,
            ),
        skipWait: () => forgetFull({ caches, scope }, UPDATE_FULL),
    });
}

/** Once the app is up, so storing it doesn't slow the start */
async function keepAppOnDevice(updates: AppUpdates | null) {
    try {
        if (updates) {
            document.addEventListener("visibilitychange", () => {
                if (document.visibilityState === "visible")
                    updates.checkIfDue();
            });
            window.addEventListener("online", () => updates.checkIfDue());
            const scope = new URL(
                import.meta.env.BASE_URL,
                window.location.href,
            );
            new BroadcastChannel(dropped3dChannel(scope.href)).onmessage = () =>
                updates.dropped3d();
            await updates.start();
        } else if (!isOfflineBuild && !isLabBuild && navigator.serviceWorker)
            await removeStoredApp(
                navigator.serviceWorker,
                caches,
                new URL(import.meta.env.BASE_URL, window.location.href).href,
            );
    } catch (error) {
        console.error("Couldn't keep the app on this device:", error);
    }
}

const loadPreload = () => import("@om-electron/preload/index");

/** The app's own preload, then its renderer. */
async function loadApp() {
    await loadPreload();
    await import("@/main");
}

/** With a show open, fetches the field's own chunk beside the app's rather than after it. */
async function loadFieldEarly() {
    if (!(await invokeWorker<boolean>("database:isReady"))) return;
    // It imports from the app's chunks, which expect the preload to have run
    await loadPreload();
    await import("@/field/three/ThreeField");
}

/** Starts the worker, which reopens the show from before a reload. */
async function startShow() {
    const status = await startWorker();
    setStoredInBrowser(status.storage === "opfs");
    followLibrary(status);
    // Also with storage: one that failed hands its show off too.
    await reopenHandedOffShow();
    if (isLabBuild) await startLabBuild();
    warnAboutStorage(status);
    registerView3dHost();
    // Only a head start: the editor asks for it again, and reports a failure
    loadFieldEarly().catch(() => {});
}

async function start() {
    window.__openmarchPlatform = detectPlatform();
    suppressBrowserContextMenu();
    startTouchGestureGuard();
    if (new URLSearchParams(window.location.search).get("view") === "3d") {
        // Like Electron's 3D View window: its own API and no preload. A lab
        // build's feedback stays in the editor tab.
        keepLabWidgetOut();
        installView3dApi();
        await import("@/main");
        return;
    }
    const isSettingsTab = window.location.hash === "#settings";
    registerPageHandlers({ isSettingsTab });
    const updates = isSettingsTab ? null : createUpdates();
    registerUpdateHandlers(handleInPage, updates);

    if (!isSettingsTab) {
        // A lab test comparing versions (../LAB.md); nothing otherwise
        initVariants();
        mountVariantSwitch();
        ipcRenderer.on(WEB_EVENTS.changed, markChanged);
        ipcRenderer.on(WEB_EVENTS.storageLost, () => {
            storageLost();
            showTranslatedNotice("web.storageNotice.lost");
        });
        const shown = startShow();
        holdEditorStart(shown);
        const app = loadApp();
        // Reported below, once the worker's own failure had its say
        app.catch(() => {});
        try {
            await shown;
        } catch (error) {
            const text = await startFailedText(
                error instanceof Error ? error.message : String(error),
            );
            // The preload adds its spinner to the page as it loads: after it, so the text stays
            await app.catch(() => {});
            document.body.textContent = text;
            throw error;
        }
        await app;
        void keepAppOnDevice(updates);
        return;
    }

    await loadApp();
}

void start();
