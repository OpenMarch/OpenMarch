/* cspell: disable */
import { describe, expect, it } from "vitest";
import {
    canonicalBinding,
    formatBinding,
    formatBindingKeys,
    parseBinding,
    bindingFromEvent,
    eventMatchesKey,
    keyFromEvent,
} from "../bindings";

describe("bindingFromEvent", () => {
    const press = (init: KeyboardEventInit) =>
        new KeyboardEvent("keydown", init);

    it("records the printed letter (AZERTY)", () => {
        expect(
            bindingFromEvent(
                press({ key: "z", code: "KeyW", ctrlKey: true }),
                false,
            ),
        ).toBe("$mod+Z");
        expect(
            bindingFromEvent(
                press({ key: "A", code: "KeyQ", shiftKey: true }),
                false,
            ),
        ).toBe("Shift+A");
        // Shift+digit records the digit, not "!"
        expect(
            bindingFromEvent(
                press({ key: "!", code: "Digit1", shiftKey: true }),
                false,
            ),
        ).toBe("Shift+1");
    });

    it("records the platform command key as $mod", () => {
        expect(
            bindingFromEvent(
                press({ key: "k", code: "KeyK", metaKey: true }),
                true,
            ),
        ).toBe("$mod+K");
        expect(
            bindingFromEvent(
                press({ key: "k", code: "KeyK", ctrlKey: true }),
                false,
            ),
        ).toBe("$mod+K");
        expect(
            bindingFromEvent(
                press({ key: "k", code: "KeyK", ctrlKey: true }),
                true,
            ),
        ).toBe("Control+K");
    });

    it("uses physical keys for letters, digits and punctuation", () => {
        expect(
            bindingFromEvent(
                press({ key: "å", code: "KeyA", altKey: true }),
                true,
            ),
        ).toBe("Alt+A");
        expect(
            bindingFromEvent(press({ key: "1", code: "Numpad1" }), false),
        ).toBe("1");
        expect(
            bindingFromEvent(press({ key: "/", code: "Slash" }), false),
        ).toBe("Slash");
        expect(
            bindingFromEvent(
                press({ key: "ArrowUp", code: "ArrowUp", shiftKey: true }),
                false,
            ),
        ).toBe("Shift+ArrowUp");
        expect(
            bindingFromEvent(press({ key: " ", code: "Space" }), false),
        ).toBe("Space");
    });

    it("ignores bare modifier presses", () => {
        expect(
            bindingFromEvent(
                press({ key: "Shift", code: "ShiftLeft", shiftKey: true }),
                false,
            ),
        ).toBeUndefined();
    });
});

describe("parseBinding", () => {
    it("orders modifiers canonically and upper-cases letters", () => {
        expect(parseBinding("shift+$mod+z")).toEqual({
            modifiers: ["$mod", "Shift"],
            key: "Z",
        });
    });

    it("accepts aliases", () => {
        expect(canonicalBinding("ctrl+option+up")).toBe("Control+Alt+ArrowUp");
        expect(canonicalBinding("cmd+esc")).toBe("Meta+Escape");
        expect(canonicalBinding("space")).toBe("Space");
    });

    it("dedupes modifiers", () => {
        expect(canonicalBinding("Shift+shift+A")).toBe("Shift+A");
    });

    it("throws on empty parts and unknown modifiers", () => {
        expect(() => parseBinding("")).toThrow();
        expect(() => parseBinding("Shift+")).toThrow();
        expect(() => parseBinding("Hyper+A")).toThrow(/Unknown modifier/);
    });
});

describe("a key named by its position", () => {
    it("round-trips through the recorder, the parser and the matcher", () => {
        const azerty = new Map([
            ["KeyM", ","],
            ["Semicolon", "m"],
        ]);
        const press = new KeyboardEvent("keydown", {
            key: ",",
            code: "KeyM",
            ctrlKey: true,
        });
        const recorded = bindingFromEvent(press, false, azerty);
        expect(recorded).toBe("$mod+KeyM");
        expect(canonicalBinding("ctrl+keym")).toBe("Control+KeyM");
        expect(parseBinding(recorded!).key).toBe("KeyM");
        expect(eventMatchesKey(press, "KeyM", azerty)).toBe(true);
        expect(eventMatchesKey(press, "M", azerty)).toBe(false);
        // The key printed M
        const m = new KeyboardEvent("keydown", { key: "m", code: "Semicolon" });
        expect(eventMatchesKey(m, "KeyM", azerty)).toBe(false);
        expect(eventMatchesKey(m, "M", azerty)).toBe(true);
    });

    it("shows the raw code when the layout isn't known", () => {
        expect(formatBinding("$mod+KeyM", false)).toBe("Ctrl+KeyM");
    });
});

