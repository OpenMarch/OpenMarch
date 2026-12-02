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
     * The shortcut, in Electron's accelerator form. The menu only shows it: the renderer's own
     * keyboard handler owns the key, so text fields keep Space and letters. None for an unbound action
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
 * Show on field panel's row and the palette's Show/Hide action, under the same name. Unbound. The
 * renderer says which are on over `MENU_CHECKED_CHANNEL`, since the menu can't read its settings.
 */
export const SHOW_ON_FIELD_MENU_ACTIONS: readonly MenuAction[] = [
    { action: "toggleMarcherLabels", labelKey: "fieldDisplay.labels" },
    { action: "toggleEquipmentIcons", labelKey: "fieldDisplay.equipmentIcons" },
    { action: "toggleFacingArrows", labelKey: "fieldDisplay.facing" },
    { action: "togglePerformerFigures", labelKey: "fieldDisplay.figures" },
    { action: "toggleShapeOutlines", labelKey: "fieldDisplay.shapes" },
    { action: "toggleMarcherOrder", labelKey: "fieldDisplay.lineOrder" },
    { action: "toggleFieldVenue", labelKey: "toolbar.view.venue" },
];

/**
 * Renderer to main: which of the menu's ticked items are on, as `{ [action]: boolean }`
 * (docs/adr/0003-menu-actions-ipc.md). Main keeps only actions in `SHOW_ON_FIELD_MENU_ACTIONS`.
 */
export const MENU_CHECKED_CHANNEL = "menu:checked";

/** The checked state main keeps from a `MENU_CHECKED_CHANNEL` message: known actions, booleans */
export function parseMenuChecked(payload: unknown): Record<string, boolean> {
    if (payload === null || typeof payload !== "object") return {};
    const value = payload as Record<string, unknown>;
    return Object.fromEntries(
        SHOW_ON_FIELD_MENU_ACTIONS.map(({ action }) => [
            action,
            value[action] === true,
        ]),
    );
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
        ...SHOW_ON_FIELD_MENU_ACTIONS,
        ...HELP_MENU_ACTIONS,
    ].some((item) => item.action === action);
