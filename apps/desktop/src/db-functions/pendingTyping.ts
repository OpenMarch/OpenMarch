/**
 * Text typed but not in the show yet, because it is saved a moment after the typing pauses. Whoever
 * holds such text registers how to save it, and what must come after it (an undo, closing the
 * show) saves it first.
 */

/**
 * Saves what is typed and settles once every save is over; null when there is nothing to save.
 * It must ask for the write lock before it returns, and nothing it does after its write may need
 * the lock: an undo takes the next turn and waits in it for this to settle ({@link typingSettled}).
 */
type SaveTyping = () => Promise<unknown> | null;

const savers = new Set<SaveTyping>();

/** Calls `save` when pending typing must be saved now, until the returned function is called. */
export function onSavePendingTyping(save: SaveTyping): () => void {
    savers.add(save);
    return () => {
        savers.delete(save);
    };
}

/**
 * Saves what is being typed. Null when there is nothing to wait for. A caller that asks for the
 * write lock right away gets the turn after the saves. A save that fails doesn't reject here: it
 * has told the person itself. Never call it while holding the write lock, which the saves need.
 */
export function savePendingTyping(): Promise<unknown> | null {
    const saves = [...savers].map((save) => save()).filter((s) => s !== null);
    return saves.length > 0 ? Promise.allSettled(saves) : null;
}

/** The longest an undo holds the write lock for {@link typingSettled} */
const SETTLES_WITHIN_MS = 1000;

/**
 * For the turn of the write lock right behind the saves of `savePendingTyping`: waits for what they
 * do after their writes, such as reading the pages again, but not for long. A failed read is tried
 * again only while the window shows, and every later edit waits for this turn.
 */
export async function typingSettled(
    typing: Promise<unknown> | null,
): Promise<void> {
    if (!typing) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const longEnough = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, SETTLES_WITHIN_MS);
    });
    await Promise.race([typing, longEnough]);
    clearTimeout(timer);
}
