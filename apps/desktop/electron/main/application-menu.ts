import * as mainProcess from "./index";
import { openView3dWindow } from "./view3dWindow";
import { t } from "./i18n";
import { app, BaseWindow, dialog, Menu, shell } from "electron";
import type { MenuItemConstructorOptions } from "electron";
import {
    CHECK_FOR_UPDATES_MENU_ACTION,
    FIELD_VIEW_MENU_ACTIONS,
    EDIT_MENU_ACTIONS,
    type MenuHistoryLabels,
    FILE_MENU_ACTIONS,
    ROTATE_VIEW_MENU_ACTIONS,
    HELP_MENU_ACTIONS,
    NEW_MENU_ACTION,
    OPEN_MENU_ACTION,
    PLAYBACK_MENU_ACTIONS,
    SAVE_NOW_MENU_ACTION,
    SHOW_ON_FIELD_MENU_ACTIONS,
    VIEW_MENU_ACTIONS,
    canRegisterAccelerator,
    macShortcutText,
    menuItemAccelerator,
    type MenuAction,
    type MenuShortcuts,
} from "../../src/global/menuActions";
import { SITE_URL, siteUrl } from "../../src/global/siteUrl";

/**
 * A menu item's text and shortcut for a key the renderer's keyboard handler owns: the shortcut is
 * shown but never registered, so the key still reaches the renderer (Space and single letters
 * type in text fields, and a key the user moved to another action runs that action). macOS
 * always registers a menu accelerator, so there the shortcut goes in the label instead.
 */
const shownShortcut = (
    isMacOS: boolean,
    label: string,
    accelerator: string | undefined,
): MenuItemConstructorOptions =>
    !accelerator
        ? { label }
        : isMacOS
          ? {
                label: t("menu.withShortcut", {
                    label,
                    shortcut: macShortcutText(accelerator),
                }),
            }
          : { label, accelerator, registerAccelerator: false };

/** What builds a menu item's key: the user's keys, as the editor last sent them */
interface ItemKeys {
    isMacOS: boolean;
    /** Each action's key as the user has it (`MENU_SHORTCUTS_CHANNEL`); defaults until then */
    shortcuts: MenuShortcuts;
}

/** A menu item that runs a renderer action (docs/adr/0003-menu-actions-ipc.md). */
const rendererActionItem =
    ({ isMacOS, shortcuts }: ItemKeys) =>
    (
        item: MenuAction & {
            /** The item's text when it names state (Undo's step); its label key's otherwise */
            label?: string;
        },
    ): MenuItemConstructorOptions => ({
        // The docs generator finds the action back by it
        id: item.action,
        ...shownShortcut(
            isMacOS,
            item.label ?? t(item.labelKey),
            menuItemAccelerator(item, shortcuts),
        ),
        click: () => mainProcess.sendMenuAction(item.action),
    });

/**
 * Open or New (fork #1494): main runs it, so it works with no editor. Its key is the registry's,
 * which the editor dispatches, so while the editor window is focused the menu only shows it, like a
 * renderer action's. Otherwise nothing else would run the key (the Settings and 3D View windows,
 * or no window on macOS), so the menu registers it, if it's a key text fields can't type.
 */
const mainFileItem =
    ({ isMacOS, shortcuts }: ItemKeys, registerKeys: boolean) =>
    (item: MenuAction, run: () => void): MenuItemConstructorOptions => {
        const label = t(item.labelKey);
        const accelerator = menuItemAccelerator(item, shortcuts);
        return {
            id: item.action,
            ...(registerKeys &&
            accelerator &&
            canRegisterAccelerator(accelerator, isMacOS)
                ? { label, accelerator }
                : shownShortcut(isMacOS, label, accelerator)),
            click: run,
        };
    };

/** "Check for Updates…": the renderer runs the check and says what it found */
const checkForUpdatesItem = (): MenuItemConstructorOptions => ({
    label: t(CHECK_FOR_UPDATES_MENU_ACTION.labelKey),
    click: () =>
        mainProcess.sendMenuAction(CHECK_FOR_UPDATES_MENU_ACTION.action),
});

/** A link in the Help menu. */
const linkItem = (label: string, url: string): MenuItemConstructorOptions => ({
    label,
    click: async () => {
        await shell.openExternal(url);
    },
});

/** File ▸ Close's id, for `buildApplicationMenu` to find it */
export const FILE_CLOSE_ID = "fileClose";
/** View ▸ Reload's id, for `buildApplicationMenu` to find it */
export const VIEW_RELOAD_ID = "viewReload";

/**
 * The application menu in the app language (`./i18n`). Built again whenever the language
 * changes, since Electron can't relabel a menu in place, and when the editor mode changes: in
 * Basic the Playback menu leaves out the items whose actions Basic turns off. Role items get their
 * labels here too: Electron's own role labels are English only.
 */
