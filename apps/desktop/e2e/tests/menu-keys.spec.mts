/**
 * The app menu shows each item's key as the user has it, and Open is a registry key in the
 * editor window that runs once (fork #1494, docs/adr/0003-menu-actions-ipc.md).
 */
import type { ElectronApplication, Page } from "@playwright/test";
import { expect } from "playwright/test";
import { test } from "../fixtures.mjs";

const OVERRIDES_KEY = "openmarch:shortcutOverrides";
const isMac = process.platform === "darwin";
const mod = isMac ? "Meta" : "Control";

/**
 * What a menu item shows: its label (the key is in it on macOS), its accelerator, and whether the
 * menu runs that key itself
 */
const menuItem = (app: ElectronApplication, id: string) =>
    app.evaluate(({ Menu }, id) => {
        const item = Menu.getApplicationMenu()?.getMenuItemById(id);
        return item
            ? {
                  label: item.label,
                  accelerator: item.accelerator ?? null,
                  registered: !!item.accelerator && item.registerAccelerator,
              }
            : null;
    }, id);

/** An item whose key is only shown: in the label on macOS, unregistered elsewhere */
const shown = (label: string, macKey: string, accelerator: string) =>
    isMac
        ? {
              label: `${label}  (${macKey})`,
              accelerator: null,
              registered: false,
          }
        : { label, accelerator, registered: false };

/** Counts Open dialogs instead of showing them */
async function countOpenDialogs(app: ElectronApplication) {
    await app.evaluate(({ dialog }) => {
        const counted = dialog as unknown as { opens: number };
        counted.opens = 0;
        dialog.showOpenDialog = (async () => {
            counted.opens++;
            return { canceled: true, filePaths: [] };
        }) as typeof dialog.showOpenDialog;
    });
    return () =>
        app.evaluate(
            ({ dialog }) => (dialog as unknown as { opens: number }).opens,
        );
}

/**
 * Puts the keyboard in a window, as the other specs do (`win.focus()`), and says whether main
 * now sees it focused. Which window main sees focused comes from the system: under xvfb with no
 * window manager it may never change, so the steps that need it skip themselves then.
 */
async function focusWindow(app: ElectronApplication, page: Page, hash = "") {
    await page.bringToFront();
    return app.evaluate(async ({ BrowserWindow }, hash) => {
        const target = BrowserWindow.getAllWindows().find((w) =>
            hash ? w.webContents.getURL().includes(hash) : true,
        );
        target?.focus();
        target?.webContents.focus();
        await new Promise((resolve) => setTimeout(resolve, 200));
        return !!target && BrowserWindow.getFocusedWindow() === target;
    }, hash);
}

/** Opens the Settings window and puts the user's keys in its storage, as a change there does */
async function changeKeysInSettings(app: ElectronApplication, page: Page) {
    const [settings] = await Promise.all([
        app.waitForEvent("window"),
        page.evaluate(() => window.electron.openSettingsWindow()),
    ]);
    await settings.waitForLoadState("domcontentloaded");
    await settings.evaluate(
        ([key]) =>
            localStorage.setItem(
                key,
                JSON.stringify({
                    playPause: ["P"],
                    launchLoadFileDialogue: ["$mod+Shift+O"],
                }),
            ),
        [OVERRIDES_KEY],
    );
    return settings;
}

/** How long a second, late Open dialog would take to show, at most */
const SETTLE_MS = 1500;

test("menu keys follow a change made in the Settings window, and Open's key runs once", async ({
    electronApp,
}) => {
    test.setTimeout(120_000);
    const { app, page } = electronApp;
    await expect(page.getByRole("tab", { name: "File" })).toBeVisible();
    await expect
        .poll(() => menuItem(app, "playPause"))
        .toEqual(shown("Play / Stop", "Space", "Space"));

    // The change reaches the editor through storage, and the editor tells the menu
    const settings = await changeKeysInSettings(app, page);
    await expect
        .poll(() => menuItem(app, "playPause"))
        .toEqual(shown("Play / Stop", "P", "P"));
    await settings.close();

    // Playwright's presses go to the page, never through the system menu (the registered key is
    // checked by hand): the editor's registry runs the key, once
    const opens = await countOpenDialogs(app);
    await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
    await page.keyboard.press(`${mod}+Shift+O`);
    await expect.poll(opens).toBe(1);
    // The old key no longer opens, and no late second dialog shows
    await page.keyboard.press(`${mod}+O`);
    await page.waitForTimeout(SETTLE_MS);
    expect(await opens()).toBe(1);
});

test("the menu registers Open's key only while the editor isn't focused", async ({
    electronApp,
}) => {
    test.setTimeout(120_000);
    const { app, page } = electronApp;
    await expect(page.getByRole("tab", { name: "File" })).toBeVisible();
    const settings = await changeKeysInSettings(app, page);
    const opens = await countOpenDialogs(app);

    // Relies on the system reporting focus (`browser-window-focus`, `getFocusedWindow()`)
    test.skip(
        !(await focusWindow(app, settings, "#settings")),
        "the system doesn't report window focus here (no window manager)",
    );
    await expect
        .poll(() => menuItem(app, "launchLoadFileDialogue"))
        .toEqual({
            label: "Open File",
            accelerator: "CmdOrCtrl+Shift+O",
            registered: true,
        });
    // Choosing the item runs Open in main
    await app.evaluate(({ Menu }) =>
        Menu.getApplicationMenu()
            ?.getMenuItemById("launchLoadFileDialogue")
            ?.click(),
    );
    await expect.poll(opens).toBe(1);
    await settings.close();

    test.skip(
        !(await focusWindow(app, page)),
        "the system doesn't report window focus here (no window manager)",
    );
    await expect
        .poll(() => menuItem(app, "launchLoadFileDialogue"))
        .toEqual(shown("Open File", "⇧⌘O", "CmdOrCtrl+Shift+O"));
});
