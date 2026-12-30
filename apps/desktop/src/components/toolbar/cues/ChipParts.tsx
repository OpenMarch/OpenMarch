/**
 * What a cue tab's chips say about a count (docs/timeline/ui.md, UI-35), beside what they set:
 *
 * - **A legend dot** in the color the lanes draw that value's bars in (`LANE_FILL`, the one
 *   table), so the row of chips is the lanes' legend. Always there.
 * - **How many have it** on the playhead's count, while the people the tab is about are split
 *   between values. The number is a button of its own on the chip's end, with a line between
 *   and its own fill and hover: it selects those performers, and never sets anything.
 */
import clsx from "clsx";
import { Tip } from "@/components/ui/Tip";
import { LANE_FILL } from "@/cues/laneTones";
import type { LaneTone } from "@/cues/kindRows";
import { activeFieldEditor } from "@/field/editor/activeFieldEditor";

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

/**
 * A chip with a count: the chip and its number side by side as one pill. The chip inside drops
 * its own right end (`SPLIT_MAIN_CLASS`) so the number closes the pill.
 */
export const SPLIT_SHELL_CLASS = "flex shrink-0 items-stretch";
/** The chip's part of a split pill: square where the number joins it */
export const SPLIT_MAIN_CLASS = "touch:h-44 rounded-r-none pr-6";

/** The number's own text, in the row and in the ruler that measures it */
const COUNT_TEXT_CLASS = "text-body font-medium tabular-nums";

/**
 * The count as the row's ruler measures it (`ChipRow`): inside a whole chip's padding and gap it
 * is as wide as the number's button adds to a chip (its line, its padding and its digits; on a
 * touch screen never under the 44 px a finger needs).
 */
export function CountRuler({ count }: { count: number }) {
    return (
        <span className={clsx(COUNT_TEXT_CLASS, "touch:min-w-34 pl-5")}>
            {count}
        </span>
    );
}

/**
 * How many have a value, as the button that selects them: "12", named "Select the 12 with Flag".
 * It always replaces the selection. There is no adding with Shift, as the who panel has: the
 * people a count is of are always some of the selected already (or nobody is selected), so
 * adding them would change nothing. Never disabled by what disables its chip: with nobody
 * selected a chip can't set anything, and its number is how its performers get selected.
 */
export interface ChipCountProps {
    /** Who has it: the performers it selects */
    readonly ids: readonly number[];
    /** What it does, in words: its tooltip and its name */
    readonly label: string;
    readonly testId?: string;
}

export function ChipCount({
    ids,
    label,
    testId,
    onKeyboardSelect,
}: ChipCountProps & {
    /**
     * After Enter or Space selected them. The number is gone once they are the selection, and
     * the focus with it, so the chip takes the focus back
     */
    onKeyboardSelect?: () => void;
}) {
    return (
        <Tip label={label}>
            <button
                type="button"
                data-testid={testId}
                data-count={ids.length}
                aria-label={label}
                onClick={(event) => {
                    activeFieldEditor()?.select([...ids]);
                    // A click from the keyboard has no press behind it
                    if (event.detail === 0) onKeyboardSelect?.();
                }}
                className={clsx(
                    COUNT_TEXT_CLASS,
                    "border-stroke bg-text/8 text-text hover:bg-accent hover:text-text-invert focus-visible:ring-accent touch:h-44 touch:min-w-44 flex h-26 shrink-0 items-center justify-center rounded-r-full border-l pr-8 pl-6 outline-hidden duration-150 ease-out focus-visible:ring-2",
                )}
            >
                {ids.length}
            </button>
        </Tip>
    );
}
