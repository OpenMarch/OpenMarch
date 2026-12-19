import { useCallback, useMemo, useState, type ReactNode } from "react";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { fieldPropertiesQueryOptions } from "@/hooks/queries";
import { arrangeSelection } from "@/shortcuts/handlers/useAlignmentActionHandlers";
import { ReadableCoords } from "@/global/classes/ReadableCoords";
import { InspectorCollapsible } from "@/components/inspector/InspectorCollapsible";
import ActionButton from "@/shortcuts/ActionButton";
import MarcherPositionsMenu from "@/components/toolbar/MarcherPositionsMenu";
import { Button, getButtonClassName, Input } from "@openmarch/ui";
import StepSizeWarningBadge from "./StepSizeWarningBadge";
import { useSelectedMarchers } from "@/context/SelectedMarchersContext";
import { useUnlockedOnly } from "@/items/lockedItems";
import { isPerformer } from "@/global/classes/Marcher";
import { useSelectedPage } from "@/context/SelectedPageContext";
import { useIsPlaying } from "@/context/IsPlayingContext";
import { clsx } from "clsx";
import { T, useTranslate } from "@tolgee/react";
import { useQuery } from "@tanstack/react-query";
import { usePositionAt } from "@/timeline/timelineStore";
import { pageEndBeat } from "@/timeline/timelineCanvas";
import { useTimelineStepSizes } from "@/timeline/useTimelineStepSizes";
import { useTimingObjects } from "@/hooks";
import { allItemsQueryOptions } from "@/hooks/queries/useItems";
import { openItemEditor } from "@/components/items/openItemEditor";
import type { ItemWithMarcher } from "@/components/items/ItemRows";
import { PropListContents } from "@/components/items/PropsModal";
import { useSidebarModalStore } from "@/stores/SidebarModalStore";
import {
    FlipHorizontalIcon,
    FlipVerticalIcon,
    AlignCenterHorizontalSimpleIcon,
    AlignCenterVerticalSimpleIcon,
    DotsThreeOutlineIcon,
    DotsThreeOutlineVerticalIcon,
} from "@phosphor-icons/react";
import { TagButtons } from "./marcher/TagEditor";
import TimelineHoldLine, { TimelineHeldCount } from "./TimelineHoldLine";
import TimelineHoldStyle from "./TimelineHoldStyle";
import { PathBigStepsLine } from "@/pathways/pathBigSteps";
import MovePad from "./marcher/MovePad";
import { sectionDisplayName } from "@/components/marcher/sectionDisplayName";
import { formatList } from "@/utilities/formatList";

/** In touch mode the caption stacks under the icon and the button grows to fit. */
const alignButtonClassName =
    "flex flex-1 items-center justify-center touch:h-auto touch:min-h-44 touch:flex-col touch:gap-2 touch:py-4";

/**
 * The Arrange section's buttons for two or more selected marchers: align and flip, then
 * `rotate` (the rotation and its pivot), then distribute.
 */
