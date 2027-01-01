import { create } from "zustand";
import type { CueKind } from "./cueChoice";

/** How long what is added lasts: from its count on, or for some counts and then back */
export type AddTiming = "from" | "for";

/** Which of the two the menu is on: the one chosen there, or else how the counts were marked */
export const addHow = (at: Pick<AddAt, "how" | "length">): AddTiming =>
    at.how ?? (at.length > 1 ? "for" : "from");

/**
 * The counts the row outlines while the menu is open: the ones typed in its box, else the
 * marked ones, or the first of them alone for something that lasts from there on
 */
export const outlinedCounts = (
    at: Pick<AddAt, "how" | "length" | "typed" | "kind">,
): number =>
    at.typed ?? (at.kind !== "facing" && addHow(at) === "from" ? 1 : at.length);

/** The counts "For N counts" starts on when it is chosen after a click marked one count */
export const FOR_COUNTS = 8;

/** A place on screen, in the window's px */
export interface AddAnchor {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

/**
 * The counts marked for adding a cue (docs/timeline/ui.md, UI-40), while the menu that says what
 * happens there is open: whose they are, which counts, and where on screen the menu opens.
 */
export interface AddAt {
    readonly kind: CueKind;
    /** A row's people; null for the selection, as it is when something is picked */
    readonly ids: readonly number[] | null;
    /** The row the counts were marked on, which the lane outlines; null from the toolbar */
    readonly rowKey: string | null;
    /** The first count marked; null for the playhead's own */
    readonly count: number | null;
    /** How many counts are marked, at least 1 */
    readonly length: number;
    /**
     * Whether what is picked lasts from the first count on, or for the marked counts and then
     * back (UI-43): the menu's two-way choice. Left out it follows how the counts were marked
     * (`addHow`): a click is from here on, a drag is for its counts. A facing has no such choice
     */
    readonly how?: AddTiming;
    /**
     * Counts typed in the menu's box ("spin 8") while they are in charge: the heading and the
     * row's outline show these instead of the marked ones (UI-41). Null or left out: the marked
     */
    readonly typed?: number | null;
    /**
     * What the row's people hold on the count clicked, when that is cues a click can pick: the
     * menu's first line picks them (UI-41). Only for one count clicked on what they hold
     */
    readonly covered?: {
        readonly cueIds: readonly number[];
        /** What they hold, as the row says it */
        readonly name: string;
        /** The count it has been held since */
        readonly since: number;
    };
    /** Where the menu opens; null at the toolbar's Add button */
    readonly anchor: AddAnchor | null;
    /**
     * Opened from the + after the picked cue: the next stretch of the same length, where "Same
     * again" writes that cue once more
     */
    readonly again: boolean;
}

interface CueAddState {
    readonly at: AddAt | null;
    /** Marks the counts and opens the menu */
    readonly open: (at: AddAt) => void;
    /**
     * Marks more or fewer counts from the same first count (the menu's stepper, its presets and
     * its number): what is picked is then for those counts
     */
    readonly setLength: (length: number) => void;
    /**
     * The menu's two-way choice. "For" after one count was clicked starts on `FOR_COUNTS`, or
     * on `most` where the show has fewer left
     */
    readonly setHow: (how: AddTiming, most?: number) => void;
    /** The counts typed in the menu's box, or null when none are */
    readonly setTyped: (typed: number | null) => void;
    /** Closes the menu and lets go of the counts */
    readonly close: () => void;
}

/** Not saved: the counts are marked only while the menu is open */
export const useCueAddStore = create<CueAddState>((set) => ({
    at: null,
    open: (at) => set({ at }),
    setLength: (length) =>
        set((s) =>
            s.at
                ? {
                      at: {
                          ...s.at,
                          length: Math.max(1, Math.round(length)),
                          ...(s.at.kind !== "facing" && {
                              how: "for" as const,
                          }),
                          // One count is no longer the count clicked on what they hold
                          covered: undefined,
                      },
                  }
                : s,
        ),
    setHow: (how, most = FOR_COUNTS) =>
        set((s) => {
            if (!s.at || s.at.kind === "facing" || addHow(s.at) === how)
                return s;
            return {
                at: {
                    ...s.at,
                    how,
                    length:
                        how === "for" && s.at.length <= 1
                            ? Math.max(1, Math.min(FOR_COUNTS, most))
                            : s.at.length,
                    covered: how === "for" ? undefined : s.at.covered,
                },
            };
        }),
    setTyped: (typed) =>
        set((s) =>
            s.at && (s.at.typed ?? null) !== typed
                ? { at: { ...s.at, typed } }
                : s,
        ),
    close: () => set((s) => (s.at ? { at: null } : s)),
}));
