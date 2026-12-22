/* cspell: disable */
/**
 * The key name each press yields on real keyboard layouts (#1498), with the browser's layout map
 * for that layout and with none (Safari, Firefox, the web build over plain HTTP).
 */
import { describe, expect, it } from "vitest";
import { ACTIONS } from "../definitions";
import { bindingFromEvent, eventMatchesKey, keyFromEvent } from "../bindings";
import { buildKeymap, compileKeymap, resolveKeyEvent } from "../keymap";

const ROW_CODES = [
    "Backquote Digit1 Digit2 Digit3 Digit4 Digit5 Digit6 Digit7 Digit8 Digit9 Digit0 Minus Equal",
    "KeyQ KeyW KeyE KeyR KeyT KeyY KeyU KeyI KeyO KeyP BracketLeft BracketRight",
    "KeyA KeyS KeyD KeyF KeyG KeyH KeyJ KeyK KeyL Semicolon Quote",
    "KeyZ KeyX KeyC KeyV KeyB KeyN KeyM Comma Period Slash",
].map((row) => row.split(" "));

/** A layout map, as `navigator.keyboard.getLayoutMap()` gives it, from what each row prints */
function layoutOf(...rows: string[]): Map<string, string> {
    const layout = new Map<string, string>();
    rows.forEach((row, r) =>
        [...row].forEach((character, i) =>
            layout.set(ROW_CODES[r][i], character),
        ),
    );
    return layout;
}

const LAYOUTS = {
    us: layoutOf("`1234567890-=", "qwertyuiop[]", "asdfghjkl;'", "zxcvbnm,./"),
    azerty: layoutOf(
        "²&é\"'(-è_çà)=",
        "azertyuiop^$",
        "qsdfghjklmù",
        "wxcvbn,;:!",
    ),
    qwertz: layoutOf(
        "^1234567890ß´",
        "qwertzuiopü+",
        "asdfghjklöä",
        "yxcvbnm,.-",
    ),
    dvorak: layoutOf(
        "`1234567890[]",
        "',.pyfgcrl/=",
        "aoeuidhtns-",
        ";qjkxbmwvz",
    ),
    russian: layoutOf(
        "ё1234567890-=",
        "йцукенгшщзхъ",
        "фывапролджэ",
        "ячсмитьбю.",
    ),
    greek: layoutOf(
        "`1234567890-=",
        ";ςερτυθιοπ[]",
        "ασδφγηξκλ΄'",
        "ζχψωβνμ,./",
    ),
    hebrew: layoutOf(
        ";1234567890-=",
        "/'קראטוןםפ][",
        "שדגכעיחלךף,",
        "זסבהנמצתץ.",
    ),
    turkishQ: layoutOf(
        '"1234567890*-',
        "qwertyuıopğü",
        "asdfghjklşi",
        "zxcvbnmöç.",
    ),
    // X is on the key right of "ş", where a US keyboard has the backslash
    turkishF: new Map([
        ...layoutOf(
            "+1234567890/-",
            "fgğıodrnhpqw",
            "uieaütkmlyş",
            "jövcçzsb.,",
        ),
        ["Backslash", "x"],
    ]),
} as const;
type LayoutName = keyof typeof LAYOUTS;

type Mods = {
    shiftKey?: boolean;
    altKey?: boolean;
    ctrlKey?: boolean;
    /** Linux reports AltGr as this modifier state, with `altKey` false */
    altGraph?: boolean;
};
/** `key`, `code`, modifiers, the key name with the layout map, the key name without it */
type Row = [
    key: string,
    code: string,
    mods: Mods,
    withMap: string,
    noMap: string,
];

const press = (key: string, code: string, mods: Mods = {}) => {
    const { altGraph, ...init } = mods;
    return new KeyboardEvent("keydown", {
        key,
        code,
        ...init,
        modifierAltGraph: altGraph,
    });
};

const SHIFT = { shiftKey: true };
const ALT = { altKey: true };

