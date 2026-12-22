import { BrowserWindow, screen, shell } from "electron";
import type Store from "electron-store";
import { handleWindowOpen } from "./window-open-policy";
import { t } from "./i18n";
import { TRAFFIC_LIGHT_POSITION } from "./traffic-lights";
import {
    fitBounds,
    defaultSettingsSize,
    SETTINGS_MIN,
    type Rectangle,
} from "./settings-window-bounds";

const BOUNDS_KEY = "settingsWindowBounds";

let settingsWindow: BrowserWindow | null = null;

/** Whether `contents` belongs to the open Settings window. */
export function isSettingsWindowContents(
    contents: Electron.WebContents | null | undefined,
): boolean {
    return (
        contents != null &&
        settingsWindow !== null &&
        !settingsWindow.isDestroyed() &&
        settingsWindow.webContents === contents
    );
}

interface OpenOptions {
    store: Store;
    parent: BrowserWindow | null;
    preload: string;
    /** Same value the main window uses for `frame` (true only in Playwright codegen). */
    frame: boolean;
    load: (win: BrowserWindow) => void;
}

/** Opens the settings window, or focuses it if it's already open. */
export function openSettingsWindow({
    store,
    parent,
    preload,
    frame,
    load,
}: OpenOptions) {
    if (settingsWindow && !settingsWindow.isDestroyed()) {
        if (settingsWindow.isMinimized()) settingsWindow.restore();
        settingsWindow.show();
        settingsWindow.focus();
        return settingsWindow;
    }

    const anchor = parent?.getBounds() ?? screen.getPrimaryDisplay().workArea;
    const size = defaultSettingsSize(
        screen.getDisplayMatching(anchor).workArea,
    );
    const fallback: Rectangle = {
        ...size,
        x: Math.round(anchor.x + (anchor.width - size.width) / 2),
        y: Math.round(anchor.y + (anchor.height - size.height) / 2),
    };
    const bounds = fitBounds(
        store.get(BOUNDS_KEY) as Rectangle | undefined,
        screen.getAllDisplays().map((d) => d.workArea),
        fallback,
    );

    const created = new BrowserWindow({
        ...bounds,
        minWidth: SETTINGS_MIN.width,
        minHeight: SETTINGS_MIN.height,
        title: t("settings.title"),
        show: false,
        autoHideMenuBar: true,
        frame,
        titleBarStyle: "hidden",
        trafficLightPosition: TRAFFIC_LIGHT_POSITION,
        webPreferences: {
            preload,
            contextIsolation: true,
            nodeIntegration: false,
        },
    });
    settingsWindow = created;
    created.webContents.setWindowOpenHandler(({ url }) =>
        handleWindowOpen(url, (u) => void shell.openExternal(u)),
    );
    created.once("ready-to-show", () => created.show());
    created.on("close", () => {
        store.set(BOUNDS_KEY, created.getNormalBounds());
    });
    created.on("closed", () => {
        settingsWindow = null;
    });
    load(created);
    return created;
}
