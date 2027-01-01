/**
 * The whole-show map above a lane's rows (docs/timeline/ui.md, UI-39): the pages as stretches of
 * counts, which the map draws one cell each and the exact-moves list heads its lines with. What
 * happens in a cell is `mapLevels` (`consolidate/`), read off the same descriptions the rows
 * draw.
 */
import type { MapLevel } from "../consolidate";

/** A page as a stretch of the compile's counts, `[from, to)` */
export interface CountSpan {
    readonly from: number;
    readonly to: number;
    /** The page's name ("12", "12A"); none for counts no page names */
    readonly name?: string;
}

/**
 * How strong each level draws, of the text color: nothing, together, in groups, a ripple or many.
 * Quiet on purpose (UI-41): in the accent and at full strength the map read as a row of cues.
 */
export const MAP_ALPHA: Readonly<Record<MapLevel, number>> = {
    0: 0,
    1: 0.14,
    2: 0.28,
    3: 0.45,
};

/** How many counts an unnamed stretch gets where the show has no pages to go by */
const PLAIN_SPAN = 16;

/**
 * The show's pages in counts, as the timeline's ruler numbers them (`cueCountsWhere`, UI-43). A
 * page box is a stretch of timeline beats from `start` to `end`; count `c` is written on beat
 * `beatOf(c)` and covers the ruler's count after it, so a page's counts are those written in
 * `[start, end)`: the one written on its flag is its count 1. Counts no page holds (before the
 * first box, after the last) get unnamed spans, so the spans always cover `[0, counts)` in order.
 */
export function pageSpans(
    boxes: readonly {
        readonly start: number;
        readonly end: number;
        readonly name?: string;
    }[],
    beatOf: (count: number) => number,
    counts: number,
): CountSpan[] {
    /** The first count written on `beat` or after it */
    const firstFrom = (beat: number) => {
        let lo = 0;
        let hi = counts;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (beatOf(mid) >= beat) hi = mid;
            else lo = mid + 1;
        }
        return lo;
    };
    const out: CountSpan[] = [];
    let covered = 0;
    const fill = (to: number) => {
        while (covered < to) {
            const end = Math.min(to, covered + PLAIN_SPAN);
            out.push({ from: covered, to: end });
            covered = end;
        }
    };
    for (const box of [...boxes].sort((a, b) => a.start - b.start)) {
        const from = Math.max(firstFrom(box.start), covered);
        const to = firstFrom(box.end);
        if (to <= from) continue;
        fill(from);
        out.push(
            box.name === undefined
                ? { from, to }
                : { from, to, name: box.name },
        );
        covered = to;
    }
    fill(counts);
    return out;
}

/** The span holding `count`: the last one starting at or before it. -1 with no spans */
export function spanAt(spans: readonly CountSpan[], count: number): number {
    let lo = 0;
    let hi = spans.length - 1;
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (spans[mid]!.from <= count) lo = mid;
        else hi = mid - 1;
    }
    return spans.length === 0 ? -1 : lo;
}
