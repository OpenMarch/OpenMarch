import { useMemo } from "react";
import { useTranslate } from "@tolgee/react";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { pageCountAt } from "@/timeline/timelineRangeWords";
import { cueCountsWhere } from "./countsWhere";
import { translateTimelineText } from "@/timeline/translateTimelineText";
import { countToSpecBeat } from "./kindRows";
import type { EditorCues } from "./useShowCues";

/**
 * Where some of the show's counts are, in pages and counts as the timeline's ruler numbers them
 * (`cueCountsWhere`): "Page 2, counts 9–18", or "Counts 9–18" where no page names them. `from`
 * is the count a cue is written on and `to` the one it ends on. For the add menu's heading and a
 * picked cue's line (docs/timeline/ui.md, UI-40, UI-43). With `lands`, for a facing change: the
 * count its turn lands on, the one that ends where the change is written, as the Facing lane
 * names its diamond.
 */
export function useCountsWhere(
    show: Pick<EditorCues, "beatIds"> | null,
): (from: number, to: number, lands?: boolean) => string {
    const { t } = useTranslate();
    const beats = useTimingObjects()?.beats;
    const pageBoxes = useTimelineSelectionStore((s) => s.pageBoxes);
    return useMemo(() => {
        const specOf = new Map((beats ?? []).map((b, i) => [b.id, i]));
        const ids = show?.beatIds ?? [];
        return (from, to, lands = false) => {
            const last = Math.max(to, from + 1);
            // A turn is named by the count it lands on, the one that ends where it is written
            const back = lands ? 1 : 0;
            const at = cueCountsWhere(
                countToSpecBeat(from, ids, specOf) - back,
                countToSpecBeat(last, ids, specOf) - back,
                pageBoxes,
            );
            if (at) return translateTimelineText(at);
            return last - from === 1
                ? t("cues.lane.readoutCount", { count: from + 1 })
                : t("cues.rows.counts", { from: from + 1, to: last });
        };
    }, [beats, show, pageBoxes, t]);
}

/**
 * A count's number alone, where there is room for nothing more ("Catch on 10", "Next on 11":
 * docs/timeline/ui.md, UI-43), as the ruler numbers counts. Of the count index a cue is written
 * on or ends on:
 *
 * - `starts`: the first count a cue written there covers, the one `useCountsWhere` names.
 * - `lands`: the count that ends there, as a facing's turn or a toss's catch lands on it.
 *
 * Where no page names the count, it is the count of the show.
 */
export function useCountNumbers(show: Pick<EditorCues, "beatIds"> | null): {
    readonly starts: (count: number) => number;
    readonly lands: (count: number) => number;
} {
    const beats = useTimingObjects()?.beats;
    const pageBoxes = useTimelineSelectionStore((s) => s.pageBoxes);
    return useMemo(() => {
        const specOf = new Map((beats ?? []).map((b, i) => [b.id, i]));
        const ids = show?.beatIds ?? [];
        const at = (count: number) => countToSpecBeat(count, ids, specOf);
        return {
            starts: (count) =>
                pageCountAt(at(count) + 1, pageBoxes)?.count ?? count + 1,
            lands: (count) => pageCountAt(at(count), pageBoxes)?.count ?? count,
        };
    }, [beats, show, pageBoxes]);
}
