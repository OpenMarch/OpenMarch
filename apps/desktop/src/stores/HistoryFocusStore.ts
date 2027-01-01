import { create } from "zustand";
import { getSelectedPage } from "./SelectedPageStore";
import { getSelectedMarchers } from "./SelectedMarchersStore";

/**
 * Where an undo or redo asked to go, kept until that page is in the page list (fork #376). A
 * store rather than hook state, so an undo run outside React still goes there: a mounted
 * `usePerformHistoryAction` (the editor's history keys always are) applies it once the page is
 * listed. The marchers are selected only together with that page. `SelectedPageProvider` drops
 * it when a show opens or closes, so it can't carry into another show.
 */
export interface PendingHistoryFocus {
    readonly pageId: number;
    readonly marcherIds: Set<number> | undefined;
    /**
     * The selected page's box when it was the timeline's window as the action started (#1553). If
     * it still is once the action goes to its page, the same one at a new size or another one, that
     * page's box is selected.
     */
    readonly pageBox?: SelectedPageBox;
    /** What the user had as the action began; a page or selection they choose since wins (#1547) */
    readonly issued?: HistoryIssue;
}

/** A page's box on the timeline, `[start, end)` in spec beats */
export interface SelectedPageBox {
    readonly pageId: number;
    readonly start: number;
    readonly end: number;
}

/** What the user had when an undo or redo was asked for (`issueHistoryAction`) */
export interface HistoryIssue {
    /** `userEscapes` then */
    readonly escapes: number;
    readonly pageId: number | undefined;
    /** The selected marchers' ids, sorted and joined */
    readonly selection: string;
    /** The box an undo or redo had last selected then */
    readonly wentTo: SelectedPageBox | undefined;
}

/** The page box an undo or redo last selected, as big as it was then */
let lastWentTo: SelectedPageBox | undefined;

/** An undo or redo selected this page box. */
export const recordHistoryWentTo = (box: SelectedPageBox): void => {
    lastWentTo = box;
};

/**
 * The box an earlier undo or redo selected after this one was asked for, if one did: in a quick run
 * of them, a later step can be under way before the one ahead of it has selected its page.
 */
export const historyWentToSince = (
    issued: HistoryIssue,
): SelectedPageBox | undefined =>
    lastWentTo === issued.wentTo ? undefined : lastWentTo;

export const useHistoryFocusStore = create<{
    readonly pendingFocus: PendingHistoryFocus | null;
}>(() => ({ pendingFocus: null }));

export const setPendingHistoryFocus = (
    pendingFocus: PendingHistoryFocus | null,
): void =>
    useHistoryFocusStore.setState((state) =>
        state.pendingFocus === pendingFocus ? state : { pendingFocus },
    );

/** A show opens or closes: nothing an undo or redo asked for in another show carries into it. */
export const forgetHistoryFocus = (): void => {
    lastWentTo = undefined;
    setPendingHistoryFocus(null);
};

/** Keys that only change what the next key does: pressing one alone isn't acting yet */
const MODIFIER_KEYS = new Set([
    "Alt",
    "AltGraph",
    "CapsLock",
    "Control",
    "Fn",
    "Meta",
    "Shift",
]);

/**
 * Presses and key presses since the first undo or redo was asked for. Not a lone modifier, and
 * not a held key's repeats: holding Ctrl+Z repeats the undo it began, it doesn't choose anything
 * else. Escape is also counted on its own: it says "not this" even when nothing is selected.
 */
let userInputs = 0;
let userEscapes = 0;
/**
 * `userInputs` when the latest undo or redo was asked for. Input before that led to it (its own
 * press, or an earlier Ctrl+Z in a quick run of them), so it isn't the user choosing something
 * else: that newer undo or redo goes to its own page anyway.
 */
let inputsAtLatestIssue = 0;
let countingUserInputs = false;
const countUserInputs = () => {
    if (countingUserInputs || typeof window === "undefined") return;
    countingUserInputs = true;
    const count = (event: Event) => {
        if (event instanceof KeyboardEvent) {
            if (event.repeat || MODIFIER_KEYS.has(event.key)) return;
            if (event.key === "Escape") userEscapes++;
        }
        userInputs++;
    };
    // In the capture phase, so it is counted before a handler acts on it or stops it
    window.addEventListener("pointerdown", count, true);
    window.addEventListener("keydown", count, true);
};

/** The selected marchers' ids, comparable between two moments */
const selectionKey = () =>
    getSelectedMarchers()
        .map((m) => m.id)
        .sort((a, b) => a - b)
        .join(",");

/**
 * What the user has as an undo or redo is asked for: called when the press is handled (or queued),
 * after the press itself, so that press isn't counted as acting after it.
 */
export const issueHistoryAction = (): HistoryIssue => {
    countUserInputs();
    inputsAtLatestIssue = userInputs;
    return {
        escapes: userEscapes,
        pageId: getSelectedPage()?.id,
        selection: selectionKey(),
        wentTo: lastWentTo,
    };
};

/**
 * Whether the user chose something after the undo or redo was asked for (fork #1547), so their
 * choice wins over the page and marchers the action goes to: they pressed Escape, or they pressed
 * or typed since the latest undo or redo was asked for and the selected page or marchers differ
 * from when this one was. Changes with no input since (the action's own refresh moving the
 * playhead's page, deleted marchers leaving the selection, an earlier undo's page) don't count.
 */
export const userActedSince = (issued: HistoryIssue): boolean =>
    userEscapes > issued.escapes ||
    (userInputs > inputsAtLatestIssue &&
        (getSelectedPage()?.id !== issued.pageId ||
            selectionKey() !== issued.selection));
