import { useMemo } from "react";
import { useTranslate } from "@tolgee/react";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { rangeWhere } from "@/timeline/timelineRangeWords";
import { translateTimelineText } from "@/timeline/translateTimelineText";
import { countToSpecBeat } from "./kindRows";
import type { EditorCues } from "./useShowCues";

/**
 * Where some of the show's counts are, in pages and counts as the field line counts them: "Page
 * 2, counts 9–18", or "Counts 9–18" where no page names them. `from` is the first count and
 * `to` the count after the last. For the add menu's heading (docs/timeline/ui.md, UI-40).
 */
export function useCountsWhere(
    show: Pick<EditorCues, "beatIds"> | null,
): (from: number, to: number) => string {
    const { t } = useTranslate();
    const beats = useTimingObjects()?.beats;
    const pageBoxes = useTimelineSelectionStore((s) => s.pageBoxes);
    return useMemo(() => {
        const specOf = new Map((beats ?? []).map((b, i) => [b.id, i]));
        const ids = show?.beatIds ?? [];
        return (from, to) => {
            const last = Math.max(to, from + 1);
            const at = rangeWhere(
                {
                    start: countToSpecBeat(from, ids, specOf) - 1,
                    end: countToSpecBeat(last, ids, specOf) - 1,
                },
                pageBoxes,
            );
            if (at) return translateTimelineText(at.where);
            return last - from === 1
                ? t("cues.lane.readoutCount", { count: from + 1 })
                : t("cues.rows.counts", { from: from + 1, to: last });
        };
    }, [beats, show, pageBoxes, t]);
}
