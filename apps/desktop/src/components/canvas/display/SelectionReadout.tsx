/**
 * Where the selection is, in one line at the bottom of the field, between the clipboard
 * and the zoom: one performer's coordinates and
 * step size, or how many are selected and their largest step. It opens everything about them (hold
 * or move, hold style, step sizes, their section and tags), so the field keeps the whole window
 * until it's asked for. Gone with nobody selected, or while the show plays.
 *
 * In Animate the step size gives way to what they do at the playhead (docs/timeline/ui.md,
 * UI-31): an entry per kind of cue that isn't at its default ("Rifle", "Back", "Hidden"), each a
 * button that picks the cue behind it (`SelectionDoes.tsx`). The name still opens their details.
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
import { useCueCommands } from "@/cues/useCueCommands";
import { useIsAnimateMode } from "@/stores/WorkspaceModeStore";
import { DoesEntries } from "./SelectionDoes";
import { doesNow } from "@/cues/doesNow";
import { useIsTouchMode } from "@/stores/InputModeStore";

const NOBODY: never[] = [];

export default function SelectionReadout() {
    const selected = useSelectedMarchers()?.selectedMarchers ?? NOBODY;
    const playing = useIsPlaying()?.isPlaying ?? false;
    const touch = useIsTouchMode();
    const animate = useIsAnimateMode();
    if (selected.length === 0 || playing) return null;
    // The touch layout keeps its Inspector for where they are and their details; in Animate it
    // has the line for what they do
    if (touch) return animate ? <TouchDoes count={selected.length} /> : null;
    return <Readout />;
}

/** The line's box, at the bottom of the field */
const BOX_BASE =
    "border-stroke bg-bg-1 text-text rounded-8 text-body absolute bottom-6 z-10 flex items-center border shadow-lg";
/** With a mouse: at the bottom center, never wider than the room between the clipboard and the zoom */
const BOX_CLASS = `${BOX_BASE} left-[calc(50%+28px)] h-32 max-w-[calc(100%-420px)] -translate-x-1/2`;
/**
 * In the touch layout: beside the zoom control (which is wider there, and the only neighbor), with
 * all the room to its left, so its entries are cut short as late as they can be
 */
const TOUCH_BOX_CLASS = `${BOX_BASE} right-[188px] h-44 max-w-[calc(100%-196px)] gap-8 pr-6 pl-12`;

/** What the selection does at the playhead, read where the cue commands read it */
function AnimateEntries() {
    return <DoesEntries commands={useCueCommands()} />;
}

/**
 * The touch layout's line in Animate: how many are selected and what they do, with no details to
 * open (the Inspector has them). Not drawn while everything is at its default, so the field keeps
 * the room.
 */
function TouchDoes({ count }: { count: number }) {
    const { t } = useTranslate();
    const layerRef = useFieldLayerRef<HTMLDivElement>();
    const commands = useCueCommands();
    const entries = useMemo(() => doesNow(commands), [commands]);
    if (entries.length === 0) return null;
    return (
        <div
            ref={layerRef}
            data-field-layer="control"
            data-testid="selection-readout-bar"
            className={TOUCH_BOX_CLASS}
        >
            <span className="shrink-0 font-medium">
                {t("toolbar.who.selectedCount", { count })}
            </span>
            <DoesEntries commands={commands} />
        </div>
    );
}

function Readout() {
    const { t } = useTranslate();
    const layerRef = useFieldLayerRef<HTMLElement>();
    const animate = useIsAnimateMode();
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
    const drillNumbers = selected
        .map((m) => m.drill_number)
        .sort()
        .join(",");
    const where = ids.length === 1 && coords && (
        <span className="truncate" data-testid="selection-readout-coords">
            {coords.toVerboseStringX({ includeStepsString: true })}
            <span className="text-text-subtitle"> · </span>
            {coords.toVerboseStringY({ includeStepsString: true })}
        </span>
    );
    return (
        <Popover.Root>
            {animate ? (
                // Animate: the name opens their details, and what they do follows as buttons of
                // its own (a button can't hold buttons), in the one box
                <Popover.Anchor asChild>
                    <div
                        ref={layerRef}
                        data-field-layer="control"
                        data-testid="selection-readout-bar"
                        className={clsx(BOX_CLASS, "gap-4 pr-6")}
                    >
                        <Popover.Trigger
                            data-testid="selection-readout"
                            data-drill-numbers={drillNumbers}
                            aria-label={t("fieldDisplay.readout.label", {
                                name,
                            })}
                            className="rounded-l-8 hover:text-accent focus-visible:text-accent data-[state=open]:text-accent flex h-full min-w-0 shrink-[2] items-center gap-8 pr-4 pl-10 outline-hidden"
                        >
                            <span className="shrink-0 font-medium">{name}</span>
                            {where}
                            <CaretUpIcon size={12} className="shrink-0" />
                        </Popover.Trigger>
                        <AnimateEntries />
                    </div>
                </Popover.Anchor>
            ) : (
                <Popover.Trigger
                    ref={layerRef}
                    data-field-layer="control"
                    data-testid="selection-readout"
                    data-drill-numbers={drillNumbers}
                    aria-label={t("fieldDisplay.readout.label", { name })}
                    className={clsx(
                        BOX_CLASS,
                        "hover:border-accent focus-visible:border-accent data-[state=open]:border-accent gap-12 px-10 outline-hidden",
                    )}
                >
                    <span className="shrink-0 font-medium">{name}</span>
                    {where}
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
            )}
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
