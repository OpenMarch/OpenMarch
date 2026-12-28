/**
 * Holds the editor back until what it opens onto is ready. The web build loads the app's code
 * while its worker starts and reopens the show, and the editor mounts once both are done. Nothing
 * waits under Electron, which opens the show before it loads the page.
 */
let ready: Promise<void> | null = null;

/** Mount the editor only once `until` resolves. Call it before the app's entry loads. */
export function holdEditorStart(until: Promise<void>): void {
    ready = until;
}

/** Runs `mount` when the editor may start: at once with nothing to wait for, never on a failure. */
export function whenEditorMayStart(mount: () => void): void {
    if (!ready) {
        mount();
        return;
    }
    // Whoever holds the start reports its failure
    ready.then(mount, () => undefined);
}
