/**
 * Marking counts on a cue lane's row (docs/timeline/ui.md, UI-40): the press that starts it, the
 * counts a drag covers, and the + after a picked toss or spin. The lane draws from these and
 * the tests read the same answers.
 *
 * Pure.
 */

/** The counts a drag marks: from its first count to the one under the pointer, both included */
export function markedCounts(
    first: number,
    now: number,
    /** How many counts the show has */
    counts: number,
): { from: number; to: number } {
    const last = Math.max(0, counts - 1);
    const a = Math.min(Math.max(Math.round(first), 0), last);
    const b = Math.min(Math.max(Math.round(now), 0), last);
    return { from: Math.min(a, b), to: Math.max(a, b) + 1 };
}

/**
 * Whether a press on a block's body marks counts rather than dragging the block.
 *
 * A row's people hold something on nearly every count, so what they hold (a pale block) covers
 * most of a row: were its body always a drag of its cue, there would be nowhere to mark counts
 * after the first cue. So on a row of the open tab's lane:
 *
 * - what they hold, **not picked**: a drag marks counts, and a click picks it;
 * - what they hold, **picked**: its body drags it to another count, as before, and a click on
 *   it marks the count clicked (`clickAdds`);
 * - a move (a toss, a spin: solid) always drags, picked or not;
 * - an edge or a lead-in handle always drags.
 *
 * A finger never marks by dragging: on a touch screen a drag over a block moves it, as it
 * always has, and a long press on the row's bare space opens the add menu.
 */
export function pressMarks({
    layer,
    picked,
    mode,
    pointerType,
    locked,
}: {
    layer: "held" | "moves";
    picked: boolean;
    /** What of the block was pressed */
    mode: "move" | "start" | "end" | "lead";
    pointerType: string;
    /** The show plays: nothing is added then */
    locked: boolean;
}): boolean {
    return (
        mode === "move" &&
        layer === "held" &&
        !picked &&
        !locked &&
        pointerType !== "touch"
    );
}

/**
 * Whether a click on a block's body opens the add menu on the count clicked: what a row's
 * people hold, **already picked**. The first click on it picks it (`pressMarks`); it covers the
 * row, so a second click is how one count under it is marked. A drag still moves it, a move (a
 * toss, a spin) never opens the menu, and a finger has the long press.
 */
export function clickAdds(press: Parameters<typeof pressMarks>[0]): boolean {
    return (
        press.mode === "move" &&
        press.layer === "held" &&
        press.picked &&
        !press.locked &&
        press.pointerType !== "touch"
    );
}

/**
 * The rows the + after a picked toss or spin is drawn on, of the rows a lane draws: those whose
 * people are exactly the cue's (the row it was added on, and the Selected row when it is of
 * them); with none, the smallest row that holds them all; with none, the first row holding any.
 */
export function plusRows(
    rows: readonly {
        readonly key: string;
        readonly people: readonly number[];
    }[],
    ids: readonly number[],
): string[] {
    if (ids.length === 0) return [];
    const who = new Set(ids);
    const holds = rows.map((row) => ({
        key: row.key,
        size: row.people.length,
        has: row.people.filter((id) => who.has(id)).length,
    }));
    const exact = holds.filter(
        (row) => row.has === who.size && row.size === who.size,
    );
    if (exact.length > 0) return exact.map((row) => row.key);
    const all = holds
        .filter((row) => row.has === who.size)
        .sort((a, b) => a.size - b.size)[0];
    if (all) return [all.key];
    const some = holds.find((row) => row.has > 0);
    return some ? [some.key] : [];
}

/**
 * How many more a + dragged to `count` writes: one for each whole length the pointer has
 * reached into, no more than there is room for. None while it is still on the + itself.
 */
export function draggedCopies({
    end,
    length,
    count,
    room,
}: {
    /** The count the picked run ends on, where the first copy starts */
    end: number;
    /** How long each copy is */
    length: number;
    /** The count under the pointer */
    count: number;
    /** How many copies fit (`RepeatRoom.copies`) */
    room: number;
}): number {
    if (count < end) return 0;
    const reached = Math.floor((count - end) / Math.max(1, length)) + 1;
    return Math.max(0, Math.min(reached, room));
}
