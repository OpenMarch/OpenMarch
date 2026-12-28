// @vitest-environment node
import { beforeAll, expect, it, vi } from "vitest";

import { initView3dWindow, openView3dWindow } from "../view3dWindow";

const electron = vi.hoisted(() => ({
    handlers: new Map<string, (event: unknown) => unknown>(),
    frequency: 50,
    webContents: {
        setWindowOpenHandler: () => {},
        on: () => {},
        send: () => {},
    },
}));

vi.mock("electron", () => ({
    BrowserWindow: class {
        webContents = electron.webContents;
        on = () => {};
        loadURL = () => Promise.resolve();
        isDestroyed = () => false;
        getBounds = () => ({ x: 1920, y: 0, width: 1280, height: 800 });
    },
    ipcMain: {
        handle: (channel: string, fn: (event: unknown) => unknown) =>
            electron.handlers.set(channel, fn),
        on: () => {},
    },
    screen: {
        // The second display is the one to the right
        getDisplayMatching: ({ x }: { x: number }) => ({
            displayFrequency: x >= 1920 ? electron.frequency : 144,
        }),
    },
    shell: {},
}));
vi.mock("../../database/database.services", () => ({
    databaseIsReady: () => true,
    getDbPath: () => "show.dots",
}));
vi.mock("../i18n", () => ({ t: (key: string) => key }));
vi.mock("../window-state", () => ({
    windowPlacement: () => ({ bounds: {} }),
    rememberWindowState: () => ({ flush: () => {} }),
    showWhenReady: () => ({ showNow: () => {} }),
}));

const ask = (sender: unknown) =>
    electron.handlers.get("view3d:refresh-rate")!({ sender });

beforeAll(() => {
    initView3dWindow({
        preload: "",
        appIndexUrl: "app://openmarch/index.html",
        getTheme: () => "dark",
        getLanguage: () => "en",
        getEditorWindow: () => null,
    } as unknown as Parameters<typeof initView3dWindow>[0]);
    openView3dWindow();
});

it("tells the 3D View the refresh rate of the display it is on", () => {
    electron.frequency = 50;
    expect(ask(electron.webContents)).toBe(50);
    electron.frequency = 0;
    expect(ask(electron.webContents)).toBeNull();
});

it("answers no other window", () => {
    expect(() => ask({})).toThrow("only available to the 3D View");
});
