// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    SHORTCUT_MENU_ACTIONS,
    canRegisterAccelerator,
    isWellFormedAccelerator,
    keyTypesText,
    macShortcutText,
    menuItemAccelerator,
    parseMenuShortcuts,
} from "../menuActions";

/** What main does with `MENU_SHORTCUTS_CHANNEL`'s payload, which it can't trust (fork #1494) */
describe("parseMenuShortcuts", () => {
    it("keeps known actions with menu accelerators, and none ('')", () => {
        expect(
            parseMenuShortcuts({
                playPause: "P",
                launchLoadFileDialogue: "CmdOrCtrl+Shift+O",
                launchNewFileDialogue: "",
                showShortcuts: "Shift+/",
            }),
        ).toEqual({
            playPause: "P",
            launchLoadFileDialogue: "CmdOrCtrl+Shift+O",
            launchNewFileDialogue: "",
            showShortcuts: "Shift+/",
        });
    });

    it("leaves out unknown actions and anything but an accelerator", () => {
        expect(
            parseMenuShortcuts({
                deleteAllMarchers: "CmdOrCtrl+D",
                playPause: 1,
                playPage: { accelerator: "Space" },
                toggleLoop: null,
                openHelp: "F1; rm -rf",
                performUndo: "CmdOrCtrl+Z\nRole: quit",
                performRedo: "Shift+CmdOrCtrl+Z",
                saveNow: "Hyper+S",
                showShortcuts: "CmdOrCtrl+CmdOrCtrl+K",
                launchNewFileDialogue: "CmdOrCtrl+" + "A".repeat(64),
                launchLoadFileDialogue: "CmdOrCtrl+Shift+Alt+Super+Ctrl+O",
            }),
        ).toEqual({});
    });

    it("ignores a message that isn't a plain object, or names too many actions", () => {
        for (const payload of [
            null,
            undefined,
            "playPause=P",
            42,
            ["Space"],
            new Map([["playPause", "P"]]),
            new Date(),
        ])
            expect(parseMenuShortcuts(payload)).toBeUndefined();
        const big: Record<string, string> = { playPause: "P" };
        for (let i = 0; i < 300; i++) big[`action${i}`] = "A";
        expect(parseMenuShortcuts(big)).toBeUndefined();
        // A prototype-less object (structured clone's own) is fine
        const bare = Object.create(null) as Record<string, string>;
        bare.playPause = "P";
        expect(parseMenuShortcuts(bare)).toEqual({ playPause: "P" });
    });

    it("never reads past the menu's own actions", () => {
        const all = Object.fromEntries(
            SHORTCUT_MENU_ACTIONS.map((item) => [item.action, "F2"]),
        );
        expect(
            Object.keys(parseMenuShortcuts({ ...all, extra: "F3" })!).sort(),
        ).toEqual(SHORTCUT_MENU_ACTIONS.map((item) => item.action).sort());
    });
});

describe("menu accelerators", () => {
    it("accepts only modifiers in order and one key", () => {
        for (const ok of [
            "Space",
            "CmdOrCtrl+O",
            "CmdOrCtrl+Shift+S",
            "Ctrl+Alt+Shift+Delete",
            "Super+Plus",
            "F24",
            "Shift+/",
            "Left",
            "`",
            "num0",
            "CmdOrCtrl+num9",
        ])
            expect(isWellFormedAccelerator(ok), ok).toBe(true);
        for (const bad of [
            "",
            "Shift",
            "Shift+CmdOrCtrl+S",
            "CmdOrCtrl+",
            "F25",
            "ArrowLeft",
            "space",
            "a",
            "MediaPlayPause",
            "CmdOrCtrl+O+P",
        ])
            expect(isWellFormedAccelerator(bad), bad).toBe(false);
    });

    it("shows the user's key, none for '', and the default until the editor says", () => {
        const play = {
            action: "playPause",
            labelKey: "x",
            accelerator: "Space",
        };
        expect(menuItemAccelerator(play)).toBe("Space");
        expect(menuItemAccelerator(play, { playPause: "P" })).toBe("P");
        expect(menuItemAccelerator(play, { playPause: "" })).toBeUndefined();
        expect(menuItemAccelerator(play, { toggleLoop: "P" })).toBe("Space");
    });

    it("writes a key as a Mac does in a label", () => {
        expect(macShortcutText("CmdOrCtrl+O")).toBe("⌘O");
        expect(macShortcutText("CmdOrCtrl+Shift+Z")).toBe("⇧⌘Z");
        expect(macShortcutText("Ctrl+Alt+Shift+CmdOrCtrl+K")).toBe("⌃⌥⇧⌘K");
        expect(macShortcutText("Shift+Space")).toBe("⇧Space");
        expect(macShortcutText("Alt+Left")).toBe("⌥←");
        expect(macShortcutText("Shift+/")).toBe("?");
        expect(macShortcutText("Space")).toBe("Space");
        expect(macShortcutText("F1")).toBe("F1");
        expect(macShortcutText("CmdOrCtrl+Plus")).toBe("⌘+");
        expect(macShortcutText("CmdOrCtrl+num5")).toBe("⌘5");
    });

    it("registers only keys a text field can't type, on each system", () => {
        for (const isMac of [true, false]) {
            const can = (accelerator: string) =>
                canRegisterAccelerator(accelerator, isMac);
            expect(can("CmdOrCtrl+O")).toBe(true);
            expect(can("Ctrl+Shift+N")).toBe(true);
            expect(can("Super+O")).toBe(true);
            expect(can("F5")).toBe(true);
            expect(can("Shift+F6")).toBe(true);
            expect(can("O")).toBe(false);
            expect(can("Shift+O")).toBe(false);
            expect(can("Alt+O")).toBe(false);
            expect(can("Space")).toBe(false);
            expect(can("num5")).toBe(false);
            // Ctrl+Alt is AltGr on Windows, which types characters
            expect(can("Ctrl+Alt+O")).toBe(false);
            expect(can("Ctrl+Alt+Super+O")).toBe(true);
        }
        // Cmd/Ctrl+Alt is Cmd+Option on a Mac, but AltGr elsewhere
        expect(canRegisterAccelerator("CmdOrCtrl+Alt+O", true)).toBe(true);
        expect(canRegisterAccelerator("CmdOrCtrl+Alt+O", false)).toBe(false);
    });

    it("says which keys type text: one rule for fields, dialogs and the menu", () => {
        const none = { control: false, meta: false, alt: false };
        expect(keyTypesText(none, "O")).toBe(true);
        expect(keyTypesText({ ...none, alt: true }, "O")).toBe(true);
        expect(keyTypesText({ ...none, control: true }, "O")).toBe(false);
        expect(keyTypesText({ ...none, meta: true }, "O")).toBe(false);
        expect(keyTypesText({ ...none, control: true, alt: true }, "O")).toBe(
            true,
        );
        expect(
            keyTypesText({ control: true, meta: true, alt: true }, "O"),
        ).toBe(false);
        expect(keyTypesText(none, "F1")).toBe(false);
        expect(keyTypesText(none, "F24")).toBe(false);
    });
});
