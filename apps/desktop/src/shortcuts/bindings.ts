// cspell:words AZERTY QWERTZ
/**
 * Binding strings are human-editable: "$mod+Shift+Z", "Alt+V", "Space", "ArrowUp", "1".
 * `$mod` is Cmd on macOS and Ctrl elsewhere.
 */
import { currentKeyboardLayout } from "./keyboardLayout";

export type Modifier = "$mod" | "Control" | "Meta" | "Alt" | "Shift";

export interface ParsedBinding {
    modifiers: Modifier[];
    key: string;
}

const MODIFIER_ORDER: readonly Modifier[] = [
    "$mod",
    "Control",
    "Meta",
    "Alt",
    "Shift",
];

const MODIFIER_ALIASES: Record<string, Modifier> = {
    $mod: "$mod",
    mod: "$mod",
    control: "Control",
    ctrl: "Control",
    meta: "Meta",
    cmd: "Meta",
    command: "Meta",
    alt: "Alt",
    option: "Alt",
    shift: "Shift",
};

/* cspell: disable */
const KEY_ALIASES: Record<string, string> = {
    space: "Space",
    esc: "Escape",
    escape: "Escape",
    enter: "Enter",
    return: "Enter",
    del: "Delete",
    delete: "Delete",
    backspace: "Backspace",
    tab: "Tab",
    up: "ArrowUp",
    down: "ArrowDown",
    left: "ArrowLeft",
    right: "ArrowRight",
    arrowup: "ArrowUp",
    arrowdown: "ArrowDown",
    arrowleft: "ArrowLeft",
    arrowright: "ArrowRight",
};
/* cspell: enable */

function canonicalKey(raw: string): string {
    const alias = KEY_ALIASES[raw.toLowerCase()];
    if (alias) return alias;
    if (/^[a-z]$/i.test(raw)) return raw.toUpperCase();
    // A key named by its position ("KeyM"): see `keyFromEvent`
    if (/^key[a-z]$/i.test(raw)) return `Key${raw[3].toUpperCase()}`;
    if (/^f\d{1,2}$/i.test(raw)) return raw.toUpperCase();
    return raw;
}

export function parseBinding(binding: string): ParsedBinding {
    const parts = binding.split("+").map((part) => part.trim());
    if (parts.some((part) => part === "")) {
        throw new Error(`Invalid binding "${binding}"`);
    }
    const key = canonicalKey(parts.pop()!);
    const modifiers = parts.map((part) => {
        const modifier = MODIFIER_ALIASES[part.toLowerCase()];
        if (!modifier) {
            throw new Error(`Unknown modifier "${part}" in "${binding}"`);
        }
        return modifier;
    });
    const unique = [...new Set(modifiers)].sort(
        (a, b) => MODIFIER_ORDER.indexOf(a) - MODIFIER_ORDER.indexOf(b),
    );
    return { modifiers: unique, key };
}

export function canonicalBinding(binding: string): string {
    const { modifiers, key } = parseBinding(binding);
    return [...modifiers, key].join("+");
}

const MODIFIER_KEY_NAMES = new Set([
    "Shift",
    "Control",
    "Alt",
    "AltGraph",
    "Meta",
    "OS",
    "Fn",
    "CapsLock",
]);

type KeyPress = Pick<
    KeyboardEvent,
    "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey"
>;

const ASCII_LETTER = /^[a-z]$/i;
const ASCII_DIGIT = /^\d$/;
/** One letter of the Latin script that isn't A to Z: "ı", "ğ", "é" */
const OTHER_LATIN_LETTER = /^(?![a-z]$)\p{Script=Latin}$/iu;
const isLetterOrDigit = (key: string) => /^[A-Z\d]$/.test(key);
/** A key with a name ("Enter", "ArrowUp", "F2"), not a character or a key that types nothing yet */
const NAMED_KEY = /^(?!(?:Dead|Unidentified|Process)$)[A-Za-z][A-Za-z\d]+$/;
/** A key named by its position where a US keyboard has a letter: "KeyM" */
const LETTER_POSITION = /^Key([A-Z])$/;

/** Whether the layout prints `letter` on a key other than the one at `code` */
function printsElsewhere(
    layout: ReadonlyMap<string, string>,
    letter: string,
    code: string,
): boolean {
    const printed = letter.toLowerCase();
    let elsewhere = false;
    layout.forEach((character, other) => {
        if (other !== code && character === printed) elsewhere = true;
    });
    return elsewhere;
}

