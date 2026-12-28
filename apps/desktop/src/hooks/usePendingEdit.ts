import { useEffect, useMemo } from "react";

export interface PendingEdit<T> {
    /** Something was entered: `commit` is what saving it would do, for what is edited now */
    readonly set: (value: T, commit: (value: T) => void) => void;
    /** Saves what was entered, if it hasn't been yet */
    readonly save: () => void;
    readonly discard: () => void;
    /** What was entered and isn't saved yet, or null */
    readonly value: () => T | null;
}

/**
 * What was entered in a popover's field and isn't saved yet. `save` commits it once, however many
 * ways the field is left (Enter, blur, the popover closing), and unmounting saves it too: a press
 * outside a Radix popover removes it on pointerdown, before the focus moves, and React drops the
 * blur of a field it is removing. Escape must call `discard` from the popover's `onEscapeKeyDown`,
 * since the popover is gone before the field hears the key.
 */
export function usePendingEdit<T>(): PendingEdit<T> {
    const edit = useMemo((): PendingEdit<T> => {
        let pending: { value: T; commit: (value: T) => void } | null = null;
        return {
            set: (value, commit) => {
                pending = { value, commit };
            },
            save: () => {
                const edit = pending;
                pending = null;
                edit?.commit(edit.value);
            },
            discard: () => {
                pending = null;
            },
            value: () => pending?.value ?? null,
        };
    }, []);
    useEffect(() => edit.save, [edit]);
    return edit;
}