export function buildApplicationMenu({
    basic = false,
    saveNow = false,
    checked = {},
    history = { undo: null, redo: null },
    shortcuts = {},
    editorHasKeys,
    recentFiles = [],
    closeEnabled,
    reloadEnabled,
}: {
    basic?: boolean;
    saveNow?: boolean;
    checked?: Readonly<Record<string, boolean>>;
    history?: MenuHistoryLabels;
    shortcuts?: MenuShortcuts;
    /** The focused editor runs Open's and New's keys (`applicationMenuTemplate`) */
    editorHasKeys: boolean;
    recentFiles?: readonly MenuRecentFile[];
    /** Whether File ▸ Close would close anything in the window in front, asked each time */
    closeEnabled?: () => boolean;
    /** Whether View ▸ Reload may reload the window in front, asked each time */
    reloadEnabled?: () => boolean;
}): Menu {
    const menu = Menu.buildFromTemplate(
        applicationMenuTemplate({
            basic,
            saveNow,
            checked,
            history,
            shortcuts,
            editorHasKeys,
            recentFiles,
            developer: !app.isPackaged,
            isMacOS: process.platform === "darwin",
            isWindows: process.platform === "win32",
        }),
    );
    // Close is greyed out where it would do nothing (the start page, the new show steps), and Reload
    // in the new show steps, where it would delete the show being set up. That changes with the
    // window in front and the open show, so the items work it out whenever Electron asks, when the
    // menu opens or their key is pressed, instead of when the menu is built.
    for (const [id, enabled] of [
        [FILE_CLOSE_ID, closeEnabled],
        [VIEW_RELOAD_ID, reloadEnabled],
    ] as const) {
        const item = menu.getMenuItemById(id);
        if (item && enabled)
            Object.defineProperty(item, "enabled", {
                configurable: true,
                get: enabled,
                set() {},
            });
    }
    return menu;
}

/** A show in File ▸ Open Recent */
export interface MenuRecentFile {
    path: string;
    name: string;
    /** Moved or deleted since: listed, but can't be opened */
    isMissing?: boolean;
}

/** File ▸ Open Recent: the launch page's recent shows, newest first */
const openRecentItem = (
    recentFiles: readonly MenuRecentFile[],
): MenuItemConstructorOptions => ({
    label: t("menu.file.openRecent"),
    enabled: recentFiles.length > 0,
    submenu: recentFiles.map((file) => ({
        label: file.name,
        enabled: !file.isMissing,
        click() {
            void mainProcess.openRecentFromMenu(file.path);
        },
    })),
});

/** Settings…: Cmd+, opens it from any window, as in other apps */
const settingsItem = (): MenuItemConstructorOptions => ({
    label: t("menu.settings"),
    accelerator: "CommandOrControl+,",
    click() {
        mainProcess.openSettings();
    },
});

/**
 * A ticked item for a renderer action that switches something on or off (Show on field). The
 * tick is what the renderer last said; clicking runs the action, and the renderer says the new
 * state, which rebuilds the menu.
 */
const checkedActionItem =
    (checked: Readonly<Record<string, boolean>>, keys: ItemKeys) =>
    (item: MenuAction): MenuItemConstructorOptions => ({
        id: item.action,
        type: "checkbox",
        ...shownShortcut(
            keys.isMacOS,
            t(item.labelKey),
            menuItemAccelerator(item, keys.shortcuts),
        ),
        checked: checked[item.action] === true,
        click: () => mainProcess.sendMenuAction(item.action),
    });

/**
 * The menu's template for one system. Exported for the user guide's Menus page, which shows the
 * macOS and the Windows/Linux menus (`scripts/docs-reference/generate.mts`).
 */
