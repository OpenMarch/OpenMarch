/**
 * The app menu's playback, view and help items (UI-17 follow-up; docs/adr/0003-menu-actions-ipc.md).
 * The main process builds menu items from this list and sends the chosen item's `action` on
 * `MENU_ACTION_CHANNEL`; the renderer runs the action of that name, and nothing
 * outside this list. Shared by the main process, the preload and the renderer, so it imports
 * nothing.
 */
export const MENU_ACTION_CHANNEL = "menu:action";

export interface MenuAction {
    /** An action id (`shortcuts/definitions.ts`) */
    readonly action: string;
    /**
     * The item's text, as a key in `i18n/en.json`. The main process translates it (with
     * `electron/main/i18n.ts`) when it builds the menu
     */
    readonly labelKey: string;
    /**
     * The action's default shortcut, in Electron's accelerator form, which the menu shows until the
     * editor sends the user's own keys (`MENU_SHORTCUTS_CHANNEL`). The menu only shows it: the
     * renderer's own keyboard handler owns the key, so text fields keep Space and letters. None for
     * an action with no default key
     */
    readonly accelerator?: string;
    /** Left out of the menu in Basic mode, where the action's handler is off (UI-19) */
    readonly expertOnly?: true;
}

export const PLAYBACK_MENU_ACTIONS: readonly MenuAction[] = [
    {
        action: "playPause",
        labelKey: "menu.playback.playPause",
        accelerator: "Space",
    },
    {
        action: "playPage",
        labelKey: "menu.playback.playPage",
        accelerator: "Shift+Space",
    },
    {
        action: "playOn",
        labelKey: "menu.playback.playOn",
        accelerator: "Alt+Space",
        expertOnly: true,
    },
    {
        action: "toggleLoop",
        labelKey: "menu.playback.toggleLoop",
        accelerator: "C",
        expertOnly: true,
    },
];

/**
 * "Check for Updates…": in the app menu on macOS, in Help elsewhere. It has no shortcut; the
 * renderer runs it so it can say what the check found. It works on every screen, so
 * `CheckForUpdatesHandler` (mounted at the top of the app) listens for it, not the editor's
 * `isMenuAction` listener.
 */
export const CHECK_FOR_UPDATES_MENU_ACTION = {
    action: "checkForUpdates",
    labelKey: "menu.checkForUpdates",
} as const;

/** File menu items the renderer runs: they need the open show */
export const FILE_MENU_ACTIONS: readonly MenuAction[] = [
    { action: "importDrillIntoShow", labelKey: "menu.file.importDrill" },
    { action: "importPagesFromCsv", labelKey: "menu.file.importPages" },
];

/**
 * The View menu's timeline lanes (fork #992, `timeline/timelineLanes.ts`): each shows or hides one
 * lane, as its tick in the timeline's Lanes menu does. Unbound by default.
 */
export const VIEW_MENU_ACTIONS: readonly MenuAction[] = [
    {
        action: "toggleMovesLane",
        labelKey: "menu.view.movesLane",
        expertOnly: true,
    },
    { action: "toggleEquipmentLane", labelKey: "menu.view.equipmentLane" },
];

/**
 * The View menu's Show on field group (fork #1332): ticked items, each the same switch as the
 * Show on field panel's row and the palette's Show/Hide action, under the same name. Line order
 * alone has a default key. The renderer says which are on over `MENU_CHECKED_CHANNEL`, since the
 * menu can't read its settings.
 */
export const SHOW_ON_FIELD_MENU_ACTIONS: readonly MenuAction[] = [
    { action: "toggleMarcherLabels", labelKey: "fieldDisplay.labels" },
    { action: "toggleEquipmentIcons", labelKey: "fieldDisplay.equipmentIcons" },
    { action: "toggleFacingArrows", labelKey: "fieldDisplay.facing" },
    { action: "toggleHiddenOnField", labelKey: "fieldDisplay.hidden" },
    { action: "togglePerformerFigures", labelKey: "fieldDisplay.figures" },
    { action: "toggleShapeOutlines", labelKey: "fieldDisplay.shapes" },
    {
        action: "toggleMarcherOrder",
        labelKey: "fieldDisplay.lineOrder",
        accelerator: "Alt+O",
    },
    { action: "toggleFieldVenue", labelKey: "toolbar.view.venue" },
];

/**
 * The View menu's ticked item for which side the field is seen from (`fieldViewTurns.ts`): the
 * same switch as the palette's action. Unbound.
 */
export const FIELD_VIEW_MENU_ACTIONS: readonly MenuAction[] = [
    { action: "toggleFieldViewFrom", labelKey: "menu.view.fromPerformers" },
];

