// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { MenuItemConstructorOptions } from "electron";

vi.mock("electron", () => ({
    app: { name: "OpenMarch" },
    dialog: { showErrorBox: vi.fn() },
    Menu: { buildFromTemplate: vi.fn() },
    shell: { openExternal: vi.fn() },
}));
const main = vi.hoisted(() => ({
    sendMenuAction: vi.fn(),
    loadDatabaseFile: vi.fn(),
    requestNewShowFromMenu: vi.fn(),
    publishNow: vi.fn(),
    saveFile: vi.fn(),
    closeCurrentFile: vi.fn(),
}));
vi.mock("../index", () => main);
vi.mock("../view3dWindow", () => ({ openView3dWindow: vi.fn() }));

const { applicationMenuTemplate } = await import("../application-menu");

/** Every item of the template, submenus included */
function items(
    template: MenuItemConstructorOptions[],
): MenuItemConstructorOptions[] {
    return template.flatMap((item) => [
        item,
        ...(Array.isArray(item.submenu) ? items(item.submenu) : []),
    ]);
}

const item = (template: MenuItemConstructorOptions[], id: string) =>
    items(template).find((entry) => entry.id === id)!;

/** What an item shows and whether the system gets its key */
const keyOf = (entry: MenuItemConstructorOptions) => ({
    label: entry.label,
    accelerator: entry.accelerator,
    registerAccelerator: entry.registerAccelerator,
});