/**
 * The key of a press, as bindings name it: "Z", "1", "Slash", "ArrowUp", "Space".
 *
 * Letters follow the printed key (`event.key`), so Ctrl+Z is the key printed Z on AZERTY and
 * QWERTZ too, whatever Shift or Caps Lock do to its case. When the press doesn't say which Latin
 * letter it is (Option on a Mac types "œ" for ⌥Q, a dead key), the letter is the one the layout
 * prints on that key, if the browser knows the layout (`keyboardLayout.ts`).
 *
 * Every other key is named by its position (`event.code`): punctuation ("Slash", "Equal", since
 * `event.key` varies by layout and "+" is the separator), and a US letter position that prints no
 * Latin letter, which is that letter ("Z" for "я" on a Russian keyboard, "Q" for "/" on a Hebrew
 * one). When the layout prints that letter on another key, the position keeps its raw name
 * ("KeyM" for AZERTY's comma, "KeyI" for Turkish "ı"), so one letter never names two keys.
 * Without the layout, that is only known for a key that types another Latin letter.
 *
 * Digits are the digit the key types, else its top-row or numpad position: Shift+1 is "1" whether
 * it types "!" (US) or "1" (AZERTY, whose 1 key types "&" without Shift). Arrows and other named
 * keys are `event.key`, so the numpad with Num Lock off is its arrows, Home and End.
 */
export function keyFromEvent(
    event: Pick<KeyPress, "key" | "code" | "altKey"> & {
        getModifierState?: KeyboardEvent["getModifierState"];
    },
    layout?: ReadonlyMap<string, string>,
): string {
    const { key, code } = event;
    const printed = layout?.get(code);
    if (ASCII_DIGIT.test(key)) return key;
    // Turkish: Shift+ı types "I", on a key that isn't the one printed I
    const capitalOfAnother =
        printed !== undefined &&
        !ASCII_LETTER.test(printed) &&
        printed.toUpperCase() === key;
    if (ASCII_LETTER.test(key) && !capitalOfAnother) return key.toUpperCase();
    if (printed !== undefined && ASCII_LETTER.test(printed))
        return printed.toUpperCase();

    const letter = LETTER_POSITION.exec(code);
    if (letter) {
        // Option and AltGr type Latin letters ("œ") on keys printed with a plain one
        const typesItsOwn =
            !event.altKey && !event.getModifierState?.("AltGraph");
        const letterIsElsewhere = layout
            ? printsElsewhere(layout, letter[1], code)
            : typesItsOwn && OTHER_LATIN_LETTER.test(key);
        return letterIsElsewhere ? code : letter[1];
    }
    const digit = /^(Digit|Numpad)(\d)$/.exec(code);
    if (digit) {
        // The numpad with Num Lock off: its arrows, Home and End
        if (digit[1] === "Numpad" && NAMED_KEY.test(key)) return key;
        return digit[2];
    }
    if (code === "Space") return "Space";
    return NAMED_KEY.test(key) ? key : code;
}

/* cspell: disable */
const PUNCTUATION: Record<string, string> = {
    Comma: ",",
    Period: ".",
    Slash: "/",
    Backslash: "\\",
    Semicolon: ";",
    Quote: "'",
    BracketLeft: "[",
    BracketRight: "]",
    Minus: "-",
    Equal: "=",
    Backquote: "`",
};
/* cspell: enable */

/** What Shift types on a US keyboard, on each key of `PUNCTUATION` */
/* cspell:ignore Backquote */
const SHIFTED: Readonly<Record<string, string>> = {
    Backquote: "~",
    Minus: "_",
    Equal: "+",
    BracketLeft: "{",
    BracketRight: "}",
    Backslash: "|",
    Semicolon: ":",
    Quote: '"',
    Comma: "<",
    Period: ">",
    Slash: "?",
};

/** The symbol keys, named by position, with what each prints plain and with Shift (US) */
const SYMBOL_KEYS: Readonly<Record<string, readonly [string, string]>> =
    Object.fromEntries(
        Object.entries(PUNCTUATION).map(([name, plain]) => [
            name,
            [plain, SHIFTED[name]] as const,
        ]),
    );

