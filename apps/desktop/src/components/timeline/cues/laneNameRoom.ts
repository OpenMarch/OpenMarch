/**
 * Where a cue lane row's pinned name goes so it hides no bar (docs/timeline/ui.md, UI-31).
 *
 * A row's name is pinned over the start of its row, where the timeline's left edge is. A bar
 * narrower than the name can sit wholly under it, and at the start of the show no scroll brings it
 * out. So the name gives way to short bars:
 *
 * - With the timeline at its start, the name is cut short to end before the first short bar in
 *   its way (`maxWidth`), or, where that leaves too little to read, starts after it (`shift`).
 * - Where the row's start is too full for that, the name is cut to its shortest (`NAME_MIN`): then
 *   only bars that could hide under that short a name are in its way, and it may sit over the
 *   start of a longer one, which shows past it.
 * - Short bars are drawn above the name (`drawsOverName`), so one that scrolls to where the name
 *   is pinned shows over it instead of going out of sight under it.
 *
 * A bar wide enough to show past the name keeps the name over its start as before. Pure.
 */

/** The widest a pinned name gets, in px: its who is cut short to fit */
export const NAME_MAX = 240;
/**
 * The narrowest a name is cut to before it moves past the bar in its way, in px: room for the
 * lane's name, how many it is about and its hide button ("Equipment · 16")
 */
export const NAME_MIN = 128;
/** How much of a bar has to show past a name over its start, in px */
const BAR_SHOWS = 24;
/** The room between a name and a bar beside it, in px */
const NAME_GAP = 4;
/** How far a name moves right at most, in px: past that it is cut to its shortest instead */
const SHIFT_MAX = 240;

export interface BarExtent {
    readonly left: number;
    readonly right: number;
}

export interface NameRoom {
    /** How far right of its pinned place the name starts, in px */
    readonly shift: number;
    /** The widest the name may be, in px */
    readonly maxWidth: number;
    /** Bars narrower than this could hide under the name, and draw above it, in px */
    readonly over: number;
}

/** Whether a bar this wide could sit wholly under the row's name, and so draws above it */
export const drawsOverName = (width: number, room: NameRoom): boolean =>
    width < room.over;

/** A place for a name no wider than `widest` clear of every bar narrower than `over` */
function place(
    bars: readonly BarExtent[],
    inset: number,
    widest: number,
    over: number,
): NameRoom | null {
    const inTheWay = bars
        .filter((bar) => bar.right - bar.left < over)
        .sort((a, b) => a.left - b.left);
    let start = inset;
    for (const bar of inTheWay) {
        if (bar.right <= start) continue;
        const room = bar.left - NAME_GAP - start;
        if (room >= NAME_MIN)
            return {
                shift: start - inset,
                maxWidth: Math.min(widest, room),
                over,
            };
        start = bar.right + NAME_GAP;
        if (start - inset > SHIFT_MAX) return null;
    }
    return { shift: start - inset, maxWidth: widest, over };
}

/**
 * How far right of its pinned place a row's name starts, how wide it may be, and which bars draw
 * above it, so that with the timeline at its start it hides none of `bars`. `inset` is where the
 * name is pinned then, in the row's own px, as the bars' extents are: 0 for a row whose name
 * starts at its left edge (where count 0 is), more for a name set in from it. Where even the
 * shortest name finds no room it stays put, and the short bars draw over it.
 */
export function nameRoom(bars: readonly BarExtent[], inset: number): NameRoom {
    const short = NAME_MIN + BAR_SHOWS;
    return (
        place(bars, inset, NAME_MAX, NAME_MAX) ??
        place(bars, inset, NAME_MIN, short) ?? {
            shift: 0,
            maxWidth: NAME_MIN,
            over: short,
        }
    );
}

/**
 * Whether a row's start is so full of short bars that even the shortest name finds no room
 * (`nameRoom` leaves it where it is). Short bars over the name would then hide it for the whole
 * row, since there are short bars all along it: such a row keeps its name on top instead
 * (docs/timeline/ui.md, UI-33), and its bars come out from under it as the timeline scrolls or
 * zooms in.
 */
export function nameHasNoRoom(
    bars: readonly BarExtent[],
    inset: number,
): boolean {
    return (
        place(bars, inset, NAME_MAX, NAME_MAX) === null &&
        place(bars, inset, NAME_MIN, NAME_MIN + BAR_SHOWS) === null
    );
}

/** A row's room where its name stays on top: no bar draws over it */
export const nameOnTop = (room: NameRoom): NameRoom => ({ ...room, over: 0 });
