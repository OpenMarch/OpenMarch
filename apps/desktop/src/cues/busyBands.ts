/**
 * A cue row never draws more than fits (docs/timeline/ui.md, UI-33). Where the things in a row
 * (bars, marks, diamonds) start too close together to tell apart or press, that stretch is one
 * **busy band** instead: a strip drawn darker where more changes, which says how many changes it
 * holds and zooms the timeline in when clicked. Things with room are drawn as they always were,
 * beside the bands, so a show with few cues has none.
 *
 * - Two neighbors in a row run together when the second starts less than the minimum spacing
 *   after the first (`BUSY_MIN_PX`; `BUSY_TURN_PX` in a Facing row, whose turns carry a diamond and
 *   a tab). A mark or diamond that stands for three or more cues on its count is already three
 *   things in no room, so it needs more on both sides (`BUSY_STACK_PX`).
 * - A run that holds at least `BUSY_RUN` changes (counts where something starts) is a band. Fewer
 *   stay as they are.
 * - In a row of bars, a run's last bar that is itself wide enough stays a bar: the band ends where
 *   it starts.
 *
 * Pure, in pixels along the row, so the lanes and their tests read the same answers.
 */

/** Which layout's spacing applies: a finger needs more room than a mouse */
export type BusyLayout = "mouse" | "touch";

/** The least room between the starts of two neighbors before they run together, in px */
export const BUSY_MIN_PX = { mouse: 14, touch: 28 } as const;
/** The same in a Facing row: a turn has a diamond and a tab to press as well as its bar */
export const BUSY_TURN_PX = { mouse: 28, touch: 44 } as const;
/** The room a mark or diamond needs when it stands for `BUSY_STACK` or more cues on one count */
export const BUSY_STACK_PX = { mouse: 42, touch: 56 } as const;
/** How many cues on one count make a mark or a diamond a stack */
export const BUSY_STACK = 3;
/** How many changes a run needs to be drawn as a band */
export const BUSY_RUN = 3;
/** The room a click on a band zooms each change to, in px: enough for a bar with its name */
export const BUSY_OPEN_PX = 48;
/**
 * The same for a band in a Facing row: a turn's diamond and tab take some of its bar, and this
 * leaves room for the angle it holds ("90°")
 */
export const BUSY_TURN_OPEN_PX = 64;

export interface BusySpacing {
    /** The least room between two starts, in px */
    readonly min: number;
    /** The same where either holds `BUSY_STACK` or more cues */
    readonly stack: number;
}

/** A row's spacing in a layout: `turns` for a Facing row */
export const busySpacing = (
    layout: BusyLayout,
    turns = false,
): BusySpacing => ({
    min: (turns ? BUSY_TURN_PX : BUSY_MIN_PX)[layout],
    stack: Math.max(BUSY_STACK_PX[layout], BUSY_TURN_PX[layout]),
});

/** One thing a row draws: a bar, a mark or a diamond */
export interface BusyItem {
    /** Where it starts and ends along the row, in px; a mark or diamond starts and ends in place */
    readonly left: number;
    readonly right: number;
    /** The count it starts on */
    readonly count: number;
    /** How many cues it stands for: 1 for a bar, a mark's or a diamond's cues on its count */
    readonly cues: number;
}

/** A run of a row's items drawn as one band: `items[first]` to `items[last]` */
export interface BusyBand {
    readonly first: number;
    readonly last: number;
    readonly left: number;
    readonly right: number;
    /** The counts in it where something starts, each once */
    readonly changes: number;
    /** The cues in it */
    readonly cues: number;
    /** Its first and last change */
    readonly fromCount: number;
    readonly toCount: number;
}

const needOf = (a: BusyItem, b: BusyItem, spacing: BusySpacing) =>
    a.cues >= BUSY_STACK || b.cues >= BUSY_STACK ? spacing.stack : spacing.min;

