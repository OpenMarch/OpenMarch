import { rangeWhere, type NamedPageBox } from "@/timeline/timelineRangeWords";
import type { TimelineText } from "@/timeline/timelineText";

/**
 * Where a cue's counts are, as the timeline's ruler numbers them (docs/timeline/ui.md, UI-43).
 *
 * A count on the ruler is the stretch that ends on its line: on a page whose box starts on spec
 * beat 32, count 5 is the stretch from beat 36 to beat 37. A cue written on beat `from` that
 * runs to beat `to` covers the counts after `from` up to `to`, so a toss from beat 36 to 42 is
 * "Page 3, counts 5–10": the numbers a drag across it crosses, and the ones Write's banner says
 * for the same stretch (`isolatedTimelineName`). A cue of one count, or with no end of its own,
 * is the count that starts where it is written ("Page 3, count 5"), the first count a drag from
 * the same place names. `null` where no page names the counts.
 *
 * The playhead's readout names a moment, the line between two counts, by the count that has just
 * ended ("ct 4"), so a cue written at the playhead starts on the next count.
 */
export function cueCountsWhere(
    from: number,
    to: number,
    boxes: readonly NamedPageBox[],
): TimelineText | null {
    const at = rangeWhere({ start: from, end: Math.max(to, from + 1) }, boxes);
    return at ? at.where : null;
}
