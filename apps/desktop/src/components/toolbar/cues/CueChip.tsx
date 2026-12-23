import clsx from "clsx";
import type { ReactNode } from "react";
import { Tip } from "@/components/ui/Tip";
import { CHIP_CLASS } from "./ChipRow";

/** One thing a cue tab can set. In effect for everyone it reaches, it's in the accent color. */
export default function CueChip({
    on,
    disabledReason,
    onPreview,
    onChoose,
    testId,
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
                    disabledReason && "cursor-not-allowed opacity-50",
                    on
                        ? "bg-accent/15 text-accent"
                        : !disabledReason && "hover:bg-text/10",
                )}
            >
                {children}
            </button>
        </Tip>
    );
}
