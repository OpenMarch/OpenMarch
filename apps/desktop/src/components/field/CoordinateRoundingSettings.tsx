import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import { useShallow } from "zustand/react/shallow";
import { Input } from "@openmarch/ui";
import { useEffect, useRef, useState, useCallback } from "react";
import clsx from "clsx";
import { ToggleGroup, ToggleGroupItem, UnitInput } from "@openmarch/ui";
import * as Popover from "@radix-ui/react-popover";
import ToolbarSection from "../toolbar/ToolbarSection";
import { CaretDownIcon } from "@phosphor-icons/react";
import { T, useTranslate } from "@tolgee/react";
import InfoTip from "@/components/ui/InfoTip";
import { useBlurOnPressOutside } from "@/hooks/useBlurOnPressOutside";
import { useIsTouchMode } from "@/stores/InputModeStore";

const STEP_OPTIONS = [0.25, 0.5, 1, 2];
/** A step size typed, or null when it isn't one */
const stepsIn = (text: string): number | null => {
    const steps = parseFloat(text);
    return Number.isFinite(steps) && steps >= 0 ? steps : null;
};
/** Rounding onto the field's lines (checkpoints and half lines), not a step size */
const LINES = "lines";
// "None" (0) first, the field's lines last: what the toolbar chips step through
const ALL_STEP_OPTIONS: (number | typeof LINES)[] = [0, ...STEP_OPTIONS, LINES];

interface AxisSettingsProps {
    axis: "X" | "Y";
    referencePoint: number | undefined;
    nearestSteps: number | undefined;
    /** Rounded onto the field's lines instead of a step size */
    toLines: boolean;
    onReferencePointChange: (value: number | undefined) => void;
    onStepsChange: (value: number) => void;
    onLinesChange: () => void;
    showReferencePoint?: boolean;
}

function AxisSettings({
    axis,
    referencePoint,
    nearestSteps,
    toLines,
    onReferencePointChange,
    onStepsChange,
    onLinesChange,
    showReferencePoint = true,
}: AxisSettingsProps) {
    const [customSteps, setCustomSteps] = useState<string>("");
    const [customIsSelected, setCustomIsSelected] = useState(false);

    const { t } = useTranslate();

    const handleReferencePointChange = (value: string) => {
        const numValue = value === "" ? undefined : parseFloat(value);
        if (numValue === undefined || !isNaN(numValue)) {
            onReferencePointChange(numValue);
        }
    };

    useEffect(() => {
        setCustomSteps(nearestSteps?.toString() ?? "0");
        if (
            (nearestSteps ?? 0) !== 0 &&
            !STEP_OPTIONS.includes(nearestSteps ?? 0)
        ) {
            setCustomIsSelected(true);
        }
    }, [nearestSteps]);

    return (
        <div className="border-stroke rounded-6 flex flex-col gap-8 border p-8">
            <div className="flex flex-col gap-4">
                <span className="text-body text-text/80">
                    {t("coordinateRoundingSettings.nearestSteps", {
                        axis: axis,
                    })}
                </span>
                <ToggleGroup
                    type="single"
                    value={
                        toLines
                            ? LINES
                            : customIsSelected
                              ? "custom"
                              : (nearestSteps?.toString() ?? "custom")
                    }
                    onValueChange={(value: string) => {
                        if (value === LINES) {
                            onLinesChange();
                        } else if (value === "custom") {
                            setCustomIsSelected(true);
                            const steps = stepsIn(customSteps);
                            if (steps !== null) onStepsChange(steps);
                        } else if (value) {
                            onStepsChange(parseFloat(value));
                        }
                    }}
                >
                    <ToggleGroupItem
                        value="0"
                        title={t("coordinateRoundingSettings.none")}
                        onClick={() => setCustomIsSelected(false)}
                    >
                        <T keyName="coordinateRoundingSettings.none" />
                    </ToggleGroupItem>
                    {STEP_OPTIONS.map((step) => (
                        <ToggleGroupItem
                            key={step}
                            value={step.toString()}
                            onClick={() => setCustomIsSelected(false)}
                            title={
                                step === 0.25
                                    ? t(
                                          "coordinateRoundingSettings.roundToQuarter",
                                          { axis },
                                      )
                                    : step === 0.5
                                      ? t(
                                            "coordinateRoundingSettings.roundToHalf",
                                            { axis },
                                        )
                                      : t(
                                            "coordinateRoundingSettings.roundToSteps",
                                            { axis, steps: step },
                                        )
                            }
                        >
                            {step === 0.25
                                ? "¼"
                                : step === 0.5
                                  ? "½"
                                  : step === 0.33
                                    ? "⅓"
                                    : step}
                        </ToggleGroupItem>
                    ))}
                    <ToggleGroupItem
                        value={LINES}
                        title={t("coordinateRoundingSettings.roundToLines", {
                            axis,
                        })}
                        onClick={() => setCustomIsSelected(false)}
                    >
                        <T keyName="coordinateRoundingSettings.lines" />
                    </ToggleGroupItem>
                    <ToggleGroupItem
                        value="custom"
                        title={t("coordinateRoundingSettings.custom")}
                        onClick={() => setCustomIsSelected(true)}
                    >
                        <T keyName="coordinateRoundingSettings.custom" />
                    </ToggleGroupItem>
                </ToggleGroup>
                <Input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*\.?[0-9]*"
                    className="w-[6rem]"
                    value={customSteps}
                    hidden={!customIsSelected || toLines}
                    onChange={(e) => {
                        setCustomSteps(e.target.value);
                    }}
                    step={1}
                    onBlur={() => {
                        const steps = stepsIn(customSteps);
                        if (steps !== null) onStepsChange(steps);
                        else setCustomSteps(nearestSteps?.toString() ?? "0");
                    }}
                    placeholder={t("coordinateRoundingSettings.unit")}
                />
                {/* The field's lines are where they are: no offset to round from */}
                {showReferencePoint && !toLines && (
                    <div
                        className={
                            "flex h-fit w-full items-center justify-end gap-8 py-6"
                        }
                    >
                        <p className="text-body text-text/80 w-full">
                            <T keyName="coordinateRoundingSettings.offset" />
                        </p>
                        <UnitInput
                            unit={t("coordinateRoundingSettings.unit")}
                            type="number"
                            size={8}
                            compact
                            className="w-[6rem]"
                            inputMode="numeric"
                            pattern="-?[0-9]*\.?[0-9]*"
                            value={referencePoint ?? ""}
                            onChange={(e) =>
                                handleReferencePointChange(e.target.value)
                            }
                            placeholder="0"
                        />
                    </div>
                )}
            </div>
        </div>
    );
}