/** The View menu's items that turn the field a quarter turn, as the zoom box's rotate button does */
export const ROTATE_VIEW_MENU_ACTIONS: readonly MenuAction[] = [
    {
        action: "rotateFieldViewClockwise",
        labelKey: "actions.ui.rotateFieldViewClockwise",
    },
    {
        action: "rotateFieldViewCounterclockwise",
        labelKey: "actions.ui.rotateFieldViewCounterclockwise",
    },
];

/** Every ticked item in the menu, whose state the renderer sends over `MENU_CHECKED_CHANNEL` */
export const CHECKED_MENU_ACTIONS: readonly MenuAction[] = [
    ...SHOW_ON_FIELD_MENU_ACTIONS,
    ...FIELD_VIEW_MENU_ACTIONS,
];

/**
 * Renderer to main: which of the menu's ticked items are on, as `{ [action]: boolean }`
 * (docs/adr/0003-menu-actions-ipc.md). Main keeps only actions in `CHECKED_MENU_ACTIONS`.
 */
export const MENU_CHECKED_CHANNEL = "menu:checked";

/** The checked state main keeps from a `MENU_CHECKED_CHANNEL` message: known actions, booleans */
export function parseMenuChecked(payload: unknown): Record<string, boolean> {
    if (payload === null || typeof payload !== "object") return {};
    const value = payload as Record<string, unknown>;
    return Object.fromEntries(
        CHECKED_MENU_ACTIONS.map(({ action }) => [
            action,
            value[action] === true,
        ]),
    );
}

/**
 * The Edit menu's own items: Undo and Redo, named by the step they would take back (ADR 0022 §2
 * "Agent history", `MENU_HISTORY_CHANNEL`), and the list of recent changes. The renderer owns
 * their keys, so text fields keep their own undo.
 */
export const EDIT_MENU_ACTIONS: readonly MenuAction[] = [
    {
        action: "performUndo",
        labelKey: "menu.edit.undo",
        accelerator: "CmdOrCtrl+Z",
    },
    {
        action: "performRedo",
        labelKey: "menu.edit.redo",
        accelerator: "CmdOrCtrl+Shift+Z",
    },
    { action: "showRecentChanges", labelKey: "menu.edit.recentChanges" },
];

/**
 * File menu items the main process runs itself when clicked, though their keys are registry
 * actions the renderer dispatches (fork #1494): Open, New and Save Now. Open and New also work
 * with no editor to run them, so while the editor window isn't the focused one the menu registers
 * their keys (`MAIN_FILE_MENU_ACTIONS`, docs/adr/0003-menu-actions-ipc.md).
 */
export const OPEN_MENU_ACTION = {
    action: "launchLoadFileDialogue",
    labelKey: "menu.file.open",
    accelerator: "CmdOrCtrl+O",
} as const satisfies MenuAction;
export const NEW_MENU_ACTION = {
    action: "launchNewFileDialogue",
    labelKey: "menu.file.createNew",
    accelerator: "CmdOrCtrl+N",
} as const satisfies MenuAction;
/** Working copies only (ADR 0018); the key is only ever shown, as for the renderer's items */
export const SAVE_NOW_MENU_ACTION = {
    action: "saveNow",
    labelKey: "menu.file.saveNow",
    accelerator: "CmdOrCtrl+S",
} as const satisfies MenuAction;

/**
 * Renderer to main: what Undo and Redo would do now, as full labels ("Undo Configure the field ·
 * Claude Desktop"), or null for the plain ones. The menu is built again when they change.
 */
export const MENU_HISTORY_CHANNEL = "menu:history";

export interface MenuHistoryLabels {
    readonly undo: string | null;
    readonly redo: string | null;
}

/** The labels main keeps from a `MENU_HISTORY_CHANNEL` message: strings, capped */
export function parseMenuHistory(payload: unknown): MenuHistoryLabels {
    const value = (
        payload !== null && typeof payload === "object" ? payload : {}
    ) as Record<string, unknown>;
    const text = (raw: unknown) =>
        typeof raw === "string" && raw.length > 0 ? raw.slice(0, 120) : null;
    return { undo: text(value.undo), redo: text(value.redo) };
}

export const HELP_MENU_ACTIONS: readonly MenuAction[] = [
    { action: "openHelp", labelKey: "menu.help.openHelp", accelerator: "F1" },
    {
        action: "showShortcuts",
        labelKey: "menu.help.showShortcuts",
        accelerator: "Shift+/",
    },
    { action: "reportFeedback", labelKey: "menu.help.reportFeedback" },
    { action: "viewMyReports", labelKey: "menu.help.viewMyReports" },
];