/** Whether a binding's key is a symbol key ("Slash", "BracketLeft") */
export function isSymbolKey(bindingKey: string): boolean {
    return bindingKey in SYMBOL_KEYS;
}

/**
 * Whether a press types the symbol a symbol binding ("Slash", with or without Shift) names,
 * wherever the layout puts it: "/" is the key a US keyboard prints "[" on, on Dvorak, and Shift+7
 * on QWERTZ. Shift is the binding's to check: the symbol says what the press means.
 *
 * Only a press with no Alt, Ctrl or Meta: they change what a key types (Option+[ types a curly quote),
 * and those presses keep going by the key's position. Not a press that is a letter's position
 * either (Hebrew types "/" on the Q key, which stays Q).
 */
export function typesBindingSymbol(
    event: Pick<KeyPress, "key" | "code" | "altKey" | "ctrlKey" | "metaKey">,
    bindingKey: string,
    bindingShift: boolean,
    layout?: ReadonlyMap<string, string>,
): boolean {
    const symbols = SYMBOL_KEYS[bindingKey];
    if (event.altKey || event.ctrlKey || event.metaKey) return false;
    if (!symbols || event.key !== symbols[bindingShift ? 1 : 0]) return false;
    return !ASCII_LETTER.test(keyFromEvent(event, layout));
}

/**
 * Whether a press is the key a binding names (`ParsedBinding.key`); modifiers are checked apart.
 * A binding written with the character itself ("/") also matches the press that types it.
 */
export function eventMatchesKey(
    event: Pick<KeyPress, "key" | "code" | "altKey">,
    bindingKey: string,
    layout?: ReadonlyMap<string, string>,
): boolean {
    const pressed = keyFromEvent(event, layout);
    if (pressed === bindingKey) return true;
    return (
        bindingKey.length === 1 &&
        !isLetterOrDigit(bindingKey) &&
        !isLetterOrDigit(pressed) &&
        event.key === bindingKey
    );
}

/**
 * Turns a key press into a portable binding string, or undefined for a bare modifier press.
 * Cmd on macOS and Ctrl elsewhere are recorded as `$mod`.
 */
export function bindingFromEvent(
    event: KeyPress,
    isMac: boolean,
    layout: ReadonlyMap<string, string> | undefined = currentKeyboardLayout(),
): string | undefined {
    if (MODIFIER_KEY_NAMES.has(event.key) || !event.code) return undefined;
    const modifiers: string[] = [];
    if (event.ctrlKey) modifiers.push(isMac ? "Control" : "$mod");
    if (event.metaKey) modifiers.push(isMac ? "$mod" : "Meta");
    if (event.altKey) modifiers.push("Alt");
    if (event.shiftKey) modifiers.push("Shift");
    return canonicalBinding(
        [...modifiers, keyFromEvent(event, layout)].join("+"),
    );
}

/** Canonical binding with `$mod` resolved to the platform's modifier, so equal key presses compare equal. */
export function platformBinding(binding: string, isMac: boolean): string {
    const { modifiers, key } = parseBinding(binding);
    const resolved = modifiers.map((m) =>
        m === "$mod" ? (isMac ? "Meta" : "Control") : m,
    );
    return canonicalBinding([...resolved, key].join("+"));
}

const MAC_MODIFIER_SYMBOLS: Record<Modifier, string> = {
    Control: "⌃",
    Alt: "⌥",
    Shift: "⇧",
    $mod: "⌘",
    Meta: "⌘",
};
const MAC_SYMBOL_ORDER: readonly Modifier[] = [
    "Control",
    "Alt",
    "Shift",
    "$mod",
    "Meta",
];
const OTHER_MODIFIER_NAMES: Record<Modifier, string> = {
    $mod: "Ctrl",
    Control: "Ctrl",
    Meta: "Win",
    Alt: "Alt",
    Shift: "Shift",
};

const ARROWS: Record<string, string> = {
    ArrowUp: "↑",
    ArrowDown: "↓",
    ArrowLeft: "←",
    ArrowRight: "→",
};

