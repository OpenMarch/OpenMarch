import { create } from "zustand";

/**
 * A marcher marked for deletion. A deleted marcher's id is given to the next one added, so the id
 * alone could name somebody else after an undo; when the row was made tells the two apart.
 */
export interface PendingMarcher {
    readonly id: number;
    readonly created_at: string;
}

const isSame = (a: PendingMarcher, b: PendingMarcher) =>
    a.id === b.id && a.created_at === b.created_at;

/** Which of `existing` are marked, in the order they were marked */
export const markedAmong = <T extends PendingMarcher>(
    marked: readonly PendingMarcher[],
    existing: readonly T[],
): T[] => {
    const byId = new Map(existing.map((marcher) => [marcher.id, marcher]));
    return marked.flatMap((pending) => {
        const marcher = byId.get(pending.id);
        return marcher && isSame(marcher, pending) ? [marcher] : [];
    });
};

/**
 * The marchers marked for deletion in the Marchers panel, waiting for Save or Discard. Kept
 * outside the list so they last while the panel shows another of its views, such as a marcher's
 * edit form. Closing the sidebar, leaving the panel, or opening or closing a show drops them.
 */
interface PendingMarcherDeletionsState {
    /** In the order they were marked */
    readonly marked: readonly PendingMarcher[];
    add: (marcher: PendingMarcher) => void;
    /** Forgets the marchers with these ids: they were deleted */
    forget: (ids: ReadonlySet<number>) => void;
    /** Forgets the marchers that are not among `existing` */
    keepOnly: (existing: readonly PendingMarcher[]) => void;
    reset: () => void;
}

export const usePendingMarcherDeletionsStore =
    create<PendingMarcherDeletionsState>((set) => {
        // The same list back when nothing goes, so nothing re-renders
        const keep = (kept: (marcher: PendingMarcher) => boolean) =>
            set((state) => {
                const marked = state.marked.filter(kept);
                return marked.length === state.marked.length
                    ? state
                    : { marked };
            });
        return {
            marked: [],
            add: ({ id, created_at }) =>
                set((state) => ({
                    marked: [...state.marked, { id, created_at }],
                })),
            forget: (ids) => keep((marcher) => !ids.has(marcher.id)),
            keepOnly: (existing) =>
                keep((marcher) => existing.some((e) => isSame(e, marcher))),
            reset: () => keep(() => false),
        };
    });