// eslint-disable-next-line max-lines-per-function -- the menu template, one item per entry
export function applicationMenuTemplate({
    basic,
    saveNow = false,
    checked = {},
    history = { undo: null, redo: null },
    shortcuts = {},
    editorHasKeys,
    recentFiles = [],
    developer = false,
    isMacOS,
    isWindows = false,
}: {
    basic: boolean;
    /** File ▸ Open Recent's shows */
    recentFiles?: readonly MenuRecentFile[];
    /** Show View ▸ Force Reload and Toggle Developer Tools: development builds only */
    developer?: boolean;
    /** What Undo and Redo would do now, named (`MENU_HISTORY_CHANNEL`) */
    history?: MenuHistoryLabels;
    /** Show File ▸ Save Now (the open show saves through a working copy). */
    saveNow?: boolean;
    /** Which ticked items are on, by action (`MENU_CHECKED_CHANNEL`) */
    checked?: Readonly<Record<string, boolean>>;
    /** Each action's key as the user has it (`MENU_SHORTCUTS_CHANNEL`); defaults until then */
    shortcuts?: MenuShortcuts;
    /**
     * The editor window is focused, so its registry runs Open's and New's keys and the menu only
     * shows them; otherwise the menu registers them (docs/adr/0003-menu-actions-ipc.md)
     */
    editorHasKeys: boolean;
    isMacOS: boolean;
    /** Windows says Exit, with no key of its own (Alt+F4); Linux says Quit, with Ctrl+Q */
    isWindows?: boolean;
}): MenuItemConstructorOptions[] {
    const appName = app.name;
    const template: MenuItemConstructorOptions[] = [];
    const keys: ItemKeys = { isMacOS, shortcuts };
    const actionItem = rendererActionItem(keys);
    const fileItem = mainFileItem(keys, !editorHasKeys);

    if (isMacOS) {
        template.push({
            label: appName,
            submenu: [
                { role: "about", label: t("menu.app.about", { appName }) },
                checkForUpdatesItem(),
                { type: "separator" },
                settingsItem(),
                { type: "separator" },
                { role: "services", label: t("menu.app.services") },
                { type: "separator" },
                { role: "hide", label: t("menu.app.hide", { appName }) },
                { role: "hideOthers", label: t("menu.app.hideOthers") },
                { role: "unhide", label: t("menu.app.showAll") },
                { type: "separator" },
                { role: "quit", label: t("menu.app.quit", { appName }) },
            ],
        });
    }

    template.push(
        {
            label: t("menu.file.title"),
            submenu: [
                fileItem(OPEN_MENU_ACTION, () => {
                    void mainProcess.loadDatabaseFile();
                }),
                openRecentItem(recentFiles),
                { type: "separator" },
                fileItem(NEW_MENU_ACTION, () => {
                    void mainProcess.requestNewShowFromMenu();
                }),
                ...FILE_MENU_ACTIONS.map(actionItem),
                // Working-copy saves publish a few seconds after editing stops; this publishes
                // now (ADR 0018). Without them every edit is already in the file.
                ...(saveNow
                    ? ([
                          {
                              id: SAVE_NOW_MENU_ACTION.action,
                              // Save now's key as the user has it; the registry runs it
                              ...shownShortcut(
                                  isMacOS,
                                  t(SAVE_NOW_MENU_ACTION.labelKey),
                                  menuItemAccelerator(
                                      SAVE_NOW_MENU_ACTION,
                                      shortcuts,
                                  ),
                              ),
                              click() {
                                  void mainProcess.publishNow();
                              },
                          },
                      ] satisfies MenuItemConstructorOptions[])
                    : []),
                {
                    label: t("menu.file.saveAsCopy"),
                    click(_item, focusedWindow) {
                        if (!focusedWindow) {
                            return dialog.showErrorBox(
                                t("menu.file.noDocument.title"),
                                t("menu.file.noDocument.message"),
                            );
                        }
                        void mainProcess.saveFile();
                    },
                },
                { type: "separator" },
                {
                    // The window in front; in the editor, the show (closing the editor quits)
                    id: FILE_CLOSE_ID,
                    label: t("menu.file.close"),
                    accelerator: "CommandOrControl+W",
                    click(_item, focusedWindow) {
                        mainProcess.closeFromMenu(focusedWindow);
                    },
                },
                {
                    label: t("menu.file.closeFile"),
                    click() {
                        void mainProcess.closeCurrentFile();
                    },
                },
                // macOS has these in the app menu
                ...(isMacOS
                    ? []
                    : ([
                          { type: "separator" },
                          settingsItem(),
                          { type: "separator" },
                          {
                              // The quit role's key: none on Windows (Alt+F4 quits), Ctrl+Q on Linux
                              role: "quit",
                              label: isWindows
                                  ? t("menu.file.exit")
                                  : t("menu.file.quit"),
                          },
                      ] satisfies MenuItemConstructorOptions[])),
            ],
        },
        {
            label: t("menu.edit.title"),
            submenu: [
                ...EDIT_MENU_ACTIONS.map((item) =>
                    actionItem({
                        ...item,
                        label:
                            (item.action === "performUndo"
                                ? history.undo
                                : item.action === "performRedo"
                                  ? history.redo
                                  : null) ?? undefined,
                    }),
                ),
                { type: "separator" },
                { role: "cut", label: t("menu.edit.cut") },
                { role: "copy", label: t("menu.edit.copy") },
                { role: "paste", label: t("menu.edit.paste") },
                ...(isMacOS
                    ? ([
                          {
                              role: "pasteAndMatchStyle",
                              label: t("menu.edit.pasteAndMatchStyle"),
                          },
                          { role: "delete", label: t("menu.edit.delete") },
                          {
                              role: "selectAll",
                              label: t("menu.edit.selectAll"),
                          },
                          { type: "separator" },
                          {
                              label: t("menu.edit.speech"),
                              submenu: [
                                  {
                                      role: "startSpeaking",
                                      label: t("menu.edit.startSpeaking"),
                                  },
                                  {
                                      role: "stopSpeaking",
                                      label: t("menu.edit.stopSpeaking"),
                                  },
                              ],
                          },
                      ] satisfies MenuItemConstructorOptions[])
                    : ([
                          { role: "delete", label: t("menu.edit.delete") },
                          { type: "separator" },
                          {
                              role: "selectAll",
                              label: t("menu.edit.selectAll"),
                          },
                      ] satisfies MenuItemConstructorOptions[])),
            ],
        },
        {
            label: t("menu.view.title"),
            submenu: [
                {
                    label: t("menu.view.open3dView"),
                    click() {
                        openView3dWindow();
                    },
                },
                { type: "separator" },
                // What the field draws (fork #1332), as Show on field's switches set it
                { label: t("menu.view.showOnField"), enabled: false },
                ...SHOW_ON_FIELD_MENU_ACTIONS.map(
                    checkedActionItem(checked, keys),
                ),
                { type: "separator" },
                // Which side the field is seen from: the audience's, or turned for the performers'
                ...FIELD_VIEW_MENU_ACTIONS.map(
                    checkedActionItem(checked, keys),
                ),
                ...ROTATE_VIEW_MENU_ACTIONS.map(actionItem),
                { type: "separator" },
                // The timeline's lanes (fork #992), as the Lanes menu shows and hides them
                ...VIEW_MENU_ACTIONS.filter(
                    (item) => !(basic && item.expertOnly),
                ).map(actionItem),
                { type: "separator" },
                // In every build: Learn's troubleshooting tips tell people to press Cmd/Ctrl+R
                {
                    id: VIEW_RELOAD_ID,
                    role: "reload",
                    label: t("menu.view.reload"),
                },
                // Developer items stay out of release builds
                ...(developer
                    ? ([
                          {
                              role: "forceReload",
                              label: t("menu.view.forceReload"),
                          },
                          {
                              role: "toggleDevTools",
                              label: t("menu.view.toggleDevTools"),
                          },
                      ] satisfies MenuItemConstructorOptions[])
                    : []),
                { type: "separator" },
                { role: "resetZoom", label: t("menu.view.resetZoom") },
                { role: "zoomIn", label: t("menu.view.zoomIn") },
                { role: "zoomOut", label: t("menu.view.zoomOut") },
                { type: "separator" },
                {
                    role: "togglefullscreen",
                    label: t("menu.view.toggleFullScreen"),
                },
            ],
        },
        {
            label: t("menu.playback.title"),
            submenu: PLAYBACK_MENU_ACTIONS.filter(
                (item) => !(basic && item.expertOnly),
            ).map(actionItem),
        },
        isMacOS
            ? {
                  // The window role makes this the Window menu: macOS lists the open windows in it
                  role: "window",
                  label: t("menu.window.title"),
                  submenu: [
                      { role: "minimize", label: t("menu.window.minimize") },
                      { role: "zoom", label: t("menu.window.zoom") },
                      { type: "separator" },
                      { role: "front", label: t("menu.window.front") },
                  ],
              }
            : {
                  label: t("menu.window.title"),
                  submenu: [
                      { role: "minimize", label: t("menu.window.minimize") },
                      {
                          // Zoom is a macOS role, so Windows and Linux maximize by hand
                          label: t("menu.window.maximize"),
                          click(_item, focusedWindow) {
                              if (!(focusedWindow instanceof BaseWindow))
                                  return;
                              if (focusedWindow.isMaximized())
                                  focusedWindow.unmaximize();
                              else focusedWindow.maximize();
                          },
                      },
                  ],
              },
        {
            role: "help",
            label: t("menu.help.title"),
            submenu: [
                ...HELP_MENU_ACTIONS.map(actionItem),
                { type: "separator" },
                linkItem(t("menu.help.website"), SITE_URL),
                linkItem(t("menu.help.guides"), siteUrl("/guides")),
                // i18n-ignore: brand name, the same in every language
                linkItem("Discord", "https://discord.gg/eTsQ98uZzq"),
                // i18n-ignore: brand name, the same in every language
                linkItem("GitHub", "https://github.com/OpenMarch"),
                ...(isMacOS
                    ? []
                    : [{ type: "separator" } as const, checkForUpdatesItem()]),
            ],
        },
    );

    return template;
}
