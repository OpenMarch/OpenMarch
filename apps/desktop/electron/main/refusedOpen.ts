/**
 * Tells the editor's page why a show didn't open. A page can only hear it once it has loaded:
 * a show can be refused before that, while the app starts or while the page reloads. Such a
 * refusal is kept, and the page takes it when it loads (`load-file:takeRefusal`).
 *
 * Opens are queued, and each calls `forget` as it starts and `answer` before the next one starts
 * (`queueOpen`), so what's kept is always about the last show.
 */
export interface RefusedOpen {
    /** Another open starts: what was kept no longer matters. */
    forget(): void;
    /** Sends the status of an open to the page, or keeps it when the page can't hear it. */
    answer(status: number): void;
    /** The page has loaded and listens from now on. Returns what was kept for it, if anything. */
    take(): number | null;
    /** The page is about to be reloaded. It still runs for a moment, but nobody will read it. */
    pageLeaves(): void;
    /** A new page replaced the last one, and hasn't taken anything yet. */
    pageReplaced(): void;
}

export function createRefusedOpen(
    send: (status: number) => void,
    /** Whether there's nothing to say for a status: a dialog already did, or will. */
    isSaidElsewhere: (status: number) => boolean,
): RefusedOpen {
    let kept: number | null = null;
    let page: "loading" | "listening" | "leaving" = "loading";
    return {
        forget() {
            kept = null;
        },
        answer(status) {
            if (status === 200 || isSaidElsewhere(status)) return;
            if (page === "listening") send(status);
            else kept = status;
        },
        take() {
            if (page === "leaving") return null;
            page = "listening";
            const status = kept;
            kept = null;
            return status;
        },
        pageLeaves() {
            page = "leaving";
        },
        pageReplaced() {
            page = "loading";
        },
    };
}
