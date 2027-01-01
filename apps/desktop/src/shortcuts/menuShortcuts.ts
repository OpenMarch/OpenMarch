// cspell:words AZERTY
import {
    SHORTCUT_MENU_ACTIONS,
    isWellFormedAccelerator,
    type MenuShortcuts,
} from "@/global/menuActions";
import { useShortcutOverridesStore } from "@/stores/ShortcutOverridesStore";
import { parseBinding, type Modifier } from "./bindings";
import { ACTIONS, type ActionId } from "./definitions";
import { getEffectiveBindings, type ShortcutOverrides } from "./keymap";
import { isMacPlatform } from "./platform";

/** A binding's modifiers in Electron's accelerator words: `$mod` is Cmd on a Mac and Ctrl elsewhere */
const ACCELERATOR_MODIFIER: Record<Modifier, string> = {
    $mod: "CmdOrCtrl",
    Control: "Ctrl",
    Meta: "Super",
    Alt: "Alt",
    Shift: "Shift",
};

/* cspell: disable */
/** Keys a binding names by their key code or DOM name, as Electron's accelerators name them */
const ACCELERATOR_KEY: Readonly<Record<string, string>> = {
    ArrowUp: "Up",
    ArrowDown: "Down",
    ArrowLeft: "Left",
    ArrowRight: "Right",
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

/**
 * A binding's key as Electron names it; the raw codes "Digit1" and "Numpad1" too. Undefined for a
 * letter's position ("KeyM"): it names a key that prints something else (AZERTY's comma, see
 * `keyFromEvent`), and Electron would take the letter for the key that prints it.
 */
function acceleratorKey(key: string): string | undefined {
    if (/^Key[A-Z]$/.test(key)) return undefined;
    const code = /^(Digit|Numpad)([0-9])$/.exec(key);
    if (code) return code[1] === "Numpad" ? `num${code[2]}` : code[2];
    return ACCELERATOR_KEY[key] ?? key;
}

/**
 * A registry binding ("$mod+Shift+S", "ArrowLeft", "Shift+Slash") as an Electron accelerator
 * ("CmdOrCtrl+Shift+S", "Left", "Shift+/"), for the app menu to show. Undefined for a binding
 * Electron can't write (a gesture, a key it has no name for) or one that doesn't parse: that item
 * then shows no key.
 */
export function bindingToAccelerator(binding: string): string | undefined {
    let parsed: ReturnType<typeof parseBinding>;
    try {
        parsed = parseBinding(binding);
    } catch {
        return undefined;
    }
    const key = acceleratorKey(parsed.key);
    if (key === undefined) return undefined;
    // parseBinding orders the modifiers as Electron's are written
    const accelerator = [
        ...parsed.modifiers.map((modifier) => ACCELERATOR_MODIFIER[modifier]),
        key,
    ].join("+");
    return isWellFormedAccelerator(accelerator) ? accelerator : undefined;
}

/**
 * The key each menu item shows (fork #1494): its action's first key as the user has it, defaults
 * and overrides together, the one tooltips show. "" for an action with no key, or one whose first
 * key Electron can't write.
 */
export function menuShortcutTable(
    overrides: ShortcutOverrides,
    isMac: boolean,
): MenuShortcuts {
    const table: Record<string, string> = {};
    for (const { action } of SHORTCUT_MENU_ACTIONS) {
        if (!(action in ACTIONS)) continue;
        const [first] = getEffectiveBindings(
            action as ActionId,
            overrides,
            ACTIONS,
            isMac,
        );
        table[action] = (first && bindingToAccelerator(first)) || "";
    }
    return table;
}

/** How long a burst of shortcut edits waits before the menu is built again */
export const MENU_SHORTCUTS_DELAY_MS = 150;

/**
 * Keeps the app menu's keys on the user's (docs/adr/0003-menu-actions-ipc.md): sends the table
 * now, and again after the overrides change, here or in the Settings window (whose edits reach
 * this window's store through storage). A burst of edits sends once; an unchanged table isn't
 * sent. Returns a function that stops it.
 */
export function startMenuShortcutsSync(
    send: ((shortcuts: MenuShortcuts) => void) | undefined,
    delayMs: number = MENU_SHORTCUTS_DELAY_MS,
): () => void {
    if (!send) return () => {};
    let last = "";
    let timer: ReturnType<typeof setTimeout> | undefined;
    const flush = () => {
        timer = undefined;
        const table = menuShortcutTable(
            useShortcutOverridesStore.getState().overrides,
            isMacPlatform(),
        );
        const key = JSON.stringify(table);
        if (key === last) return;
        last = key;
        send(table);
    };
    flush();
    const unsubscribe = useShortcutOverridesStore.subscribe(() => {
        if (timer !== undefined) clearTimeout(timer);
        timer = setTimeout(flush, delayMs);
    });
    return () => {
        unsubscribe();
        if (timer !== undefined) clearTimeout(timer);
    };
}