const TRUTH: Record<string, { layout: LayoutName; rows: Row[] }> = {
    "US QWERTY": {
        layout: "us",
        rows: [
            ["q", "KeyQ", {}, "Q", "Q"],
            ["Q", "KeyQ", SHIFT, "Q", "Q"],
            ["z", "KeyZ", { ctrlKey: true }, "Z", "Z"],
            ["/", "Slash", {}, "Slash", "Slash"],
            ["?", "Slash", SHIFT, "Slash", "Slash"],
            [";", "Semicolon", {}, "Semicolon", "Semicolon"],
            ["1", "Digit1", {}, "1", "1"],
            ["!", "Digit1", SHIFT, "1", "1"],
            ["8", "Numpad8", {}, "8", "8"],
            // Num Lock off
            ["ArrowUp", "Numpad8", {}, "ArrowUp", "ArrowUp"],
            ["Home", "Numpad7", {}, "Home", "Home"],
            ["Enter", "NumpadEnter", {}, "Enter", "Enter"],
            [" ", "Space", {}, "Space", "Space"],
            ["F2", "F2", {}, "F2", "F2"],
        ],
    },
    "macOS Option on a US keyboard": {
        layout: "us",
        rows: [
            ["œ", "KeyQ", ALT, "Q", "Q"],
            ["Œ", "KeyQ", { ...ALT, ...SHIFT }, "Q", "Q"],
            // Dead keys
            ["Dead", "KeyE", ALT, "E", "E"],
            ["Dead", "KeyN", ALT, "N", "N"],
            ["Dead", "KeyU", ALT, "U", "U"],
            ["Dead", "KeyI", ALT, "I", "I"],
            ["∑", "KeyW", ALT, "W", "W"],
            ["Ω", "KeyZ", ALT, "Z", "Z"],
            ["¡", "Digit1", ALT, "1", "1"],
            ["÷", "Slash", ALT, "Slash", "Slash"],
        ],
    },
    "macOS Option on an AZERTY keyboard": {
        layout: "azerty",
        rows: [
            // Without the layout, Option presses can only go by position
            ["‡", "KeyA", ALT, "Q", "A"],
            ["æ", "KeyQ", ALT, "A", "Q"],
            ["Â", "KeyW", ALT, "Z", "W"],
            ["µ", "Semicolon", ALT, "M", "Semicolon"],
            ["∞", "KeyM", ALT, "KeyM", "M"],
        ],
    },
    AZERTY: {
        layout: "azerty",
        rows: [
            ["a", "KeyQ", {}, "A", "A"],
            ["q", "KeyA", {}, "Q", "Q"],
            ["z", "KeyW", {}, "Z", "Z"],
            ["w", "KeyZ", {}, "W", "W"],
            ["m", "Semicolon", {}, "M", "M"],
            ["M", "Semicolon", SHIFT, "M", "M"],
            // The comma is where a US keyboard has M: never "M" when the layout is known
            [",", "KeyM", {}, "KeyM", "M"],
            ["?", "KeyM", SHIFT, "KeyM", "M"],
            [";", "Comma", {}, "Comma", "Comma"],
            [".", "Comma", SHIFT, "Comma", "Comma"],
            ["!", "Slash", {}, "Slash", "Slash"],
            // The digit row types digits with Shift
            ["&", "Digit1", {}, "1", "1"],
            ["1", "Digit1", SHIFT, "1", "1"],
            ["é", "Digit2", {}, "2", "2"],
            ["2", "Digit2", SHIFT, "2", "2"],
            // The circumflex is a dead key
            ["Dead", "BracketLeft", {}, "BracketLeft", "BracketLeft"],
        ],
    },
    "QWERTZ (German)": {
        layout: "qwertz",
        rows: [
            ["z", "KeyY", {}, "Z", "Z"],
            ["y", "KeyZ", {}, "Y", "Y"],
            ["q", "KeyQ", {}, "Q", "Q"],
            ["ü", "BracketLeft", {}, "BracketLeft", "BracketLeft"],
            ["-", "Slash", {}, "Slash", "Slash"],
            ["ß", "Minus", {}, "Minus", "Minus"],
            // AltGr+Q types "@": Linux (no altKey), Windows (Ctrl+Alt), and Option+L on a Mac
            ["@", "KeyQ", { altGraph: true }, "Q", "Q"],
            ["@", "KeyQ", { ctrlKey: true, altKey: true }, "Q", "Q"],
            ["@", "KeyL", ALT, "L", "L"],
        ],
    },
    Dvorak: {
        layout: "dvorak",
        rows: [
            ["z", "Slash", {}, "Z", "Z"],
            ["q", "KeyX", {}, "Q", "Q"],
            ["w", "Comma", {}, "W", "W"],
            ["e", "KeyD", {}, "E", "E"],
            ["/", "BracketLeft", {}, "BracketLeft", "BracketLeft"],
            ["-", "Quote", {}, "Quote", "Quote"],
            // Punctuation where a US keyboard has a letter that Dvorak prints elsewhere
            ["'", "KeyQ", {}, "KeyQ", "Q"],
            [",", "KeyW", {}, "KeyW", "W"],
            [".", "KeyE", {}, "KeyE", "E"],
            [";", "KeyZ", {}, "KeyZ", "Z"],
        ],
    },
    Russian: {
        layout: "russian",
        rows: [
            ["й", "KeyQ", {}, "Q", "Q"],
            ["ц", "KeyW", {}, "W", "W"],
            ["у", "KeyE", {}, "E", "E"],
            ["я", "KeyZ", { ctrlKey: true }, "Z", "Z"],
            ["Я", "KeyZ", SHIFT, "Z", "Z"],
            ["й", "KeyQ", ALT, "Q", "Q"],
            ["ж", "Semicolon", {}, "Semicolon", "Semicolon"],
            [".", "Slash", {}, "Slash", "Slash"],
        ],
    },
    Greek: {
        layout: "greek",
        rows: [
            // Q's position prints ";" and Greek has no Q elsewhere
            [";", "KeyQ", {}, "Q", "Q"],
            [":", "KeyQ", SHIFT, "Q", "Q"],
            [";", "KeyQ", ALT, "Q", "Q"],
            ["ς", "KeyW", {}, "W", "W"],
            ["ε", "KeyE", {}, "E", "E"],
            ["ζ", "KeyZ", {}, "Z", "Z"],
            ["Dead", "Semicolon", {}, "Semicolon", "Semicolon"],
            ["/", "Slash", {}, "Slash", "Slash"],
        ],
    },
    Hebrew: {
        layout: "hebrew",
        rows: [
            // Q's and W's positions print "/" and "'"
            ["/", "KeyQ", {}, "Q", "Q"],
            ["/", "KeyQ", ALT, "Q", "Q"],
            ["'", "KeyW", {}, "W", "W"],
            ["ק", "KeyE", {}, "E", "E"],
            ["ז", "KeyZ", {}, "Z", "Z"],
            [".", "Slash", {}, "Slash", "Slash"],
            [",", "Quote", {}, "Quote", "Quote"],
            ["ת", "Comma", {}, "Comma", "Comma"],
        ],
    },
    "Turkish Q": {
        layout: "turkishQ",
        rows: [
            ["q", "KeyQ", {}, "Q", "Q"],
            ["e", "KeyE", {}, "E", "E"],
            // Dotless ı is where a US keyboard has I; the key printed I is elsewhere
            ["ı", "KeyI", {}, "KeyI", "KeyI"],
            ["i", "Quote", {}, "I", "I"],
            ["İ", "Quote", SHIFT, "I", "Quote"],
            // Shift+ı types a plain "I": the layout tells it isn't the I key
            ["I", "KeyI", SHIFT, "KeyI", "I"],
            ["ğ", "BracketLeft", {}, "BracketLeft", "BracketLeft"],
            ["ö", "Comma", {}, "Comma", "Comma"],
        ],
    },
    "Turkish F": {
        layout: "turkishF",
        rows: [
            ["f", "KeyQ", {}, "F", "F"],
            ["q", "BracketLeft", {}, "Q", "Q"],
            ["w", "BracketRight", {}, "W", "W"],
            ["e", "KeyD", {}, "E", "E"],
            ["z", "KeyN", {}, "Z", "Z"],
            ["j", "KeyZ", {}, "J", "J"],
            // Letters Turkish adds, where a US keyboard has letters printed elsewhere
            ["ğ", "KeyE", {}, "KeyE", "KeyE"],
            ["Ğ", "KeyE", SHIFT, "KeyE", "KeyE"],
            ["ı", "KeyR", {}, "KeyR", "KeyR"],
            ["ö", "KeyX", {}, "KeyX", "KeyX"],
            [",", "Slash", {}, "Slash", "Slash"],
        ],
    },
};

