/**
 * The Alignment tab's tools for two or more selected: align, flip, turn around a pivot, and space
 * evenly. The same commands as the touch layout's Arrange section, in one row.
 */
import type { ReactNode } from "react";
import * as Popover from "@radix-ui/react-popover";
import {
    AlignCenterHorizontalSimpleIcon,
    AlignCenterVerticalSimpleIcon,
    CaretDownIcon,
    DotsThreeOutlineIcon,
    DotsThreeOutlineVerticalIcon,
    FlipHorizontalIcon,
    FlipVerticalIcon,
} from "@phosphor-icons/react";
import { useTranslate } from "@tolgee/react";
import { Input } from "@openmarch/ui";
import clsx from "clsx";
import {
    SelectionPivotGrid,
    SelectionPivotPick,
} from "@/components/inspector/ArrangeSection";
import MarcherRotationInput from "@/components/inspector/marcher/MarcherRotationInput";
import { useDistribute } from "@/components/inspector/useDistribute";
import { POPOVER_CLASS } from "@/components/ui/popupClasses";
import { Tip } from "@/components/ui/Tip";
import { useIsPlaying } from "@/context/IsPlayingContext";
import { useSelectedMarchers } from "@/context/SelectedMarchersContext";
import { useUnlockedOnly } from "@/items/lockedItems";
import ActionButton from "@/shortcuts/ActionButton";
import ToolbarSection from "./ToolbarSection";

export default function ArrangeBar() {
    const { t } = useTranslate();
    const selected = useSelectedMarchers()?.selectedMarchers ?? [];
    const playing = useIsPlaying()?.isPlaying ?? false;
    const editable = useUnlockedOnly(selected);
    if (editable.length < 2 || playing) return null;
    return (
        <>
            <ToolbarSection
                aria-label={t("inspector.marcher.alignHeading")}
                data-testid="arrange-bar"
                className="gap-12 px-12"
            >
                <ActionButton action="alignVertically">
                    <AlignCenterVerticalSimpleIcon size={20} />
                </ActionButton>
                <ActionButton action="alignHorizontally">
                    <AlignCenterHorizontalSimpleIcon size={20} />
                </ActionButton>
                <ActionButton action="flipHorizontal">
                    <FlipHorizontalIcon size={20} />
                </ActionButton>
                <ActionButton action="flipVertical">
                    <FlipVerticalIcon size={20} />
                </ActionButton>
            </ToolbarSection>
            <ToolbarSection
                aria-label={t("inspector.marcher.rotateHeading")}
                className="gap-8 px-12"
            >
                <div className="w-88">
                    <MarcherRotationInput />
                </div>
                <Popover.Root>
                    <Popover.Trigger className="text-body hover:text-accent focus-visible:text-accent flex items-center gap-4 outline-hidden">
                        {t("toolbar.arrange.pivot")}
                        <CaretDownIcon size={12} />
                    </Popover.Trigger>
                    <Popover.Portal>
                        <Popover.Content
                            sideOffset={8}
                            className={clsx(POPOVER_CLASS, "z-50")}
                        >
                            <SelectionPivotGrid />
                        </Popover.Content>
                    </Popover.Portal>
                </Popover.Root>
                {/* Not in the popover: the next click on the field would close it, and the pick */}
                <SelectionPivotPick />
            </ToolbarSection>
            <DistributeSection />
        </>
    );
}

function DistributeSection() {
    const { t } = useTranslate();
    const distribute = useDistribute();
    return (
        <ToolbarSection
            aria-label={t("inspector.marcher.distributeHeading")}
            className="gap-12 px-12"
        >
            <Spacing
                label={t("actions.alignment.distributeHorizontally")}
                value={distribute.horizontalStepInterval}
                onChange={distribute.setHorizontalStepInterval}
                onRun={distribute.handleHorizontalDistribute}
                disabled={distribute.distributionDisabled}
            >
                <DotsThreeOutlineIcon size={20} />
            </Spacing>
            <Spacing
                label={t("actions.alignment.distributeVertically")}
                value={distribute.verticalStepInterval}
                onChange={distribute.setVerticalStepInterval}
                onRun={distribute.handleVerticalDistribute}
                disabled={distribute.distributionDisabled}
            >
                <DotsThreeOutlineVerticalIcon size={20} />
            </Spacing>
        </ToolbarSection>
    );
}

/** Space evenly one way: the button, and how many steps apart (empty: between the outer two) */
function Spacing({
    label,
    value,
    onChange,
    onRun,
    disabled,
    children,
}: {
    label: string;
    value: string;
    onChange: (value: string) => void;
    onRun: () => void;
    disabled: boolean;
    children: ReactNode;
}) {
    const { t } = useTranslate();
    return (
        <div className="flex items-center gap-4">
            <Tip label={label}>
                <button
                    type="button"
                    aria-label={label}
                    disabled={disabled}
                    onClick={onRun}
                    className="enabled:hover:text-accent focus-visible:text-accent outline-hidden disabled:opacity-50"
                >
                    {children}
                </button>
            </Tip>
            <Input
                type="number"
                min={1}
                compact
                aria-label={t("toolbar.arrange.stepsApart", { label })}
                placeholder={t("inspector.marcher.distributeStepsPlaceholder")}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                onKeyDown={(e) => {
                    if (e.key === "Enter") onRun();
                }}
                className="w-64 text-center"
            />
        </div>
    );
}
