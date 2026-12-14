import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Button, LongPressBubble } from "@openmarch/ui";
import { T, useTranslate } from "@tolgee/react";
import clsx from "clsx";
import { Tip } from "@/components/ui/Tip";
import { REFUSED_PRESS_MS } from "@/shortcuts/ActionButton";
import { useIsTouchMode } from "@/stores/InputModeStore";

interface NewShowNavigationButtonsProps {
    isFirstStep: boolean;
    isLastStep: boolean;
    canGoNext: boolean;
    canGoBack: boolean;
    canSkip?: boolean;
    isCompleting?: boolean;
    /** Why Next (or Create) can't go on yet, already translated */
    blockedReason?: string;
    /**
     * Goes up each time Enter is refused: Next lights up and shows its reason for a moment,
     * instead of nothing happening
     */
    refusedEnterCount?: number;
    onBack: () => void;
    onNext: () => void;
    onComplete: () => void;
    onSkip?: () => void;
}

export default function NewShowNavigationButtons({
    isFirstStep,
    isLastStep,
    canGoNext,
    canGoBack,
    canSkip = false,
    isCompleting = false,
    blockedReason,
    refusedEnterCount = 0,
    onBack,
    onNext,
    onComplete,
    onSkip,
}: NewShowNavigationButtonsProps) {
    const { t } = useTranslate();
    const isTouch = useIsTouchMode();
    const reasonId = useId();
    const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
    const [reasonOpen, setReasonOpen] = useState(false);
    const [flash, setFlash] = useState(false);
    // What opened the reason: a press on Next (then Escape is the bubble's) or a refused Enter
    // (then Escape still does what it does)
    const openedBy = useRef<"press" | "key">("press");
    // What a screen reader hears on a refused Enter: the bubble beside Next isn't read out, and
    // focus stays in the field. A trailing no-break space alternates so the same reason twice
    // is a change, and is read out again
    const [announcement, setAnnouncement] = useState("");
    // A reason only while Next is greyed out for one: busy (making the file) has none to give
    const reason = !canGoNext && !isCompleting ? blockedReason : undefined;
    const closeReason = useCallback(() => {
        setReasonOpen(false);
        setFlash(false);
    }, []);

    // A refused Enter: Next lights up and says why, then fades
    useEffect(() => {
        if (refusedEnterCount === 0 || !reason) return;
        openedBy.current = "key";
        setFlash(true);
        setReasonOpen(true);
        setAnnouncement((previous) =>
            previous === reason ? `${reason}\u00a0` : reason,
        );
        const timer = setTimeout(closeReason, REFUSED_PRESS_MS);
        return () => clearTimeout(timer);
        // Only a new refusal starts it, not the reason changing under it
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [refusedEnterCount]);
    // It goes as soon as Next can go on
    useEffect(() => {
        if (reason) return;
        closeReason();
        setAnnouncement("");
    }, [reason, closeReason]);
    // Escape closes a reason a press opened, and nothing else: the dialog must not close (or
    // ask to discard the show) under it. The capture phase runs before the dialog's own Escape.
    // As ActionButton does
    useEffect(() => {
        if (!reasonOpen) return;
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            if (openedBy.current === "press") event.stopPropagation();
            closeReason();
        };
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
    }, [reasonOpen, closeReason]);

    const primaryLabel = t(
        isLastStep ? "launchpage.newShow.create" : "launchpage.newShow.next",
    );
    const primary = (
        <Button
            ref={setAnchor}
            onClick={() => {
                if (reason) {
                    // A press on it says why, instead of doing nothing
                    openedBy.current = "press";
                    setReasonOpen(true);
                    return;
                }
                if (isLastStep) onComplete();
                else onNext();
            }}
            // With a reason it stays focusable and hoverable, so the reason can be read
            disabled={reason ? undefined : !canGoNext || isCompleting}
            aria-disabled={reason ? true : undefined}
            aria-describedby={reason ? reasonId : undefined}
            className={
                reason
                    ? clsx(
                          "cursor-not-allowed opacity-50 enabled:hover:translate-y-0 enabled:focus-visible:translate-y-0 enabled:active:translate-y-0",
                          flash && "ring-accent/50 ring-2",
                      )
                    : undefined
            }
            data-testid="new-show-primary"
        >
            {primaryLabel}
        </Button>
    );

    return (
        <div className="flex w-full justify-between gap-8 pt-8">
            <div>
                {!isFirstStep && (
                    <Button
                        variant="secondary"
                        onClick={onBack}
                        disabled={!canGoBack || isCompleting}
                    >
                        <T keyName="launchpage.newShow.back" />
                    </Button>
                )}
            </div>
            <div className="flex gap-8">
                {canSkip && onSkip && (
                    <Button
                        variant="secondary"
                        onClick={onSkip}
                        disabled={isCompleting}
                    >
                        <T keyName="launchpage.newShow.skip" />
                    </Button>
                )}
                <Tip
                    label={primaryLabel}
                    shortcut="Enter"
                    hint={reason}
                    aboveDialogs
                    // The reason's bubble is showing it already
                    disabled={isTouch || reasonOpen}
                >
                    {primary}
                </Tip>
                {reason && (
                    <span id={reasonId} className="sr-only">
                        {reason}
                    </span>
                )}
                <span role="status" className="sr-only">
                    {announcement}
                </span>
                <LongPressBubble
                    anchor={anchor}
                    open={reasonOpen && !!reason}
                    onClose={closeReason}
                >
                    {reason}
                </LongPressBubble>
            </div>
        </div>
    );
}