/** Whether `action` is one the menu may send */
export const isMenuAction = (action: unknown): action is string =>
    typeof action === "string" &&
    [
        ...PLAYBACK_MENU_ACTIONS,
        ...FILE_MENU_ACTIONS,
        ...VIEW_MENU_ACTIONS,
        ...CHECKED_MENU_ACTIONS,
        ...ROTATE_VIEW_MENU_ACTIONS,
        ...EDIT_MENU_ACTIONS,
        ...HELP_MENU_ACTIONS,
    ].some((item) => item.action === action);

/** Every menu item that shows its action's key, which follows the user's bindings (fork #1494) */
export const SHORTCUT_MENU_ACTIONS: readonly MenuAction[] = [
    OPEN_MENU_ACTION,
    NEW_MENU_ACTION,
    SAVE_NOW_MENU_ACTION,
    ...PLAYBACK_MENU_ACTIONS,
    ...FILE_MENU_ACTIONS,
    ...VIEW_MENU_ACTIONS,
    ...CHECKED_MENU_ACTIONS,
    ...ROTATE_VIEW_MENU_ACTIONS,
    ...EDIT_MENU_ACTIONS,
    ...HELP_MENU_ACTIONS,
];

/**
 * Renderer to main: the key each menu item's action has now, defaults and the user's overrides
 * together, as `{ [action]: accelerator }` with "" for an action with no key (fork #1494,
 * docs/adr/0003-menu-actions-ipc.md). Main keeps only `SHORTCUT_MENU_ACTIONS`' actions, and only
 * well-formed accelerators (`parseMenuShortcuts`); the menu is built again when one changes.
 */
export const MENU_SHORTCUTS_CHANNEL = "menu:shortcuts";

/** The key per action, in Electron's accelerator form; "" for none */
export type MenuShortcuts = Readonly<Record<string, string>>;

/** Electron's accelerator modifiers the menu uses, in the order they're written */
export const ACCELERATOR_MODIFIERS = [
    "CmdOrCtrl",
    "Ctrl",
    "Super",
    "Alt",
    "Shift",
] as const;

/** Named keys an accelerator may end with, besides letters, digits, F1–F24 and punctuation */
const NAMED_ACCELERATOR_KEYS: ReadonlySet<string> = new Set([
    "Space",
    "Enter",
    "Escape",
    "Tab",
    "Backspace",
    "Delete",
    "Insert",
    "Home",
    "End",
    "PageUp",
    "PageDown",
    "Up",
    "Down",
    "Left",
    "Right",
    "Plus",
]);
const PUNCTUATION_ACCELERATOR_KEYS = ",./\\;'[]-=`";

/** Longest accelerator kept: every modifier and the longest key name fit */
const MAX_ACCELERATOR_LENGTH = 40;
/** A message naming more actions than this is ignored as a whole */
const MAX_SHORTCUT_ENTRIES = 256;

/**
 * Whether `accelerator` is one the menu writes: modifiers from `ACCELERATOR_MODIFIERS`, each once
 * and in order, then one key. Main shows only these, so a message can't hand Electron anything else.
 */
export function isWellFormedAccelerator(
    accelerator: unknown,
): accelerator is string {
    if (
        typeof accelerator !== "string" ||
        accelerator.length === 0 ||
        accelerator.length > MAX_ACCELERATOR_LENGTH
    )
        return false;
    // "+" separates the parts, so the plus key is written "Plus"
    const parts = accelerator.split("+");
    const key = parts.pop()!;
    let last = -1;
    for (const modifier of parts) {
        const index = ACCELERATOR_MODIFIERS.indexOf(
            modifier as (typeof ACCELERATOR_MODIFIERS)[number],
        );
        if (index <= last) return false;
        last = index;
    }
    return (
        /^[A-Z0-9]$/.test(key) ||
        /^F([1-9]|1\d|2[0-4])$/.test(key) ||
        /^num\d$/.test(key) ||
        NAMED_ACCELERATOR_KEYS.has(key) ||
        (key.length === 1 && PUNCTUATION_ACCELERATOR_KEYS.includes(key))
    );
}

/**
 * The keys main keeps from a `MENU_SHORTCUTS_CHANNEL` message: a plain object's entries for
 * `SHORTCUT_MENU_ACTIONS`' actions whose value is "" (no key) or a menu accelerator. Anything
 * else is left out, and that item keeps the key it had. Undefined for a message that isn't a
 * plain object of at most `MAX_SHORTCUT_ENTRIES` entries.
 */