describe.each(Object.entries(TRUTH))("%s", (_family, { layout, rows }) => {
    it.each(rows)(
        "%j on %s with %j is %s with the layout map, %s without",
        (key, code, mods, withMap, noMap) => {
            const event = press(key, code, mods);
            expect(keyFromEvent(event, LAYOUTS[layout])).toBe(withMap);
            expect(keyFromEvent(event)).toBe(noMap);
        },
    );
});

/**
 * Every key of a layout pressed plain, with Shift, and as Option on a Mac presses it. Shift types
 * the capital of a letter; what it types on other keys isn't modeled here (see the tables above).
 */
function pressesOf(layout: ReadonlyMap<string, string>) {
    const presses: { how: string; code: string; event: KeyboardEvent }[] = [];
    layout.forEach((character, code) => {
        presses.push({ how: "plain", code, event: press(character, code) });
        const upper = character.toUpperCase();
        presses.push({
            how: "shift",
            code,
            event: press(upper.length === 1 ? upper : character, code, SHIFT),
        });
        presses.push({ how: "option", code, event: press("Dead", code, ALT) });
    });
    return presses;
}

describe.each(Object.keys(LAYOUTS) as LayoutName[])("%s keyboard", (name) => {
    const layout = LAYOUTS[name];

    it("gives every physical key its own name when the layout is known", () => {
        for (const how of ["plain", "shift", "option"]) {
            const codeByName = new Map<string, string>();
            for (const { code, event } of pressesOf(layout)) {
                if (event.shiftKey !== (how === "shift")) continue;
                if (event.altKey !== (how === "option")) continue;
                const keyName = keyFromEvent(event, layout);
                expect(
                    codeByName.get(keyName) ?? code,
                    `${how} ${keyName}`,
                ).toBe(code);
                codeByName.set(keyName, code);
            }
        }
    });

    it("names a key the same with Shift or Option when the layout is known", () => {
        const plain = new Map<string, string>();
        for (const { how, code, event } of pressesOf(layout)) {
            const keyName = keyFromEvent(event, layout);
            if (how === "plain") plain.set(code, keyName);
            else expect(keyName, `${how} ${code}`).toBe(plain.get(code));
        }
    });

    it.each([
        ["with the layout map", layout],
        ["without it", undefined],
    ] as const)("reaches Q, E, W, Z and Alt+Q %s", (_label, map) => {
        const reachable = new Set(
            pressesOf(layout).map(({ event }) =>
                bindingFromEvent(event, true, map),
            ),
        );
        for (const binding of ["Q", "E", "W", "Z", "Shift+Q", "Alt+Q", "Alt+E"])
            expect(reachable, binding).toContain(binding);
    });

    it("records what the matcher matches, raw position names included", () => {
        for (const { event } of pressesOf(layout)) {
            const keyName = keyFromEvent(event, layout);
            expect(eventMatchesKey(event, keyName, layout)).toBe(true);
            const recorded = bindingFromEvent(event, false, layout);
            expect(recorded?.split("+").pop()).toBe(keyName);
        }
    });
});

describe("default letter shortcuts on layouts without Latin letters", () => {
    const resolve = (event: KeyboardEvent) =>
        resolveKeyEvent(
            event,
            compileKeymap(buildKeymap({}, ACTIONS, true)),
            { inTextInput: false, modalOpen: false },
            () => true,
        )?.id;

    it("Hebrew and Greek Q is Previous page, not the key it prints", () => {
        expect(resolve(press("/", "KeyQ"))).toBe("previousPage");
        expect(resolve(press(";", "KeyQ"))).toBe("previousPage");
        expect(resolve(press("/", "KeyQ", ALT))).toBe("firstPage");
        expect(resolve(press(";", "KeyQ", ALT))).toBe("firstPage");
        // The slash key itself still opens the command bar
        expect(resolve(press(".", "Slash"))).toBe(resolve(press("/", "Slash")));
    });
});
/* cspell: enable */