export function ArrangeButtons({ rotate }: { rotate: ReactNode }) {
    const { t } = useTranslate();
    const [horizontalStepInterval, setHorizontalStepInterval] = useState("");
    const [verticalStepInterval, setVerticalStepInterval] = useState("");
    const { data: fieldProperties } = useQuery(fieldPropertiesQueryOptions());
    const distributionDisabled = !fieldProperties;

    /** Distribute through Arrange: evenly, or the Steps box's steps apart */
    const distribute = (
        op: "space_side_to_side" | "space_front_to_back",
        stepsText: string,
    ) => {
        const steps = Number(stepsText.trim());
        void arrangeSelection({
            op,
            ...(stepsText.trim() && Number.isFinite(steps) && steps > 0
                ? { spacing_steps: steps }
                : {}),
        });
    };
    const handleHorizontalDistribute = () =>
        distribute("space_side_to_side", horizontalStepInterval);
    const handleVerticalDistribute = () =>
        distribute("space_front_to_back", verticalStepInterval);

    return (
        <>
            {/* Align buttons */}
            <h5 className="text-h5">
                <T keyName="inspector.marcher.alignHeading" />
            </h5>
            <div className="flex gap-8">
                <ActionButton
                    action="alignVertically"
                    className={clsx(
                        getButtonClassName({
                            variant: "secondary",
                            size: "compact",
                        }),
                        alignButtonClassName,
                    )}
                >
                    <AlignCenterVerticalSimpleIcon size={16} weight="bold" />
                </ActionButton>
                <ActionButton
                    action="alignHorizontally"
                    className={clsx(
                        getButtonClassName({
                            variant: "secondary",
                            size: "compact",
                        }),
                        alignButtonClassName,
                    )}
                >
                    <AlignCenterHorizontalSimpleIcon size={16} weight="bold" />
                </ActionButton>

                <ActionButton
                    action="flipHorizontal"
                    className={clsx(
                        getButtonClassName({
                            variant: "secondary",
                            size: "compact",
                        }),
                        alignButtonClassName,
                    )}
                >
                    <FlipHorizontalIcon size={16} weight="bold" />
                </ActionButton>
                <ActionButton
                    action="flipVertical"
                    className={clsx(
                        getButtonClassName({
                            variant: "secondary",
                            size: "compact",
                        }),
                        alignButtonClassName,
                    )}
                >
                    <FlipVerticalIcon size={16} weight="bold" />
                </ActionButton>
            </div>

            {rotate}

            {/* Distribute buttons */}
            <div className="flex flex-col gap-8">
                <h5 className="text-h5">
                    <T keyName="inspector.marcher.distributeHeading" />
                </h5>
                <div className="text-sub flex flex-1 items-center justify-center gap-4">
                    <Button
                        aria-label={t(
                            "actions.alignment.distributeHorizontally",
                        )}
                        disabled={distributionDisabled}
                        className={clsx(
                            getButtonClassName({
                                variant: "secondary",
                                size: "compact",
                            }),
                            "flex flex-1 items-center justify-center",
                        )}
                        onClick={handleHorizontalDistribute}
                    >
                        <DotsThreeOutlineIcon
                            size={20}
                            weight={
                                horizontalStepInterval.trim()
                                    ? "regular"
                                    : "fill"
                            }
                        />
                    </Button>
                    <Input
                        type="number"
                        min={1}
                        placeholder={t(
                            "inspector.marcher.distributeStepsPlaceholder",
                        )}
                        value={horizontalStepInterval}
                        onChange={(e) =>
                            setHorizontalStepInterval(e.target.value)
                        }
                        compact
                        className="rounded-4 w-8 flex-1 border text-center"
                    />
                </div>
                <div className="text-sub flex flex-1 items-center justify-center gap-4">
                    <Button
                        aria-label={t("actions.alignment.distributeVertically")}
                        disabled={distributionDisabled}
                        className={clsx(
                            getButtonClassName({
                                variant: "secondary",
                                size: "compact",
                            }),
                            "flex flex-1 items-center justify-center",
                        )}
                        onClick={handleVerticalDistribute}
                    >
                        <DotsThreeOutlineVerticalIcon
                            size={20}
                            weight={
                                verticalStepInterval.trim() ? "regular" : "fill"
                            }
                        />
                    </Button>
                    <Input
                        type="number"
                        min={1}
                        placeholder={t(
                            "inspector.marcher.distributeStepsPlaceholder",
                        )}
                        value={verticalStepInterval}
                        compact
                        onChange={(e) =>
                            setVerticalStepInterval(e.target.value)
                        }
                        className="rounded-4 w-8 flex-1 border text-center"
                    />
                </div>
            </div>
        </>
    );
}

/** The "Selected marchers ▾" menu: the same actions as the Alignment toolbar's "All marchers ▾" */
function PlaceMenu() {
    return (
        <div className="flex flex-col gap-8">
            <MarcherPositionsMenu
                scope="selected"
                caretSize={14}
                triggerClassName={clsx(
                    getButtonClassName({
                        variant: "secondary",
                        size: "compact",
                    }),
                    "flex items-center justify-center gap-6",
                )}
            />
        </div>
    );
}

/** A label and a value the inspector shows but doesn't edit here, as plain text */
function ReadOnlyRow({
    label,
    testId,
    children,
}: {
    label: ReactNode;
    testId?: string;
    children: ReactNode;
}) {
    return (
        <div className="flex items-baseline justify-between gap-12 px-6">
            <dt className="text-body shrink-0 leading-none opacity-80">
                {label}
            </dt>
            <dd
                className="text-body text-right leading-tight"
                data-testid={testId}
            >
                {children}
            </dd>
        </div>
    );
}

/** No marchers, stable across renders */
const NO_MARCHERS: readonly number[] = [];