/**
 * The bands of a row. `items` are in order of `left`. With `bars`, a run's last item wide enough
 * to stand alone stays out of its band.
 */
export function busyBands(
    items: readonly BusyItem[],
    spacing: BusySpacing,
    { bars = false }: { bars?: boolean } = {},
): BusyBand[] {
    const bands: BusyBand[] = [];
    let first = 0;
    while (first < items.length) {
        let last = first;
        while (
            last + 1 < items.length &&
            items[last + 1]!.left - items[last]!.left <
                needOf(items[last]!, items[last + 1]!, spacing)
        )
            last++;
        const end = last;
        // A bar with room of its own ends the run without joining it
        if (
            bars &&
            last > first &&
            items[last]!.right - items[last]!.left >= spacing.min
        )
            last--;
        let changes = 0;
        let cues = 0;
        let right = -Infinity;
        let count: number | null = null;
        for (let i = first; i <= last; i++) {
            const item = items[i]!;
            if (item.count !== count) changes++;
            count = item.count;
            cues += item.cues;
            if (item.right > right) right = item.right;
        }
        if (changes >= BUSY_RUN) {
            // Never over what follows it in the row
            const next = items[last + 1];
            bands.push({
                first,
                last,
                left: items[first]!.left,
                right: next ? Math.min(right, next.left) : right,
                changes,
                cues,
                fromCount: items[first]!.count,
                toCount: items[last]!.count,
            });
        }
        first = end + 1;
    }
    return bands;
}

/** For each item, the band it is in (an index into `bands`), or -1 where it is drawn itself */
export function bandOfItems(
    count: number,
    bands: readonly BusyBand[],
): Int32Array {
    const of = new Int32Array(count).fill(-1);
    bands.forEach((band, b) => {
        for (let i = band.first; i <= band.last; i++) of[i] = b;
    });
    return of;
}

/** The first index in `items` (in order of `left`) whose `left` is at or past `x` */
export function firstAtOrAfter(
    items: readonly { readonly left: number }[],
    x: number,
): number {
    let lo = 0;
    let hi = items.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (items[mid]!.left < x) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}

/** How dark a stretch of a band is drawn: 1 (just too close) to `BUSY_LEVELS` (packed) */
export const BUSY_LEVELS = 4;
/** A stretch is drawn no narrower than this, in px, so a long band is a few hundred at most */
const STRETCH_MIN_PX = 6;

/** How many times closer than the spacing allows, as a level */
const levelOf = (load: number) =>
    load < 2 ? 1 : load < 4 ? 2 : load < 12 ? 3 : BUSY_LEVELS;

/** A stretch of a band at one level, in px from the band's left */
export interface BusyStretch {
    readonly from: number;
    readonly to: number;
    readonly level: number;
}

/**
 * How dark a band is along the part of it between `from` and `to` (px along the row, what is in
 * view): each item's cues over the room to the next one, against what the spacing allows, as
 * stretches of one level. Neighbors at one level are one stretch, so an even band is one.
 */
export function busyStretches(
    items: readonly BusyItem[],
    band: BusyBand,
    spacing: BusySpacing,
    from: number,
    to: number,
): BusyStretch[] {
    const out: BusyStretch[] = [];
    const lo = Math.max(band.left, from);
    const hi = Math.min(band.right, to);
    if (hi <= lo) return out;
    // The item whose stretch holds `lo`: the last one starting at or before it
    let i = Math.max(
        band.first,
        Math.min(band.last, firstAtOrAfter(items, lo + 1e-9) - 1),
    );
    let before = 1;
    while (i <= band.last) {
        const item = items[i]!;
        if (item.left >= hi) break;
        // Items on one count share their room
        let cues = item.cues;
        let j = i;
        while (j < band.last && items[j + 1]!.left - item.left < 0.5)
            cues += items[++j]!.cues;
        const next = j < band.last ? items[j + 1]!.left : band.right;
        const room = next - item.left;
        // A last mark or diamond has no room of its own: it is as dense as the one before
        const level =
            room >= 0.5 ? levelOf((cues * spacing.min) / room) : before;
        before = level;
        const start = Math.max(item.left, lo) - band.left;
        const end = Math.max(start, Math.min(next, hi) - band.left);
        const open = out[out.length - 1];
        if (open && open.level === level)
            out[out.length - 1] = { ...open, to: end };
        else if (open && open.to - open.from < STRETCH_MIN_PX)
            // Too narrow to see: it joins what follows, at the darker of the two
            out[out.length - 1] = {
                from: open.from,
                to: end,
                level: Math.max(open.level, level),
            };
        else out.push({ from: start, to: end, level });
        i = j + 1;
    }
    return out;
}

