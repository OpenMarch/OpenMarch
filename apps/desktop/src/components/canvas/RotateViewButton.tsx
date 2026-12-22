import { ArrowClockwiseIcon } from "@phosphor-icons/react";
import { useTranslate } from "@tolgee/react";
import clsx from "clsx";
import {
    ShortcutTooltip,
    TransportTooltipProvider,
} from "@/components/timeline/ShortcutTooltip";
import { useFieldViewTurns, VIEW_FROM_KEYS } from "@/field/fieldViewTurns";
import { runAction } from "@/shortcuts/registry";

/**
 * Rotate field view: turns the field a quarter turn clockwise on screen, or back with Shift
 * (`fieldViewTurns.ts`). Twice is the performers' view. Sits in the zoom box beside the zoom slider,
 * with the other controls that move the view, and is lit while the field is turned. The tooltip says where it's
 * seen from. The View menu and the palette run the same actions.
 */
export default function RotateViewButton({
    className,
    disabled = false,
}: {
    /** The zoom row's button look, without a text color: lit, it's the accent */
    className: string;
    disabled?: boolean;
}) {
    const { t } = useTranslate();
    const turns = useFieldViewTurns();
    return (
        <TransportTooltipProvider>
            <ShortcutTooltip
                label={t("fieldDisplay.rotateView")}
                hint={
                    <>
                        {t(VIEW_FROM_KEYS[turns])}
                        <br />
                        {t("fieldDisplay.rotateViewHint")}
                    </>
                }
                action="rotateFieldViewClockwise"
                side="top"
            >
                <button
                    type="button"
                    aria-label={t("fieldDisplay.rotateView")}
                    data-testid="field-rotate-view"
                    data-turns={turns}
                    disabled={disabled}
                    onClick={(event) =>
                        runAction(
                            event.shiftKey
                                ? "rotateFieldViewCounterclockwise"
                                : "rotateFieldViewClockwise",
                        )
                    }
                    className={clsx(
                        className,
                        turns !== 0 ? "text-accent bg-fg-2" : "text-text",
                    )}
                >
                    <ArrowClockwiseIcon
                        size={14}
                        weight="bold"
                        className="touch:size-24"
                    />
                </button>
            </ShortcutTooltip>
        </TransportTooltipProvider>
    );
}
