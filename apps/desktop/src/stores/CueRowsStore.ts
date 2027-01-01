/**
 * What the user has done to the cue lanes' rows this session (docs/timeline/ui.md, UI-39): which
 * families and the Groups row they opened or closed, which lanes show the exact-moves list in
 * place of their rows, whose moves each list is about, and which lanes stay in view in Animate
 * while another kind's tab is open (UI-41). Not saved: a new session starts with the families open
 * or closed by the show's size (`familiesStartOpen`), and with only the open tab's lane.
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
    /** The cue lanes kept in view in Animate while their tab isn't the open one, by lane id */
    readonly pinned: Readonly<Record<string, boolean | undefined>>;
    readonly setPinned: (lane: string, pinned: boolean) => void;
    /**
     * Whether the whole show fits in the timeline's view at its zoom, as the open lane last
     * measured it: the whole-show map is left out while it does (UI-41)
     */
    readonly fits: boolean;
    readonly setFits: (fits: boolean) => void;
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
    pinned: {},
    fits: false,
    setFits: (fits) => set((s) => (s.fits === fits ? s : { fits })),
    setPinned: (lane, pinned) =>
        set((s) => ({ pinned: { ...s.pinned, [lane]: pinned } })),
    setOpen: (key, open) => set((s) => ({ open: { ...s.open, [key]: open } })),
    setView: (kind, view) =>
        set((s) => ({ view: { ...s.view, [kind]: view } })),
    openList: (kind, target) =>
        set((s) => ({
            view: { ...s.view, [kind]: "list" },
            list: { ...s.list, [kind]: target },
        })),
    reset: () => set({ open: {}, view: {}, list: {}, pinned: {} }),
}));