/**
 * How far a click on a band at `x` (px along the row) zooms in, as a factor of the zoom now: until
 * the changes there (the nearest one and the two either side) each have `open` px
 * (`BUSY_OPEN_PX`), or the room their own spacing asks for where that is more. At least 1.
 */
export function busyZoom(
    items: readonly BusyItem[],
    band: BusyBand,
    spacing: BusySpacing,
    x: number,
    open: number = BUSY_OPEN_PX,
): number {
    // The change the click is on: the last item starting at or before it
    const at = Math.max(
        band.first,
        Math.min(band.last, firstAtOrAfter(items, x + 1e-9) - 1),
    );
    let factor = 1;
    const reach = 2;
    // Walk out over `reach` changes each way; items on one count have no room between them to open
    const widen = (i: number) => {
        const a = items[i];
        const b = items[i + 1];
        if (!a || !b || i < band.first || i >= band.last) return false;
        const gap = b.left - a.left;
        if (gap < 0.5) return false;
        const want = Math.max(open, needOf(a, b, spacing) + 1);
        factor = Math.max(factor, want / gap);
        return true;
    };
    let seen = 0;
    for (let i = at; i < band.last && seen < reach; i++) if (widen(i)) seen++;
    seen = 0;
    for (let i = at - 1; i >= band.first && seen < reach; i--)
        if (widen(i)) seen++;
    return factor;
}

/** A row laid out: its items in order of `left`, its bands, and which band holds each item */
export interface BusyRow {
    readonly items: readonly BusyItem[];
    readonly bands: readonly BusyBand[];
    /** For each item, the index of the band it is in, or -1 where it is drawn itself */
    readonly bandOf: Int32Array;
    /** For each item, the furthest right any item up to and including it reaches, in px */
    readonly reach: Float64Array;
}

/** Lays a row out: `items` in order of `left` (`busyBands`) */
export function busyRow(
    items: readonly BusyItem[],
    spacing: BusySpacing,
    options: { bars?: boolean } = {},
): BusyRow {
    const bands = busyBands(items, spacing, options);
    const reach = new Float64Array(items.length);
    let furthest = -Infinity;
    items.forEach((item, i) => {
        if (item.right > furthest) furthest = item.right;
        reach[i] = furthest;
    });
    return { items, bands, bandOf: bandOfItems(items.length, bands), reach };
}

/**
 * The items of a row that can reach into `[left, right]`, as indices `[from, to)`: none before
 * `from` reaches as far as `left`, none from `to` on starts by `right`. An item between the two
 * may still end before `left`.
 */
export function itemsInView(
    row: BusyRow,
    left: number,
    right: number,
): readonly [number, number] {
    let lo = 0;
    let hi = row.items.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (row.reach[mid]! < left) lo = mid + 1;
        else hi = mid;
    }
    return [lo, Math.max(lo, firstAtOrAfter(row.items, right + 1e-9))];
}

/** Whether anything in a row reaches into the open stretch between `left` and `right` */
export function reachesInto(
    row: BusyRow,
    left: number,
    right: number,
): boolean {
    const before = firstAtOrAfter(row.items, right);
    return before > 0 && row.reach[before - 1]! > left;
}
