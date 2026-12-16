import { runAction } from "@/shortcuts/registry";

/** Where the settings remember the section last shown (read by `sections.ts`) */
export const SETTINGS_SECTION_STORAGE_KEY = "openmarch:settingsSection";

/**
 * Opens Settings at one section, as a link such as Show on field's "Settings › Field" does: the
 * section is remembered first, so a window that opens shows it, and one already open switches
 * to it (`SettingsBody` follows the key). Through the Settings action, so it opens wherever
 * that does (its own window, or the web editor's sheet).
 */
export function openSettingsAt(section: string): void {
    try {
        localStorage.setItem(SETTINGS_SECTION_STORAGE_KEY, section);
    } catch {
        // Remembering the section is a convenience only
    }
    runAction("openSettings");
}

/** Where `openShortcutSettingsAt` leaves the action whose row Settings › Shortcuts records */
export const SHORTCUT_TO_RECORD_STORAGE_KEY =
    "openmarch:settingsRecordShortcut";

/** Sent in the window that asked, where the storage event doesn't fire (the web editor's sheet) */
export const SHORTCUT_TO_RECORD_EVENT = "openmarch:record-shortcut";

/** How long a request waits for Settings to take it, so a lost one can't start recording later */
const SHORTCUT_TO_RECORD_TTL_MS = 30_000;

/**
 * Opens Settings › Shortcuts on one action's row, already recording its next key, as "Change
 * shortcut…" in the command palette and the `?` list does (#1496; VS Code's "Change
 * keybinding"). The request is left in storage for the Shortcuts section to take
 * (`takeShortcutToRecord`): when it opens, or at once when it's already showing.
 */
export function openShortcutSettingsAt(action: string): void {
    try {
        localStorage.setItem(
            SHORTCUT_TO_RECORD_STORAGE_KEY,
            JSON.stringify({ action, at: Date.now() }),
        );
    } catch {
        // Without storage, Settings still opens at Shortcuts
    }
    openSettingsAt("shortcuts");
    window.dispatchEvent(new Event(SHORTCUT_TO_RECORD_EVENT));
}

/**
 * The action `openShortcutSettingsAt` asked to record, once: the request is cleared as it's
 * read. Null when there's none, or it's too old to be the one just made.
 */
export function takeShortcutToRecord(now = Date.now()): string | null {
    try {
        const saved = localStorage.getItem(SHORTCUT_TO_RECORD_STORAGE_KEY);
        if (saved === null) return null;
        localStorage.removeItem(SHORTCUT_TO_RECORD_STORAGE_KEY);
        const { action, at } = JSON.parse(saved) as {
            action?: unknown;
            at?: unknown;
        };
        if (typeof action !== "string" || typeof at !== "number") return null;
        return now - at <= SHORTCUT_TO_RECORD_TTL_MS ? action : null;
    } catch {
        return null;
    }
}
