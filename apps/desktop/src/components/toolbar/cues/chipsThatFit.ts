/** Between two chips, in pixels (`gap-2`) */
const GAP = 2;
/** The row's own padding and border, both sides (`px-6`, 1 px) */
const EDGES = 14;
/** The most the More chip takes (`max-w-112`) */
const MORE = 112;

/**
 * Which chips of these widths go in a row `room` pixels wide: all of them, or as many as leave
 * room for the More chip that holds the rest. The first ones come first, but a wide one that
 * doesn't fit doesn't take the short ones after it along (Rifle, after Double swing flags).
 */
export function chipsThatFit(
    widths: readonly number[],
    room: number,
): boolean[] {
    const total = widths.reduce((sum, width) => sum + width + GAP, -GAP);
    // Not laid out yet, or room for all; half a pixel of rounding is no reason to fold one away
    if (room === 0 || total + EDGES <= room + 0.5)
        return widths.map(() => true);
    let used = EDGES + MORE;
    return widths.map((width) => {
        if (used + width + GAP > room) return false;
        used += width + GAP;
        return true;
    });
}
