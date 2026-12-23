/**
 * Where the selection is, in one line at the bottom of the field, between the clipboard
 * and the zoom: one performer's coordinates and
 * step size, or how many are selected and their largest step. It opens everything about them (hold
 * or move, hold style, step sizes, their section and tags), so the field keeps the whole window
 * until it's asked for. Gone with nobody selected, or while the show plays.
 */
import { useMemo } from "react";
import * as Popover from "@radix-ui/react-popover";
import { CaretUpIcon } from "@phosphor-icons/react";
import { useTranslate } from "@tolgee/react";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { useFieldLayerRef } from "@/components/canvas/fieldLayers";
import { UnfoldedSections } from "@/components/inspector/InspectorCollapsible";
import MarcherEditor from "@/components/inspector/MarcherEditor";
import StepSizeWarningBadge from "@/components/inspector/StepSizeWarningBadge";
import { InspectorPageProvider } from "@/components/inspector/InspectorPageContext";
import { POPOVER_CLASS } from "@/components/ui/popupClasses";
import { useIsPlaying } from "@/context/IsPlayingContext";
import { useSelectedMarchers } from "@/context/SelectedMarchersContext";
import { useSelectedPage } from "@/context/SelectedPageContext";
import { ReadableCoords } from "@/global/classes/ReadableCoords";
import { useTimingObjects } from "@/hooks";
import { fieldPropertiesQueryOptions } from "@/hooks/queries";
import { ShapeToolSection } from "@/shapes/tool/ShapeToolSection";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { pageEndBeat } from "@/timeline/timelineCanvas";
import { usePositionAt } from "@/timeline/timelineStore";
import { useTimelineStepSizes } from "@/timeline/useTimelineStepSizes";

const NOBODY: never[] = [];

export default function SelectionReadout() {
    const selected = useSelectedMarchers()?.selectedMarchers ?? NOBODY;
    const playing = useIsPlaying()?.isPlaying ?? false;
    if (selected.length === 0 || playing) return null;
    return <Readout />;
}

function Readout() {
    const { t } = useTranslate();
    const layerRef = useFieldLayerRef<HTMLButtonElement>();
    const selected = useSelectedMarchers()!.selectedMarchers;
    const { selectedPage } = useSelectedPage()!;
    const { pages } = useTimingObjects()!;
    const { data: fieldProperties } = useQuery(fieldPropertiesQueryOptions());
    const ids = useMemo(() => selected.map((m) => m.id), [selected]);
    const isolationEnd = useTimelineSelectionStore((s) => s.isolation?.end);
    // Where the canvas draws them, as their details do (`MarcherEditor`)
    const position = usePositionAt(
        ids.length === 1 ? ids[0]! : -1,
        isolationEnd ?? (selectedPage ? pageEndBeat(selectedPage) : 0),
    );
    const { stepSize, minMax } = useTimelineStepSizes({
        marcherIds: ids,
        page: selectedPage,
        previousPage:
            pages.find((p) => p.id === selectedPage?.previousPageId) ?? null,
        fieldProperties,
    });
    const coords = position
        ? ReadableCoords.fromMarcherPage({ x: position[0], y: position[1] })
        : null;
    const step = ids.length === 1 ? stepSize : minMax?.max;
    const stepText = step?.displayString();
    const name =
        ids.length === 1
            ? selected[0]!.drill_number
            : t("toolbar.who.selectedCount", { count: ids.length });
    return (
        <Popover.Root>
            <Popover.Trigger
                ref={layerRef}
                data-field-layer="control"
                data-testid="selection-readout"
                data-drill-numbers={selected
                    .map((m) => m.drill_number)
                    .sort()
                    .join(",")}
                aria-label={t("fieldDisplay.readout.label", { name })}
                className="border-stroke bg-bg-1 text-text rounded-8 hover:border-accent focus-visible:border-accent data-[state=open]:border-accent text-body absolute bottom-6 left-[calc(50%+28px)] z-10 flex h-32 max-w-[calc(100%-420px)] -translate-x-1/2 items-center gap-12 border px-10 shadow-lg outline-hidden"
            >
                <span className="shrink-0 font-medium">{name}</span>
                {ids.length === 1 && coords && (
                    <span
                        className="truncate"
                        data-testid="selection-readout-coords"
                    >
                        {coords.toVerboseStringX({ includeStepsString: true })}
                        <span className="text-text-subtitle"> · </span>
                        {coords.toVerboseStringY({ includeStepsString: true })}
                    </span>
                )}
                {step && stepText && (
                    <span className="text-text-subtitle flex shrink-0 items-center gap-4">
                        <StepSizeWarningBadge
                            over={
                                !!fieldProperties &&
                                step.exceedsThreshold(
                                    fieldProperties.stepSizeWarningThresholdInches,
                                )
                            }
                        />
                        {ids.length === 1
                            ? stepText
                            : t("fieldDisplay.readout.largest", {
                                  step: stepText,
                              })}
                    </span>
                )}
                <CaretUpIcon size={12} className="shrink-0" />
            </Popover.Trigger>
            <Popover.Portal>
                <Popover.Content
                    side="top"
                    align="center"
                    sideOffset={8}
                    collisionPadding={8}
                    data-testid="selection-details"
                    onOpenAutoFocus={(e) => e.preventDefault()}
                    // The field stays live under it: another performer picked shows theirs here
                    onInteractOutside={(e) => {
                        if (
                            e.target instanceof Element &&
                            e.target.closest('[data-testid="fieldCanvas"]')
                        )
                            e.preventDefault();
                    }}
                    className={clsx(
                        POPOVER_CLASS,
                        "z-50 flex max-h-[var(--radix-popover-content-available-height)] w-320 flex-col gap-16 overflow-y-auto",
                    )}
                >
                    <UnfoldedSections value={true}>
                        <InspectorPageProvider>
                            <ShapeToolSection />
                            <MarcherEditor />
                        </InspectorPageProvider>
                    </UnfoldedSections>
                </Popover.Content>
            </Popover.Portal>
        </Popover.Root>
    );
}