export default function CoordinateRoundingSettings() {
    const setUiSettings = useUiSettingsStore((s) => s.setUiSettings);
    // Only the fields shown here; a change writes over the latest settings at that moment
    const uiSettings = useUiSettingsStore(
        useShallow((s) => ({
            coordinateRounding: s.uiSettings.coordinateRounding,
        })),
    );
    const [showReferencePoint, setShowReferencePoint] = useState(() =>
        JSON.parse(
            localStorage.getItem("coordinateRounding.offsetEnabled") ?? "true",
        ),
    );

    const { t } = useTranslate();
    const isTouch = useIsTouchMode();
    const content = useRef<HTMLDivElement>(null);
    useBlurOnPressOutside(content);

    const handleStepChange = (axis: "X" | "Y", value: number) => {
        setUiSettings({
            ...useUiSettingsStore.getState().uiSettings,
            coordinateRounding: {
                ...uiSettings.coordinateRounding,
                [`nearest${axis}Steps`]: value,
                // Left out rather than false: a step size is the stored default
                [`toLines${axis}`]: undefined,
            },
        });
    };

    /** Rounds `axis` onto the field's lines; the step size goes to None */
    const handleLinesChange = (axis: "X" | "Y") => {
        setUiSettings({
            ...useUiSettingsStore.getState().uiSettings,
            coordinateRounding: {
                ...uiSettings.coordinateRounding,
                [`nearest${axis}Steps`]: 0,
                [`toLines${axis}`]: true,
            },
        });
    };

    /** The axis's rounding as the chips show it: a step size, or the field's lines */
    const roundingOf = (axis: "X" | "Y"): number | typeof LINES =>
        uiSettings.coordinateRounding?.[`toLines${axis}`]
            ? LINES
            : (uiSettings.coordinateRounding?.[`nearest${axis}Steps`] ?? 0);

    const cycleStepOption = (
        axis: "X" | "Y",
        direction: "forward" | "backward" = "forward",
    ) => {
        const currentIndex = ALL_STEP_OPTIONS.indexOf(roundingOf(axis));

        let nextIndex;
        if (direction === "forward") {
            nextIndex = (currentIndex + 1) % ALL_STEP_OPTIONS.length;
        } else {
            nextIndex =
                (currentIndex - 1 + ALL_STEP_OPTIONS.length) %
                ALL_STEP_OPTIONS.length;
        }

        const nextValue = ALL_STEP_OPTIONS[nextIndex];
        if (nextValue === LINES) handleLinesChange(axis);
        else handleStepChange(axis, nextValue);
    };

    const formatStepValue = (value: number | typeof LINES | undefined) => {
        if (value === LINES) return t("coordinateRoundingSettings.lines");
        if (!value || value === 0) return t("coordinateRoundingSettings.none");
        if (value === 0.25) return "¼";
        if (value === 0.5) return "½";
        return value.toString();
    };

    const handleReferencePointChange = useCallback(
        (axis: "X" | "Y", value: number | undefined) => {
            const currentValue =
                uiSettings.coordinateRounding?.[`referencePoint${axis}`];
            if (currentValue !== value) {
                setUiSettings({
                    ...useUiSettingsStore.getState().uiSettings,
                    coordinateRounding: {
                        ...uiSettings.coordinateRounding,
                        [`referencePoint${axis}`]: value,
                    },
                });
            }
        },
        [setUiSettings, uiSettings],
    );

    useEffect(() => {
        localStorage.setItem(
            "coordinateRounding.offsetEnabled",
            JSON.stringify(showReferencePoint),
        );
        if (!showReferencePoint) {
            handleReferencePointChange("X", 0);
            handleReferencePointChange("Y", 0);
        }
    }, [handleReferencePointChange, showReferencePoint]);

    return (
        <ToolbarSection>
            <Popover.Root>
                <Popover.Trigger className="hover:text-accent flex items-center gap-6 outline-hidden duration-150 ease-out focus-visible:-translate-y-4 disabled:opacity-50">
                    <T keyName="coordinateRoundingSettings.title" />
                    <CaretDownIcon size={18} />
                </Popover.Trigger>
                <Popover.Portal>
                    <Popover.Content
                        ref={content}
                        className="bg-modal text-text rounded-6 shadow-modal backdrop-blur-32 border-stroke z-50 m-8 flex flex-col items-start gap-0 border p-8"
                    >
                        <div className="flex flex-col gap-16">
                            <div className="flex items-center gap-4">
                                <h4 className="text-h5 leading-none">
                                    <T keyName="coordinateRoundingSettings.title" />
                                </h4>
                                <button
                                    onClick={() =>
                                        setShowReferencePoint(
                                            !showReferencePoint,
                                        )
                                    }
                                    className={clsx(
                                        "text-sub rounded-6 bg-fg-2 border px-2 py-1 transition-colors",
                                        showReferencePoint
                                            ? "border-accent"
                                            : "text-text border-stroke hover:bg-white/20",
                                    )}
                                >
                                    {showReferencePoint
                                        ? t(
                                              "coordinateRoundingSettings.disableOffset",
                                          )
                                        : t(
                                              "coordinateRoundingSettings.enableOffset",
                                          )}
                                </button>
                            </div>
                            <AxisSettings
                                axis="X"
                                referencePoint={
                                    uiSettings.coordinateRounding
                                        ?.referencePointX
                                }
                                nearestSteps={
                                    uiSettings.coordinateRounding?.nearestXSteps
                                }
                                toLines={
                                    !!uiSettings.coordinateRounding?.toLinesX
                                }
                                onReferencePointChange={(value) =>
                                    handleReferencePointChange("X", value)
                                }
                                onStepsChange={(value) =>
                                    handleStepChange("X", value)
                                }
                                onLinesChange={() => handleLinesChange("X")}
                                showReferencePoint={showReferencePoint}
                            />

                            <AxisSettings
                                axis="Y"
                                referencePoint={
                                    uiSettings.coordinateRounding
                                        ?.referencePointY
                                }
                                nearestSteps={
                                    uiSettings.coordinateRounding?.nearestYSteps
                                }
                                toLines={
                                    !!uiSettings.coordinateRounding?.toLinesY
                                }
                                onReferencePointChange={(value) =>
                                    handleReferencePointChange("Y", value)
                                }
                                onStepsChange={(value) =>
                                    handleStepChange("Y", value)
                                }
                                onLinesChange={() => handleLinesChange("Y")}
                                showReferencePoint={showReferencePoint}
                            />
                        </div>
                    </Popover.Content>
                </Popover.Portal>
            </Popover.Root>
            <button
                className="text-text-subtitle hover:text-accent cursor-pointer transition-colors select-none"
                onClick={() => cycleStepOption("X", "forward")}
                onContextMenu={(e) => {
                    e.preventDefault();
                    cycleStepOption("X", "backward");
                }}
                title={
                    isTouch
                        ? undefined
                        : t("coordinateRoundingSettings.xStepDescription")
                }
            >
                {t("coordinateRoundingSettings.xStepValue", {
                    value: formatStepValue(roundingOf("X")),
                })}
            </button>
            <button
                className="text-text-subtitle hover:text-accent cursor-pointer transition-colors select-none"
                onClick={() => cycleStepOption("Y", "forward")}
                onContextMenu={(e) => {
                    e.preventDefault();
                    cycleStepOption("Y", "backward");
                }}
                title={
                    isTouch
                        ? undefined
                        : t("coordinateRoundingSettings.yStepDescription")
                }
            >
                {t("coordinateRoundingSettings.yStepValue", {
                    value: formatStepValue(roundingOf("Y")),
                })}
            </button>
            {/* No hover or right-click on a tablet: the chips' description is a tip, in touch words */}
            {isTouch && (
                <InfoTip
                    side="bottom"
                    label={t("coordinateRoundingSettings.aboutSteps")}
                    content={t(
                        "coordinateRoundingSettings.touchStepDescription",
                    )}
                />
            )}
        </ToolbarSection>
    );
}
