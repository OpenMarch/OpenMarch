/**
 * What the user has done to the cue lanes' rows this session (docs/timeline/ui.md, UI-39): which
 * families and the Groups row they opened or closed, which lanes show the exact-moves list in
 * place of their rows, and whose moves each list is about. Not saved: a new session starts with
 * the families open or closed by the show's size (`familiesStartOpen`).
 */
import { create } from "zustand";

export type RowsLaneKind = "position" | "posture" | "equipment" | "visible";
export type RowsView = "rows" | "list";

/** What a lane's exact-moves list is about */
export interface ListTarget {
    /** The row it was opened from (`TreeRow.key`, "selected" or "band") */
    readonly rowKey: string;
    /** Some of the row's people; null for the row as it is drawn */
    readonly people: readonly number[] | null;
    /** The count to scroll to: where the block it was opened from starts */
    readonly at?: number;
    /** The block it was opened from: what it is, and the cues behind it */
    readonly block?: {
        readonly text: string;
        readonly from: number;
        readonly to: number;
        readonly cueIds: readonly number[];
    };
}

interface CueRowsState {
    /** By row key; absent while the user hasn't touched the row */
    readonly open: Readonly<Record<string, boolean | undefined>>;
    readonly view: Readonly<Partial<Record<RowsLaneKind, RowsView>>>;
    readonly list: Readonly<Partial<Record<RowsLaneKind, ListTarget>>>;
    readonly setOpen: (key: string, open: boolean) => void;
    readonly setView: (kind: RowsLaneKind, view: RowsView) => void;
    /** Shows `kind`'s list about `target` */
    readonly openList: (kind: RowsLaneKind, target: ListTarget) => void;
    readonly reset: () => void;
}

export const useCueRowsStore = create<CueRowsState>((set) => ({
    open: {},
    view: {},
    list: {},
    setOpen: (key, open) => set((s) => ({ open: { ...s.open, [key]: open } })),
    setView: (kind, view) =>
        set((s) => ({ view: { ...s.view, [kind]: view } })),
    openList: (kind, target) =>
        set((s) => ({
            view: { ...s.view, [kind]: "list" },
            list: { ...s.list, [kind]: target },
        })),
    reset: () => set({ open: {}, view: {}, list: {} }),
}));
