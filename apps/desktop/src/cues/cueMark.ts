/**
 * Marking counts on a cue lane's row (docs/timeline/ui.md, UI-40, UI-41): the press that starts it, the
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
 * Whether a press on a block marks counts rather than picking or dragging the block (UI-41).
 *
 * A row's people hold something on nearly every count, so what they hold (a pale block) covers
 * most of a row. Its body is therefore the row's own space: a drag across it marks counts and
 * a click on it opens the add menu on the count clicked, exactly as on a bare stretch of the
 * row, picked or not, with a mouse, a pen or a finger. So a click on a row always means the
 * same thing:
 *
 * - what they hold: its **body** marks counts; its **name** and its **start** (its mark, or the
 *   first few px of its bar) pick it, and drag it;
 * - a move (a toss, a spin, a value held for counts: solid) is picked and dragged by its body;
 * - an edge or a lead-in handle always drags.
 */
export function pressMarks({
    layer,
    mode,
    locked,
}: {
    layer: "held" | "moves";
    /** What of the block was pressed; `name` is a held block's name or start */
    mode: "move" | "start" | "end" | "lead" | "name";
    /** The show plays: nothing is added then */
    locked: boolean;
}): boolean {
    return mode === "move" && layer === "held" && !locked;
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
