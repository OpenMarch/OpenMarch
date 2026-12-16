// cspell:words AZERTY QWERTZ
/**
 * What each key prints on the user's keyboard layout, by `KeyboardEvent.code` ("KeyA" → "q" on
 * AZERTY), from the browser's Keyboard Map API. Shortcuts read it when a press can't say which
 * letter it is (with Option on a Mac, where ⌥Q types "œ", and for dead keys), and to tell whether
 * a letter is printed on another key than its US position.
 *
 * The API is Chromium's and needs a secure context, so the map is often missing (Safari, Firefox,
 * the web build over plain HTTP). Everything works without it, by the key's position.
 */
export type KeyboardLayout = ReadonlyMap<string, string>;

interface KeyboardApi {
    getLayoutMap?: () => Promise<KeyboardLayout>;
}

let layout: KeyboardLayout | undefined;
/** Counts reads, so a slow one can't replace a newer one */
let latestRead = 0;

/** The layout as last read, or undefined when the browser can't tell. */
export function currentKeyboardLayout(): KeyboardLayout | undefined {
    watchKeyboardLayout();
    return layout;
}

/** Reads the layout again. Never rejects: without the API, or when it refuses, there is no layout. */
export async function refreshKeyboardLayout(
    keyboard: KeyboardApi | undefined = typeof navigator === "undefined"
        ? undefined
        : (navigator as Navigator & { keyboard?: KeyboardApi }).keyboard,
): Promise<void> {
    const read = ++latestRead;
    let next: KeyboardLayout | undefined;
    try {
        next = await keyboard?.getLayoutMap?.();
    } catch {
        next = undefined;
    }
    if (read === latestRead) layout = next;
}

/** Whether a plain press printed something else than the layout says its key does */
function contradictsLayout(event: KeyboardEvent): boolean {
    if (!layout || event.altKey || event.ctrlKey || event.metaKey) return false;
    if (event.key.length !== 1) return false;
    // Caps Lock (the digit row on a Windows AZERTY keyboard) and AltGr print another character
    // on the same layout
    if (
        event.getModifierState("CapsLock") ||
        event.getModifierState("AltGraph")
    )
        return false;
    const printed = layout.get(event.code);
    return (
        printed !== undefined &&
        printed.length === 1 &&
        printed.toLowerCase() !== event.key.toLowerCase() &&
        // Shift prints another character on a punctuation or digit key
        !event.shiftKey
    );
}

let watching = false;

/**
 * Keeps the layout current for the life of the window: read now, when the window gets focus back
 * (the layout may have been switched elsewhere), and when a typed key shows it has changed (the
 * browser has no event for a switch made in this window).
 *
 * Every window starts it on load (`main.tsx`), and reading the layout starts it too, so whatever
 * records a shortcut and whatever matches one always read the same layout.
 */
export function watchKeyboardLayout(): void {
    if (watching || typeof window === "undefined") return;
    watching = true;
    const refresh = () => void refreshKeyboardLayout();
    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener(
        "keydown",
        (event) => {
            if (contradictsLayout(event)) refresh();
        },
        true,
    );
}