describe("the app menu's keys follow the user's (fork #1494)", () => {
    const sent = {
        playPause: "P",
        toggleLoop: "",
        launchLoadFileDialogue: "CmdOrCtrl+Shift+O",
        launchNewFileDialogue: "",
        saveNow: "CmdOrCtrl+Alt+S",
        performUndo: "CmdOrCtrl+Z",
        toggleMarcherLabels: "Shift+L",
    };

    it("shows the sent keys on Windows and Linux, without registering them", () => {
        const template = applicationMenuTemplate({
            editorHasKeys: true,
            basic: false,
            saveNow: true,
            shortcuts: sent,
            isMacOS: false,
        });
        expect(keyOf(item(template, "playPause"))).toEqual({
            label: "Play / Stop",
            accelerator: "P",
            registerAccelerator: false,
        });
        // An action with no key shows none
        expect(keyOf(item(template, "toggleLoop"))).toEqual({
            label: "Loop On / Off",
            accelerator: undefined,
            registerAccelerator: undefined,
        });
        expect(keyOf(item(template, "saveNow"))).toEqual({
            label: "Save Now",
            accelerator: "CmdOrCtrl+Alt+S",
            registerAccelerator: false,
        });
        expect(item(template, "toggleMarcherLabels")).toMatchObject({
            type: "checkbox",
            accelerator: "Shift+L",
            registerAccelerator: false,
        });
        // Not sent: the default
        expect(keyOf(item(template, "playPage"))).toEqual({
            label: "Play from Playhead / Pause",
            accelerator: "Shift+Space",
            registerAccelerator: false,
        });
    });

    it("writes the sent keys into the labels on macOS, which always registers an accelerator", () => {
        const template = applicationMenuTemplate({
            editorHasKeys: true,
            basic: false,
            saveNow: true,
            shortcuts: sent,
            isMacOS: true,
        });
        for (const id of ["playPause", "saveNow", "performUndo", "playPage"])
            expect(item(template, id).accelerator, id).toBeUndefined();
        expect(item(template, "playPause").label).toBe("Play / Stop  (P)");
        expect(item(template, "toggleLoop").label).toBe("Loop On / Off");
        expect(item(template, "saveNow").label).toBe("Save Now  (⌥⌘S)");
        expect(item(template, "performUndo").label).toBe("Undo  (⌘Z)");
        expect(item(template, "playPage").label).toBe(
            "Play from Playhead / Pause  (⇧Space)",
        );
        expect(item(template, "showShortcuts").label).toBe(
            "Keyboard Shortcuts  (?)",
        );
    });

    it("only shows Open's and New's keys while the editor has them", () => {
        for (const isMacOS of [false, true]) {
            const template = applicationMenuTemplate({
                basic: false,
                shortcuts: sent,
                editorHasKeys: true,
                isMacOS,
            });
            const open = item(template, "launchLoadFileDialogue");
            expect(open.accelerator).toBe(
                isMacOS ? undefined : "CmdOrCtrl+Shift+O",
            );
            expect(open.label).toBe(isMacOS ? "Open File  (⇧⌘O)" : "Open File");
            if (!isMacOS) expect(open.registerAccelerator).toBe(false);
            // Its key was removed, or yielded to a saved override: none
            const create = item(template, "launchNewFileDialogue");
            expect(keyOf(create)).toEqual({
                label: "Create New",
                accelerator: undefined,
                registerAccelerator: undefined,
            });
        }
    });

    it("registers Open's and New's keys when no editor runs them, if a text field can't type them", () => {
        for (const isMacOS of [false, true]) {
            const template = applicationMenuTemplate({
                basic: false,
                shortcuts: {},
                editorHasKeys: false,
                isMacOS,
            });
            expect(keyOf(item(template, "launchLoadFileDialogue"))).toEqual({
                label: "Open File",
                accelerator: "CmdOrCtrl+O",
                registerAccelerator: undefined,
            });
            expect(keyOf(item(template, "launchNewFileDialogue"))).toEqual({
                label: "Create New",
                accelerator: "CmdOrCtrl+N",
                registerAccelerator: undefined,
            });
            // The renderer's own items stay display-only, as before
            expect(item(template, "playPause").registerAccelerator).toBe(
                isMacOS ? undefined : false,
            );
            expect(item(template, "playPause").accelerator).toBe(
                isMacOS ? undefined : "Space",
            );
        }
        // A plain letter would take typing from the Settings window: only shown
        const plain = applicationMenuTemplate({
            basic: false,
            shortcuts: { launchLoadFileDialogue: "O" },
            editorHasKeys: false,
            isMacOS: false,
        });
        expect(keyOf(item(plain, "launchLoadFileDialogue"))).toEqual({
            label: "Open File",
            accelerator: "O",
            registerAccelerator: false,
        });
        // Ctrl+Alt is AltGr on Windows and Linux: only shown there, registered on a Mac
        const altGr = (isMacOS: boolean) =>
            item(
                applicationMenuTemplate({
                    basic: false,
                    shortcuts: { launchNewFileDialogue: "CmdOrCtrl+Alt+N" },
                    editorHasKeys: false,
                    isMacOS,
                }),
                "launchNewFileDialogue",
            );
        expect(altGr(false).registerAccelerator).toBe(false);
        expect(keyOf(altGr(true))).toEqual({
            label: "Create New",
            accelerator: "CmdOrCtrl+Alt+N",
            registerAccelerator: undefined,
        });
    });

    it("still runs Open and New in main when clicked, whoever has the keys", () => {
        for (const editorHasKeys of [true, false]) {
            const template = applicationMenuTemplate({
                basic: false,
                editorHasKeys,
                isMacOS: false,
            });
            const click = (id: string) =>
                (item(template, id).click as unknown as () => void)();
            click("launchLoadFileDialogue");
            click("launchNewFileDialogue");
            click("playPause");
        }
        expect(main.loadDatabaseFile).toHaveBeenCalledTimes(2);
        expect(main.requestNewShowFromMenu).toHaveBeenCalledTimes(2);
        expect(main.sendMenuAction).toHaveBeenCalledTimes(2);
        expect(main.sendMenuAction).toHaveBeenCalledWith("playPause");
    });

    it("shows the defaults until the editor sends its keys", () => {
        const template = applicationMenuTemplate({
            editorHasKeys: true,
            basic: false,
            saveNow: true,
            isMacOS: false,
        });
        expect(item(template, "launchLoadFileDialogue").accelerator).toBe(
            "CmdOrCtrl+O",
        );
        expect(item(template, "launchNewFileDialogue").accelerator).toBe(
            "CmdOrCtrl+N",
        );
        expect(item(template, "saveNow").accelerator).toBe("CmdOrCtrl+S");
        expect(item(template, "playPause").accelerator).toBe("Space");
        expect(item(template, "toggleMarcherOrder").accelerator).toBe("Alt+O");
    });
});
