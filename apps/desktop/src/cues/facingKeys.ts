/**
 * The Facing lane's keyframe row from the keyboard (fork #1381): one Tab stop whose arrows go
 * from diamond to diamond (roving focus, as the ARIA Authoring Practices' listbox), Alt+arrows to
 * move a diamond a count, and a typed count to move it anywhere (as a dope sheet moves keys by a
 * typed value). Pure: no React, stores or Tolgee.
 */
import { create } from "zustand";
import type { FacingKey } from "./facing";

/**
 * Where focus goes from diamond `index` of `length` on `key`: the arrows step, Home and End jump
 * to the ends. Null for any other key, and at an end the arrows stay put (no wrap, as a timeline
 * has a start and an end).
 */
export function rovingIndex(
    key: string,
    index: number,
    length: number,
): number | null {
    if (length === 0) return null;
    switch (key) {
        case "ArrowLeft":
            return Math.max(0, index - 1);
        case "ArrowRight":
            return Math.min(length - 1, index + 1);
        case "Home":
            return 0;
        case "End":
            return length - 1;
        default:
            return null;
    }
}

/**
 * Whether a diamond reads as selected: everyone who changes facing there is selected. With
 * nobody selected, none is.
 */
export function keyIsSelected(
    key: Pick<FacingKey, "marcherIds">,
    selected: ReadonlySet<number>,
): boolean {
    return (
        selected.size > 0 &&
        key.marcherIds.length > 0 &&
        key.marcherIds.every((id) => selected.has(id))
    );
}

/**
 * The cues a diamond's keyboard edits move (Alt+arrows, Move to count…): with some of its groups
 * selected whole and others not, only those groups, as the selection leads edits elsewhere in the
 * lane (#1318); otherwise all of them, as dragging it moves them (the simulated users' finding,
 * #1381: keyboard users selected one group and expected the diamond's keys to move only them).
 */
export function cuesToMove<C extends { marcherIds: readonly number[] }>(
    cues: readonly C[],
    selected: ReadonlySet<number>,
): readonly C[] {
    const whole = cues.filter(
        (c) =>
            c.marcherIds.length > 0 &&
            c.marcherIds.every((id) => selected.has(id)),
    );
    return whole.length > 0 && whole.length < cues.length ? whole : cues;
}

/** The diamond that has any of `cueIds` on it now (where a moved keyframe went), or undefined */
export function keyWithCues<K extends Pick<FacingKey, "cueIds">>(
    keys: readonly K[],
    cueIds: readonly number[] | null,
): K | undefined {
    if (!cueIds || cueIds.length === 0) return undefined;
    return keys.find((k) => k.cueIds.some((id) => cueIds.includes(id)));
}

/** A page's count, as a page and count are typed ("3.2", "p3 c2", "page 3 count 2") */
export type PageCountOf = (page: string, count: number) => number | null;

/**
 * The count a typed answer to "Move to count" names, from count `from`, among counts 1 to `last`:
 *
 * - "35": count 35 of the show;
 * - "+2" or "-2" (or "−2"): two counts later or earlier than now;
 * - "3.2", "3:2", "p3 c2" or "page 3 count 2": page 3's count 2 (`pageCount`).
 *
 * Case and spaces don't matter. Null when it names no count in the show.
 */
export function parseMoveCount(
    text: string,
    {
        from,
        last,
        pageCount,
    }: { from: number; last: number; pageCount: PageCountOf },
): number | null {
    const typed = text.trim().toLowerCase().replace(/[−–]/g, "-");
    if (!typed) return null;
    const inShow = (count: number | null) =>
        count !== null && Number.isInteger(count) && count >= 1 && count <= last
            ? count
            : null;
    const relative = typed.match(/^([+-])\s*(\d+)$/);
    if (relative)
        return inShow(
            from + (relative[1] === "-" ? -1 : 1) * Number(relative[2]),
        );
    if (/^\d+$/.test(typed)) return inShow(Number(typed));
    const dotted = typed.match(
        /^(?:(?:page|pg|p)\s*)?([0-9a-z]+)\s*[.:]\s*(\d+)$/,
    );
    const worded = typed.match(
        /^(?:page|pg|p)\s*([0-9a-z]+)\s*,?\s*(?:count|ct|c)\s*(\d+)$/,
    );
    const page = dotted ?? worded;
    if (page) return inShow(pageCount(page[1]!, Number(page[2])));
    return null;
}

/** Count `from` moved by `delta`, kept within counts 1 to `last` (a drag stops at the ends too) */
export function nudgedCount(from: number, delta: number, last: number): number {
    return Math.min(last, Math.max(1, from + delta));
}

/**
 * The keyframe the Facing lane's keyframe commands act on (Move to count…, Move a count earlier
 * or later): the cues on the diamond last focused, clicked or opened, by id, so it follows them
 * when they move. A click on a group's bar, or on empty lane space, clears it, and the commands
 * then act on the picked cue. Not saved.
 */
interface FacingKeyState {
    readonly cueIds: readonly number[] | null;
    /** The Move to count field is open on it (or on the picked cue's diamond) */
    readonly moveOpen: boolean;
    readonly target: (cueIds: readonly number[] | null) => void;
    readonly openMove: () => void;
    readonly closeMove: () => void;
}

export const useFacingKeyStore = create<FacingKeyState>((set) => ({
    cueIds: null,
    moveOpen: false,
    target: (cueIds) =>
        set((s) =>
            s.cueIds === cueIds ||
            (s.cueIds !== null &&
                cueIds !== null &&
                s.cueIds.join() === cueIds.join())
                ? s
                : { cueIds },
        ),
    openMove: () => set({ moveOpen: true }),
    closeMove: () => set({ moveOpen: false }),
}));