export function parseMenuShortcuts(
    payload: unknown,
): MenuShortcuts | undefined {
    if (
        payload === null ||
        typeof payload !== "object" ||
        Array.isArray(payload)
    )
        return undefined;
    const prototype = Object.getPrototypeOf(payload) as unknown;
    if (prototype !== Object.prototype && prototype !== null) return undefined;
    const value = payload as Record<string, unknown>;
    if (Object.keys(value).length > MAX_SHORTCUT_ENTRIES) return undefined;
    const kept: Record<string, string> = {};
    for (const { action } of SHORTCUT_MENU_ACTIONS) {
        if (!Object.prototype.hasOwnProperty.call(value, action)) continue;
        const accelerator = value[action];
        if (accelerator === "" || isWellFormedAccelerator(accelerator))
            kept[action] = accelerator;
    }
    return kept;
}

/**
 * The key a menu item shows: the user's (`shortcuts`, "" for none) once the editor has said, or
 * else the action's default
 */
export function menuItemAccelerator(
    { action, accelerator }: MenuAction,
    shortcuts: MenuShortcuts = {},
): string | undefined {
    const chosen = Object.prototype.hasOwnProperty.call(shortcuts, action)
        ? shortcuts[action]
        : accelerator;
    return chosen ? chosen : undefined;
}

const MAC_MODIFIER_SYMBOLS: Readonly<Record<string, string>> = {
    Ctrl: "⌃",
    Alt: "⌥",
    Shift: "⇧",
    CmdOrCtrl: "⌘",
    Super: "⌘",
};
/** A Mac writes modifiers in this order, whatever order the accelerator has them in */
const MAC_MODIFIER_ORDER = ["Ctrl", "Alt", "Shift", "CmdOrCtrl", "Super"];
const MAC_KEY_SYMBOLS: Readonly<Record<string, string>> = {
    Up: "↑",
    Down: "↓",
    Left: "←",
    Right: "→",
    Escape: "Esc",
    Enter: "↩",
    Backspace: "⌫",
    Delete: "⌦",
    Plus: "+",
};

/**
 * A menu accelerator as a Mac writes it in text ("⇧⌘S", "⌥Space"), for the macOS menu's labels,
 * which carry the key instead of registering it. "Shift+/" is "?", as the Shortcuts dialog
 * writes it.
 */
export function macShortcutText(accelerator: string): string {
    if (accelerator === "Shift+/") return "?";
    const parts = accelerator.split("+");
    const key = parts.pop()!;
    const modifiers = MAC_MODIFIER_ORDER.filter((m) => parts.includes(m)).map(
        (m) => MAC_MODIFIER_SYMBOLS[m],
    );
    const shownKey = /^num\d$/.test(key) ? key.slice(3) : key;
    return (
        [...new Set(modifiers)].join("") + (MAC_KEY_SYMBOLS[key] ?? shownKey)
    );
}

/** The modifiers a key press holds, with Cmd/Ctrl already resolved for the system */
export interface PressedModifiers {
    readonly control: boolean;
    /** Cmd on a Mac; the Windows or Super key elsewhere */
    readonly meta: boolean;
    readonly alt: boolean;
}

/**
 * Whether a key with these modifiers can type text in a field (fork #1494), the one rule for
 * both the registry's keys that work in text fields and dialogs (`allowInInputs`,
 * `allowInModals`) and the keys main registers for Open and New. A function key, or a key with
 * Cmd, the Windows or Super key, or Ctrl can't. Ctrl with Alt can: on Windows that is AltGr,
 * which types characters on many layouts.
 */
export function keyTypesText(
    { control, meta, alt }: PressedModifiers,
    key: string,
): boolean {
    if (/^F([1-9]|1\d|2[0-4])$/.test(key)) return false;
    if (meta) return false;
    return !(control && !alt);
}

/**
 * Whether the menu may register `accelerator` with the system when no editor is there to
 * dispatch it: only a key that can't type text (`keyTypesText`), so a text field in the Settings
 * or 3D View window keeps its letters, Space and AltGr characters.
 */
export function canRegisterAccelerator(
    accelerator: string,
    isMacOS: boolean,
): boolean {
    const parts = accelerator.split("+");
    const key = parts.pop()!;
    const cmdOrCtrl = parts.includes("CmdOrCtrl");
    return !keyTypesText(
        {
            control: parts.includes("Ctrl") || (cmdOrCtrl && !isMacOS),
            meta: parts.includes("Super") || (cmdOrCtrl && isMacOS),
            alt: parts.includes("Alt"),
        },
        key,
    );
}
