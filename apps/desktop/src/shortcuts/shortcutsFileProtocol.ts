/**
 * How Settings › Keyboard shortcuts saves and opens a shortcuts file (ADR 0024). Plain types,
 * names and one check only: main, the preload, the web build's page and the renderer import it.
 */

/** Renderer to main (invoke): saves the file's text where the person chooses. */
export const SHORTCUTS_SAVE_FILE_CHANNEL = "shortcuts:saveFile";
/** Renderer to main (invoke): opens a file the person chooses and answers with its text. */
export const SHORTCUTS_OPEN_FILE_CHANNEL = "shortcuts:openFile";

/** The name the save dialog suggests. */
export const SHORTCUTS_FILE_NAME = "openmarch-shortcuts.json";
export const SHORTCUTS_FILE_EXTENSION = "json";

/** Far more than every action with several keys; a bigger file isn't a shortcuts file. In UTF-8 bytes. */
export const MAX_SHORTCUTS_FILE_BYTES = 1_000_000;

/**
 * `name` is the file's base name, never a path. "refused": the text wasn't a shortcuts file's.
 * "tapAgain" (web, on a tablet): the share sheet needed a fresh tap, and the page offered one.
 * `reason` is a system error code ("ENOENT") or a fixed word, never a message with a path in it.
 */
export type ShortcutsSaveResult =
    | { status: "saved"; name: string }
    | { status: "cancelled" }
    | { status: "refused" }
    | { status: "tapAgain" }
    | { status: "failed"; reason: string };

/**
 * `text` is the file's contents, unchecked: the renderer parses it as untrusted input. "refused":
 * not read, since it isn't a regular file or is over `MAX_SHORTCUTS_FILE_BYTES`.
 */
export type ShortcutsOpenResult =
    | { status: "opened"; name: string; text: string }
    | { status: "cancelled" }
    | { status: "refused"; name: string }
    | { status: "failed"; reason: string };

/** `text`'s length in UTF-8 bytes, as it is on disk. */
export function utf8ByteLength(text: string): number {
    return new TextEncoder().encode(text).length;
}

/**
 * Whether `text` is something the renderer may ask to save: a string no bigger than a shortcuts
 * file. Main and the web page both check, since the renderer isn't trusted to send that shape.
 */
export function isShortcutsFileText(text: unknown): text is string {
    return (
        typeof text === "string" &&
        // UTF-8 is at most 3 bytes per UTF-16 unit: skip encoding text that can't be too big
        (text.length * 3 <= MAX_SHORTCUTS_FILE_BYTES ||
            utf8ByteLength(text) <= MAX_SHORTCUTS_FILE_BYTES)
    );
}

/** A failure's reason to pass back: the error's code, never its message (which can name a path). */
export function failureReason(error: unknown): string {
    const code = (error as { code?: unknown } | null)?.code;
    if (typeof code === "string" && /^[A-Z0-9_]{1,40}$/.test(code)) return code;
    const name = (error as { name?: unknown } | null)?.name;
    if (typeof name === "string" && /^[A-Za-z]{1,40}$/.test(name)) return name;
    return "unknown";
}
