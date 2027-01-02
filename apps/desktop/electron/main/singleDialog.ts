/**
 * One of a kind of dialog at a time: asking again while it is up on `parent` does nothing and
 * resolves undefined. It is kept by parent so a dialog that never answers, because its window was
 * destroyed, doesn't turn the command off for the windows after it.
 */
export function singleDialog() {
    let upOn: object | null = null;
    return async <T>(
        parent: object,
        show: () => Promise<T>,
    ): Promise<T | undefined> => {
        if (upOn === parent) return undefined;
        upOn = parent;
        try {
            return await show();
        } finally {
            if (upOn === parent) upOn = null;
        }
    };
}