describe("keyFromEvent", () => {
    const press = (init: KeyboardEventInit) =>
        new KeyboardEvent("keydown", init);
    /** `navigator.keyboard.getLayoutMap()` on a French AZERTY keyboard, in part */
    const azerty = new Map([
        ["KeyA", "q"],
        ["KeyQ", "a"],
        ["KeyW", "z"],
        ["KeyZ", "w"],
        ["Semicolon", "m"],
        ["KeyM", ","],
        ["Digit1", "&"],
    ]);

    it("reads a letter from the printed key, wherever it sits (AZERTY)", () => {
        expect(keyFromEvent(press({ key: "z", code: "KeyW" }))).toBe("Z");
        expect(keyFromEvent(press({ key: "a", code: "KeyQ" }))).toBe("A");
        // M sits where a US keyboard has the semicolon
        expect(keyFromEvent(press({ key: "m", code: "Semicolon" }))).toBe("M");
    });

    it("ignores the case Shift and Caps Lock give the letter", () => {
        expect(
            keyFromEvent(press({ key: "Z", code: "KeyW", shiftKey: true })),
        ).toBe("Z");
        expect(keyFromEvent(press({ key: "K", code: "KeyK" }))).toBe("K");
    });

    it("falls back to the key's position when Option types a symbol", () => {
        expect(
            keyFromEvent(press({ key: "œ", code: "KeyQ", altKey: true })),
        ).toBe("Q");
        // Option+E is a dead key on a US Mac keyboard
        expect(
            keyFromEvent(press({ key: "Dead", code: "KeyE", altKey: true })),
        ).toBe("E");
        // Option+L types "@" on a German Mac keyboard: still L
        expect(
            keyFromEvent(press({ key: "@", code: "KeyL", altKey: true })),
        ).toBe("L");
    });

    it("keeps the printed letter with Alt where Alt doesn't change it (Windows, Linux)", () => {
        expect(
            keyFromEvent(press({ key: "q", code: "KeyA", altKey: true })),
        ).toBe("Q");
    });

    it("reads the printed letter under Option from the keyboard layout, when the browser has it", () => {
        // AZERTY: the key printed Q is at the US position of A, and Option+Q types "‡"
        const optionQ = press({ key: "‡", code: "KeyA", altKey: true });
        expect(keyFromEvent(optionQ, azerty)).toBe("Q");
        expect(keyFromEvent(optionQ)).toBe("A");
        expect(
            keyFromEvent(
                press({ key: "µ", code: "Semicolon", altKey: true }),
                azerty,
            ),
        ).toBe("M");
    });

    it("falls back to the key's position on a layout with no Latin letters", () => {
        // Russian: Ctrl+Z is the key printed "я"
        expect(
            keyFromEvent(press({ key: "я", code: "KeyZ", ctrlKey: true })),
        ).toBe("Z");
        expect(
            keyFromEvent(
                press({ key: "я", code: "KeyZ", ctrlKey: true }),
                new Map([["KeyZ", "я"]]),
            ),
        ).toBe("Z");
        // Greek and Hebrew
        expect(keyFromEvent(press({ key: "ζ", code: "KeyZ" }))).toBe("Z");
        expect(keyFromEvent(press({ key: "ז", code: "KeyZ" }))).toBe("Z");
        // Its punctuation keys stay where they are
        expect(keyFromEvent(press({ key: "ж", code: "Semicolon" }))).toBe(
            "Semicolon",
        );
    });

    it("reads a digit from its key with or without Shift", () => {
        // US: Shift+1 types "!"
        expect(
            keyFromEvent(press({ key: "!", code: "Digit1", shiftKey: true })),
        ).toBe("1");
        // AZERTY: the 1 key types "&", and "1" with Shift
        expect(keyFromEvent(press({ key: "&", code: "Digit1" }))).toBe("1");
        expect(
            keyFromEvent(press({ key: "1", code: "Digit1", shiftKey: true })),
        ).toBe("1");
        expect(keyFromEvent(press({ key: "é", code: "Digit2" }))).toBe("2");
        // Option+1 on a Mac
        expect(
            keyFromEvent(press({ key: "¡", code: "Digit1", altKey: true })),
        ).toBe("1");
        expect(keyFromEvent(press({ key: "1", code: "Numpad1" }))).toBe("1");
    });

    it("reads the numpad as arrows and Home/End while Num Lock is off", () => {
        expect(keyFromEvent(press({ key: "ArrowUp", code: "Numpad8" }))).toBe(
            "ArrowUp",
        );
        expect(keyFromEvent(press({ key: "Enter", code: "NumpadEnter" }))).toBe(
            "Enter",
        );
    });

    it("keeps punctuation, arrows and named keys by position", () => {
        expect(keyFromEvent(press({ key: "/", code: "Slash" }))).toBe("Slash");
        expect(
            keyFromEvent(press({ key: "?", code: "Slash", shiftKey: true })),
        ).toBe("Slash");
        // AZERTY: "!" is at the US position of the slash
        expect(keyFromEvent(press({ key: "!", code: "Slash" }))).toBe("Slash");
        expect(keyFromEvent(press({ key: " ", code: "Space" }))).toBe("Space");
        expect(keyFromEvent(press({ key: "ArrowUp", code: "ArrowUp" }))).toBe(
            "ArrowUp",
        );
        expect(keyFromEvent(press({ key: "F2", code: "F2" }))).toBe("F2");
    });

    it("reads a dead key by position, never as a key named Dead", () => {
        // AZERTY: the circumflex, at the US position of the left bracket
        expect(keyFromEvent(press({ key: "Dead", code: "BracketLeft" }))).toBe(
            "BracketLeft",
        );
    });

    it("names a US letter position by its raw code when the layout prints that letter elsewhere", () => {
        // AZERTY: the comma is at the US position of M, and M is printed on another key
        const comma = press({ key: ",", code: "KeyM" });
        expect(keyFromEvent(comma, azerty)).toBe("KeyM");
        expect(
            keyFromEvent(
                press({ key: "?", code: "KeyM", shiftKey: true }),
                azerty,
            ),
        ).toBe("KeyM");
        // Without the layout it can't be told from a keyboard with no M at all
        expect(keyFromEvent(comma)).toBe("M");
        // Turkish: "ı" is a Latin letter, so the key printed I is known to be elsewhere
        expect(keyFromEvent(press({ key: "ı", code: "KeyI" }))).toBe("KeyI");
    });

    it("never renames a key by the punctuation it prints", () => {
        // Hebrew prints "/" and Greek ";" where a US keyboard has Q: still Q, with or without Alt
        const hebrew = new Map([
            ["KeyQ", "/"],
            ["Slash", "."],
        ]);
        const greek = new Map([
            ["KeyQ", ";"],
            ["Semicolon", "΄"],
        ]);
        for (const altKey of [false, true]) {
            const slash = press({ key: "/", code: "KeyQ", altKey });
            const semicolon = press({ key: ";", code: "KeyQ", altKey });
            expect(keyFromEvent(slash)).toBe("Q");
            expect(keyFromEvent(slash, hebrew)).toBe("Q");
            expect(keyFromEvent(semicolon)).toBe("Q");
            expect(keyFromEvent(semicolon, greek)).toBe("Q");
        }
    });

    it("reads AltGr+Q on a German keyboard as Q (Linux reports no Alt)", () => {
        const altGrQ = press({
            key: "@",
            code: "KeyQ",
            modifierAltGraph: true,
        });
        expect(keyFromEvent(altGrQ)).toBe("Q");
        expect(keyFromEvent(altGrQ, new Map([["KeyQ", "q"]]))).toBe("Q");
    });

    it("reads a press with no printed key by its position", () => {
        expect(keyFromEvent(press({ code: "KeyK" }))).toBe("K");
        expect(keyFromEvent(press({ code: "Enter" }))).toBe("Enter");
    });
});