// eslint-disable-next-line max-lines-per-function
function MarcherEditor() {
    const { t } = useTranslate();
    const { selectedMarchers: selection, setSelectedMarchers } =
        useSelectedMarchers()!;
    // Marchers and props alike (props epic, fork #1239); a locked item keeps its place and is
    // edited from its right-click menu
    const selectedMarchers = useUnlockedOnly(selection);
    const { data: items } = useQuery(allItemsQueryOptions());
    // The notes over the section: where a prop's size and look are edited, and why a locked
    // item isn't in the section
    const { selectedPropCount, selectedLockedCount, firstProp } =
        useMemo(() => {
            const kinds = new Map(
                (items ?? []).map((item) => [item.marcher_id, item]),
            );
            let props = 0;
            let locked = 0;
            let first: ItemWithMarcher | null = null;
            for (const m of selection) {
                const item = kinds.get(m.id);
                if (!item) continue;
                if (item.locked) locked++;
                else if (item.kind === "prop") {
                    props++;
                    first ??= item;
                }
            }
            return {
                selectedPropCount: props,
                selectedLockedCount: locked,
                firstProp: first,
            };
        }, [items, selection]);
    const { selectedPage } = useSelectedPage()!;
    /**
     * Playback (UI-19 review): the section keeps its place and shows a note instead of the
     * selected marchers' values and controls. The selected page stays where playback started, so
     * its values would be stale and its edits would land there. Nothing is read meanwhile.
     */
    const playing = useIsPlaying()?.isPlaying ?? false;
    const { data: fieldProperties } = useQuery(fieldPropertiesQueryOptions());
    // Isolation: the isolated move's plan at its end, where the canvas draws and edits it
    const isolationEnd = useTimelineSelectionStore((s) => s.isolation?.end);
    const timelinePosition = usePositionAt(
        !playing && selectedMarchers.length === 1 ? selectedMarchers[0].id : -1,
        isolationEnd ?? (selectedPage ? pageEndBeat(selectedPage) : 0),
    );
    // P7.2: show where the canvas draws the marcher
    const rCoords = useMemo(() => {
        if (selectedMarchers.length !== 1 || !timelinePosition)
            return undefined;
        return ReadableCoords.fromMarcherPage({
            x: timelinePosition[0],
            y: timelinePosition[1],
        });
    }, [selectedMarchers, timelinePosition]);

    // P7.10: step sizes from the resolver between page end beats, along the path
    const { pages } = useTimingObjects()!;
    const selectedMarcherIdList = useMemo(
        () => selectedMarchers.map((marcher) => marcher.id),
        [selectedMarchers],
    );
    const previousPage = useMemo(
        () => pages.find((p) => p.id === selectedPage?.previousPageId) ?? null,
        [pages, selectedPage?.previousPageId],
    );
    const { stepSize, minMax: minMaxStepSize } = useTimelineStepSizes({
        marcherIds: !playing ? selectedMarcherIdList : NO_MARCHERS,
        page: selectedPage,
        previousPage,
        fieldProperties,
    });

    const selectMaxStepMarcher = useCallback(() => {
        if (!minMaxStepSize?.max) return;
        setSelectedMarchers(
            selectedMarchers.filter(
                (marcher) => marcher.id === minMaxStepSize.max!.marcher_id,
            ),
        );
    }, [minMaxStepSize, selectedMarchers, setSelectedMarchers]);

    const selectMinStepMarcher = useCallback(() => {
        if (!minMaxStepSize?.min) return;
        setSelectedMarchers(
            selectedMarchers.filter(
                (marcher) => marcher.id === minMaxStepSize.min!.marcher_id,
            ),
        );
    }, [minMaxStepSize, selectedMarchers, setSelectedMarchers]);

    if (!selectedPage)
        return (
            <>
                <T keyName="inspector.marcher.noPageSelected" />
            </>
        );

    const playingNote = (
        <p
            className="text-sub text-text/60 px-6"
            data-testid="inspector-marcher-playing"
        >
            <T keyName="inspector.marcher.playing" />
        </p>
    );

    return (
        <>
            {selectedPropCount > 0 && (
                // Opens the one prop's settings, or the Props panel for several
                <button
                    type="button"
                    className="text-sub text-text/60 hover:text-text px-6 text-left underline-offset-2 hover:underline"
                    data-testid="inspector-items-selected"
                    onClick={() => {
                        if (selectedPropCount === 1 && firstProp)
                            openItemEditor(firstProp);
                        else {
                            const { setContent, setOpen } =
                                useSidebarModalStore.getState();
                            setContent(<PropListContents />, "props");
                            setOpen(true);
                        }
                    }}
                >
                    <T keyName="inspector.marcher.propsLook" />
                </button>
            )}
            {selectedLockedCount > 0 && (
                <p
                    className="text-sub text-text/60 px-6"
                    data-testid="inspector-locked-selected"
                >
                    <T
                        keyName="inspector.marcher.lockedSelected"
                        params={{ count: selectedLockedCount }}
                    />
                </p>
            )}
            {selectedMarchers.length > 0 && fieldProperties && (
                <div>
                    {selectedMarchers.length > 1 ? (
                        // Multiple marchers selected
                        <InspectorCollapsible
                            defaultOpen
                            translatableTitle={{
                                keyName:
                                    selectedPropCount > 0
                                        ? "inspector.marcher.titleWithProps"
                                        : "inspector.marcher.title",
                                parameters: {
                                    count: selectedMarchers.length,
                                    marchers:
                                        selectedMarchers.length -
                                        selectedPropCount,
                                    props: selectedPropCount,
                                },
                            }}
                            className="mt-12 flex flex-col gap-16"
                        >
                            {playing ? (
                                playingNote
                            ) : (
                                <>
                                    {/* Under the marcher count, above the fold (#805) */}
                                    <TimelineHeldCount
                                        marcherIds={selectedMarcherIdList}
                                    />
                                    <MovePad />
                                    <p className="text-sub text-text/80 w-full px-6 font-mono">
                                        {formatList(
                                            selectedMarchers.map(
                                                (marcher) =>
                                                    marcher.drill_number,
                                            ),
                                        )}
                                    </p>
                                    {minMaxStepSize &&
                                        minMaxStepSize.min &&
                                        minMaxStepSize.max && (
                                            <div className="w-full px-6">
                                                <div className="">
                                                    <p className="w-full leading-none opacity-80">
                                                        <T keyName="inspector.marcher.minStepSize" />
                                                    </p>
                                                </div>
                                                <div className="mt-6 flex justify-between">
                                                    <button
                                                        className="text-body leading-none opacity-80 hover:underline"
                                                        onClick={
                                                            selectMinStepMarcher
                                                        }
                                                    >
                                                        {
                                                            selectedMarchers.find(
                                                                (marcher) =>
                                                                    marcher.id ===
                                                                    minMaxStepSize
                                                                        .min
                                                                        ?.marcher_id,
                                                            )?.drill_number
                                                        }
                                                    </button>
                                                    <p className="text-body leading-none">
                                                        {minMaxStepSize.min.displayString()}
                                                    </p>
                                                </div>
                                                <div className="mt-12">
                                                    <p className="w-full leading-none opacity-80">
                                                        <T keyName="inspector.marcher.maxStepSize" />
                                                    </p>
                                                </div>
                                                <div className="flex justify-between pt-6">
                                                    <button
                                                        className="text-body leading-none opacity-80 hover:underline"
                                                        onClick={
                                                            selectMaxStepMarcher
                                                        }
                                                    >
                                                        {
                                                            selectedMarchers.find(
                                                                (marcher) =>
                                                                    marcher.id ===
                                                                    minMaxStepSize
                                                                        .max
                                                                        ?.marcher_id,
                                                            )?.drill_number
                                                        }
                                                    </button>
                                                    <p className="text-body flex items-center gap-4 leading-none">
                                                        <StepSizeWarningBadge
                                                            over={
                                                                !!fieldProperties &&
                                                                minMaxStepSize.max.exceedsThreshold(
                                                                    fieldProperties.stepSizeWarningThresholdInches,
                                                                )
                                                            }
                                                        />
                                                        {minMaxStepSize.max.displayString()}
                                                    </p>
                                                </div>
                                            </div>
                                        )}
                                    {/* Under the step sizes: hold or move on this page (UI-18) */}
                                    <TimelineHoldLine
                                        marcherIds={selectedMarcherIdList}
                                    />
                                    {/* What their feet do over a Held hold (#775) */}
                                    <TimelineHoldStyle
                                        marcherIds={selectedMarcherIdList}
                                    />
                                    {/* The path shown takes big steps (pathways round 2) */}
                                    {fieldProperties && (
                                        <PathBigStepsLine
                                            fieldProperties={fieldProperties}
                                        />
                                    )}
                                    {selectedMarchers.length === 2 && (
                                        <ActionButton
                                            action="swapMarchers"
                                            className={clsx(
                                                getButtonClassName({
                                                    variant: "primary",
                                                    size: "compact",
                                                }),
                                                "enabled:hover:text-text-invert",
                                            )}
                                        >
                                            <T keyName="inspector.marcher.swapMarchers" />
                                        </ActionButton>
                                    )}

                                    {/* Align, flip, rotate and distribute are in the Arrange section above */}
                                    <PlaceMenu />

                                    <TagButtons
                                        selectedMarcherIds={
                                            new Set(
                                                selectedMarchers.map(
                                                    (marcher) => marcher.id,
                                                ),
                                            )
                                        }
                                    />
                                </>
                            )}
                        </InspectorCollapsible>
                    ) : (
                        // One marcher selected
                        <InspectorCollapsible
                            defaultOpen
                            translatableTitle={{
                                keyName: isPerformer(selectedMarchers[0])
                                    ? "inspector.marcher.titleSingle"
                                    : "inspector.marcher.titleProp",
                                parameters: {
                                    drillNumber:
                                        selectedMarchers[0].drill_number,
                                    name:
                                        selectedMarchers[0].name?.trim() ||
                                        selectedMarchers[0].drill_number,
                                },
                            }}
                            className="mt-12 flex flex-col gap-24"
                        >
                            {playing ? (
                                playingNote
                            ) : (
                                <>
                                    <MovePad />
                                    {!rCoords ? (
                                        <p className="text-body text-red">
                                            <T keyName="inspector.marcher.errorLoadingCoords" />
                                        </p>
                                    ) : (
                                        <div className="flex flex-col gap-24">
                                            <dl className="flex flex-col gap-12">
                                                <ReadOnlyRow
                                                    label={
                                                        <T keyName="inspector.marcher.coords.x" />
                                                    }
                                                    testId="inspector-marcher-x"
                                                >
                                                    {rCoords.toVerboseStringX({
                                                        includeStepsString: true,
                                                    })}
                                                </ReadOnlyRow>
                                                <ReadOnlyRow
                                                    label={
                                                        <T keyName="inspector.marcher.coords.y" />
                                                    }
                                                    testId="inspector-marcher-y"
                                                >
                                                    {rCoords.toVerboseStringY({
                                                        includeStepsString: true,
                                                    })}
                                                </ReadOnlyRow>
                                            </dl>
                                            <div className="flex flex-col gap-12">
                                                {stepSize !== undefined && (
                                                    <div className="flex justify-between px-6">
                                                        <label className="text-body leading-none opacity-80">
                                                            <T keyName="inspector.marcher.stepSize" />
                                                        </label>

                                                        <p className="text-body flex items-center gap-4 bg-transparent leading-none">
                                                            <StepSizeWarningBadge
                                                                over={
                                                                    !!fieldProperties &&
                                                                    stepSize.exceedsThreshold(
                                                                        fieldProperties.stepSizeWarningThresholdInches,
                                                                    )
                                                                }
                                                            />
                                                            {stepSize.displayString()}
                                                        </p>
                                                    </div>
                                                )}
                                                {/* Under Step Size: hold or move on this page (UI-18) */}
                                                <TimelineHoldLine
                                                    marcherIds={
                                                        selectedMarcherIdList
                                                    }
                                                />
                                                {/* What its feet do over a Held hold (#775) */}
                                                <TimelineHoldStyle
                                                    marcherIds={
                                                        selectedMarcherIdList
                                                    }
                                                />
                                                {/* The path shown takes big steps (pathways round 2) */}
                                                {fieldProperties && (
                                                    <PathBigStepsLine
                                                        fieldProperties={
                                                            fieldProperties
                                                        }
                                                    />
                                                )}
                                            </div>
                                        </div>
                                    )}
                                    <div className="flex flex-col gap-24">
                                        <dl className="flex flex-col gap-12">
                                            <ReadOnlyRow
                                                label={
                                                    <T keyName="inspector.marcher.name" />
                                                }
                                            >
                                                {selectedMarchers[0].name?.trim()
                                                    ? selectedMarchers[0].name
                                                    : "-"}
                                            </ReadOnlyRow>
                                            <ReadOnlyRow
                                                label={
                                                    <T keyName="inspector.marcher.section" />
                                                }
                                            >
                                                {sectionDisplayName(
                                                    selectedMarchers[0].section,
                                                    t,
                                                )}
                                            </ReadOnlyRow>
                                            <ReadOnlyRow
                                                label={
                                                    <T keyName="inspector.marcher.drillNumber" />
                                                }
                                            >
                                                {
                                                    selectedMarchers[0]
                                                        .drill_number
                                                }
                                            </ReadOnlyRow>
                                        </dl>
                                        <TagButtons
                                            selectedMarcherIds={
                                                new Set([
                                                    selectedMarchers[0].id,
                                                ])
                                            }
                                        />
                                    </div>
                                </>
                            )}
                        </InspectorCollapsible>
                    )}
                </div>
            )}
        </>
    );
}

export default MarcherEditor;
