/**
 * A new show asked for while another is open: that one closes first, the window reloads, and the
 * start page then opens the new-show dialog. The request is kept in the settings across the reload.
 *
 * It is made only once the show has closed, so a close that is cancelled or fails leaves none, and
 * it ends with the next open or close, so it can't open the dialog uninvited later.
 *
 * It imports no Electron module, so tests drive it directly.
 */
const PENDING_KEY = "pendingNewShowDialog";

interface SettingsStore {
    get(key: string): unknown;
    set(key: string, value: unknown): void;
}

export function createNewShowRequest(store: SettingsStore) {
    const pending = () => store.get(PENDING_KEY) === true;
    /** Written only when it changes: this runs on every open and close */
    const set = (requested: boolean) => {
        if (pending() !== requested) store.set(PENDING_KEY, requested);
    };
    return {
        /** Whether the start page should open the dialog */
        pending,
        /** The open show has closed, `forNewShow` or for another reason */
        showClosed: (forNewShow: boolean) => set(forNewShow),
        /** The dialog opened, or the person opened another show instead */
        forget: () => set(false),
    };
}
