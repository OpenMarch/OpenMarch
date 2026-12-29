// cspell:words AZERTY
// cspell:words Backquote
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    SHORTCUT_MENU_ACTIONS,
    isWellFormedAccelerator,
    parseMenuShortcuts,
} from "@/global/menuActions";
import { useShortcutOverridesStore } from "@/stores/ShortcutOverridesStore";
import {
    MENU_SHORTCUTS_DELAY_MS,
    bindingToAccelerator,
    menuShortcutTable,
    startMenuShortcutsSync,
} from "../menuShortcuts";

afterEach(() => {
    vi.useRealTimers();
    useShortcutOverridesStore.setState({ overrides: {} });
});

describe("bindingToAccelerator (fork #1494)", () => {
    it.each([
        ["$mod+Shift+S", "CmdOrCtrl+Shift+S"],
        ["$mod+O", "CmdOrCtrl+O"],
        ["Space", "Space"],
        ["Shift+Space", "Shift+Space"],
        ["Alt+Space", "Alt+Space"],
        ["ArrowLeft", "Left"],
        ["Alt+ArrowUp", "Alt+Up"],
        ["Shift+Slash", "Shift+/"],
        ["Slash", "/"],
        ["$mod+Comma", "CmdOrCtrl+,"],
        ["$mod+Equal", "CmdOrCtrl+="],
        ["Backquote", "`"],
        ["BracketRight", "]"],
        ["Backslash", "\\"],
        ["c", "C"],
        ["K", "K"],
        ["1", "1"],
        ["F1", "F1"],
        ["F12", "F12"],
        ["Escape", "Escape"],
        ["Enter", "Enter"],
        ["Delete", "Delete"],
        ["Backspace", "Backspace"],
        ["Control+M", "Ctrl+M"],
        ["Control+Shift+Z", "Ctrl+Shift+Z"],
        ["Meta+E", "Super+E"],
        // Raw key codes, as a hand-edited binding may name them
        ["Digit1", "1"],
        ["Numpad1", "num1"],
        ["$mod+Numpad5", "CmdOrCtrl+num5"],
        // Written in any order, the modifiers come out in Electron's
        ["Shift+Alt+$mod+X", "CmdOrCtrl+Alt+Shift+X"],
    ])("%s is %s", (binding, accelerator) => {
        expect(bindingToAccelerator(binding)).toBe(accelerator);
        expect(isWellFormedAccelerator(accelerator)).toBe(true);
    });

    it.each([
        // A gesture, a key Electron has no name for, and bindings that don't parse
        ["Alt+drag"],
        ["$mod+Scroll"],
        ["IntlBackslash"],
        // AZERTY's comma, as the recorder names it: not the key that prints M
        ["$mod+KeyM"],
        ["Hyper+A"],
        ["$mod+"],
        [""],
    ])("%s shows no key, without throwing", (binding) => {
        expect(bindingToAccelerator(binding)).toBeUndefined();
    });
});

describe("menuShortcutTable (fork #1494)", () => {
    it("has an entry for every menu action, the defaults to begin with", () => {
        const table = menuShortcutTable({}, false);
        expect(Object.keys(table).sort()).toEqual(
            SHORTCUT_MENU_ACTIONS.map((item) => item.action).sort(),
        );
        expect(table).toMatchObject({
            launchLoadFileDialogue: "CmdOrCtrl+O",
            launchNewFileDialogue: "CmdOrCtrl+N",
            saveNow: "CmdOrCtrl+S",
            playPause: "Space",
            playPage: "Shift+Space",
            toggleLoop: "C",
            performUndo: "CmdOrCtrl+Z",
            performRedo: "CmdOrCtrl+Shift+Z",
            showShortcuts: "Shift+/",
            openHelp: "F1",
            // Unbound actions show nothing
            importDrillIntoShow: "",
            toggleMarcherLabels: "",
        });
        // The defaults main shows before the editor says are the same keys
        for (const item of SHORTCUT_MENU_ACTIONS)
            expect(table[item.action], item.action).toBe(
                item.accelerator ?? "",
            );
    });

    it("follows an override, its first key when it has several", () => {
        const table = menuShortcutTable(
            { playPause: ["P", "Space"], launchLoadFileDialogue: ["$mod+L"] },
            false,
        );
        expect(table.playPause).toBe("P");
        expect(table.launchLoadFileDialogue).toBe("CmdOrCtrl+L");
    });

    it("shows no key for an action whose keys were all removed", () => {
        const table = menuShortcutTable(
            { playPause: [], launchNewFileDialogue: [] },
            true,
        );
        expect(table.playPause).toBe("");
        expect(table.launchNewFileDialogue).toBe("");
        // The rest keep theirs
        expect(table.launchLoadFileDialogue).toBe("CmdOrCtrl+O");
    });

    it("shows no key for Open or New when a saved override already holds theirs", () => {
        // A user who put Cmd/Ctrl+O and N on other actions keeps them; Open and New yield
        const overrides = {
            toggleLoop: ["$mod+O"],
            nextPage: ["$mod+N"],
        };
        for (const isMac of [true, false]) {
            const table = menuShortcutTable(overrides, isMac);
            expect(table.launchLoadFileDialogue).toBe("");
            expect(table.launchNewFileDialogue).toBe("");
            expect(table.toggleLoop).toBe("CmdOrCtrl+O");
        }
    });

    it("shows no key when the first key is one Electron can't write", () => {
        expect(
            menuShortcutTable({ playPause: ["IntlBackslash"] }, false),
        ).toMatchObject({ playPause: "" });
    });

    it("is what main keeps", () => {
        const table = menuShortcutTable({ playPause: ["Shift+Slash"] }, false);
        expect(parseMenuShortcuts(table)).toEqual(table);
    });
});

describe("startMenuShortcutsSync (fork #1494)", () => {
    it("sends at once, then once per burst of edits, and not when nothing changed", () => {
        vi.useFakeTimers();
        const send = vi.fn();
        const stop = startMenuShortcutsSync(send);
        expect(send).toHaveBeenCalledTimes(1);
        expect(send.mock.calls[0][0].playPause).toBe("Space");

        const store = useShortcutOverridesStore.getState();
        store.addBinding("playPause", "P");
        store.removeBinding("playPause", "Space");
        store.addBinding("toggleLoop", "L");
        expect(send).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(MENU_SHORTCUTS_DELAY_MS);
        expect(send).toHaveBeenCalledTimes(2);
        expect(send.mock.calls[1][0]).toMatchObject({
            playPause: "P",
            toggleLoop: "C",
        });

        // Another window's edit reaches the store as a whole new object (syncFromStorage)
        useShortcutOverridesStore.setState({
            overrides: { ...useShortcutOverridesStore.getState().overrides },
        });
        vi.advanceTimersByTime(MENU_SHORTCUTS_DELAY_MS);
        expect(send).toHaveBeenCalledTimes(2);

        stop();
        useShortcutOverridesStore.getState().resetAll();
        vi.advanceTimersByTime(MENU_SHORTCUTS_DELAY_MS);
        expect(send).toHaveBeenCalledTimes(2);
    });

    it("does nothing without a menu to send to (the web build)", () => {
        expect(() => startMenuShortcutsSync(undefined)()).not.toThrow();
    });
});
