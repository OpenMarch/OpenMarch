import { ReactNode, useEffect, useLayoutEffect, useRef } from "react";
import { SealWarningIcon } from "@phosphor-icons/react";
import NewShowProgressIndicator from "./components/NewShowProgressIndicator";
import NewShowNavigationButtons from "./components/NewShowNavigationButtons";
import { NewShowStepId } from "../newShowTypes";
import { WIZARD_AUTOFOCUS } from "./wizardKeys";

interface NewShowModalLayoutProps {
    currentStepIndex: number;
    steps: NewShowStepId[];
    stepTitle: string;
    stepDescription?: string;
    children: ReactNode;
    onNext: () => void;
    onBack: () => void;
    canGoNext: boolean;
    canGoBack?: boolean;
    isLastStep: boolean;
    isFirstStep: boolean;
    onComplete: () => void;
    onSkip?: () => void;
    canSkip?: boolean;
    isCompleting?: boolean;
    completedSteps: ReadonlySet<number>;
    /** Why Next can't go on yet, already translated */
    blockedReason?: string;
    /** Goes up each time Enter is refused, so Next shows its reason */
    refusedEnterCount?: number;
    /** Why the show couldn't be created, already translated */
    errorMessage?: string;
}

export default function NewShowModalLayout({
    currentStepIndex,
    steps,
    stepTitle,
    stepDescription,
    children,
    onNext,
    onBack,
    canGoNext,
    canGoBack = true,
    isLastStep,
    isFirstStep,
    onComplete,
    onSkip,
    canSkip,
    isCompleting,
    completedSteps,
    blockedReason,
    refusedEnterCount,
    errorMessage,
}: NewShowModalLayoutProps) {
    const scrollRef = useRef<HTMLDivElement>(null);
    const headingRef = useRef<HTMLHeadingElement>(null);
    // Each step starts at its top
    useLayoutEffect(() => {
        if (scrollRef.current) scrollRef.current.scrollTop = 0;
    }, [currentStepIndex]);
    // Focus moves into each new step, so the keys go on working there: the field the step
    // focuses itself (the show's name), else its marked control, else the step's title, which
    // a screen reader then reads out; from there Tab reaches the step's first control and Enter
    // goes on. Left alone, focus fell out of the dialog with the last step's field when Enter
    // took it to this one.
    const isFirstRender = useRef(true);
    useEffect(() => {
        if (isFirstRender.current) {
            isFirstRender.current = false;
            return;
        }
        const step = scrollRef.current;
        if (!step || step.contains(document.activeElement)) return;
        const marked = step.querySelector<HTMLElement>(`[${WIZARD_AUTOFOCUS}]`);
        (marked ?? headingRef.current)?.focus({ preventScroll: true });
    }, [currentStepIndex]);
    return (
        // flex-1: on a tablet the dialog has a fixed height, so the buttons stay put between steps
        <div className="flex min-h-0 flex-1 flex-col gap-16">
            <NewShowProgressIndicator
                currentStepIndex={currentStepIndex}
                steps={steps}
                completedSteps={completedSteps}
            />
            <div className="text-center">
                <h2
                    ref={headingRef}
                    tabIndex={-1}
                    className="text-h4 mb-4 font-medium outline-none"
                >
                    {stepTitle}
                </h2>
                {stepDescription && (
                    <p className="text-body text-text/70">{stepDescription}</p>
                )}
            </div>
            <div
                ref={scrollRef}
                className="min-h-0 flex-1 overflow-y-auto px-4"
            >
                {children}
            </div>
            {errorMessage && (
                <div
                    role="alert"
                    className="bg-red/10 border-red/30 rounded-6 text-body flex items-start gap-8 border px-12 py-8 leading-tight"
                >
                    <SealWarningIcon
                        size={16}
                        className="text-red mt-[2px] shrink-0"
                    />
                    <p className="min-w-0 break-words">{errorMessage}</p>
                </div>
            )}
            <NewShowNavigationButtons
                isFirstStep={isFirstStep}
                isLastStep={isLastStep}
                canGoNext={canGoNext}
                canGoBack={canGoBack}
                canSkip={canSkip}
                isCompleting={isCompleting}
                blockedReason={blockedReason}
                refusedEnterCount={refusedEnterCount}
                onBack={onBack}
                onNext={onNext}
                onComplete={onComplete}
                onSkip={onSkip}
            />
        </div>
    );
}
