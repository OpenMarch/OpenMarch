// cspell:words AZERTY
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const azerty = new Map([
    ["KeyA", "q"],
    ["KeyQ", "a"],
    ["KeyM", ","],
    ["Semicolon", "m"],
]);
const withLayout = (layout: ReadonlyMap<string, string>) => ({
    getLayoutMap: () => Promise.resolve(layout),
});

type KeyboardNavigator = { keyboard?: ReturnType<typeof withLayout> };
const setKeyboard = (keyboard: KeyboardNavigator["keyboard"]) => {
    (navigator as KeyboardNavigator).keyboard = keyboard;
};

/** The shortcut modules as a window that has just loaded has them: no layout read yet */
async function freshWindow() {
    vi.resetModules();
    return {
        ...(await import("../keyboardLayout")),
        ...(await import("../bindings")),
        ...(await import("../keymap")),
    };
}

const press = (init: KeyboardEventInit) => new KeyboardEvent("keydown", init);
/** AZERTY on a Mac: Option on the key printed A types "æ" */
const optionA = () => press({ key: "æ", code: "KeyQ", altKey: true });

describe("keyboard layout", () => {
    beforeEach(() => setKeyboard(undefined));
    afterEach(() => {
        delete (navigator as KeyboardNavigator).keyboard;
    });

    it("has no layout where the browser can't tell (plain HTTP, Safari, Firefox)", async () => {
        const { refreshKeyboardLayout, currentKeyboardLayout } =
            await freshWindow();
        await refreshKeyboardLayout(undefined);
        expect(currentKeyboardLayout()).toBeUndefined();
        await refreshKeyboardLayout({});
        expect(currentKeyboardLayout()).toBeUndefined();
    });

    it("reads the layout, and drops it when the browser refuses", async () => {
        const { refreshKeyboardLayout, currentKeyboardLayout } =
            await freshWindow();
        await refreshKeyboardLayout(withLayout(azerty));
        expect(currentKeyboardLayout()?.get("KeyA")).toBe("q");
        await refreshKeyboardLayout({
            getLayoutMap: () => Promise.reject(new Error("not allowed")),
        });
        expect(currentKeyboardLayout()).toBeUndefined();
    });

    it("records Option+Q as the printed Q once the layout is known", async () => {
        const { refreshKeyboardLayout, bindingFromEvent } = await freshWindow();
        const optionQ = press({ key: "‡", code: "KeyA", altKey: true });
        expect(bindingFromEvent(optionQ, true)).toBe("Alt+A");
        await refreshKeyboardLayout(withLayout(azerty));
        expect(bindingFromEvent(optionQ, true)).toBe("Alt+Q");
    });

    it("labels a key named by its position with what the layout prints on it", async () => {
        const { refreshKeyboardLayout, formatBinding } = await freshWindow();
        expect(formatBinding("$mod+KeyM", true)).toBe("⌘KeyM");
        await refreshKeyboardLayout(withLayout(azerty));
        expect(formatBinding("$mod+KeyM", true)).toBe("⌘,");
        expect(formatBinding("$mod+KeyM", false)).toBe("Ctrl+,");
    });

    it("reads the layout again when a typed key shows it changed", async () => {
        setKeyboard(withLayout(azerty));
        const { watchKeyboardLayout, currentKeyboardLayout } =
            await freshWindow();
        watchKeyboardLayout();
        await vi.waitFor(() =>
            expect(currentKeyboardLayout()?.get("KeyA")).toBe("q"),
        );
        // The user switches to a US layout: the same key now types "a"
        setKeyboard(withLayout(new Map([["KeyA", "a"]])));
        window.dispatchEvent(press({ key: "a", code: "KeyA" }));
        await vi.waitFor(() =>
            expect(currentKeyboardLayout()?.get("KeyA")).toBe("a"),
        );
    });

    it("doesn't take Caps Lock or AltGr for a changed layout", async () => {
        const getLayoutMap = vi.fn(() => Promise.resolve(azerty));
        setKeyboard({ getLayoutMap });
        const { watchKeyboardLayout, currentKeyboardLayout } =
            await freshWindow();
        watchKeyboardLayout();
        await vi.waitFor(() => expect(currentKeyboardLayout()).toBe(azerty));
        const reads = getLayoutMap.mock.calls.length;
        // Caps Lock types a digit on the AZERTY digit row, AltGr another character
        window.dispatchEvent(
            press({ key: "?", code: "KeyM", modifierCapsLock: true }),
        );
        window.dispatchEvent(
            press({ key: "€", code: "KeyQ", modifierAltGraph: true }),
        );
        expect(getLayoutMap).toHaveBeenCalledTimes(reads);
        window.dispatchEvent(press({ key: "m", code: "KeyM" }));
        expect(getLayoutMap).toHaveBeenCalledTimes(reads + 1);
    });
});

/**
 * Each window has its own copy of the layout. Settings only records shortcuts and the editor only
 * matches them, so each must come to know the layout by itself, whatever it mounts (#1498).
 */
describe("the recorder and the matcher see the same layout", () => {
    beforeEach(() => setKeyboard(withLayout(azerty)));
    afterEach(() => {
        delete (navigator as KeyboardNavigator).keyboard;
    });

    it("a window that only records (Settings) records by the layout", async () => {
        const { bindingFromEvent } = await freshWindow();
        await vi.waitFor(() =>
            expect(bindingFromEvent(optionA(), true)).toBe("Alt+A"),
        );
    });

    it("a window that only matches (the editor) runs what Settings recorded", async () => {
        const settings = await freshWindow();
        const recorded = await vi.waitFor(() => {
            const binding = settings.bindingFromEvent(optionA(), true);
            expect(binding).toBe("Alt+A");
            return binding!;
        });

        const editor = await freshWindow();
        const resolve = () =>
            editor.resolveKeyEvent(
                optionA(),
                editor.compileKeymap(
                    editor.buildKeymap(
                        { toggleMetronome: [recorded] },
                        undefined,
                        true,
                    ),
                ),
                { inTextInput: false, modalOpen: false },
                () => true,
            )?.id;
        await vi.waitFor(() => expect(resolve()).toBe("toggleMetronome"));
    });
});
