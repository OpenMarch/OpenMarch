/** Between two chips, in pixels (`gap-2`) */
const GAP = 2;
/** The row's own padding and border, both sides (`px-6`, 1 px) */
const EDGES = 14;

/**
 * Which chips of these widths go in a row `room` pixels wide: all of them, or as many as fit.
 * The first ones come first, but a wide one that doesn't fit doesn't take the short ones after
 * it along (Rifle, after Double swing flags). The rest are in the add menu the "More…" button
 * after the row opens (docs/timeline/ui.md, UI-41), which has its own room beside the row.
 */
export function chipsThatFit(
    widths: readonly number[],
    room: number,
): boolean[] {
    // Not laid out yet: all of them, until there is a width to fit them to
    if (room === 0) return widths.map(() => true);
    let used = EDGES - GAP;
    return widths.map((width) => {
        // Half a pixel of rounding is no reason to leave one out
        if (used + width + GAP > room + 0.5) return false;
        used += width + GAP;
        return true;
    });
}
