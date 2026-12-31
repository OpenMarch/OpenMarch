/**
 * Tells the editor's page why a show didn't open. A page can only hear it once it has loaded:
 * a show can be refused before that, while the app starts, or its refusal can close the open show
 * and so reload the page. Such a refusal is kept, and the page takes it when it loads
 * (`load-file:takeRefusal`).
 */
export interface RefusedOpen {
    /** Sends the status of an open to the page, or keeps it when the page can't hear it yet. */
    answer(status: number): void;
    /** Keeps a refusal for the page that is about to load; `answer` then doesn't send it too. */
    keepForNextPage(status: number): void;
    /** Another open starts: what was kept no longer matters. */
    forget(): void;
    /** The page has loaded and listens from now on. Returns what was kept for it, if anything. */
    take(): number | null;
    /** A new page replaced the one that listened, and hasn't taken anything yet. */
    pageLeft(): void;
}

export function createRefusedOpen(
    send: (status: number) => void,
    /** Whether there's nothing to say for a status: a dialog already did, or will. */
    isSaidElsewhere: (status: number) => boolean,
): RefusedOpen {
    let kept: number | null = null;
    let pageListens = false;
    return {
        answer(status) {
            if (isSaidElsewhere(status) || status === kept) return;
            if (pageListens) send(status);
            else if (status !== 200) kept = status;
        },
        keepForNextPage(status) {
            kept = status;
        },
        forget() {
            kept = null;
        },
        take() {
            pageListens = true;
            const status = kept;
            kept = null;
            return status;
        },
        pageLeft() {
            pageListens = false;
        },
    };
}
