/**
 * The web editor's answers to Settings › Keyboard shortcuts' Export… and Import… (ADR 0024): a
 * download, or the share sheet on a tablet, and a file picker, in place of main's native dialogs.
 * The page's own pieces come in as `deps`, so this is tested without a browser.
 */
import {
    MAX_SHORTCUTS_FILE_BYTES,
    SHORTCUTS_FILE_NAME,
    failureReason,
    isShortcutsFileText,
    type ShortcutsOpenResult,
    type ShortcutsSaveResult,
} from "../../src/shortcuts/shortcutsFileProtocol";

export interface WebShortcutsFileDeps {
    /** Saves to the device: the share sheet on a tablet, else a download */
    save: (
        bytes: Uint8Array,
        name: string,
    ) => Promise<"shared" | "downloaded" | "cancelled" | "expired">;
    /** A file picker; null when nothing was picked */
    pick: (accept: string) => Promise<File | null>;
    /** Offers a button that runs `retry` from a fresh tap (a toast, as Back up does) */
    offerTap: (retry: () => Promise<void>) => void;
    /** Says the file was saved, after a retry from that button */
    saved: (name: string) => void;
}

export function createShortcutsFileHandlers(deps: WebShortcutsFileDeps) {
    return {
        async save(text: unknown): Promise<ShortcutsSaveResult> {
            if (!isShortcutsFileText(text)) return { status: "refused" };
            const bytes = new TextEncoder().encode(text);
            const name = SHORTCUTS_FILE_NAME;
            try {
                const result = await deps.save(bytes, name);
                if (result === "cancelled") return { status: "cancelled" };
                if (result === "expired") {
                    // The share sheet only opens soon after a tap: offer one
                    const retry = async () => {
                        const again = await deps.save(bytes, name);
                        if (again === "expired") deps.offerTap(retry);
                        else if (again !== "cancelled") deps.saved(name);
                    };
                    deps.offerTap(retry);
                    return { status: "tapAgain" };
                }
                return { status: "saved", name };
            } catch (error) {
                return { status: "failed", reason: failureReason(error) };
            }
        },
        async open(): Promise<ShortcutsOpenResult> {
            const file = await deps.pick(".json,application/json");
            if (!file) return { status: "cancelled" };
            if (file.size > MAX_SHORTCUTS_FILE_BYTES)
                return { status: "refused", name: file.name };
            try {
                return {
                    status: "opened",
                    name: file.name,
                    text: await file.text(),
                };
            } catch (error) {
                return { status: "failed", reason: failureReason(error) };
            }
        },
    };
}
