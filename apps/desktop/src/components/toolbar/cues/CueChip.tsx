import clsx from "clsx";
import { useRef, type ReactNode } from "react";
import { Tip } from "@/components/ui/Tip";
import { CHIP_CLASS } from "./ChipRow";
import {
    ChipCount,
    SPLIT_MAIN_CLASS,
    SPLIT_SHELL_CLASS,
    type ChipCountProps,
} from "./ChipParts";

/**
 * One thing a cue tab can set. In effect for everyone it reaches, it's in the accent color.
 *
 * `count` is the number on its end while the people the tab is about are split between values
 * (docs/timeline/ui.md, UI-35): a button of its own (`ChipCount`) that selects who has this one.
 * The two share one pill, and the chip still sets the value as it always did.
 */
export default function CueChip({
    on,
    disabledReason,
    onPreview,
    onChoose,
    testId,
    lead,
    count,
    children,
}: {
    /** Already what they do there */
    on: boolean;
    /** Why it can't be chosen now; it's greyed out and says so */
    disabledReason?: string;
    /** Pointed at (or focused) and left: the field previews it meanwhile */
    onPreview: (on: boolean) => void;
    onChoose: () => void;
    testId?: string;
    /**
     * Before its name: the legend dot (`LegendDot`). It keeps its color while the chip is greyed
     * out, since it says what the lanes' bars mean whether or not anything can be set
     */
    lead?: ReactNode;
    /** Who has it, for its number (`ChipCount`), or null while there's no count */
    count?: ChipCountProps | null;
    children: ReactNode;
}) {
    const button = useRef<HTMLButtonElement>(null);
    const chip = (
        <Tip label={disabledReason}>
            <button
                ref={button}
                type="button"
                data-testid={testId}
                aria-pressed={on}
                aria-disabled={disabledReason ? true : undefined}
                onPointerEnter={() => onPreview(true)}
                onPointerLeave={() => onPreview(false)}
                onFocus={() => onPreview(true)}
                onBlur={() => onPreview(false)}
                onClick={() => {
                    if (!disabledReason) onChoose();
                }}
                className={clsx(
                    CHIP_CLASS,
                    count && SPLIT_MAIN_CLASS,
                    disabledReason && "cursor-not-allowed",
                    on
                        ? // Greyed out, its fill is half as strong, as its name is
                          disabledReason
                            ? "bg-accent/8 text-accent"
                            : "bg-accent/15 text-accent"
                        : !disabledReason && "hover:bg-text/10",
                )}
            >
                {lead}
                <span
                    className={clsx(
                        "flex items-center gap-6",
                        disabledReason && "opacity-50",
                    )}
                >
                    {children}
                </span>
            </button>
        </Tip>
    );
    if (!count) return chip;
    return (
        <span className={SPLIT_SHELL_CLASS}>
            {chip}
            <ChipCount
                {...count}
                // Once the number has gone and the chip is drawn again without it
                onKeyboardSelect={() =>
                    requestAnimationFrame(() => button.current?.focus())
                }
            />
        </span>
    );
}