describe("eventMatchesKey", () => {
    const press = (init: KeyboardEventInit) =>
        new KeyboardEvent("keydown", init);

    it("matches a letter on the key printed with it", () => {
        const azertyZ = press({ key: "z", code: "KeyW", ctrlKey: true });
        expect(eventMatchesKey(azertyZ, "Z")).toBe(true);
        expect(eventMatchesKey(azertyZ, "W")).toBe(false);
    });

    it("doesn't match a position-based key on a press that prints a letter", () => {
        const azertyM = press({ key: "m", code: "Semicolon" });
        expect(eventMatchesKey(azertyM, "M")).toBe(true);
        expect(eventMatchesKey(azertyM, "Semicolon")).toBe(false);
    });

    it("matches named keys and punctuation as before", () => {
        expect(eventMatchesKey(press({ key: "Escape" }), "Escape")).toBe(true);
        expect(
            eventMatchesKey(
                press({ key: "]", code: "BracketRight" }),
                "BracketRight",
            ),
        ).toBe(true);
        expect(
            eventMatchesKey(press({ key: " ", code: "Space" }), "Space"),
        ).toBe(true);
        // A hand-written binding may name the character itself
        expect(eventMatchesKey(press({ key: "/", code: "Slash" }), "/")).toBe(
            true,
        );
    });
});

describe("formatBinding", () => {
    it("uses symbols on macOS", () => {
        expect(formatBinding("$mod+Shift+Z", true)).toBe("⇧⌘Z");
        expect(formatBinding("Control+Alt+ArrowUp", true)).toBe("⌃⌥↑");
        expect(formatBinding("Enter", true)).toBe("↩");
    });

    it("uses words elsewhere", () => {
        expect(formatBinding("$mod+Shift+Z", false)).toBe("Ctrl+Shift+Z");
        expect(formatBinding("Alt+V", false)).toBe("Alt+V");
        expect(formatBinding("Escape", false)).toBe("Esc");
        expect(formatBinding("Space", false)).toBe("Space");
    });
});

describe("formatBindingKeys", () => {
    it("returns one keycap per key", () => {
        expect(formatBindingKeys("$mod+Shift+Z", true)).toEqual([
            "⇧",
            "⌘",
            "Z",
        ]);
        expect(formatBindingKeys("$mod+Shift+Z", false)).toEqual([
            "Ctrl",
            "Shift",
            "Z",
        ]);
        expect(formatBindingKeys("Escape", false)).toEqual(["Esc"]);
    });
});
/* cspell: enable */