function formatKey(key: string, isMac: boolean): string {
    // A US letter position that prints something else: what it prints, when the layout is known
    if (LETTER_POSITION.test(key))
        return currentKeyboardLayout()?.get(key) ?? key;
    if (ARROWS[key]) return ARROWS[key];
    if (PUNCTUATION[key]) return PUNCTUATION[key];
    if (key === "Escape") return "Esc";
    if (isMac && key === "Enter") return "↩";
    if (isMac && key === "Delete") return "⌦";
    if (isMac && key === "Backspace") return "⌫";
    if (!isMac && key === "Delete") return "Del";
    return key;
}

/** A modifier on its own keycap, e.g. "⌥" on a Mac or "Alt" elsewhere. */
export function formatModifier(modifier: Modifier, isMac: boolean): string {
    return isMac
        ? MAC_MODIFIER_SYMBOLS[modifier]
        : OTHER_MODIFIER_NAMES[modifier];
}

/** Each key of a binding as it's shown on its own keycap, e.g. ["⇧", "⌘", "Z"] or ["Ctrl", "Shift", "Z"]. */
export function formatBindingKeys(binding: string, isMac: boolean): string[] {
    const { modifiers, key } = parseBinding(binding);
    const modifierKeys = isMac
        ? MAC_SYMBOL_ORDER.filter((m) => modifiers.includes(m)).map((m) =>
              formatModifier(m, true),
          )
        : modifiers.map((m) => formatModifier(m, false));
    return [...modifierKeys, formatKey(key, isMac)];
}

/**
 * A binding as one plain string, the way each system writes it: "⇧⌘Z" on a Mac, "Ctrl+Shift+Z"
 * elsewhere. For text that can't hold markup (aria-label, a native menu); show `Shortcut` otherwise.
 */
export function formatBinding(binding: string, isMac: boolean): string {
    return joinKeys(formatBindingKeys(binding, isMac), isMac);
}

/** Display keys as one plain string: run together on a Mac, joined by "+" elsewhere. */
export function joinKeys(keys: readonly string[], isMac: boolean): string {
    return keys.join(isMac ? "" : "+");
}

/** Pointer gestures a shortcut can end with ("Shift + Drag"). They're words, not keys. */
export const SHORTCUT_GESTURES = ["drag", "scroll", "click"] as const;
export type ShortcutGesture = (typeof SHORTCUT_GESTURES)[number];

/**
 * A binding that may end with a gesture ("Alt+drag", "$mod + Scroll"), split into the keys to
 * show and the gesture. A plain binding has no gesture.
 */
export function formatShortcutParts(
    binding: string,
    isMac: boolean,
): { keys: string[]; gesture?: ShortcutGesture } {
    const parts = binding.split("+").map((part) => part.trim());
    const last = parts[parts.length - 1]?.toLowerCase();
    const gesture = SHORTCUT_GESTURES.find((g) => g === last);
    if (!gesture) return { keys: formatBindingKeys(binding, isMac) };
    const { modifiers } = parseBinding([...parts.slice(0, -1), "X"].join("+"));
    const keys = isMac
        ? MAC_SYMBOL_ORDER.filter((m) => modifiers.includes(m)).map((m) =>
              formatModifier(m, true),
          )
        : modifiers.map((m) => formatModifier(m, false));
    return { keys, gesture };
}

const SPOKEN_KEYS: Record<string, string> = {
    "⌘": "Command",
    "⇧": "Shift",
    "⌥": "Option",
    "⌃": "Control",
    Ctrl: "Control",
    Esc: "Escape",
    Del: "Delete",
    "↩": "Return",
    "⌫": "Delete",
    "⌦": "Forward Delete",
    "↑": "Up Arrow",
    "↓": "Down Arrow",
    "←": "Left Arrow",
    "→": "Right Arrow",
    Win: "Windows",
    /* cspell: disable */
    "[": "Left Bracket",
    "]": "Right Bracket",
    "/": "Slash",
    "\\": "Backslash",
    ",": "Comma",
    ".": "Period",
    ";": "Semicolon",
    "'": "Quote",
    "-": "Minus",
    "−": "Minus",
    "=": "Equals",
    "`": "Backquote",
    "?": "Question Mark",
    /* cspell: enable */
};

/**
 * Display keys as words for a screen reader ("Shift Command Z"): voices read ⇧ and ⌥
 * differently or not at all. Key names stay in English, as they're printed on the keys.
 */
export function spokenKeys(keys: readonly string[]): string {
    return keys.map((key) => SPOKEN_KEYS[key] ?? key).join(" ");
}
