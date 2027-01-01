import clsx from "clsx";
import { type ReactNode } from "react";
import { Tip } from "@/components/ui/Tip";
import { CHIP_CLASS } from "./ChipRow";

/** One thing a cue tab can set. In effect for everyone it reaches, it's in the accent color. */
export default function CueChip({
    on,
    disabledReason,
    onPreview,
    onChoose,
    testId,
    lead,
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
    children: ReactNode;
}) {
    return (
        <Tip label={disabledReason}>
            <button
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
}
