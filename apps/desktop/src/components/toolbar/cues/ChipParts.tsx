/**
 * What a cue tab's chips say beside what they set (docs/timeline/ui.md, UI-35): a legend dot in
 * the color the lanes draw that value's bars in (`LANE_FILL`, the one table), so the row of
 * chips is the lanes' legend. (The numbers of who has what, and their select buttons, went with
 * UI-41: a row's name in the lanes selects its people.)
 */
import clsx from "clsx";
import { LANE_FILL } from "@/cues/laneTones";
import type { LaneTone } from "@/cues/kindRows";

/** The color the lanes draw a value in, as a dot before its name */
export function LegendDot({
    tone,
    testId,
}: {
    tone: LaneTone;
    testId?: string;
}) {
    return (
        <span
            aria-hidden
            data-testid={testId}
            data-tone={tone}
            // The hairline keeps the faint ones (Nothing, a horn) a dot on any ground
            className={clsx(
                "ring-text/25 size-8 shrink-0 rounded-full ring-1 ring-inset",
                LANE_FILL[tone],
            )}
        />
    );
}
