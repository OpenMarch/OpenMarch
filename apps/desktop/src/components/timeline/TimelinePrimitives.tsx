import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { RecordRangeTint } from "@/pathways/RecordPath";
import { isModifierHeld } from "@/input/modifierGrace";
import * as Popover from "@radix-ui/react-popover";
import {
    ArrowsOutLineHorizontalIcon,
    DotsThreeIcon,
    HouseIcon,
    MagnifyingGlassMinusIcon,
    MagnifyingGlassPlusIcon,
} from "@phosphor-icons/react";
import clsx from "clsx";
import { fingerDragSlop } from "./timelineGestures";
import { touchGrabOffset } from "./touchTargets";
import { TouchHitArea } from "./TouchHitArea";
import { animated, useSpring } from "@react-spring/web";
import { flushSync } from "react-dom";
import {
    isLayoutResizing,
    subscribeLayoutResizing,
} from "@/global/layoutResize";
import { START_INK } from "./startFlagInk";
import { isMac } from "./platform";
import { prefersReducedMotion } from "./reducedMotion";
import {
    TRANSPORT_SHORTCUTS,
    TransportButton,
    TransportNavigationButton,
    TransportPlayButton,
} from "./TransportButtons";
import { TransportTooltipProvider } from "./ShortcutTooltip";
import {
    PARKED_CLASS,
    parkedSpan,
    useIsOffScreen,
    useKeepAllDrawn,
} from "./timelineNearBeats";
import Shortcut from "@/components/ui/Shortcut";
import { T, useTranslate } from "@tolgee/react";
import { formatBinding } from "@/shortcuts/bindings";
import {
    TIMELINE_AREA_ATTRIBUTE,
    isNudgeKey,
    overlayOpen,
    spaceStaysPlay,
} from "./timelineHotkeys";
import {
    type CSSProperties,
    type KeyboardEvent as ReactKeyboardEvent,
    type PointerEvent as ReactPointerEvent,
    type ReactNode,
    type RefObject,
    memo,
    useCallback,
    useId,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    type ComponentProps,
} from "react";
import {
    beatToX,
    clamp,
    clientXToBeat,
    filterMarkersByMinimumSpacing,
    getPageCountAt,
    getPlayheadReadout,
    getVisiblePageCounts,
    getPageRange,
    pageLabelFits,
    parseTimelineGoTo,
    getSelectionRange,
    getTrackRange,
    sameRange,
    isPageSnapDisabled,
    snapBoundary,
    snapRangeOffset,
    TIMELINE_HEADROOM_HEIGHT,
    TIMELINE_PAGE_ROW_BOTTOM,
    TIMELINE_PAGE_ROW_HEIGHT,
    TIMELINE_PAGE_ROW_TOP,
    getLastFlagBeat,
} from "./TimelineGeometry";
import {
    KEEP_MENU_EVENTS,
    TIMELINE_MENU_CONTENT_CLASS,
    TimelineMenuClose,
    TimelineMoveMenuItems,
    timelineRangeTargetProps,
    type TimelineMenuTarget,
    type TimelineMoveCommands,
    type TimelineMoveMenuActions,
} from "./TimelineRangeMenu";
import { MOVE_NAME_MAX_LENGTH } from "@/timeline/timelineViewModel";
import { AddPageFlagMenu } from "./AddPageFlagMenu";
import { useIsTouchMode } from "@/stores/InputModeStore";
import { useTouchPressOutside } from "@/components/ui/useTouchPressOutside";
import { TimelineTouchTransport } from "./TimelineTouchTransport";
import { useActionHandler } from "@/shortcuts/useActionHandler";
import {
    fitFlagPreview,
    pagesWithFlagMoves,
    TimelinePageFlagGrips,
    type TimelinePageFlagPreview,
} from "./TimelinePageFlagGrips";
import {
    clipHandleWidth,
    useClipEdgeResize,
    useClipGestureEscape,
    useReleasedPreview,
    type TimelineClipResizeCommands,
} from "./TimelineClipResize";
import {
    isVerticalPeel,
    useClipPeel,
    type TimelineClipPeel,
} from "./TimelineClipPeel";
import { useLatestCallback } from "./useLatestCallback";
import {
    createLiveValue,
    type TimelineLiveValue,
    useLiveValue,
} from "./timelineLiveValue";
import {
    TimelineKeyframes,
    type TimelineKeyframe,
    type TimelineKeyframeMenu,
} from "./TimelineKeyframes";
import { TimelineHoldBars } from "./TimelineHoldBars";
import {
    TimelineHoldEdgeHandles,
    type TimelineHoldEdges,
} from "./TimelineHoldEdges";
import type { SelectionHolds } from "@/timeline/timelineHoldBars";
import type {
    BeatPosition,
    TimelineBeatRange,
    TimelineMeasureMarker,
    TimelineNavigation,
    TimelinePageFlagMove,
    TimelinePageMarker,
    TimelineRangeChange,
    TimelineRangeCommitResult,
    TimelineSeek,
    TimelineSeekGesture,
    TimelineSeekOptions,
    TimelineSelection,
    TimelineTrack,
    TimelineTrackId,
    TimelineViewModel,
} from "./TimelineViewModel";

/** Low enough that Fit shows a long show whole (UI-12): 500 beats fit in 500px */
export const TIMELINE_MIN_PX_PER_BEAT = 1;
/** High enough to place a count line within a few milliseconds (owner, 2026-11-01: zoom in more) */
export const TIMELINE_MAX_PX_PER_BEAT = 512;
export const TIMELINE_INITIAL_PAGE_WIDTH = 40;

export interface TimelineSelectionInteraction {
    readonly range: TimelineBeatRange;
    readonly activeHandle: "start" | "end" | null;
    readonly dragging: boolean;
}

const FIT_ICON = <ArrowsOutLineHorizontalIcon size={16} />;
const ZOOM_OUT_ICON = <MagnifyingGlassMinusIcon size={16} />;
const ZOOM_IN_ICON = <MagnifyingGlassPlusIcon size={16} />;
const HOUSE_ICON = <HouseIcon size={14} aria-hidden="true" />;

/** Below this width the transport folds its secondary controls into "⋯" (Bitwig's rule) */
const TRANSPORT_FOLD_PX = 640;
/** Below this width the readout drops the measure */
const TRANSPORT_TIGHT_PX = 500;

/**
 * The transport (UI-12): the timeline panel's one header row, as animation tools do it (Figma's
 * Motion timeline, Rive, Blender). Previous, Play, Next (UI-17); the caller's pinned accessories
 * and secondary ones (Sound); the clock and the readout,
 * which is also the go-to box (click it or press G, then type a page, "m23" or a rehearsal mark);
 * then Fit and the caller's view controls (Compact). The play and page buttons, the accessories
 * and the readout never leave: on a narrow panel the rest folds into "⋯". Shift+click on Previous
 * or Next steps a beat and Alt+click goes to the start or end of the show, as Shift+Q/E and
 * Alt+Q/E do (`TransportNavigationButton`). While playing, navigation jumps playback there.
 *
 * With looping on, Play loops the loop (UI-17).
 */
export const TimelineTransport = memo(function TimelineTransport({
    model,
    clock,
    positionBeat,
    isPlaying,
    onPlayingChange,
    playLoops = false,
    onPlayFromPlayhead,
    onPlayOn,
    playOnly,
    onNavigate,
    onFit,
    fitted = false,
    onZoom,
    canZoomIn = true,
    canZoomOut = true,
    accessories,
    secondary,
    viewControls,
    onSeek,
    onSelectionChange,
}: {
    model: TimelineViewModel;
    /** The playback clock; the app passes its audio clock */
    clock?: ReactNode;
    positionBeat: BeatPosition;
    isPlaying: boolean;
    onPlayingChange?: (isPlaying: boolean) => void;
    /** Looping is on, so Play loops and shows the loop's bar (UI-17) */
    playLoops?: boolean;
    /** Shift+click on Play (Shift+Space): plays on from the playhead, or the loop once */
    onPlayFromPlayhead?: () => void;
    /** Alt+click on Play (Alt+Space): plays on from the start flag (Expert, UI-26) */
    onPlayOn?: () => void;
    /** Tempo mode: Play's one action, as its tooltip names it */
    playOnly?: string;
    onNavigate?: (direction: TimelineNavigation) => void;
    /** Fit the show in view, or back to the zoom from before fitting */
    onFit?: () => void;
    /** The show is fitted, so Fit goes back */
    fitted?: boolean;
    /** Zoom out (-1) or in (1) a step; with it, the two buttons show beside Fit (tempo mode) */
    onZoom?: (direction: 1 | -1) => void;
    canZoomIn?: boolean;
    canZoomOut?: boolean;
    /** Controls after Next that never fold */
    accessories?: ReactNode;
    /** Controls after those that fold into "⋯" on a narrow panel, such as Sound */
    secondary?: ReactNode;
    /** View controls at the row's end, such as Compact; they fold too */
    viewControls?: ReactNode;
    /** The go-to box seeks to a measure or rehearsal mark (view beats) */
    onSeek?: (beat: BeatPosition) => void;
    /** The go-to box selects a page, as clicking its box does */
    onSelectionChange?: (selection: TimelineSelection) => void;
}) {
    const { t } = useTranslate();
    const isTouch = useIsTouchMode();
    const rowRef = useRef<HTMLDivElement>(null);
    const width = useElementWidth(rowRef);
    const folded = width > 0 && width < TRANSPORT_FOLD_PX;
    const tight = width > 0 && width < TRANSPORT_TIGHT_PX;
    // While playing, the count being marched: the beat the playhead is in lands on the next count,
    // so a loop's first count reads as its own page's count 1, not the previous page's last
    // (UI-17 follow-up; the paused playhead rests on a landed count). The measure's beat is the
    // one playing, as the music has it (jo: "m2 beat 3" while beat 2 played)
    const readoutText = getPlayheadReadout(
        model,
        isPlaying ? Math.min(positionBeat + 1, model.beatCount) : positionBeat,
        positionBeat,
    );
    const goToMod = formatBinding("$mod+G", isMac());
    const [goTo, setGoTo] = useState<string | null>(null);
    const [goToFailed, setGoToFailed] = useState(false);
    const canGoTo = onSeek != null || onSelectionChange != null;
    const openGoTo = useCallback(() => {
        if (!canGoTo) return;
        setGoTo("");
        setGoToFailed(false);
    }, [canGoTo]);
    // G (the timelineGoTo action) opens the go-to box. The dispatcher skips it in a text
    // field or modal layer; an open popover or menu keeps its keys too (its typeahead takes G)
    useActionHandler(
        "timelineGoTo",
        () => {
            if (!overlayOpen()) openGoTo();
        },
        { enabled: canGoTo },
    );
    const submitGoTo = (text: string) => {
        const target = parseTimelineGoTo(text, model);
        if (!target) {
            setGoToFailed(true);
            return;
        }
        if (target.kind === "beat") onSeek?.(target.beat);
        else {
            const page = model.pages.find((p) => p.id === target.pageId);
            const ordered = model.pages
                .filter((p) => !p.isInitial)
                .sort((a, b) => a.atBeat - b.atBeat);
            const range = page
                ? getPageRange({
                      pages: ordered,
                      pageId: page.id,
                      beatCount: model.beatCount,
                  })
                : null;
            if (page?.isInitial) onSelectionChange?.({ kind: "home" });
            else if (range)
                onSelectionChange?.({ kind: "range", range, via: "page" });
        }
        setGoTo(null);
    };
    const readout =
        goTo !== null ? (
            <input
                autoFocus
                data-testid="timeline-go-to"
                aria-label={t("timeline.goTo.label")}
                aria-invalid={goToFailed || undefined}
                placeholder={t("timeline.goTo.placeholder")}
                value={goTo}
                onChange={(event) => {
                    setGoTo(event.target.value);
                    setGoToFailed(false);
                }}
                onKeyDown={(event) => {
                    event.stopPropagation();
                    if (event.key === "Enter") submitGoTo(goTo);
                    if (event.key === "Escape") setGoTo(null);
                }}
                onBlur={() => setGoTo(null)}
                className={clsx(
                    "bg-bg-1 text-text rounded-4 text-sub touch:h-44 h-22 w-[150px] min-w-0 border px-6 font-mono outline-hidden",
                    goToFailed ? "border-red" : "border-accent",
                )}
            />
        ) : (
            <button
                type="button"
                data-testid="timeline-readout"
                disabled={!canGoTo}
                onClick={openGoTo}
                aria-label={t("timeline.goTo.readoutLabel", {
                    position: readoutText.spoken,
                })}
                title={t("timeline.goTo.readoutTooltip", {
                    position: readoutText.spoken,
                    key: "G",
                    modKey: goToMod,
                })}
                className="text-text rounded-4 enabled:hover:bg-fg-2 text-sub touch:h-44 touch:items-center flex h-22 min-w-0 items-baseline gap-8 overflow-hidden px-4 font-mono leading-[22px] whitespace-nowrap"
            >
                {/* UI-13: a minimum width, so the transport doesn't shift as the count changes */}
                <span className="min-w-[15ch] shrink-0">
                    {readoutText.page}
                </span>
                {!tight && readoutText.measure && (
                    <span className="text-text-subtitle truncate">
                        {readoutText.measure}
                    </span>
                )}
            </button>
        );
    const fit = onFit && (
        <TransportButton
            label={t("timeline.fit.label")}
            shortcut={TRANSPORT_SHORTCUTS.fit}
            action="timelineFit"
            hint={
                <span className="text-text-subtitle text-sub flex items-center gap-4">
                    <T
                        keyName="timeline.fit.hint"
                        params={{
                            keys: () => <Shortcut binding="Mod+scroll" />,
                        }}
                    />
                </span>
            }
            pressed={fitted}
            onClick={onFit}
        >
            {FIT_ICON}
        </TransportButton>
    );
    const zoomHint = (
        <span className="text-text-subtitle text-sub flex items-center gap-4">
            <T
                keyName="timeline.zoom.hint"
                params={{ keys: () => <Shortcut binding="Mod+scroll" /> }}
            />
        </span>
    );
    const zoomButtons = onZoom && (
        <>
            <TransportButton
                label={t("timeline.zoom.out")}
                hint={zoomHint}
                testId="timeline-zoom-out"
                onClick={canZoomOut ? () => onZoom(-1) : undefined}
            >
                {ZOOM_OUT_ICON}
            </TransportButton>
            <TransportButton
                label={t("timeline.zoom.in")}
                hint={zoomHint}
                testId="timeline-zoom-in"
                onClick={canZoomIn ? () => onZoom(1) : undefined}
            >
                {ZOOM_IN_ICON}
            </TransportButton>
        </>
    );
    const divider = (
        <span aria-hidden="true" className="bg-stroke h-16 w-px shrink-0" />
    );
    // Tablet 3.5 (#888): the touch layout has its own compact row, on the same actions
    if (isTouch)
        return (
            <TransportTooltipProvider>
                <TimelineTouchTransport
                    isPlaying={isPlaying}
                    playLoops={playLoops}
                    playsOn={onPlayOn != null}
                    fromPlayhead={onPlayFromPlayhead != null}
                    playOnly={playOnly}
                    clock={clock}
                    readout={readout}
                    canFit={onFit != null}
                    fitted={fitted}
                />
            </TransportTooltipProvider>
        );
    return (
        <TransportTooltipProvider>
            <div
                ref={rowRef}
                role="group"
                aria-label={t("timeline.transport.label")}
                data-testid="timeline-transport"
                {...{ [TIMELINE_AREA_ATTRIBUTE]: "transport" }}
                className="border-stroke flex h-32 min-w-0 shrink-0 items-center gap-6 border-b px-6"
            >
                <div className="flex shrink-0 items-center gap-2">
                    <TransportNavigationButton
                        direction="previous"
                        onNavigate={onNavigate}
                    />
                    <TransportPlayButton
                        isPlaying={isPlaying}
                        onPlayingChange={onPlayingChange}
                        playLoops={playLoops}
                        onPlayFromPlayhead={onPlayFromPlayhead}
                        onPlayOn={onPlayOn}
                        playOnly={playOnly}
                    />
                    <TransportNavigationButton
                        direction="next"
                        onNavigate={onNavigate}
                    />
                </div>
                {(accessories != null || (secondary != null && !folded)) && (
                    <>
                        {divider}
                        <div className="flex shrink-0 items-center gap-6">
                            {accessories}
                            {!folded && secondary}
                        </div>
                    </>
                )}
                {divider}
                <div className="text-text-subtitle flex min-w-0 items-center gap-8">
                    {!folded && clock}
                    {readout}
                </div>
                <div className="ml-auto flex shrink-0 items-center gap-2">
                    {folded ? (
                        <Popover.Root>
                            <Popover.Trigger asChild>
                                <button
                                    type="button"
                                    aria-label={t("timeline.transport.more")}
                                    title={t("timeline.transport.moreTooltip")}
                                    className="rounded-4 text-text enabled:hover:bg-fg-2 focus-visible:ring-accent flex size-24 items-center justify-center outline-hidden focus-visible:ring-2"
                                >
                                    <DotsThreeIcon size={18} weight="bold" />
                                </button>
                            </Popover.Trigger>
                            <Popover.Portal>
                                <Popover.Content
                                    side="top"
                                    align="end"
                                    sideOffset={6}
                                    className="border-stroke bg-modal text-text shadow-modal rounded-6 z-50 flex items-center gap-8 border px-8 py-6"
                                >
                                    {clock}
                                    {secondary}
                                    {zoomButtons}
                                    {fit}
                                    {viewControls}
                                </Popover.Content>
                            </Popover.Portal>
                        </Popover.Root>
                    ) : (
                        <>
                            {zoomButtons}
                            {fit}
                            {viewControls}
                        </>
                    )}
                </div>
            </div>
        </TransportTooltipProvider>
    );
});

/**
 * The timeline panel (UI-12): one card, its transport as the header row and the timeline under
 * it, edge to edge, so the controls never take the timeline's width.
 */
export const TimelineShell = ({
    header,
    transport,
    children,
    viewportRef,
    className,
    pinnedHeight = 0,
    overlay,
    corner,
    waiting,
    hidden,
}: {
    /** A row over the transport (a band's header: tempo mode's) */
    header?: ReactNode;
    transport?: ReactNode;
    children: ReactNode;
    viewportRef: RefObject<HTMLDivElement | null>;
    className?: string;
    /** How tall the rows pinned at the viewport's top are, so a focused clip scrolls out from under them */
    pinnedHeight?: number;
    /** Drawn over the viewport, where it doesn't scroll (the playhead chip) */
    overlay?: ReactNode;
    /** Drawn in the bottom-left corner over the viewport, where it doesn't scroll (`TimelineBand.corner`) */
    corner?: ReactNode;
    /** The timeline isn't ready: the viewport can't be pressed or focused, and isn't read out */
    waiting?: boolean;
    /** The viewport takes its room, but isn't drawn */
    hidden?: boolean;
}) => {
    const { t } = useTranslate();
    return (
        <div
            className={clsx(
                "border-stroke bg-fg-1 text-text rounded-6 flex h-full min-h-0 min-w-0 flex-col overflow-visible border font-sans",
                className,
            )}
        >
            {header}
            {transport}
            {/* Its own stacking context: nothing on the timeline (+, the playhead) paints over a menu */}
            <section
                className={clsx(
                    "relative isolate flex min-h-0 min-w-0 flex-1 flex-col px-6 pt-4",
                    // Lane labels stick this far in, clear of `corner` (`LANE_LABEL_INSET`)
                    corner && "[--lane-label-inset:40px]",
                    // As the timeline it holds
                    waiting && "touch-none",
                )}
            >
                <div
                    ref={viewportRef}
                    data-testid="timeline-viewport"
                    // Where focus goes when the clip it was on is deleted (UI-14 review)
                    tabIndex={-1}
                    aria-label={t("timeline.label")}
                    inert={waiting}
                    // The scrollbar's track is always there, so zooming never changes the height
                    className={clsx(
                        "focus-visible:ring-accent rounded-4 min-h-0 min-w-0 flex-1 overflow-x-scroll overflow-y-auto outline-hidden focus-visible:ring-2",
                        hidden && "opacity-0",
                    )}
                    style={
                        pinnedHeight > 0
                            ? { scrollPaddingTop: pinnedHeight }
                            : undefined
                    }
                >
                    {children}
                </div>
                {overlay}
                {corner && (
                    // Flush with the viewport's left edge, just over its 5 px scrollbar
                    <div className="absolute bottom-6 left-6 z-[5]">
                        {corner}
                    </div>
                )}
            </section>
        </div>
    );
};

/** How far past the viewport's edge, in pixels, a scrub scrolls fastest */
const SCRUB_EDGE_SCROLL_MAX_PX = 80;

/**
 * Scrolls the timeline while a scrub is held past the viewport's edge, once a frame, faster the
 * further past it the pointer is. Each frame seeks again under the pointer, which the scroll has
 * moved along the show.
 */
const useScrubEdgeScroll = () => {
    const state = useRef<{
        frame: number;
        overshoot: number;
        viewport: HTMLElement | null;
        seekAgain: () => void;
    }>({ frame: 0, overshoot: 0, viewport: null, seekAgain: () => {} });
    const stop = useCallback(() => {
        cancelAnimationFrame(state.current.frame);
        state.current.frame = 0;
        state.current.viewport = null;
    }, []);
    useEffect(() => stop, [stop]);
    const follow = useCallback(
        (clientX: number, element: Element, seekAgain: () => void) => {
            const viewport = element.closest<HTMLElement>(
                '[data-testid="timeline-viewport"]',
            );
            const bounds = viewport?.getBoundingClientRect();
            const overshoot = !bounds
                ? 0
                : clientX < bounds.left
                  ? clientX - bounds.left
                  : clientX > bounds.right
                    ? clientX - bounds.right
                    : 0;
            if (!viewport || overshoot === 0) {
                stop();
                return;
            }
            Object.assign(state.current, { overshoot, viewport, seekAgain });
            if (state.current.frame) return;
            const step = () => {
                const current = state.current;
                if (!current.viewport) return;
                const before = current.viewport.scrollLeft;
                current.viewport.scrollLeft +=
                    clamp(
                        current.overshoot,
                        -SCRUB_EDGE_SCROLL_MAX_PX,
                        SCRUB_EDGE_SCROLL_MAX_PX,
                    ) / 4;
                // At either end of the show there is nothing more to scroll
                if (current.viewport.scrollLeft === before) {
                    stop();
                    return;
                }
                current.seekAgain();
                current.frame = requestAnimationFrame(step);
            };
            state.current.frame = requestAnimationFrame(step);
        },
        [stop],
    );
    return { follow, stop };
};

/**
 * Scrubbing by dragging along the page boxes (UI-12). A press that moves past the drag threshold
 * scrubs the playhead with the pointer and swallows the click that follows, so the box under the
 * release isn't selected; a press that doesn't move stays a click. The scrub's seeks are a `drag`
 * gesture and its release (or cancel) an `end` (UI-12 review). The handlers keep their identity
 * across renders (they read the latest arguments), so the boxes don't re-render for them.
 */
const useRulerScrub = (
    onSeek: TimelineSeek | undefined,
    beatCount: number,
    pixelsPerBeat: number,
    seekSnapBeats: readonly number[],
    scrubLine: TimelineLiveValue<number | null> | undefined,
    /** Where a finger's cancelled scrub goes back to (`useTimelinePointer`'s `restoreBeat`) */
    restoreBeat?: () => number | null,
) => {
    const latest = useRef({
        onSeek,
        beatCount,
        pixelsPerBeat,
        seekSnapBeats,
        scrubLine,
        restoreBeat,
    });
    latest.current = {
        onSeek,
        beatCount,
        pixelsPerBeat,
        seekSnapBeats,
        scrubLine,
        restoreBeat,
    };
    const edgeScroll = useScrubEdgeScroll();
    const [scrub] = useState(() => {
        let drag: {
            pointerId: number;
            startClientX: number;
            // Read again on every move, so a scroll during the scrub doesn't skew it
            surface: Element;
            scrubbing: boolean;
            lastBeat: number;
            /** How far it moves before it scrubs: further for a finger */
            slop: number;
            /** A finger's press: where a cancel puts the playhead back */
            restoreBeat: number | null;
        } | null = null;
        let swallowClick = false;
        const pointerBeat = (clientX: number, surface: Element) =>
            clamp(
                (clientX - surface.getBoundingClientRect().left) /
                    latest.current.pixelsPerBeat,
                0,
                latest.current.beatCount,
            );
        const beatAt = (
            clientX: number,
            surface: Element,
            event: { readonly altKey: boolean },
        ) =>
            snapSeekBeat(
                pointerBeat(clientX, surface),
                latest.current.seekSnapBeats,
                latest.current.pixelsPerBeat,
                isPageSnapDisabled(event),
            );
        const scrubTo = (
            clientX: number,
            event: { readonly altKey: boolean },
        ) => {
            const current = drag;
            if (!current) return;
            const { onSeek, scrubLine } = latest.current;
            const beat = pointerBeat(clientX, current.surface);
            current.lastBeat = snapSeekBeat(
                beat,
                latest.current.seekSnapBeats,
                latest.current.pixelsPerBeat,
                isPageSnapDisabled(event),
            );
            // The seek only goes out when the beat changes; the line steps to the beat the playhead
            // is on (`scrubLineBeat`) in this move, without waiting for a render
            const landed = onSeek?.(current.lastBeat, { gesture: "drag" });
            scrubLine?.set(scrubLineBeat(current.lastBeat, landed));
        };
        const finish = (beat?: number) => {
            const current = drag;
            drag = null;
            edgeScroll.stop();
            if (current?.scrubbing)
                latest.current.onSeek?.(beat ?? current.lastBeat, {
                    gesture: "end",
                });
            latest.current.scrubLine?.set(null);
            return current;
        };
        return {
            /** A scrub still down when the ruler goes ends where it was */
            dispose: () => {
                if (drag) finish();
            },
            /** Whether this click ends a scrub or a range drag; a keyboard click (detail 0) never does */
            consumeClick: (event: { readonly detail: number }) => {
                const swallow = swallowClick && event.detail !== 0;
                swallowClick = false;
                return swallow;
            },
            handlers: {
                onPointerDown: (
                    event: ReactPointerEvent<HTMLButtonElement>,
                ) => {
                    swallowClick = false;
                    // A range-modifier press draws a range: the surface handles it, and the click
                    // it ends with mustn't select the box
                    if (event.button === 0 && isRangeModifier(event)) {
                        swallowClick = true;
                        return;
                    }
                    if (
                        !latest.current.onSeek ||
                        event.button !== 0 ||
                        event.ctrlKey
                    )
                        return;
                    const surface = event.currentTarget.closest(
                        '[data-testid="timeline-pointer-surface"]',
                    );
                    if (!surface) return;
                    const touch = event.pointerType === "touch";
                    drag = {
                        pointerId: event.pointerId,
                        startClientX: event.clientX,
                        surface,
                        scrubbing: false,
                        lastBeat: 0,
                        slop: timelineDragSlop(event.pointerType),
                        restoreBeat: touch
                            ? (latest.current.restoreBeat?.() ?? null)
                            : null,
                    };
                    event.currentTarget.setPointerCapture?.(event.pointerId);
                },
                onPointerMove: (
                    event: ReactPointerEvent<HTMLButtonElement>,
                ) => {
                    const current = drag;
                    if (!current || current.pointerId !== event.pointerId)
                        return;
                    if (
                        !current.scrubbing &&
                        Math.abs(event.clientX - current.startClientX) <
                            current.slop
                    )
                        return;
                    current.scrubbing = true;
                    scrubTo(event.clientX, event);
                    const { clientX, altKey } = event;
                    edgeScroll.follow(clientX, current.surface, () =>
                        scrubTo(clientX, { altKey }),
                    );
                },
                onPointerUp: (event: ReactPointerEvent<HTMLButtonElement>) => {
                    const current = drag;
                    if (!current || current.pointerId !== event.pointerId)
                        return;
                    swallowClick = current.scrubbing;
                    finish(
                        current.scrubbing
                            ? beatAt(event.clientX, current.surface, event)
                            : undefined,
                    );
                    // After the scrub has ended, so the capture's loss (below) finds nothing to end
                    event.currentTarget.releasePointerCapture?.(
                        event.pointerId,
                    );
                },
                // A finger's scrub cancelled by a second finger goes back to where it began
                onPointerCancel: () => {
                    finish(drag?.restoreBeat ?? undefined);
                },
                // The capture can go without a pointerup or pointercancel (the window loses focus
                // mid-drag and the button is released outside it): end the scrub as a cancel does
                onLostPointerCapture: () => {
                    if (drag) finish();
                },
            },
        };
    });
    // A scrub still down when the ruler goes (a variant switch, focusing the page timeline) ends
    // where it was, so the seek's owner doesn't wait for a release that never comes
    useEffect(() => scrub.dispose, [scrub]);
    return scrub;
};

type RulerScrub = ReturnType<typeof useRulerScrub>;

/**
 * A page box's name (UI-13), at its flag, sticking to the viewport's edge while the flag is
 * scrolled out of view, so a long page always shows its name. Set heavier than the counts and
 * measure numbers under it, so the box and the weight tell them apart. Hidden when the box is too
 * narrow to read it, when zoomed far out (UI-12). It slides no further left than its box's
 * padding.
 */
const PageBoxLabel = memo(function PageBoxLabel({
    label,
    shown,
}: {
    label: string;
    shown: boolean;
}) {
    return shown ? (
        <span className="sticky right-8 font-semibold">{label}</span>
    ) : null;
});

/** The ruler's page boxes in show order, each with its range (UI-9: previous flag to its own) */
const pageBoxesOf = (
    pages: readonly TimelinePageMarker[],
    beatCount: number,
) => {
    const orderedPages = pages
        .filter((page) => !page.isInitial)
        .sort((a, b) => a.atBeat - b.atBeat);
    return orderedPages.map((page) => ({
        page,
        range: getPageRange({
            pages: orderedPages,
            pageId: page.id,
            beatCount,
        }),
    }));
};

export const TimelineRuler = memo(function TimelineRuler({
    pages,
    measures,
    beatCount,
    pixelsPerBeat,
    selection,
    onSelectionChange,
    onSeek,
    initialPageWidth,
    showMeasures = true,
    seekSnapBeats = [],
    positionBeat,
    keyframes,
    keyframeMenu,
    holds,
    holdEdges,
    scrubLine,
    pageFlagMove,
    height = TIMELINE_PAGE_ROW_BOTTOM,
    flagSnapPlayhead,
    scrubRestoreBeat,
    lineBeats,
    onOpenPageMenu,
}: {
    /**
     * Where the start flag and the playhead are drawn (view beats): a grip under one of them has
     * no finger hit area, since the line wins there (UI-21)
     */
    lineBeats?: readonly number[];
    /**
     * Opens a page box's menu as a finger does (tablet 3.4), at a client point: the selected box's
     * "…" chip, in the touch layout. Without it, no chip.
     */
    onOpenPageMenu?: (target: TimelineMenuTarget, x: number, y: number) => void;
    pages: readonly TimelinePageMarker[];
    measures: readonly TimelineMeasureMarker[];
    beatCount: number;
    pixelsPerBeat: number;
    selection?: TimelineSelection;
    onSelectionChange?: (selection: TimelineSelection) => void;
    /** Dragging along the page boxes scrubs (UI-12); a click still selects the box */
    onSeek?: TimelineSeek;
    initialPageWidth: number;
    /** The measure numbers under the boxes; compact leaves them out */
    showMeasures?: boolean;
    /** Downbeats and page lines a scrub lands on when near (UI-12) */
    seekSnapBeats?: readonly number[];
    /** The playhead; a show without measures numbers the counts of its page (UI-13) */
    positionBeat?: BeatPosition;
    /** Where a scrub draws the playhead line, between beats (`useTimelinePointer`) */
    scrubLine?: TimelineLiveValue<number | null>;
    /** Moving page flags by their grips (research/move-page-flag); without it, no grips */
    pageFlagMove?: TimelinePageFlagMove;
    /** The timeline's height, for a dragged flag's line */
    height?: number;
    /** The playhead, which a dragged flag lands on when near, as on downbeats and page lines */
    flagSnapPlayhead?: () => BeatPosition;
    /** Where a finger's cancelled scrub puts the playhead back (`useTimelinePointer`) */
    scrubRestoreBeat?: () => number | null;
    /** Where the selected marchers are Set (#303); none without a selection */
    keyframes?: readonly TimelineKeyframe[];
    /** A diamond's right-click Unset actions (#306), by view beat; without it, no menu */
    keyframeMenu?: TimelineKeyframeMenu;
    /** The selected marchers' hold bars and departures (#472, #477), view beats */
    holds?: SelectionHolds;
    /** The draggable ends of their Held bars (#475), view beats; without it, none */
    holdEdges?: TimelineHoldEdges;
}) {
    // A dragged flag snaps to downbeats, never to page lines (`flagSnapBeat`)
    const flagDownbeats = useMemo(
        () => measures.map((measure) => measure.atBeat),
        [measures],
    );
    // The flag moves the pages don't show yet, in order, playing or not. A step's beat is null
    // until it has landed
    const [sentMoves, setSentMoves] = useState<
        readonly {
            readonly key: symbol;
            readonly pageId: string | number;
            readonly beat: BeatPosition | null;
        }[]
    >([]);
    const sendFlagMove = useCallback<
        ComponentProps<typeof TimelinePageFlagGrips>["onSend"]
    >((pageId, beat, send) => {
        const key = Symbol();
        setSentMoves((moves) => [...moves, { key, pageId, beat }]);
        const landed = (beat: BeatPosition) =>
            setSentMoves((moves) =>
                moves.map((m) => (m.key === key ? { ...m, beat } : m)),
            );
        void Promise.resolve(send(landed)).finally(() =>
            setSentMoves((moves) => moves.filter((m) => m.key !== key)),
        );
    }, []);
    // A dragged flag, drawn where it would land: its box and the next one resize with it
    const [draggedFlag, setDraggedFlag] =
        useState<TimelinePageFlagPreview | null>(null);
    useEffect(() => {
        if (!pageFlagMove) setDraggedFlag(null);
    }, [pageFlagMove]);
    useKeepAllDrawn(draggedFlag !== null || sentMoves.length > 0);
    // Rehearsal tabs are never thinned; a number gives way to a tab near it (UI-12). A tab's own
    // measure number goes just right of the tab when there's room before the next number or tab,
    // so a renumbered measure (C at m. 101) stays readable (tempo mode)
    const visibleMeasures = useMemo(() => {
        const tabbed = measures.filter((measure) =>
            measure.rehearsalMark?.trim(),
        );
        const tabBeats = tabbed.map((measure) => measure.atBeat);
        const plain: MeasureNumberMarker[] = filterMarkersByMinimumSpacing(
            measures.filter(
                (measure) =>
                    !measure.rehearsalMark?.trim() &&
                    tabBeats.every(
                        (beat) =>
                            Math.abs(beat - measure.atBeat) * pixelsPerBeat >=
                            26,
                    ),
            ),
            pixelsPerBeat,
        );
        const lefts = [...plain.map((m) => m.atBeat), ...tabBeats]
            .map((beat) => beat * pixelsPerBeat)
            .sort((a, b) => a - b);
        const beside = tabbed.flatMap((measure) => {
            const x = measure.atBeat * pixelsPerBeat;
            // the tab: a 2 px bar, padding and its letters in 10 px mono
            const tab = Math.max(
                16,
                measure.rehearsalMark!.trim().length * 6.5 + 10,
            );
            const digits = measure.label.replace(/^m/i, "").length;
            const end = x + tab + 3 + digits * 6.5 + 4;
            const next = lefts.find((left) => left > x + 0.5);
            return next === undefined || next >= end
                ? [{ ...measure, offsetPx: tab }]
                : [];
        });
        return [...plain, ...beside];
    }, [measures, pixelsPerBeat]);
    const scrub = useRulerScrub(
        onSeek,
        beatCount,
        pixelsPerBeat,
        seekSnapBeats,
        scrubLine,
        scrubRestoreBeat,
    );
    const initialPage = pages.find((page) => page.isInitial);
    // UI-9: the initial box is home; a page box is its range, previous flag to its own flag.
    // Worked out once per change of the pages, not for each box on every render.
    const flagPages = useMemo(
        () =>
            pagesWithFlagMoves(
                pages,
                sentMoves.flatMap(({ pageId, beat }) =>
                    beat === null ? [] : { pageId, beat },
                ),
            ),
        [pages, sentMoves],
    );
    const flagBoxes = useMemo(
        () => pageBoxesOf(flagPages, beatCount),
        [beatCount, flagPages],
    );
    const flagPreview = useMemo(
        () => fitFlagPreview(flagPages, draggedFlag),
        [draggedFlag, flagPages],
    );
    const pageBoxes = useMemo(() => {
        const shown = pagesWithFlagMoves(
            flagPages,
            flagPreview ? [flagPreview] : [],
        );
        return shown === flagPages ? flagBoxes : pageBoxesOf(shown, beatCount);
    }, [beatCount, flagBoxes, flagPreview, flagPages]);
    const pageRanges = useMemo(
        () => new Map(pageBoxes.map(({ page, range }) => [page.id, range])),
        [pageBoxes],
    );
    // A dragged hold edge lands on page lines too (#475)
    const flagBeats = useMemo(
        () =>
            flagBoxes.flatMap(({ range }) =>
                range ? [range.endBeatIndex] : [],
            ),
        [flagBoxes],
    );
    // The boxes only re-render when which of them is selected changes, not for every new window
    // (a scrub moves the window's end every beat)
    const selectedRange = getSelectionRange(selection);
    const homeSelected = selection?.kind === "home";
    // UI-25: a move split off a page's timeline has the box's range; while its clip is the
    // window, the box isn't selected
    const onClip = selection?.kind === "range" && selection.onClip === true;
    const selectedBoxIds = pageBoxes
        .filter(
            ({ range }) =>
                !onClip && range !== null && sameRange(range, selectedRange),
        )
        .map(({ page }) => page.id)
        .join("\n");
    // UI-13: with no measures, the row under the boxes numbers the counts of the playhead's page,
    // each just left of the tick it lands on, so a page's last count sits on its flag
    const countsAt =
        showMeasures && measures.length === 0 && positionBeat != null
            ? getPageCountAt({ pages }, positionBeat)
            : null;
    const countsTotal = countsAt?.total ?? null;
    const countsStart = countsAt?.startBeat ?? null;
    // Shift+click (UI-17 follow-up) extends the window over every page from the selected one to
    // the clicked one, as Shift+click selects a run of clips; the start flag pins at the first
    const selectPage = useLatestCallback(
        (page: TimelinePageMarker, extend = false) => {
            if (page.isInitial) {
                onSelectionChange?.({ kind: "home" });
                return;
            }
            const range = pageRanges.get(page.id) ?? null;
            if (!range) return;
            if (extend && selectedRange) {
                onSelectionChange?.({
                    kind: "range",
                    range: {
                        startBeatIndex: Math.min(
                            selectedRange.startBeatIndex,
                            range.startBeatIndex,
                        ),
                        endBeatIndex: Math.max(
                            selectedRange.endBeatIndex,
                            range.endBeatIndex,
                        ),
                    },
                    via: "pages",
                });
                return;
            }
            onSelectionChange?.({
                kind: "range",
                range,
                via: extend ? "pages" : "page",
            });
        },
    )!;
    return (
        <>
            <TimelineRulerBoxes
                initialPage={initialPage}
                pageBoxes={pageBoxes}
                homeSelected={homeSelected}
                selectedBoxIds={selectedBoxIds}
                beatCount={beatCount}
                pixelsPerBeat={pixelsPerBeat}
                initialPageWidth={initialPageWidth}
                scrub={scrub}
                onSelectPage={selectPage}
                onOpenPageMenu={onOpenPageMenu}
            />
            {pageFlagMove && (
                <TimelinePageFlagGrips
                    boxes={flagBoxes}
                    homeLabel={initialPage?.label}
                    beatCount={beatCount}
                    pixelsPerBeat={pixelsPerBeat}
                    height={height}
                    snapBeats={flagDownbeats}
                    snapPlayhead={flagSnapPlayhead}
                    pageFlagMove={pageFlagMove}
                    preview={flagPreview}
                    onPreviewChange={setDraggedFlag}
                    saving={sentMoves.length > 0}
                    onSend={sendFlagMove}
                    onSelectPage={selectPage}
                    selectedBoxIds={selectedBoxIds}
                    lineBeats={lineBeats}
                />
            )}
            {holds && (
                <TimelineHoldBars
                    holds={holds}
                    pages={pages}
                    pixelsPerBeat={pixelsPerBeat}
                />
            )}
            {holdEdges && (
                <TimelineHoldEdgeHandles
                    edges={holdEdges}
                    pages={pages}
                    beatCount={beatCount}
                    pixelsPerBeat={pixelsPerBeat}
                    pageBeats={flagBeats}
                    downbeats={flagDownbeats}
                    snapPlayhead={flagSnapPlayhead}
                />
            )}
            {keyframes && (
                <TimelineKeyframes
                    keyframes={keyframes}
                    pages={pages}
                    pixelsPerBeat={pixelsPerBeat}
                    onSeek={onSeek}
                    menu={keyframeMenu}
                />
            )}
            {showMeasures && (
                <TimelineRulerNumbers
                    visibleMeasures={visibleMeasures}
                    countsTotal={countsTotal}
                    countsStart={countsStart}
                    pixelsPerBeat={pixelsPerBeat}
                />
            )}
        </>
    );
});

/** The ruler's page boxes (`TimelineRuler`) */
const TimelineRulerBoxes = memo(function TimelineRulerBoxes({
    initialPage,
    pageBoxes,
    homeSelected,
    selectedBoxIds,
    beatCount,
    pixelsPerBeat,
    initialPageWidth,
    scrub,
    onSelectPage,
    onOpenPageMenu,
}: {
    initialPage: TimelinePageMarker | undefined;
    pageBoxes: readonly {
        page: TimelinePageMarker;
        range: TimelineBeatRange | null;
    }[];
    homeSelected: boolean;
    /** The ids of the selected boxes, one per line */
    selectedBoxIds: string;
    beatCount: number;
    pixelsPerBeat: number;
    initialPageWidth: number;
    scrub: RulerScrub;
    onSelectPage: (page: TimelinePageMarker, extend?: boolean) => void;
    /** Tablet 3.4: the selected page box's "…" chip opens its menu; without it, no chip */
    onOpenPageMenu?: (target: TimelineMenuTarget, x: number, y: number) => void;
}) {
    const { t } = useTranslate();
    const selectedIds = new Set(selectedBoxIds.split("\n"));
    const openPageMenu = onOpenPageMenu ?? null;
    const isOffScreen = useIsOffScreen();
    return (
        <>
            <div
                data-testid="timeline-page-ruler"
                // Clipped without being a scroll container, so labels can stick to the viewport
                className="border-stroke bg-fg-2 rounded-6 absolute overflow-clip border font-mono"
                style={{
                    top: TIMELINE_PAGE_ROW_TOP,
                    height: TIMELINE_PAGE_ROW_HEIGHT,
                    left: -initialPageWidth,
                    width: beatCount * pixelsPerBeat + initialPageWidth,
                }}
            >
                {initialPage && (
                    <button
                        type="button"
                        data-timeline-interactive="true"
                        data-touch-yield=""
                        data-testid="timeline-initial-page"
                        aria-label={t("timeline.page.label", {
                            pageName: initialPage.label,
                        })}
                        title={t("timeline.page.homeTooltip", {
                            page: initialPage.label,
                        })}
                        aria-pressed={homeSelected}
                        {...scrub.handlers}
                        onClick={(event) => {
                            if (!scrub.consumeClick(event))
                                onSelectPage(initialPage);
                        }}
                        // eslint-disable-next-line no-restricted-syntax -- the inner corner of the rounded-6 page row inside its 1 px border
                        className="border-stroke text-text focus-visible:ring-accent text-sub absolute top-0 left-0 flex h-full items-center justify-center rounded-l-[5px] border-r outline-hidden focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-inset aria-pressed:z-10 aria-pressed:ring-1 aria-pressed:ring-[var(--color-accent)] aria-pressed:ring-inset"
                        style={{ width: initialPageWidth }}
                    >
                        {/* UI-13: a house, so home's "0" isn't read as a count or a measure */}
                        {HOUSE_ICON}
                    </button>
                )}
                {pageBoxes.map(({ page, range }) =>
                    range ? (
                        <TimelinePageBox
                            key={page.id}
                            page={page}
                            range={range}
                            selected={selectedIds.has(String(page.id))}
                            hasMenuChip={
                                openPageMenu !== null &&
                                selectedIds.has(String(page.id))
                            }
                            pixelsPerBeat={
                                isOffScreen(
                                    range.startBeatIndex,
                                    range.endBeatIndex,
                                )
                                    ? null
                                    : pixelsPerBeat
                            }
                            beatCount={beatCount}
                            initialPageWidth={initialPageWidth}
                            scrub={scrub}
                            onSelectPage={onSelectPage}
                        />
                    ) : null,
                )}
            </div>
            {/* Outside the row's clip, so their finger areas take the row's full height, border too */}
            {openPageMenu &&
                pageBoxes.map(({ page, range }) =>
                    range && selectedIds.has(String(page.id)) ? (
                        <TimelinePageMenuChip
                            key={`menu-${page.id}`}
                            page={page}
                            range={range}
                            pixelsPerBeat={pixelsPerBeat}
                            initialPageWidth={initialPageWidth}
                            onOpen={openPageMenu}
                        />
                    ) : null,
                )}
        </>
    );
});

/** A page box on the ruler (`TimelineRulerBoxes`): only re-renders when it changes */
const TimelinePageBox = memo(function TimelinePageBox({
    page,
    range,
    selected,
    hasMenuChip,
    pixelsPerBeat: drawnPixelsPerBeat,
    beatCount,
    initialPageWidth,
    scrub,
    onSelectPage,
}: {
    page: TimelinePageMarker;
    range: TimelineBeatRange;
    selected: boolean;
    /** The box has the "…" chip in the touch layout (tablet 3.4): its label keeps clear of it */
    hasMenuChip: boolean;
    /** Null while it is off screen (`useIsOffScreen`): the box is parked */
    pixelsPerBeat: number | null;
    beatCount: number;
    initialPageWidth: number;
    scrub: RulerScrub;
    onSelectPage: (page: TimelinePageMarker, extend?: boolean) => void;
}) {
    const { t } = useTranslate();
    const pixelsPerBeat = drawnPixelsPerBeat ?? 0;
    const boxWidth =
        (range.endBeatIndex - range.startBeatIndex) * pixelsPerBeat;
    const boxLeft =
        initialPageWidth + beatToX(range.startBeatIndex, pixelsPerBeat);
    const labelShown = pageLabelFits(page.label, boxWidth);
    return (
        <button
            type="button"
            data-timeline-interactive="true"
            // A finger near a flag, grip or keyframe over the box takes that target (3.3)
            data-touch-yield=""
            {...timelineRangeTargetProps(range, undefined, page.id)}
            // A finger's long press opens the box's menu (tablet 3.4), not the button's hint
            data-own-long-press=""
            aria-label={t("timeline.page.label", { pageName: page.label })}
            aria-pressed={selected}
            {...scrub.handlers}
            onClick={(event) => {
                if (scrub.consumeClick(event)) return;
                // macOS ctrl+click opens the context menu (UI-9: no selection change)
                if (!event.ctrlKey)
                    onSelectPage(page, isModifierHeld(event, "shift"));
            }}
            className={clsx(
                "border-stroke text-text focus-visible:ring-accent text-sub absolute top-0 flex h-full items-center justify-end border-r px-8 outline-hidden focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-inset aria-pressed:z-10 aria-pressed:ring-1 aria-pressed:ring-[var(--color-accent)] aria-pressed:ring-inset",
                hasMenuChip && "touch:pr-48",
                drawnPixelsPerBeat === null && PARKED_CLASS,
            )}
            style={
                drawnPixelsPerBeat === null
                    ? parkedSpan(range, beatCount, initialPageWidth, 1)
                    : { left: boxLeft, width: boxWidth }
            }
        >
            <PageBoxLabel label={page.label} shown={labelShown} />
        </button>
    );
});

/** The page box chip's drawn size, as the clip's ⋯ (UI-14) */
const PAGE_MENU_CHIP_WIDTH = 18;
const PAGE_MENU_CHIP_HEIGHT = 16;
/** How far in from the box's end the chip sits: clear of the end flag's grip bar */
const PAGE_MENU_CHIP_INSET = 22;

/**
 * The selected page box's "…" chip (tablet plan 3.4), shown only in the touch layout: a finger
 * can't right-click, so it opens the box's full menu, the right-click's entries with **Edit move**
 * first (a mouse double-clicks the box for that). Drawn as the clip's ⋯, with a hit area 44px wide
 * and as tall as the page row, so it never takes a scrub on the measure numbers, that follows the
 * press rules of tablet 3.3 (`findTouchHit`). It isn't marked as the selected object's: a finger
 * nearer a keyframe, the playhead or the start flag than the chip takes that instead, so the
 * chip never steals their near misses. A press right on the chip is the chip's. It sits inside
 * the box's end, clear of the end flag's grip.
 */
const TimelinePageMenuChip = memo(function TimelinePageMenuChip({
    page,
    range,
    pixelsPerBeat,
    initialPageWidth,
    onOpen,
}: {
    page: TimelinePageMarker;
    range: TimelineBeatRange;
    pixelsPerBeat: number;
    initialPageWidth: number;
    onOpen: (target: TimelineMenuTarget, x: number, y: number) => void;
}) {
    const { t } = useTranslate();
    const boxLeft =
        initialPageWidth + beatToX(range.startBeatIndex, pixelsPerBeat);
    const boxRight =
        initialPageWidth + beatToX(range.endBeatIndex, pixelsPerBeat);
    // In the ruler's parent: the row's box starts `initialPageWidth` left of beat 0
    const left =
        Math.max(
            boxLeft + 2,
            boxRight - PAGE_MENU_CHIP_INSET - PAGE_MENU_CHIP_WIDTH,
        ) - initialPageWidth;
    // Centred in the page row, inside its 1px border
    const inset = (TIMELINE_PAGE_ROW_HEIGHT - PAGE_MENU_CHIP_HEIGHT) / 2;
    const open = (element: Element) => {
        const rect = element.getBoundingClientRect();
        onOpen({ range, pageId: String(page.id) }, rect.left, rect.bottom + 4);
    };
    return (
        <button
            type="button"
            data-testid="timeline-page-menu-button"
            data-timeline-interactive="true"
            // Its long press opens the menu too, not the button's hint
            data-own-long-press=""
            aria-haspopup="menu"
            aria-label={t("timeline.page.optionsLabel", {
                pageName: page.label,
            })}
            // A press on it never scrubs
            onPointerDown={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
            onClick={(event) => open(event.currentTarget)}
            // Its right-click (or a finger's long press on it) is the box's menu, too
            onContextMenu={(event) => {
                event.preventDefault();
                event.stopPropagation();
                open(event.currentTarget);
            }}
            className="text-text bg-bg-1/70 hover:bg-fg-2 focus-visible:ring-accent rounded-4 touch:flex absolute z-20 hidden items-center justify-center outline-hidden focus-visible:ring-2"
            style={{
                left,
                top: TIMELINE_PAGE_ROW_TOP + inset,
                width: PAGE_MENU_CHIP_WIDTH,
                height: PAGE_MENU_CHIP_HEIGHT,
            }}
        >
            <DotsThreeIcon size={12} weight="bold" />
            {/* 44px wide and the page row's height: below the row the measure numbers scrub, and
                above it the headroom is the pennant's and the loop ends' (UI-20) */}
            <TouchHitArea
                className="touch:block pointer-events-auto absolute left-1/2 hidden w-full min-w-44 -translate-x-1/2"
                style={{ top: -inset, height: TIMELINE_PAGE_ROW_HEIGHT }}
            />
        </button>
    );
});

/** A measure number to draw, `offsetPx` right of its bar line when a rehearsal tab is there */
type MeasureNumberMarker = TimelineMeasureMarker & {
    readonly offsetPx?: number;
};

/**
 * The measure numbers under the page boxes (`TimelineRuler`), or a show without measures' counts
 * of the playhead's page (UI-13, from `countsStart`, `countsTotal` of them)
 */
const TimelineRulerNumbers = memo(function TimelineRulerNumbers({
    visibleMeasures,
    countsTotal,
    countsStart,
    pixelsPerBeat,
}: {
    visibleMeasures: readonly MeasureNumberMarker[];
    countsTotal: number | null;
    countsStart: number | null;
    pixelsPerBeat: number;
}) {
    const isOffScreen = useIsOffScreen();
    const pageCounts =
        countsTotal != null && countsStart != null
            ? getVisiblePageCounts(countsTotal, pixelsPerBeat).map((count) => ({
                  count,
                  atBeat: countsStart + count,
              }))
            : [];
    return (
        // UI-12: measure numbers without the "M"; a measure with a rehearsal mark shows the
        // mark (TimelineRehearsalMarkers), with its number after it when there's room
        // Each number starts just right of its bar line, so the line doesn't cross it
        <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 h-16 font-mono"
            style={{ top: TIMELINE_PAGE_ROW_BOTTOM + 3 }}
        >
            {visibleMeasures
                .filter(
                    ({ atBeat, label, offsetPx = 0 }) =>
                        // Its letters are in 10 px mono
                        !isOffScreen(
                            atBeat,
                            atBeat,
                            offsetPx + label.length * 10,
                        ),
                )
                .map((measure) => (
                    <span
                        key={measure.id}
                        className="text-text text-micro absolute top-4 leading-none whitespace-nowrap opacity-75"
                        style={{
                            left:
                                beatToX(measure.atBeat, pixelsPerBeat) +
                                3 +
                                (measure.offsetPx ?? 0),
                        }}
                    >
                        {measure.label.replace(/^m/i, "")}
                    </span>
                ))}
            {pageCounts.map(({ count, atBeat }) => (
                <span
                    key={count}
                    data-testid="timeline-page-count"
                    className="text-text text-micro absolute top-4 -translate-x-full leading-none whitespace-nowrap opacity-75"
                    style={{
                        left: beatToX(atBeat, pixelsPerBeat) - 2,
                    }}
                >
                    {count}
                </span>
            ))}
        </div>
    );
});

export const TimelinePageLines = memo(function TimelinePageLines({
    pages,
    pixelsPerBeat,
    height,
}: {
    pages: readonly TimelinePageMarker[];
    pixelsPerBeat: number;
    height: number;
}) {
    const isOffScreen = useIsOffScreen();
    return (
        <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
        >
            {pages
                .filter(
                    (page) =>
                        !page.isInitial &&
                        !isOffScreen(page.atBeat, page.atBeat),
                )
                .map((page) => (
                    <span
                        key={page.id}
                        className="bg-text absolute w-px opacity-[0.24]"
                        style={{
                            top: TIMELINE_PAGE_ROW_BOTTOM,
                            left: Math.round(
                                beatToX(page.atBeat, pixelsPerBeat),
                            ),
                            height: Math.max(
                                0,
                                height - TIMELINE_PAGE_ROW_BOTTOM,
                            ),
                        }}
                    />
                ))}
        </div>
    );
});

/**
 * The page row past the last page's flag, shaded darker: the pages have run out there. The counts
 * under it stay as they are, and it takes no presses.
 */
export const TimelinePastEndShade = memo(function TimelinePastEndShade({
    pages,
    pixelsPerBeat,
    width,
}: {
    pages: readonly TimelinePageMarker[];
    pixelsPerBeat: number;
    width: number;
}) {
    const lastFlag = getLastFlagBeat({ pages });
    if (lastFlag === null) return null;
    const left = Math.round(beatToX(lastFlag, pixelsPerBeat)) + 1;
    if (left >= width) return null;
    return (
        <div
            aria-hidden="true"
            data-testid="timeline-past-end-shade"
            className="pointer-events-none absolute bg-black/[0.07] dark:bg-black/40"
            style={{
                top: TIMELINE_PAGE_ROW_TOP,
                left,
                width: width - left,
                height: TIMELINE_PAGE_ROW_HEIGHT,
            }}
        />
    );
});

/** The ⋯ button's width, and its least height (UI-14): a 16px target at least */
const CLIP_MENU_BUTTON_WIDTH = 18;
const CLIP_MENU_BUTTON_MIN_HEIGHT = 16;

/** The narrowest clip that shows its label (UI-14); narrower ones keep it in the tooltip */
const CLIP_LABEL_MIN_WIDTH = 40;

/**
 * A move's inline name field (UI-14 Rename): it opens with the text selected; Enter or leaving it
 * commits, Esc cancels (`onDone(null)`); `byKey` says it closed by Enter or Esc. Its keys stay its own, so typing never reaches the
 * timeline's or the app's shortcuts (G, Space, Delete…), and a press in it never scrubs.
 */
export function TimelineMoveNameField({
    initial,
    onDone,
    className,
    style,
    ariaLabel,
}: {
    initial: string;
    onDone: (name: string | null, byKey: boolean) => void;
    className?: string;
    style?: CSSProperties;
    ariaLabel?: string;
}) {
    const { t } = useTranslate();
    const ref = useRef<HTMLInputElement>(null);
    const [value, setValue] = useState(initial);
    const done = useRef(false);
    // After the frame, so a menu closing doesn't take the focus back
    useEffect(() => {
        const frame = requestAnimationFrame(() => {
            ref.current?.focus();
            ref.current?.select();
        });
        return () => cancelAnimationFrame(frame);
    }, []);
    const finish = (name: string | null, byKey = false) => {
        if (done.current) return;
        done.current = true;
        onDone(name, byKey);
    };
    // UI-14 review: a field removed before it blurs (a click elsewhere on the timeline changes
    // the selection first) still saves what was typed, unless Esc cancelled it
    const latest = useRef({ value, finish });
    latest.current = { value, finish };
    useEffect(
        () => () => {
            // Only an edited field: StrictMode's mount check unmounts it untouched
            if (latest.current.value !== initial)
                latest.current.finish(latest.current.value);
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [],
    );
    const atLimit = value.length >= MOVE_NAME_MAX_LENGTH;
    return (
        <>
            <input
                ref={ref}
                data-testid="timeline-move-name-field"
                data-timeline-interactive="true"
                data-timeline-own-keys="true"
                aria-label={ariaLabel ?? t("timeline.move.nameField")}
                maxLength={MOVE_NAME_MAX_LENGTH}
                value={value}
                onChange={(event) => setValue(event.target.value)}
                onKeyDown={(event) => {
                    event.stopPropagation();
                    if (event.key === "Enter") {
                        event.preventDefault();
                        finish(value, true);
                    } else if (event.key === "Escape") {
                        event.preventDefault();
                        finish(null, true);
                    }
                }}
                onBlur={() => finish(value)}
                onPointerDown={(event) => event.stopPropagation()}
                onDoubleClick={(event) => event.stopPropagation()}
                onContextMenu={(event) => event.stopPropagation()}
                className={clsx(
                    "bg-bg-1 text-text border-accent rounded-4 text-sub border px-4 outline-hidden",
                    className,
                )}
                style={style}
            />
            {atLimit && (
                <span
                    data-testid="timeline-move-name-limit"
                    role="status"
                    className={clsx(
                        "bg-bg-1 text-text-subtitle rounded-4 border-stroke text-micro pointer-events-none border px-4 whitespace-nowrap",
                        className,
                    )}
                    style={{
                        left: style?.left,
                        // Above the field: the timeline clips anything below its last row
                        top:
                            typeof style?.top === "number"
                                ? style.top - 16
                                : undefined,
                    }}
                >
                    {t("timeline.move.nameLimit", {
                        count: MOVE_NAME_MAX_LENGTH,
                    })}
                </span>
            )}
        </>
    );
}

/** The drop's spring: about a third of a second, no overshoot (a clip can't bounce into its row) */
const CLIP_DROP_SPRING = { tension: 260, friction: 30, clamp: true };

/**
 * A clip dropping out of a page box (`useClipDrops`): its top springs from `dropFrom` (the page
 * row, where the pinned header hides it) to `top`, so it slides out from under the page bar into
 * its row. `dropping` is true until it lands: only then does the clip read the spring, which
 * reaches the DOM a frame after a change, so a clip at rest draws where it is, the frame it is.
 * A new `top` mid-way (the rows repacked) ends the drop. With reduced motion there is no drop.
 */
function useClipDropSpring(top: number, dropFrom: number | undefined) {
    const dropped = dropFrom !== undefined && !prefersReducedMotion();
    // The top the clip is dropping to; null once it lands or its top moves on
    const [droppingTo, setDroppingTo] = useState<number | null>(
        dropped ? top : null,
    );
    const [spring, api] = useSpring(() => ({
        // The first paint is already up in the page row
        y: dropped ? dropFrom : top,
        config: CLIP_DROP_SPRING,
    }));
    useEffect(() => {
        if (!dropped) return;
        setDroppingTo(top);
        void api.start({
            from: { y: dropFrom },
            to: { y: top },
            onRest: () => setDroppingTo(null),
        });
        // The top is read when the drop starts; a later change ends the drop instead
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [api, dropped, dropFrom]);
    const dropping = droppingTo !== null && droppingTo === top;
    useEffect(() => {
        if (droppingTo !== null && !dropping) {
            api.stop();
            setDroppingTo(null);
        }
    }, [api, dropping, droppingTo]);
    return { y: dropping ? spring.y : top, dropping };
}

export const TimelineTrackClip = memo(function TimelineTrackClip({
    track,
    pixelsPerBeat,
    offScreen = false,
    top,
    height,
    selected,
    linked = false,
    onSelect,
    onRangeCommit,
    beatCount,
    snapBeats = [],
    micro = false,
    barHeight,
    downbeats,
    snapPlayhead,
    moveCommands,
    renaming = false,
    onRenameStart,
    onRenameEnd,
    resize,
    peel,
    dropFrom,
    onDropEnd,
}: {
    track: TimelineTrack;
    pixelsPerBeat: number;
    /**
     * Away from the view while the timeline zooms (`useIsOffScreen`): it is parked. Never while
     * selected: its ⋯ button can take the focus too
     */
    offScreen?: boolean;
    top: number;
    height: number;
    selected: boolean;
    /**
     * The clip dropped out of a page box (`useClipDrops`): the top it slides down from, the page
     * row, to `top`
     */
    dropFrom?: number;
    /** The drop landed (or there was none to make): the clip is in its row */
    onDropEnd?: (trackId: TimelineTrackId) => void;
    /** Another clip of the same spec timeline is selected; this one moves with it */
    linked?: boolean;
    /** A click selects the clip; Shift+click (`extend`) also selects it beside the selected one (UI-25) */
    onSelect?: (
        trackId: TimelineTrackId,
        options?: { readonly extend?: boolean },
    ) => void;
    onRangeCommit?: (change: TimelineRangeChange) => TimelineRangeCommitResult;
    beatCount?: number;
    /** Page lines the clip's edges snap to while it moves (ui.md UI-2); Alt turns snapping off */
    snapBeats?: readonly number[];
    micro?: boolean;
    /**
     * The drawn bar's height, centered in `height` (UI-12 compact: a thin bar in a taller hit
     * area, so it can still be clicked, dragged and double-clicked). Without it the bar fills it.
     */
    barHeight?: number;
    /**
     * The move's commands (UI-14), by track id: the ⋯ button on the selected clip opens its
     * entries, as do the ContextMenu key and Shift+F10 on the focused clip; Enter selects it, then
     * Enter or F2 renames (F2 on any), and Delete or Backspace deletes the move. Stable across renders, so the memoized clip
     * doesn't redraw.
     */
    moveCommands?: TimelineMoveCommands<TimelineTrackId>;
    /** The inline name field is open over the clip (UI-14 Rename) */
    renaming?: boolean;
    /** **Rename move…**: asks the owner to open this clip's name field */
    onRenameStart?: (trackId: TimelineTrackId) => void;
    /** The name field closed */
    onRenameEnd?: (trackId: TimelineTrackId) => void;
    /** Downbeats a resized edge lands on when near (UI-15's edge rule) */
    downbeats?: readonly number[];
    /** The playhead, read when an edge drag starts, which the edge lands on when near */
    snapPlayhead?: () => number;
    /** Dragging the clip's start or end edge resizes it (resize-move); without it, no handles */
    resize?: TimelineClipResizeCommands;
    /** UI-25: dragging the clip down splits the selected marchers off; onto a move, merges */
    peel?: TimelineClipPeel;
}) {
    const { t } = useTranslate();
    const range = getTrackRange(track);
    // Where a move drag draws the clip, on the view axis. It's where it's drawn, not an offset
    // from the range, so the moved range arriving can't shift it again, even for the frame before
    // the effect below clears it (and even for a move stored from spec beat 0, whose start the
    // view folds onto beat 1)
    const [movePreview, setMovePreview] = useState<TimelineBeatRange | null>(
        null,
    );
    // The move menu opened from the ⋯ button or the keyboard (UI-14)
    const [menuOpen, setMenuOpen] = useState(false);
    const menuContent = useRef<HTMLDivElement>(null);
    useTouchPressOutside(menuOpen, menuContent, () => setMenuOpen(false));
    // Rename focuses its field and Delete removes the clip: after those, focus stays put
    const keepFocus = useRef(false);
    const trackId = track.id;
    const clipRef = useRef<HTMLButtonElement>(null);
    // More about the clip for screen readers (UI-14 round-2 review): why it is dashed, its keys
    const descriptionId = useId();
    const keysText = moveCommands
        ? selected || !onSelect
            ? t("timeline.clip.keysSelected")
            : t("timeline.clip.keys")
        : undefined;
    const description =
        track.description && keysText
            ? t("timeline.clip.descriptionWithKeys", {
                  description: track.description,
                  keys: keysText,
              })
            : track.description || keysText || undefined;
    const moveMenu = useMemo<TimelineMoveMenuActions | undefined>(
        () =>
            moveCommands && {
                onEdit: () => moveCommands.onEdit(trackId),
                onRename: () => onRenameStart?.(trackId),
                onDelete: () => moveCommands.onDelete(trackId),
                ...(moveCommands.onSelectMarchers
                    ? {
                          onSelectMarchers: () =>
                              moveCommands.onSelectMarchers!(trackId),
                      }
                    : {}),
                ...(moveCommands.onSplit
                    ? { onSplit: () => moveCommands.onSplit!(trackId) }
                    : {}),
                ...(moveCommands.splitDisabledReason
                    ? {
                          splitDisabledReason: () =>
                              moveCommands.splitDisabledReason!(trackId),
                      }
                    : {}),
                disabledReason: moveCommands.disabledReason,
                ...(moveCommands.extraFor
                    ? { extra: () => moveCommands.extraFor!(trackId) }
                    : {}),
            },
        [moveCommands, onRenameStart, trackId],
    );
    const onRenameDone = (name: string | null, byKey: boolean) => {
        onRenameEnd?.(trackId);
        // UI-14 review: Enter or Esc puts focus back on the clip, saved or cancelled. A field
        // closed any other way (a click, a blur, its clip going) leaves focus where it went, even
        // the page: a click on a marcher then keeps Delete and the arrows for the marchers, and a
        // click on another clip keeps them for that clip (code review)
        if (byKey) requestAnimationFrame(() => clipRef.current?.focus());
        // Unchanged writes nothing (an empty edit is refused)
        if (name !== null && name.trim() !== track.label.trim())
            moveCommands?.onRename(trackId, name);
    };
    const menuActions = moveMenu && {
        ...moveMenu,
        // Edit move isolates the move; don't take focus back to the clip either
        onEdit: () => {
            keepFocus.current = true;
            moveMenu.onEdit();
        },
        onRename: () => {
            keepFocus.current = true;
            moveMenu.onRename();
        },
        onDelete: () => {
            keepFocus.current = true;
            moveMenu.onDelete();
        },
    };
    // A drag ends with a click on the clip; that click mustn't also select it
    const draggedRef = useRef(false);
    const dragRef = useRef<{
        pointerId: number;
        startClientX: number;
        offset: number;
        /** Past the drag threshold: a move, not a click (UI-12: a click never snaps the clip) */
        moved: boolean;
        startClientY: number;
        /** UI-25: the drag is up or down (split or merge), locked once it moves */
        vertical: boolean;
        /**
         * Where the clip was drawn when the drag started, set once it moves: a drop still waiting
         * for its range (a move or a resize), or the range
         */
        from: TimelineBeatRange | null;
        /** How far it moves before it drags (`timelineDragSlop`) */
        slop: number;
    } | null>(null);
    const peeling = useClipPeel({ trackId: track.id, peel, clipRef });

    // A dropped clip stays drawn where it was dropped until its range arrives (or the commit
    // wrote nothing), instead of jumping back for a moment
    const releasedMove = useReleasedPreview(() => setMovePreview(null));
    const releaseMove = releasedMove.release;
    const [moving, setMoving] = useState(false);
    // A new range ends a dropped clip's wait. A drag started from the drop that was waiting for
    // this range goes on, and so does a press that hasn't moved; any other drag ends
    const rangeStart = range?.startBeatIndex;
    const rangeEnd = range?.endBeatIndex;
    useEffect(() => {
        const drag = dragRef.current;
        const arrived =
            rangeStart === undefined || rangeEnd === undefined
                ? null
                : { startBeatIndex: rangeStart, endBeatIndex: rangeEnd };
        if (drag?.from && sameRange(drag.from, arrived)) return;
        if (drag?.moved) {
            dragRef.current = null;
            setMoving(false);
        }
        releaseMove();
        setMovePreview(null);
    }, [rangeStart, rangeEnd, releaseMove]);
    // A cancelled drag goes back to where it started: a drop still waiting for its range waits on
    const backToStart = (from: TimelineBeatRange | null) => {
        if (from && range && !sameRange(from, range)) {
            setMovePreview(from);
            releasedMove.hold(undefined);
        } else setMovePreview(null);
    };
    // Esc cancels a move drag: nothing moves, and the click that ends it doesn't select (E14)
    useClipGestureEscape(moving, () => {
        const from = dragRef.current?.from ?? null;
        dragRef.current = null;
        draggedRef.current = true;
        setMoving(false);
        backToStart(from);
        peeling.cancel();
    });
    const drop = useClipDropSpring(top, dropFrom);
    const dropEnded = useLatestCallback(() => onDropEnd?.(track.id))!;
    useEffect(() => {
        if (dropFrom !== undefined && !drop.dropping) dropEnded();
    }, [drop.dropping, dropEnded, dropFrom]);
    const edgeResize = useClipEdgeResize({
        trackId: track.id,
        label: track.label,
        range,
        width: range
            ? (range.endBeatIndex - range.startBeatIndex) * pixelsPerBeat
            : 0,
        height,
        pixelsPerBeat,
        beatCount,
        snapBeats,
        downbeats,
        snapPlayhead,
        resize,
        // An edge dragged during a dropped move's wait starts from the drop, which gives way
        held: movePreview,
        selected,
        touchGroup: `clip:${track.id}`,
        onDragStart: () => {
            releaseMove();
            setMovePreview(null);
        },
    });

    // Until its range arrives the clip draws away from the range the timeline knows it by
    useKeepAllDrawn(
        moving ||
            movePreview !== null ||
            edgeResize.preview !== null ||
            drop.dropping ||
            menuOpen ||
            renaming,
    );

    if (!range) return null;
    // While it's dragged, or dropped and waiting for its range, the clip draws where it was left;
    // while an edge is dragged, the range it would take (resize-move)
    const drawn = movePreview ?? edgeResize.preview ?? range;
    const left = drawn.startBeatIndex * pixelsPerBeat;
    const width = (drawn.endBeatIndex - drawn.startBeatIndex) * pixelsPerBeat;
    const canMove = onRangeCommit != null && beatCount != null;
    /** The drag's offset from `from`, where the clip was drawn when it started */
    const getOffset = (
        clientX: number,
        startClientX: number,
        snapDisabled: boolean,
        from: TimelineBeatRange,
    ) => {
        const requested = snapRangeOffset({
            range: from,
            offset: (clientX - startClientX) / pixelsPerBeat,
            snapBeats: snapDisabled ? [] : snapBeats,
            pixelsPerBeat,
        });
        const minimum = -from.startBeatIndex;
        const maximum = Math.max(minimum, beatCount! - from.endBeatIndex);
        return clamp(requested, minimum, maximum);
    };
    const shifted = (from: TimelineBeatRange, offset: number) => ({
        startBeatIndex: from.startBeatIndex + offset,
        endBeatIndex: from.endBeatIndex + offset,
    });

    // UI-14: the ⋯ button sits at the clip's right end, or just past it when the clip is too
    // narrow for it, so the way in never hides; the label shows where it fits beside it
    const menuShown = moveMenu !== undefined && (selected || menuOpen);
    const menuInside = width >= CLIP_LABEL_MIN_WIDTH;
    const labelShown = !micro && width >= CLIP_LABEL_MIN_WIDTH;
    // The button rides at the right end of this span, and sticks to the timeline's visible right
    // edge while the clip's end is scrolled past it (`sticky`), so it never sits off screen
    // Inside, it stays clear of the end's resize handle (resize-move)
    const menuSpan = menuInside
        ? { left, width: width - 1 - clipHandleWidth(width) }
        : { left: left + width + 2, width: CLIP_MENU_BUTTON_WIDTH };
    const menuHeight = Math.max(height, CLIP_MENU_BUTTON_MIN_HEIGHT);

    return (
        <>
            <animated.button
                data-dropping={drop.dropping || undefined}
                type="button"
                data-timeline-interactive="true"
                data-testid="timeline-clip"
                // A finger's long press opens the move's menu (tablet 3.4), not the button's hint
                data-own-long-press={moveMenu ? "" : undefined}
                data-move-id={track.linkId}
                data-selected={selected}
                // A finger on the clip moves it, even inside another target's hit area (3.3)
                data-touch-keep={`clip:${track.id}`}
                // UI-14 review: its keys are its own; the app's Enter and arrows don't run
                data-timeline-own-keys={moveMenu ? "true" : undefined}
                ref={clipRef}
                {...timelineRangeTargetProps(range, track.id)}
                // UI-14 review: a move is named as one, in counts (`describeMoveClips`)
                aria-label={(() => {
                    const name =
                        track.accessibleName ??
                        t("timeline.clip.fallbackName", {
                            label: track.label,
                            from: range.startBeatIndex + 1,
                            to: range.endBeatIndex,
                        });
                    return moveMenu && selected
                        ? t("timeline.clip.selectedName", { name })
                        : name;
                })()}
                // A move says "selected" in its name (UI-14 round-2 review: "pressed" read as a
                // toggle); other clips keep the pressed state
                aria-pressed={moveMenu ? undefined : selected}
                aria-describedby={description ? descriptionId : undefined}
                data-linked={linked || undefined}
                title={[track.label, track.description]
                    .filter(Boolean)
                    .join("\n")}
                onClick={(event) => {
                    if (edgeResize.swallowClick()) return;
                    const dragged = draggedRef.current;
                    draggedRef.current = false;
                    // macOS ctrl+click opens the context menu (UI-9: no selection change)
                    if (!dragged && !event.ctrlKey && !isRangeModifier(event))
                        onSelect?.(
                            track.id,
                            isModifierHeld(event, "shift")
                                ? { extend: true }
                                : undefined,
                        );
                }}
                onKeyDown={(event) => {
                    if (!moveMenu) return;
                    // UI-14: the move's keys are the clip's; they never reach the app's shortcuts
                    // (Delete would delete a shape there)
                    if (event.key === "Delete" || event.key === "Backspace") {
                        event.preventDefault();
                        event.stopPropagation();
                        if (moveMenu.disabledReason == null)
                            moveMenu.onDelete();
                    } else if (isNudgeKey(event)) {
                        // UI-14 review: arrows on a focused clip do nothing; they would nudge
                        // the selected marchers unseen
                        event.preventDefault();
                        event.stopPropagation();
                    } else if (event.key === " ") {
                        // Space stays Play (the app's shortcut): it mustn't also click the clip
                        spaceStaysPlay(event);
                    } else if (event.key === "Enter" && !selected && onSelect) {
                        // Code review: Enter on a clip that isn't selected selects it, as a
                        // click does; it would otherwise reach the app's Enter shortcut (create
                        // a shape) too
                        event.preventDefault();
                        event.stopPropagation();
                        onSelect(track.id);
                    } else if (event.key === "Enter" || event.key === "F2") {
                        // Rename, as in a file list: Enter on the selected clip (or on any, where
                        // a clip can't be selected), F2 on any
                        event.preventDefault();
                        event.stopPropagation();
                        moveMenu.onRename();
                    } else if (
                        event.key === "ContextMenu" ||
                        (event.key === "F10" && event.shiftKey)
                    ) {
                        event.preventDefault();
                        event.stopPropagation();
                        setMenuOpen(true);
                    }
                }}
                onContextMenu={(event) => {
                    // The ContextMenu key also fires a contextmenu event; its menu is already open
                    if (menuOpen) {
                        event.preventDefault();
                        event.stopPropagation();
                    }
                }}
                onKeyUp={moveMenu ? spaceStaysPlay : undefined}
                onPointerDown={(event) => {
                    draggedRef.current = false;
                    edgeResize.resetClick();
                    // Ctrl (Cmd on macOS) draws a range from here instead (the surface handles it)
                    if (
                        (!canMove && !peel) ||
                        event.button !== 0 ||
                        event.ctrlKey ||
                        isRangeModifier(event)
                    )
                        return;
                    event.stopPropagation();
                    // A press during a dropped clip's wait keeps it: only a drag ends it (below),
                    // so a click (to select it) doesn't send it back for a moment
                    dragRef.current = {
                        pointerId: event.pointerId,
                        startClientX: event.clientX,
                        startClientY: event.clientY,
                        offset: 0,
                        moved: false,
                        vertical: false,
                        from: null,
                        slop: timelineDragSlop(event.pointerType),
                    };
                    event.currentTarget.setPointerCapture?.(event.pointerId);
                }}
                onPointerMove={(event) => {
                    const drag = dragRef.current;
                    if (!drag || drag.pointerId !== event.pointerId) return;
                    // UI-25: up or down first is a split or a merge, sideways a re-time
                    if (drag.vertical) {
                        peeling.move(
                            event.clientX,
                            event.clientY,
                            drag.startClientY,
                        );
                        return;
                    }
                    const dx = event.clientX - drag.startClientX;
                    const dy = event.clientY - drag.startClientY;
                    if (
                        !drag.moved &&
                        peel &&
                        isVerticalPeel(dx, dy) &&
                        Math.abs(dy) >= drag.slop
                    ) {
                        drag.vertical = true;
                        drag.moved = true;
                        setMoving(true);
                        peeling.move(
                            event.clientX,
                            event.clientY,
                            drag.startClientY,
                        );
                        return;
                    }
                    // Sideways first is a re-time; mostly up or down waits for the vertical lock
                    if (
                        !drag.moved &&
                        (Math.abs(dx) < drag.slop ||
                            (peel !== undefined &&
                                2 * Math.abs(dx) <= Math.abs(dy)))
                    )
                        return;
                    if (!canMove) return;
                    if (!drag.moved) {
                        drag.from = {
                            startBeatIndex: drawn.startBeatIndex,
                            endBeatIndex: drawn.endBeatIndex,
                        };
                        releaseMove();
                        edgeResize.letGo();
                        setMoving(true);
                    }
                    drag.moved = true;
                    const from = drag.from!;
                    const offset = getOffset(
                        event.clientX,
                        drag.startClientX,
                        isPageSnapDisabled(event),
                        from,
                    );
                    drag.offset = offset;
                    setMovePreview(shifted(from, offset));
                }}
                onPointerUp={(event) => {
                    const drag = dragRef.current;
                    if (!drag || drag.pointerId !== event.pointerId) return;
                    dragRef.current = null;
                    setMoving(false);
                    event.currentTarget.releasePointerCapture?.(
                        event.pointerId,
                    );
                    // A press that didn't move is a click: it selects (onClick) and moves nothing,
                    // even with an edge near a page line, which a zero offset would snap to
                    if (!drag.moved) return;
                    if (drag.vertical) {
                        draggedRef.current = true;
                        peeling.commit();
                        return;
                    }
                    const from = drag.from!;
                    // Recompute with the release's modifier state, as the selection flags do
                    const offset = getOffset(
                        event.clientX,
                        drag.startClientX,
                        isPageSnapDisabled(event),
                        from,
                    );
                    // A drag brought back to where it started is cancelled, not a click. One that
                    // started from a drop still waiting for its range waits on as that drop
                    draggedRef.current = true;
                    if (offset === 0 || !onRangeCommit) {
                        backToStart(from);
                        return;
                    }
                    // Drawn where it was dropped until the moved range arrives. The commit is a
                    // shift (`shiftTimeline`), so from a drop still waiting it adds to that drop
                    setMovePreview(shifted(from, offset));
                    releasedMove.hold(
                        onRangeCommit({
                            timelineId: track.id,
                            startBeatIndex: range.startBeatIndex + offset,
                            endBeatIndex: range.endBeatIndex + offset,
                        }),
                    );
                }}
                onPointerCancel={() => {
                    const drag = dragRef.current;
                    dragRef.current = null;
                    setMoving(false);
                    // A press that never moved leaves a dropped clip's wait alone
                    if (drag?.moved) backToStart(drag.from);
                    peeling.cancel();
                }}
                className={clsx(
                    // Focus is an offset outline, so it reads apart from the selected clip's
                    // flush ring (UI-14 review)
                    "focus-visible:outline-accent absolute overflow-visible outline-hidden transition-[filter,box-shadow] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 enabled:hover:brightness-110",
                    canMove &&
                        "cursor-grab! touch-none active:cursor-grabbing!",
                    micro ? "rounded-full" : "rounded-4",
                    offScreen && PARKED_CLASS,
                )}
                style={{
                    ...(offScreen && beatCount
                        ? parkedSpan(range, beatCount)
                        : { left, width }),
                    top: drop.y,
                    height,
                    boxShadow: selected
                        ? "0 0 0 2px var(--color-accent)"
                        : linked
                          ? "0 0 0 1px var(--color-accent)"
                          : undefined,
                }}
            >
                {edgeResize.handles}
                {edgeResize.tag}
                {edgeResize.preview && (
                    <span
                        data-testid="timeline-clip-resize-preview"
                        className={clsx(
                            "absolute inset-x-0 border",
                            barHeight === undefined && "inset-y-0",
                            micro ? "rounded-full" : "rounded-4",
                            edgeResize.preview.blockedBy
                                ? "border-red border-dashed"
                                : "border-transparent",
                        )}
                        style={{
                            ...(barHeight !== undefined && {
                                top: (height - barHeight) / 2,
                                height: barHeight,
                            }),
                            backgroundColor: `color-mix(in srgb, ${track.color} 82%, var(--color-bg-1))`,
                        }}
                    />
                )}
                {!edgeResize.preview &&
                    track.activitySpans.map((span) => {
                        const isFirst =
                            span.startBeatIndex === range.startBeatIndex;
                        const isLast = span.endBeatIndex === range.endBeatIndex;

                        return (
                            <span
                                key={`${span.startBeatIndex}-${span.endBeatIndex}`}
                                data-activity={
                                    span.active ? "active" : "inactive"
                                }
                                className={clsx(
                                    "absolute overflow-hidden",
                                    barHeight === undefined && "inset-y-0",
                                    isFirst &&
                                        (micro
                                            ? "rounded-l-full"
                                            : "rounded-l-4"),
                                    isLast &&
                                        (micro
                                            ? "rounded-r-full"
                                            : "rounded-r-4"),
                                    span.active
                                        ? "border border-transparent"
                                        : "border border-dashed",
                                )}
                                style={{
                                    ...(barHeight !== undefined && {
                                        top: (height - barHeight) / 2,
                                        height: barHeight,
                                    }),
                                    left:
                                        (span.startBeatIndex -
                                            range.startBeatIndex) *
                                        pixelsPerBeat,
                                    width:
                                        (span.endBeatIndex -
                                            span.startBeatIndex) *
                                        pixelsPerBeat,
                                    backgroundColor: span.active
                                        ? `color-mix(in srgb, ${track.color} 82%, var(--color-bg-1))`
                                        : `color-mix(in srgb, ${track.color} 12%, transparent)`,
                                    borderColor: span.active
                                        ? "transparent"
                                        : track.color,
                                }}
                            />
                        );
                    })}
                {labelShown && (
                    <span
                        data-testid="timeline-clip-label"
                        aria-hidden="true"
                        className="text-text text-micro pointer-events-none absolute top-1/2 left-4 block -translate-y-1/2 truncate leading-[12px] font-medium"
                        style={{
                            right:
                                menuShown && menuInside
                                    ? CLIP_MENU_BUTTON_WIDTH + 2
                                    : 4,
                        }}
                    >
                        {track.label}
                    </span>
                )}
            </animated.button>
            {menuShown && moveMenu && (
                <DropdownMenu.Root
                    open={menuOpen}
                    onOpenChange={setMenuOpen}
                    modal={false}
                >
                    <div
                        data-testid="timeline-clip-menu-anchor"
                        className="pointer-events-none absolute z-[45] flex justify-end"
                        style={{
                            left: menuSpan.left,
                            width: menuSpan.width,
                            top: top + (height - menuHeight) / 2,
                            height: menuHeight,
                        }}
                    >
                        <DropdownMenu.Trigger asChild>
                            <button
                                type="button"
                                data-testid="timeline-clip-menu-button"
                                data-timeline-interactive="true"
                                // Its menu, not the button's hint, on a finger's long press
                                data-own-long-press=""
                                data-timeline-own-keys="true"
                                // Space stays Play (UI-14 round-2 review): it doesn't open the menu
                                onKeyDown={spaceStaysPlay}
                                onKeyUp={spaceStaysPlay}
                                aria-label={t("timeline.clip.optionsLabel", {
                                    label: track.label,
                                })}
                                title={t("timeline.clip.options")}
                                onPointerDown={(event) =>
                                    event.stopPropagation()
                                }
                                onDoubleClick={(event) =>
                                    event.stopPropagation()
                                }
                                className={clsx(
                                    "text-text hover:bg-fg-2 focus-visible:ring-accent data-[state=open]:bg-fg-2 rounded-4 pointer-events-auto sticky right-2 flex shrink-0 items-center justify-center outline-hidden focus-visible:ring-2",
                                    menuInside
                                        ? "bg-bg-1/70"
                                        : "bg-bg-1 border-stroke border",
                                )}
                                style={{
                                    width: CLIP_MENU_BUTTON_WIDTH,
                                    height: menuHeight,
                                }}
                            >
                                <DotsThreeIcon size={12} weight="bold" />
                                {/* A finger's 44px ⋯ chip (tablet plan 3.3); it opens the
                                    same menu as a right-click on the clip */}
                                <TouchHitArea
                                    selected
                                    group={`clip:${track.id}`}
                                />
                            </button>
                        </DropdownMenu.Trigger>
                    </div>
                    <DropdownMenu.Portal>
                        <DropdownMenu.Content
                            ref={menuContent}
                            data-testid="timeline-clip-menu"
                            align="end"
                            sideOffset={4}
                            onCloseAutoFocus={(event) => {
                                if (!keepFocus.current) return;
                                keepFocus.current = false;
                                event.preventDefault();
                            }}
                            {...KEEP_MENU_EVENTS}
                            className={TIMELINE_MENU_CONTENT_CLASS}
                        >
                            <TimelineMenuClose.Provider
                                value={() => setMenuOpen(false)}
                            >
                                <TimelineMoveMenuItems actions={menuActions!} />
                            </TimelineMenuClose.Provider>
                        </DropdownMenu.Content>
                    </DropdownMenu.Portal>
                </DropdownMenu.Root>
            )}
            {description && (
                <span id={descriptionId} hidden>
                    {description}
                </span>
            )}
            {peeling.overlay}
            {renaming && onRenameDone && (
                <TimelineMoveNameField
                    initial={track.label}
                    onDone={onRenameDone}
                    ariaLabel={t("timeline.clip.renameField", {
                        label: track.label,
                    })}
                    className="absolute z-[46]"
                    style={{
                        left,
                        top: top + height / 2 - 10,
                        width: Math.max(width, 160),
                        height: 20,
                    }}
                />
            )}
        </>
    );
});

export const TimelineSelectionRange = memo(function TimelineSelectionRange({
    range,
    startFlagBeatIndex,
    beatCount,
    pixelsPerBeat,
    height,
    snapBeats = [],
    onCommit,
    onLineDrag,
    onInteractionChange,
    positionBeat,
    scrubLine,
    grabHeight,
}: {
    range: TimelineBeatRange;
    /** Where to draw the start flag when it isn't the range's start (UI-10, after Stop) */
    startFlagBeatIndex?: number;
    /**
     * How far down the start flag's line can be grabbed (default: all of it). A focused band
     * (tempo mode) has its own handles under the ruler, which must win over the flag's line
     */
    grabHeight?: number;
    beatCount: number;
    pixelsPerBeat: number;
    height: number;
    /** Page lines the dragged flag snaps to (ui.md UI-2); Alt turns snapping off */
    snapBeats?: readonly number[];
    onCommit?: (range: TimelineBeatRange) => void;
    /**
     * With it, the start flag is dragged live (UI-21): each beat it reaches is sent as a seek with
     * `line: "start"`, and the owner moves S, or swaps S and P once it passes the playhead. The
     * flag is drawn where the owner puts it. Without it, a drag previews and `onCommit` sends the
     * window on release, with the flag stopping a beat short of the playhead.
     */
    onLineDrag?: TimelineSeek;
    onInteractionChange?: (
        interaction: TimelineSelectionInteraction | null,
    ) => void;
    /** The playhead (view beats): while a scrub is down, a window ending on it keeps up with
     * the scrub's line (`scrubLine`, `useScrubStretch`) */
    positionBeat?: number;
    scrubLine?: TimelineLiveValue<number | null>;
}) {
    const { t } = useTranslate();
    const [preview, setPreview] = useState(range);
    const tintRef = useRef<HTMLSpanElement>(null);
    const previewRef = useRef(range);
    const dragRef = useRef<{
        kind: "start" | "end";
        pointerId: number;
        surface: HTMLElement;
        startClientX: number;
        /** Where the flag was when the drag began */
        flagBeat: number;
        /** The playhead when the drag began */
        playheadBeat: number;
        /** The last beat a live drag sent (`onLineDrag`) */
        lastBeat: number | null;
        /** The pointer has moved past the drag threshold: a drag, not a click */
        moved: boolean;
        /** How far it moves before it drags: further for a finger (`timelineDragSlop`) */
        slop: number;
        /** A finger's offset from the flag it grabbed (`touchGrabOffset`); 0 for a mouse */
        grab: number;
    } | null>(null);

    // A new range replaces the preview in the same render, not in an effect after it: an effect
    // ran after the frame was painted, so the window trailed the playhead by a frame on every beat
    const [shownRange, setShownRange] = useState(range);
    if (
        range.startBeatIndex !== shownRange.startBeatIndex ||
        range.endBeatIndex !== shownRange.endBeatIndex
    ) {
        const next = {
            startBeatIndex: range.startBeatIndex,
            endBeatIndex: range.endBeatIndex,
        };
        setShownRange(range);
        // A live drag moves the range itself
        if (!onLineDrag) dragRef.current = null;
        previewRef.current = next;
        setPreview(next);
    }

    /** The beat a flag dragged to `clientX` lands on: snapped to a page line unless disabled */
    const flagBeatAt = useCallback(
        (clientX: number, surface: HTMLElement, snapDisabled: boolean) =>
            snapBoundary({
                beat: clamp(
                    (clientX - surface.getBoundingClientRect().left) /
                        pixelsPerBeat,
                    0,
                    beatCount,
                ),
                snapBeats: snapDisabled ? [] : snapBeats,
                pixelsPerBeat,
            }),
        [beatCount, pixelsPerBeat, snapBeats],
    );

    const updatePreview = useCallback(
        (
            kind: "start" | "end",
            clientX: number,
            surface: HTMLElement,
            snapDisabled: boolean,
            dragging = true,
        ) => {
            const requested = flagBeatAt(clientX, surface, snapDisabled);
            const current = previewRef.current;
            const next =
                kind === "start"
                    ? {
                          startBeatIndex: clamp(
                              requested,
                              0,
                              current.endBeatIndex - 1,
                          ),
                          endBeatIndex: current.endBeatIndex,
                      }
                    : {
                          startBeatIndex: current.startBeatIndex,
                          endBeatIndex: clamp(
                              requested,
                              current.startBeatIndex + 1,
                              beatCount,
                          ),
                      };
            // A move within the same snapped beat changes nothing
            if (!sameRange(next, current)) {
                previewRef.current = next;
                setPreview(next);
            }
            onInteractionChange?.({
                range: next,
                activeHandle: dragging ? kind : null,
                dragging,
            });
            return next;
        },
        [beatCount, flagBeatAt, onInteractionChange],
    );

    /** A live drag of the start flag reached `beat` (UI-21) */
    const dragLive = (
        drag: NonNullable<typeof dragRef.current>,
        beat: number,
        gesture: "drag" | "end",
    ) => {
        if (gesture === "drag" && beat === drag.lastBeat) return;
        drag.lastBeat = beat;
        onLineDrag?.(beat, { gesture, line: "start" });
        // The left line is the start flag, the right one the playhead (`lineDragPositions`)
        onInteractionChange?.(
            gesture === "end"
                ? null
                : {
                      range: {
                          startBeatIndex: Math.min(beat, drag.playheadBeat),
                          endBeatIndex: Math.max(beat, drag.playheadBeat),
                      },
                      activeHandle: "start",
                      dragging: true,
                  },
        );
    };

    const finishDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        if (!drag.moved) {
            // A click: nothing changes
            dragRef.current = null;
            event.currentTarget.releasePointerCapture?.(event.pointerId);
            onInteractionChange?.(null);
            return;
        }
        if (onLineDrag && drag.kind === "start") {
            dragRef.current = null;
            event.currentTarget.releasePointerCapture?.(event.pointerId);
            dragLive(
                drag,
                flagBeatAt(
                    event.clientX + drag.grab,
                    drag.surface,
                    isPageSnapDisabled(event),
                ),
                "end",
            );
            return;
        }
        const next = updatePreview(
            drag.kind,
            event.clientX + drag.grab,
            drag.surface,
            isPageSnapDisabled(event),
            false,
        );
        dragRef.current = null;
        event.currentTarget.releasePointerCapture?.(event.pointerId);
        if (
            next.startBeatIndex !== range.startBeatIndex ||
            next.endBeatIndex !== range.endBeatIndex
        ) {
            onCommit?.(next);
        }
    };

    function resetPreview() {
        const current = {
            startBeatIndex: range.startBeatIndex,
            endBeatIndex: range.endBeatIndex,
        };
        previewRef.current = current;
        setPreview(current);
        onInteractionChange?.(null);
    }

    /** Ends a flag drag without committing it, releasing `flag`'s capture; false with none */
    const cancelDrag = (flag?: HTMLElement) => {
        const drag = dragRef.current;
        if (!drag) return false;
        dragRef.current = null;
        if (flag?.hasPointerCapture?.(drag.pointerId))
            flag.releasePointerCapture(drag.pointerId);
        // A live drag puts S and P back where it began
        if (onLineDrag && drag.lastBeat !== null)
            onLineDrag(drag.flagBeat, { gesture: "cancel", line: "start" });
        resetPreview();
        return true;
    };
    // A flag drag still down when the timeline goes (a variant switch) is cancelled, so a live
    // drag's owner doesn't wait for a release that never comes
    const latestCancelDrag = useRef(cancelDrag);
    latestCancelDrag.current = cancelDrag;
    useEffect(() => () => void latestCancelDrag.current(), []);

    const flagTitle = (kind: "start" | "end", beatIndex: number) =>
        kind === "start"
            ? t("timeline.startFlag.dragTooltip")
            : t("timeline.selection.endTooltip", { beat: beatIndex });
    const live = (kind: "start" | "end") =>
        kind === "start" && onLineDrag !== undefined;
    const flagHandlers = (kind: "start" | "end", beatIndex: number) => ({
        disabled: !onCommit && !live(kind),
        onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => {
            if ((!onCommit && !live(kind)) || event.button !== 0) return;
            event.stopPropagation();
            const surface = event.currentTarget.parentElement?.parentElement;
            if (!surface) return;
            // Nothing moves until the pointer does: after Stop the start flag is drawn on the
            // playhead, away from the fallback window's start, so a press must not jump it
            dragRef.current = {
                kind,
                pointerId: event.pointerId,
                surface,
                startClientX: event.clientX,
                flagBeat: beatIndex,
                playheadBeat: range.endBeatIndex,
                lastBeat: null,
                moved: false,
                slop: timelineDragSlop(event.pointerType),
                grab: touchGrabOffset(
                    event.pointerType,
                    event.clientX,
                    surface.getBoundingClientRect().left +
                        beatToX(beatIndex, pixelsPerBeat),
                ),
            };
            event.currentTarget.setPointerCapture?.(event.pointerId);
        },
        onPointerMove: (event: ReactPointerEvent<HTMLButtonElement>) => {
            const drag = dragRef.current;
            if (!drag || drag.pointerId !== event.pointerId) return;
            if (
                !drag.moved &&
                Math.abs(event.clientX - drag.startClientX) < drag.slop
            )
                return;
            drag.moved = true;
            if (live(kind)) {
                dragLive(
                    drag,
                    flagBeatAt(
                        event.clientX + drag.grab,
                        drag.surface,
                        isPageSnapDisabled(event),
                    ),
                    "drag",
                );
                return;
            }
            updatePreview(
                kind,
                event.clientX + drag.grab,
                drag.surface,
                isPageSnapDisabled(event),
            );
        },
        onPointerUp: finishDrag,
        onPointerCancel: () => {
            cancelDrag();
        },
        // The capture can go without a pointerup or pointercancel (the window loses focus
        // mid-drag): the drag is cancelled. After a release the drag has already ended.
        onLostPointerCapture: () => {
            cancelDrag();
        },
        onKeyDown: (event: ReactKeyboardEvent<HTMLButtonElement>) => {
            // Escape mid-drag puts the flag back
            if (event.key === "Escape" && cancelDrag(event.currentTarget)) {
                event.preventDefault();
                event.stopPropagation();
                return;
            }
            if (!onCommit && !live(kind)) return;
            const delta =
                event.key === "ArrowLeft"
                    ? -1
                    : event.key === "ArrowRight"
                      ? 1
                      : 0;
            if (delta === 0) return;
            event.preventDefault();
            // The arrow moves the flag, not the selected marchers (the window's nudge keys)
            event.stopPropagation();
            // UI-21: a step onto or past the playhead swaps them, as a drag does
            if (live(kind)) {
                const target = clamp(beatIndex + delta, 0, beatCount);
                if (target !== beatIndex)
                    onLineDrag?.(target, { gesture: "end", line: "start" });
                return;
            }
            if (!onCommit) return;
            // Without a live owner the start flag stays before the playhead (UI-10): after Stop
            // it is drawn on the playhead, so a step right has nowhere to go
            if (
                kind === "start" &&
                (beatIndex + delta >= range.endBeatIndex ||
                    beatIndex + delta < 0)
            )
                return;
            onCommit(
                kind === "start"
                    ? {
                          startBeatIndex: clamp(
                              beatIndex + delta,
                              0,
                              range.endBeatIndex - 1,
                          ),
                          endBeatIndex: range.endBeatIndex,
                      }
                    : {
                          startBeatIndex: range.startBeatIndex,
                          endBeatIndex: clamp(
                              beatIndex + delta,
                              range.startBeatIndex + 1,
                              beatCount,
                          ),
                      },
            );
        },
    });

    const flag = (kind: "start" | "end", beatIndex: number) => {
        // Whole pixels, so the stem and the pennant blur on the same pixels
        const x = Math.round(beatToX(beatIndex, pixelsPerBeat));
        if (kind === "end")
            return (
                <button
                    type="button"
                    data-timeline-interactive="true"
                    aria-label={t("timeline.selection.end")}
                    title={flagTitle(kind, beatIndex)}
                    {...flagHandlers(kind, beatIndex)}
                    className="focus-visible:ring-accent pointer-events-auto absolute top-0 z-40 w-12 -translate-x-1/2 touch-none border-0 bg-transparent p-0 outline-hidden focus-visible:ring-2 enabled:cursor-ew-resize! disabled:cursor-default!"
                    style={{ left: x, height }}
                >
                    <span
                        data-touch-drawn=""
                        className="bg-accent pointer-events-none absolute top-0 left-1/2 w-px"
                        style={{ height }}
                    />
                    <span className="bg-accent rounded-l-4 absolute top-0 right-1/2 h-10 w-8" />
                    {(onCommit || live(kind)) && <TouchHitArea />}
                </button>
            );
        // UI-10, UI-11: the start flag, where movers leave from. No words: a line and a pennant,
        // hollow (UI-17: the loop is its own bar, `TimelineLoopBar`)
        return (
            <>
                <button
                    type="button"
                    data-timeline-interactive="true"
                    aria-label={t("timeline.startFlag.label", {
                        beat: beatIndex,
                    })}
                    title={flagTitle(kind, beatIndex)}
                    {...flagHandlers(kind, beatIndex)}
                    // A line: the selected clip's or page's edge under it takes a press there (#593, #1468)
                    data-timeline-line=""
                    className="focus-visible:ring-accent pointer-events-auto absolute top-0 z-40 w-12 -translate-x-1/2 touch-none border-0 bg-transparent p-0 outline-hidden focus-visible:ring-2 enabled:cursor-ew-resize! disabled:cursor-default!"
                    style={{
                        left: x,
                        height: Math.min(height, grabHeight ?? height),
                    }}
                >
                    {/* UI-20: 2px, from the headroom strip down */}
                    <span
                        data-touch-drawn=""
                        className={clsx(
                            "pointer-events-none absolute top-0 left-1/2 w-[2px] -translate-x-1/2",
                            START_INK.bg,
                        )}
                        style={{ height }}
                    />
                    {(onCommit || live(kind)) && <TouchHitArea line />}
                </button>
                {/* The pennant is its own handle in the headroom strip (UI-20), above the
                    playhead's (z-50) and the loop's ends (z-58): after Stop the flag is drawn on
                    the playhead, so this is the part of it that can always be grabbed. Its left edge is drawn on the stem's
                    pixels, so the two read as one shape */}
                <button
                    type="button"
                    tabIndex={-1}
                    aria-hidden="true"
                    data-testid="timeline-start-pennant"
                    data-timeline-interactive="true"
                    title={flagTitle(kind, beatIndex)}
                    {...flagHandlers(kind, beatIndex)}
                    onKeyDown={undefined}
                    className="pointer-events-auto absolute top-0 z-[59] w-14 touch-none border-0 bg-transparent p-0 outline-hidden enabled:cursor-ew-resize! disabled:cursor-default!"
                    style={{ left: x - 1, height: TIMELINE_HEADROOM_HEIGHT }}
                >
                    <svg
                        width="12"
                        height="12"
                        viewBox="0 0 12 12"
                        aria-hidden="true"
                        className={clsx(
                            "absolute top-0 left-0",
                            START_INK.text,
                        )}
                    >
                        {/* A filled right triangle on the strip's top edge, flush with the loop
                            bar's top; its left side is the 2px stem */}
                        <path d="M0 0 L12 0 L0 12 Z" fill="currentColor" />
                    </svg>
                    {(onCommit || live(kind)) && <TouchHitArea />}
                </button>
            </>
        );
    };

    // Rounded like the flag, so the window and its bar start on the stem's pixel
    const startX = Math.round(beatToX(preview.startBeatIndex, pixelsPerBeat));
    const endX = Math.round(beatToX(preview.endBeatIndex, pixelsPerBeat));
    const endsOnPlayhead =
        positionBeat !== undefined && preview.endBeatIndex === positionBeat;
    useScrubStretch(
        [tintRef],
        endsOnPlayhead ? scrubLine : undefined,
        startX,
        endX,
        pixelsPerBeat,
    );
    return (
        // No z-index here: one would make a stacking context, and the start pennant must rise
        // above the playhead (z-50), which is outside it. Each child sets its own instead.
        <div
            data-testid="timeline-selection-range"
            className="pointer-events-none absolute inset-0"
        >
            <span
                ref={tintRef}
                aria-hidden="true"
                // From the page boxes' top (1px down, inside the ruler's border): the headroom
                // strip above stays clear for the flags' tops (UI-20)
                className="bg-accent/8 absolute z-30 origin-left"
                style={{
                    left: startX,
                    width: endX - startX,
                    top: TIMELINE_PAGE_ROW_TOP + 1,
                    height: Math.max(0, height - TIMELINE_PAGE_ROW_TOP - 1),
                }}
            />
            {/* Record mode's window, wiped red across from the start flag */}
            <RecordRangeTint
                left={startX}
                width={endX - startX}
                top={TIMELINE_PAGE_ROW_TOP + 1}
                height={Math.max(0, height - TIMELINE_PAGE_ROW_TOP - 1)}
            />
            <div className="pointer-events-none absolute inset-0">
                {flag(
                    "start",
                    startFlagBeatIndex !== undefined &&
                        (onLineDrag !== undefined || !dragRef.current)
                        ? startFlagBeatIndex
                        : preview.startBeatIndex,
                )}
                {/* UI-10: the playhead is the window's end, so it has no handle of its own */}
            </div>
        </div>
    );
});

/**
 * The start flag on a read-only timeline (Preview): the
 * same stem and pennant as `TimelineSelectionRange`'s flag, with no handles and no window. Play
 * starts here, so it shows though nothing on that timeline drags it.
 */
export const TimelineStartFlagMark = memo(function TimelineStartFlagMark({
    beat,
    pixelsPerBeat,
    height,
}: {
    /** View beats */
    beat: number;
    pixelsPerBeat: number;
    height: number;
}) {
    const { t } = useTranslate();
    // Whole pixels, so the stem and the pennant blur on the same pixels
    const x = Math.round(beatToX(beat, pixelsPerBeat));
    return (
        // The 2px stem, with the pennant flush on its left edge
        <div
            data-testid="timeline-start-flag-mark"
            data-beat={beat}
            title={t("timeline.startFlag.markTooltip")}
            className={clsx(
                "pointer-events-none absolute top-0 z-40 w-[2px] -translate-x-1/2",
                START_INK.bg,
            )}
            style={{ left: x, height }}
        >
            <svg
                width="12"
                height="12"
                viewBox="0 0 12 12"
                aria-hidden="true"
                className={clsx("absolute top-0 left-0", START_INK.text)}
            >
                <path d="M0 0 L12 0 L0 12 Z" fill="currentColor" />
            </svg>
        </div>
    );
});

/**
 * Rehearsal marks as tabs in the measure row (UI-12; they sat on the waveform lane before), in
 * place of their measure's number. Clicking one seeks there. Thinned like the measure numbers, so
 * they don't pile up when zoomed out.
 */
export const TimelineRehearsalMarkers = memo(function TimelineRehearsalMarkers({
    model,
    pixelsPerBeat,
    top,
    onSeek,
}: {
    model: TimelineViewModel;
    pixelsPerBeat: number;
    top: number;
    onSeek?: (beat: BeatPosition) => void;
}) {
    const { t } = useTranslate();
    return (
        <div className="pointer-events-none absolute inset-0 z-20">
            {model.measures.flatMap((measure) => {
                const label = measure.rehearsalMark?.trim();
                if (!label) return [];
                const number = measure.label.replace(/^m/i, "");
                return [
                    <button
                        key={measure.id}
                        type="button"
                        data-timeline-interactive="true"
                        aria-label={t("timeline.rehearsalMark", {
                            mark: label,
                            measure: number,
                        })}
                        title={t("timeline.rehearsalMark", {
                            mark: label,
                            measure: number,
                        })}
                        onClick={() => onSeek?.(measure.atBeat)}
                        className="border-text-subtitle bg-bg-1 text-text rounded-r-4 text-micro pointer-events-auto absolute flex h-16 min-w-16 items-center justify-center border border-l-2 px-3 font-mono leading-none font-semibold"
                        style={{
                            left: beatToX(measure.atBeat, pixelsPerBeat),
                            top,
                        }}
                    >
                        {label}
                    </button>,
                ];
            })}
        </div>
    );
});

/** How long after the last arrow key a run of steps ends, so the start flag follows once */
const ARROW_STEPS_SETTLE_MS = 300;

/**
 * Arrow-key steps on the playhead as one gesture (UI-12 review): the first step is a `press`, the
 * rest `drag`s, and the run ends 300ms after the last key, or when a held key is released, so an
 * unpinned start flag follows once rather than page by page.
 */
const useArrowKeySteps = (
    onSeek:
        | ((beat: BeatPosition, options?: TimelineSeekOptions) => void)
        | undefined,
) => {
    const run = useRef<{
        beat: number;
        held: boolean;
        timer: ReturnType<typeof setTimeout>;
    } | null>(null);
    const onSeekRef = useRef(onSeek);
    onSeekRef.current = onSeek;
    const end = useCallback(() => {
        const current = run.current;
        if (!current) return;
        run.current = null;
        clearTimeout(current.timer);
        onSeekRef.current?.(current.beat, { gesture: "end" });
    }, []);
    useEffect(() => end, [end]);
    return {
        end,
        /** Steps from the run's beat, or from `from` when a new run starts */
        step: (to: (from: number) => number, from: number, repeat: boolean) => {
            const current = run.current;
            if (current) clearTimeout(current.timer);
            const beat = to(current?.beat ?? from);
            run.current = {
                beat,
                held: (current?.held ?? false) || repeat,
                timer: setTimeout(end, ARROW_STEPS_SETTLE_MS),
            };
            onSeekRef.current?.(beat, {
                gesture: current ? "drag" : "press",
            });
        },
        /** A key came up: a held key's run ends now; a tapped one waits for the next tap */
        release: () => {
            if (run.current?.held) end();
        },
    };
};

/**
 * Moves an element drawn at the playhead (`restingLeft`, where React put it) to where a scrub
 * draws the line (`scrubLine`, view beats, `scrubLineBeat`) with a transform: on every pointer
 * move, without a render, and again before paint after a render that moved it (a beat the scrub
 * crossed). With no scrub, or while `paused` is false, the transform is cleared.
 */
export const useScrubFollow = (
    ref: RefObject<HTMLElement | null>,
    scrubLine: TimelineLiveValue<number | null> | undefined,
    restingLeft: number,
    pixelsPerBeat: number,
    paused = true,
) => {
    const apply = useCallback(() => {
        const element = ref.current;
        if (!element) return;
        const line = paused ? (scrubLine?.get() ?? null) : null;
        if (line === null) {
            if (element.style.transform) element.style.transform = "";
            return;
        }
        // Device pixels, as while playing: crisp, and smooth on a high-density screen
        const ratio = window.devicePixelRatio || 1;
        const x = Math.round(beatToX(line, pixelsPerBeat) * ratio) / ratio;
        element.style.transform = `translateX(${x - restingLeft}px)`;
    }, [paused, pixelsPerBeat, ref, restingLeft, scrubLine]);
    useLayoutEffect(apply, [apply]);
    // Subscribed in the commit that changed `apply`, so a move right after it never reads the
    // `restingLeft` of the element's previous position
    useLayoutEffect(() => scrubLine?.subscribe(apply), [apply, scrubLine]);
};

/**
 * Stretches flat fills that run from `startX` to the playhead (`endX`) to where a scrub draws the
 * line, with a transform (scaleX from the left edge), so the window keeps up with the line between
 * beats. Cleared, as `useScrubFollow`, with the scrub.
 */
const useScrubStretch = (
    refs: readonly RefObject<HTMLElement | null>[],
    scrubLine: TimelineLiveValue<number | null> | undefined,
    startX: number,
    endX: number,
    pixelsPerBeat: number,
) => {
    const apply = useCallback(() => {
        const line = scrubLine?.get() ?? null;
        let transform = "";
        if (line !== null && endX > startX) {
            const ratio = window.devicePixelRatio || 1;
            const x = Math.round(beatToX(line, pixelsPerBeat) * ratio) / ratio;
            transform = `scaleX(${Math.max(0, x - startX) / (endX - startX)})`;
        }
        for (const ref of refs) {
            const element = ref.current;
            if (element && element.style.transform !== transform)
                element.style.transform = transform;
        }
        // The refs are fixed for the caller's lifetime
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [endX, pixelsPerBeat, scrubLine, startX]);
    useLayoutEffect(apply, [apply]);
    useLayoutEffect(() => scrubLine?.subscribe(apply), [apply, scrubLine]);
};

/** How far a live playhead can be from where it rests: wider than any timeline, and a power of 2 */
const LIVE_REACH_PX = 2 ** 20;

/**
 * Moves an element sideways every frame without laying the page out. The offset is held by a
 * paused animation, stepped by hand: the browser then moves the element's layer alone, where an
 * offset written as a style makes it work out every layer of the page again.
 */
const createLiveOffset = (element: HTMLElement) => {
    const translate = (px: number) => `translateX(${px}px)`;
    // Without animations (jsdom) the style does
    const animation =
        typeof element.animate === "function"
            ? element.animate(
                  {
                      transform: [
                          translate(-LIVE_REACH_PX),
                          translate(LIVE_REACH_PX),
                      ],
                  },
                  { duration: 2 * LIVE_REACH_PX, fill: "both" },
              )
            : null;
    animation?.pause();
    return {
        set: (px: number) => {
            // One millisecond of the animation is one pixel
            if (animation) animation.currentTime = LIVE_REACH_PX + px;
            else element.style.transform = translate(px);
        },
        clear: () => {
            if (animation) animation.cancel();
            else element.style.transform = "";
        },
    };
};

export const TimelinePlayhead = memo(function TimelinePlayhead({
    model,
    positionBeat,
    livePositionBeat,
    pixelsPerBeat,
    height,
    grabHeight,
    beatCount,
    anchorRef,
    onSeek,
    isPlaying = false,
    scrubLine,
    onAddPage,
    onAddSubsetPage,
    addPageNames,
    basicPoint,
}: {
    model: TimelineViewModel;
    positionBeat: BeatPosition;
    /**
     * While playing, the live position (view beats, fractional). The line follows it every
     * animation frame (`createLiveOffset`), without re-rendering the timeline.
     */
    livePositionBeat?: () => number | null;
    pixelsPerBeat: number;
    height: number;
    /**
     * How far down the line can be grabbed (px); the line is drawn the full `height` either way.
     * A focused band (tempo mode) takes the clicks below its top, as a DAW's lanes do: the
     * playhead is grabbed in the ruler there
     */
    grabHeight?: number;
    beatCount: number;
    anchorRef: RefObject<HTMLButtonElement | null>;
    onSeek?: (beat: BeatPosition, options?: TimelineSeekOptions) => void;
    /** While playing, each arrow key jumps playback on its own */
    isPlaying?: boolean;
    /**
     * While a scrub is down, where it draws the line (view beats, between beats): the line
     * follows the pointer by a transform, without re-rendering (`useScrubFollow`)
     */
    scrubLine?: TimelineLiveValue<number | null>;
    /** The right-click menu's **Create page at playhead** at the playhead (`AddPageFlagMenu`); no menu without it */
    onAddPage?: () => void;
    /** The menu's **Create subset at playhead** */
    onAddSubsetPage?: () => void;
    /** The new page's names, after the menu's entries */
    addPageNames?: { page: string; subset: string };
    /**
     * Basic: the mid-page tick the playhead covers, whose **Remove this count's position** its
     * menu offers too (`AddPageFlagMenu`'s `point`)
     */
    basicPoint?: { onRemove: () => void; reason: string | null };
}) {
    const { t } = useTranslate();
    const keySteps = useArrowKeySteps(onSeek);
    // Whole pixels at rest, like the start flag, so the head and the line land on the same pixels
    const left = Math.round(beatToX(positionBeat, pixelsPerBeat));
    // While playing, the live position moves the line (below); a scrub over playback suspends it
    useScrubFollow(
        anchorRef,
        scrubLine,
        left,
        pixelsPerBeat,
        !livePositionBeat,
    );
    // Where React last put the line, which the live offset is measured from
    const restingLeft = useRef(left);
    restingLeft.current = left;
    const liveOffset = useRef<ReturnType<typeof createLiveOffset> | null>(null);
    // The resting place that offset was set for; null before it is set
    const offsetFrom = useRef<number | null>(null);
    const following = livePositionBeat !== undefined;
    useLayoutEffect(() => {
        const element = anchorRef.current;
        if (!following || !element) return;
        const offset = createLiveOffset(element);
        liveOffset.current = offset;
        offsetFrom.current = null;
        return () => {
            liveOffset.current = null;
            offset.clear();
        };
    }, [anchorRef, following]);
    // While playing, puts the line at the live position; while the pointer is down on the
    // timeline (a press that may still be a click, a scrub not yet suspended), under it
    const placeLive = useCallback(() => {
        const beat = scrubLine?.get() ?? livePositionBeat?.() ?? null;
        if (beat === null) {
            // No live position, as while the audio loads: the line stays where it is, until it
            // rests somewhere else
            if (offsetFrom.current !== restingLeft.current) {
                offsetFrom.current = restingLeft.current;
                liveOffset.current?.set(0);
            }
            return;
        }
        // Device pixels while playing: crisp, and still smooth on a high-density screen
        const ratio = window.devicePixelRatio || 1;
        const x = Math.round(beatToX(beat, pixelsPerBeat) * ratio) / ratio;
        offsetFrom.current = restingLeft.current;
        liveOffset.current?.set(x - restingLeft.current);
    }, [livePositionBeat, pixelsPerBeat, scrubLine]);
    // Layout effects, as the played waveform's: a commit (a new `positionBeat`, or a zoom's
    // flushSync inside an animation frame) writes the resting `left`, so the line is put back at
    // the live position before that commit paints rather than in the next frame
    useLayoutEffect(() => {
        if (!livePositionBeat) return;
        let frame = 0;
        const follow = () => {
            placeLive();
            frame = requestAnimationFrame(follow);
        };
        follow();
        const unsubscribe = scrubLine?.subscribe(placeLive);
        return () => {
            // A zoom, or another way to read the live position: with none, the line rests again
            offsetFrom.current = null;
            cancelAnimationFrame(frame);
            unsubscribe?.();
        };
    }, [livePositionBeat, placeLive, scrubLine]);
    // After any other commit while playing, such as a new `positionBeat`, React may have written
    // a new resting `left`
    useLayoutEffect(() => {
        if (livePositionBeat) placeLive();
    });

    return (
        <AddPageFlagMenu
            onAddPage={onAddPage}
            onAddSubsetPage={onAddSubsetPage}
            names={addPageNames}
            point={basicPoint}
        >
            <button
                ref={anchorRef}
                type="button"
                data-testid="timeline-playhead"
                data-timeline-scrub="true"
                // A line: the selected clip's or page's edge under it takes a press there (#593, #1468)
                data-timeline-line=""
                // A finger's long press opens its menu (tablet 3.4), not the button's hint
                data-own-long-press={onAddPage || basicPoint ? "" : undefined}
                aria-label={t("timeline.playhead.label", {
                    position: getPlayheadReadout(model, positionBeat).spoken,
                })}
                onPointerDown={(event) => event.preventDefault()}
                onKeyDown={(event) => {
                    const delta =
                        event.key === "ArrowLeft"
                            ? -1
                            : event.key === "ArrowRight"
                              ? 1
                              : 0;
                    if (delta === 0 || !onSeek) return;
                    event.preventDefault();
                    if (isPlaying) {
                        onSeek(
                            clamp(
                                Math.round(positionBeat) + delta,
                                0,
                                beatCount,
                            ),
                        );
                        return;
                    }
                    keySteps.step(
                        (from) => clamp(from + delta, 0, beatCount),
                        Math.round(positionBeat),
                        event.repeat,
                    );
                }}
                onKeyUp={(event) => {
                    if (event.key === "ArrowLeft" || event.key === "ArrowRight")
                        keySteps.release();
                }}
                onBlur={keySteps.end}
                className="focus-visible:ring-accent pointer-events-auto absolute top-0 z-50 w-12 -translate-x-1/2 cursor-ew-resize! touch-none border-0 bg-transparent p-0 outline-hidden focus-visible:ring-2"
                style={{ left, height: grabHeight ?? height }}
            >
                {/* UI-20: a 2px line from the headroom strip down, and a head in the strip, centered on
                the line, so its tip runs into the line */}
                <span
                    data-touch-drawn=""
                    className="bg-accent pointer-events-none absolute top-0 left-1/2 w-[2px] -translate-x-1/2"
                    style={{ height }}
                />
                <svg
                    width="12"
                    height="11"
                    viewBox="0 0 12 11"
                    aria-hidden="true"
                    className="text-accent pointer-events-none absolute top-0 left-[calc(50%-6px)]"
                >
                    <path d="M0 0 H12 V6 L6 11 L0 6 Z" fill="currentColor" />
                </svg>
                {onSeek && <TouchHitArea line />}
            </button>
        </AddPageFlagMenu>
    );
});

/**
 * Where Stop goes back to, while playing (UI-24): the resting playhead, drawn as a flag (a pennant
 * like the start flag's, in the playhead's color, on a dashed line), so you can see where playback
 * came from, in Basic as in Expert.
 * REAPER's edit cursor, which stays while the play cursor moves, is the model. It never takes the
 * pointer: clicks there seek playback, as anywhere else.
 */
export const TimelineReturnMarker = memo(function TimelineReturnMarker({
    beat,
    pixelsPerBeat,
    height,
}: {
    beat: BeatPosition;
    pixelsPerBeat: number;
    height: number;
}) {
    const left = Math.round(beatToX(beat, pixelsPerBeat));
    return (
        <span
            aria-hidden="true"
            data-testid="timeline-return-marker"
            className="pointer-events-none absolute top-0 z-40 w-12 -translate-x-1/2"
            style={{ left, height }}
        >
            <span
                className="border-accent absolute top-0 left-1/2 -translate-x-1/2 border-l-2 border-dashed opacity-70"
                style={{ height }}
            />
            {/* A pennant like the start flag's, mirrored to hang back from its stem, so it reads
                as a marker rather than a second playhead head to grab */}
            <svg
                width="12"
                height="12"
                viewBox="0 0 12 12"
                className="text-accent absolute top-0 right-[calc(50%-1px)]"
            >
                <path d="M12 0 L0 0 L12 12 Z" fill="currentColor" />
            </svg>
        </span>
    );
});

/**
 * Whether the return marker shows (UI-24): always in Expert; in Basic only mid-page, since a return
 * to a page's start or end is already marked by that page's box (owner, 2026-10-16).
 */
export function showsReturnMarker(
    beat: BeatPosition,
    pages: readonly TimelinePageMarker[],
    beatCount: number,
    basic: boolean,
): boolean {
    if (!basic) return true;
    if (beat === 0 || beat >= beatCount) return false;
    return !pages.some((page) => page.atBeat === beat || page.endBeat === beat);
}

/** How far, in pixels, a press on empty timeline space must move to select a range */
export const TIMELINE_RANGE_DRAG_PX = 4;

/**
 * How far a press on a clip or a page box moves before it drags (tablet 3.1): the mouse's
 * `TIMELINE_RANGE_DRAG_PX`, or a finger's move threshold, so a tap that wobbles stays a tap.
 */
export const timelineDragSlop = (pointerType: string) =>
    fingerDragSlop(pointerType, TIMELINE_RANGE_DRAG_PX);

/**
 * The range a drag on empty timeline space selects (ui.md UI-9 "Creating a timeline"): from where
 * it started to where it is, each edge snapped as in UI-2 (Alt turns snapping off), in order.
 * `null` while it covers no whole beat.
 */
export const getDraggedRange = ({
    fromBeat,
    toBeat,
    snapBeats,
    pixelsPerBeat,
    beatCount,
}: {
    fromBeat: number;
    toBeat: number;
    snapBeats: readonly number[];
    pixelsPerBeat: number;
    beatCount: number;
}): TimelineBeatRange | null => {
    const edge = (beat: number) =>
        clamp(snapBoundary({ beat, snapBeats, pixelsPerBeat }), 0, beatCount);
    const a = edge(fromBeat);
    const b = edge(toBeat);
    if (a === b) return null;
    return { startBeatIndex: Math.min(a, b), endBeatIndex: Math.max(a, b) };
};

/**
 * The pointer on the timeline's surface. Pressing the playhead and dragging scrubs it. On empty
 * space, a click seeks; with `onRangeSelect`, a drag selects the dragged range instead (UI-9),
 * shown as `rangePreview` until it's released. Without it, a drag scrubs.
 */
/** How close, in pixels, a click or scrub must come to a downbeat or page line to land on it */
export const TIMELINE_SEEK_SNAP_PX = 6;

/**
 * Where a click or scrub at `beat` lands (UI-12): on a downbeat or page line within
 * `TIMELINE_SEEK_SNAP_PX`, else the nearest whole beat. Alt turns it off, as for dragged flags.
 */
export const snapSeekBeat = (
    beat: number,
    seekSnapBeats: readonly number[],
    pixelsPerBeat: number,
    snapDisabled: boolean,
) =>
    (snapDisabled ? null : nearSeekSnap(beat, seekSnapBeats, pixelsPerBeat)) ??
    Math.round(beat);

/** The downbeat or page line within `TIMELINE_SEEK_SNAP_PX` of `beat`, nearest first; else null */
const nearSeekSnap = (
    beat: number,
    seekSnapBeats: readonly number[],
    pixelsPerBeat: number,
): number | null => {
    let best: number | null = null;
    for (const candidate of seekSnapBeats)
        if (
            Math.abs(candidate - beat) * pixelsPerBeat <=
                TIMELINE_SEEK_SNAP_PX &&
            (best === null ||
                Math.abs(candidate - beat) < Math.abs(best - beat))
        )
            best = candidate;
    return best;
};

/**
 * Where a scrub draws the playhead line while the pointer is down (UI-12): on the beat the playhead
 * is on, so the line steps beat by beat, with the downbeat or page line a release would land on
 * (project owner, 2026-10-07: "I like the beat-level drag"). It's written on the pointer move that
 * moves it, through a transform, so it doesn't wait for React to render the new beat.
 *
 * `sent` is the beat the move seeked to (`snapSeekBeat`) and `landed` where the playhead is after it,
 * when the owner says (`TimelineSeek`): the same beat, or the held playhead when it couldn't follow
 * (inside an isolated range).
 */
export const scrubLineBeat = (sent: number, landed: number | null | void) =>
    typeof landed === "number" ? landed : sent;

export { isMac } from "./platform";
export { TRANSPORT_SHORTCUTS } from "./TransportButtons";

/**
 * The modifier that turns a drag on the timeline into a drawn range (UI-12): Cmd on macOS, Ctrl
 * elsewhere. Without it a drag scrubs the playhead.
 */
export const isRangeModifier = (event: {
    readonly ctrlKey: boolean;
    readonly metaKey: boolean;
}) => (isMac() ? event.metaKey : event.ctrlKey);

export const useTimelinePointer = ({
    onSeek,
    onRangeSelect,
    pixelsPerBeat,
    beatCount,
    snapBeats = [],
    seekSnapBeats = [],
    restoreBeat,
}: {
    onSeek?: TimelineSeek;
    onRangeSelect?: (range: TimelineBeatRange) => void;
    pixelsPerBeat: number;
    beatCount: number;
    snapBeats?: readonly number[];
    /** Downbeats and page lines a click or scrub lands on when near (UI-12) */
    seekSnapBeats?: readonly number[];
    /**
     * Where a finger's scrub goes back to when it's cancelled (a second finger landed, tablet
     * 3.1): the playhead's beat before the press, or null to end where it was (while playing)
     */
    restoreBeat?: () => number | null;
}) => {
    // Every move of a range drag writes it: only the preview leaf reads it (`TimelineRangePreview`)
    const [rangePreview] = useState(() =>
        createLiveValue<TimelineBeatRange | null>(
            null,
            (a, b) => a === b || sameRange(a, b),
        ),
    );
    // Every move of a scrub writes where the line is drawn (`scrubLineBeat`, view beats): the
    // playhead, the played waveform and the window's tint move themselves to it without a
    // render (`useScrubFollow`, `useScrubStretch`). `null` when not scrubbing.
    const [scrubLine] = useState(() => createLiveValue<number | null>(null));
    const gesture = useRef<{
        mode: "scrub" | "press" | "range";
        startClientX: number;
        startBeat: number;
        /** The last beat a scrub sent, which a cancel ends on */
        lastBeat: number | null;
        /** The press was on the playhead's line or head: a paused drag can swap it (UI-21) */
        onPlayhead: boolean;
        /** A finger's press: where a cancel puts the playhead back (`restoreBeat`) */
        restoreBeat: number | null;
        /** A finger's press, which a `pointercancel` cancels (a mouse's or pen's ends there) */
        touch: boolean;
        /** The scrub sent a `drag` seek: over playback, that suspended it */
        dragged: boolean;
    } | null>(null);
    const edgeScroll = useScrubEdgeScroll();
    const draggedRange = (
        event: ReactPointerEvent<HTMLElement>,
        startBeat: number,
    ) =>
        getDraggedRange({
            fromBeat: startBeat,
            toBeat: pointerBeat(event),
            snapBeats: isPageSnapDisabled(event) ? [] : snapBeats,
            pixelsPerBeat,
            beatCount,
        });
    const beatAtClientX = useCallback(
        (element: Element, clientX: number) =>
            clientXToBeat({
                clientX,
                surfaceLeft: element.getBoundingClientRect().left,
                pixelsPerBeat,
                startBeat: 0,
                beatCount,
            }),
        [beatCount, pixelsPerBeat],
    );
    const pointerBeat = useCallback(
        (event: ReactPointerEvent<HTMLElement>) =>
            beatAtClientX(event.currentTarget, event.clientX),
        [beatAtClientX],
    );
    const seek = useCallback(
        (
            beat: number,
            event: { readonly altKey: boolean },
            seekGesture?: TimelineSeekGesture,
            onPlayhead = gesture.current?.onPlayhead ?? false,
        ) => {
            const snapped = snapSeekBeat(
                beat,
                seekSnapBeats,
                pixelsPerBeat,
                isPageSnapDisabled(event),
            );
            if (gesture.current && seekGesture !== undefined) {
                gesture.current.lastBeat = snapped;
                if (seekGesture === "drag") gesture.current.dragged = true;
            }
            // The seek only goes out when the beat changes (`seekTimeline`)
            const landed = onSeek?.(
                snapped,
                seekGesture === undefined
                    ? undefined
                    : {
                          gesture: seekGesture,
                          ...(onPlayhead ? { line: "playhead" as const } : {}),
                      },
            );
            // During a scrub the line steps to the beat the playhead is on (`scrubLineBeat`) in this
            // move, without waiting for a render. A timeline that can't seek (read-only) keeps its
            // line where it is.
            if (onSeek && (seekGesture === "press" || seekGesture === "drag"))
                scrubLine.set(scrubLineBeat(snapped, landed));
        },
        [onSeek, pixelsPerBeat, scrubLine, seekSnapBeats],
    );

    // The scrub's line is let go after the gesture's last seek (`release`), so a line drawn over
    // playback goes straight to where playback jumped
    const end = () => {
        gesture.current = null;
        edgeScroll.stop();
        rangePreview.set(null);
    };
    const release = () => scrubLine.set(null);
    /**
     * Ends a gesture without its release: a range isn't selected, a scrub ends where it was. A
     * finger's cancelled scrub (a second finger landed) goes back to where the playhead was.
     */
    const cancel = (event?: { readonly type: string }) => {
        const current = gesture.current;
        if (!current) return;
        end();
        const fingerCancel = current.touch && event?.type === "pointercancel";
        const line = current.onPlayhead ? { line: "playhead" as const } : {};
        if (current.mode === "scrub" && current.lastBeat !== null) {
            if (fingerCancel && current.restoreBeat !== null)
                // Paused: back to where the playhead was before the press
                onSeek?.(current.restoreBeat, { gesture: "end", ...line });
            else if (fingerCancel && !current.dragged)
                // Over playback, a press only marked where a click would jump: no jump
                onSeek?.(current.lastBeat, { gesture: "cancel", ...line });
            // The scrub ends where it was, so a suspended playback resumes and S settles
            else onSeek?.(current.lastBeat, { gesture: "end", ...line });
        }
        release();
    };
    // A gesture still down when the timeline goes (a variant switch, focusing the page timeline)
    // is cancelled, so the seek's owner doesn't wait for a release that never comes
    const latestCancel = useRef(cancel);
    latestCancel.current = cancel;
    useEffect(() => () => latestCancel.current(), []);

    return {
        rangePreview,
        scrubLine,
        /**
         * A finger's tap on bare track space (tablet 3.1, `timelineGestures.ts`): the click there,
         * one seek. `surface` is the pointer surface.
         */
        seekAt: (surface: Element, clientX: number) => {
            if (gesture.current) return;
            seek(beatAtClientX(surface, clientX), { altKey: false });
        },
        pointerHandlers: {
            onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
                const current = gesture.current;
                if (!current) return;
                if (current.mode === "scrub") {
                    // A finger on the playhead drags it only once past a finger's slop, so one held
                    // still with a little jitter (a long press for its menu, tablet 3.4) never
                    // moves it
                    if (
                        current.touch &&
                        current.onPlayhead &&
                        !current.dragged &&
                        Math.abs(event.clientX - current.startClientX) <
                            timelineDragSlop("touch")
                    )
                        return;
                    seek(pointerBeat(event), event, "drag");
                    const surface = event.currentTarget;
                    const { clientX, altKey } = event;
                    edgeScroll.follow(clientX, surface, () =>
                        seek(
                            beatAtClientX(surface, clientX),
                            { altKey },
                            "drag",
                        ),
                    );
                    return;
                }
                if (
                    current.mode === "press" &&
                    Math.abs(event.clientX - current.startClientX) <
                        TIMELINE_RANGE_DRAG_PX
                )
                    return;
                current.mode = "range";
                rangePreview.set(draggedRange(event, current.startBeat));
            },
            onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
                const drawing = isRangeModifier(event);
                if (
                    (event.button !== undefined && event.button !== 0) ||
                    // macOS ctrl+click is a right-click: it opens the context menu, not a seek
                    (isMac() && event.ctrlKey) ||
                    (event.target instanceof Element &&
                        // With the range modifier page boxes and clips are timeline space too (UI-12)
                        event.target.closest(
                            drawing
                                ? "[data-timeline-interactive]:not([data-timeline-range-start])"
                                : "[data-timeline-interactive]",
                        ))
                )
                    return;
                const onPlayhead =
                    event.target instanceof Element &&
                    event.target.closest("[data-timeline-scrub]") != null;
                const startBeat = pointerBeat(event);
                // UI-12: a plain drag scrubs; Ctrl+drag (Cmd on macOS) draws a range
                const touch = event.pointerType === "touch";
                gesture.current = {
                    touch,
                    dragged: false,
                    restoreBeat: touch ? (restoreBeat?.() ?? null) : null,
                    mode:
                        onPlayhead || !onRangeSelect || !drawing
                            ? "scrub"
                            : "press",
                    startClientX: event.clientX,
                    startBeat,
                    lastBeat: null,
                    onPlayhead,
                };
                event.currentTarget.setPointerCapture?.(event.pointerId);
                if (gesture.current.mode === "scrub" && !onPlayhead)
                    seek(startBeat, event, "press");
            },
            onPointerUp: (event: ReactPointerEvent<HTMLElement>) => {
                const current = gesture.current;
                if (!current) return;
                const { currentTarget, pointerId } = event;
                if (current.mode === "range") {
                    const range = draggedRange(event, current.startBeat);
                    end();
                    currentTarget.releasePointerCapture?.(pointerId);
                    if (range) onRangeSelect?.(range);
                    return;
                }
                end();
                // After the gesture has ended, so the capture's loss (below) finds nothing to end
                currentTarget.releasePointerCapture?.(pointerId);
                // A range-modifier press that didn't move is a click: one seek
                if (current.mode === "press") seek(current.startBeat, event);
                else seek(pointerBeat(event), event, "end", current.onPlayhead);
                release();
            },
            onPointerCancel: cancel,
            // The capture can go without a pointerup or pointercancel (the window loses focus
            // mid-drag and the button is released outside it): end as a cancel does
            onLostPointerCapture: cancel,
        },
    };
};

/** The range a Ctrl/Cmd drag is drawing (UI-9), the only part of the timeline each move redraws */
export const TimelineRangePreview = memo(function TimelineRangePreview({
    preview,
    pixelsPerBeat,
    height,
}: {
    preview: TimelineLiveValue<TimelineBeatRange | null>;
    pixelsPerBeat: number;
    height: number;
}) {
    const range = useLiveValue(preview);
    if (!range) return null;
    return (
        <div
            data-testid="timeline-range-preview"
            aria-hidden="true"
            className="bg-accent/15 border-accent pointer-events-none absolute z-30 border-x"
            style={{
                left: range.startBeatIndex * pixelsPerBeat,
                width:
                    (range.endBeatIndex - range.startBeatIndex) * pixelsPerBeat,
                top: TIMELINE_PAGE_ROW_BOTTOM,
                height: Math.max(0, height - TIMELINE_PAGE_ROW_BOTTOM),
            }}
        />
    );
});

export const useElementWidth = (ref: RefObject<HTMLElement | null>) => {
    const [width, setWidth] = useState(0);
    useEffect(() => {
        const element = ref.current;
        if (!element) return;
        const updateWidth = () => setWidth(element.clientWidth);
        updateWidth();
        // Without ResizeObserver (jsdom) the first measure stands
        if (typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(updateWidth);
        observer.observe(element);
        return () => observer.disconnect();
    }, [ref]);
    return width;
};

/** How much taller than its viewport the surface grows while a splitter drag holds its height */
const LAYOUT_RESIZE_HEADROOM = 160;

/**
 * The element's inner height, kept current (0 where nothing measures, as in jsdom).
 *
 * While a splitter drag resizes the pane (`isLayoutResizing`) the height doesn't follow every
 * frame: it holds when the element shrinks and grows with headroom when the element outgrows it,
 * so whatever sizes itself from it renders a few times per drag instead of once a frame. The
 * extra is clipped (no vertical scrollbar appears for it), and the drag's end measures exactly.
 */
export const useElementHeight = (ref: RefObject<HTMLElement | null>) => {
    const [height, setHeight] = useState(0);
    useEffect(() => {
        const element = ref.current;
        if (!element) return;
        let current = element.clientHeight;
        let clipped = false;
        const set = (next: number) => {
            if (next === current) return;
            current = next;
            setHeight(next);
        };
        const update = () => {
            const measured = element.clientHeight;
            if (!isLayoutResizing()) set(measured);
            else if (measured > current) set(measured + LAYOUT_RESIZE_HEADROOM);
        };
        setHeight(current);
        const unsubscribe = subscribeLayoutResizing((resizing) => {
            if (resizing) {
                // Only where it doesn't scroll already: a scrollbar that's there stays
                clipped = element.scrollHeight <= element.clientHeight;
                if (clipped) element.style.overflowY = "hidden";
                return;
            }
            if (clipped) element.style.overflowY = "";
            clipped = false;
            update();
            // And once the release's render has laid out: the pane's new height and whether it
            // still stretches arrive in it
            requestAnimationFrame(update);
        });
        if (typeof ResizeObserver === "undefined") return unsubscribe;
        // Committed before the frame paints: a render left for later shows a frame of the old
        // height, and when the pane shrinks the stale, taller content flashes a scrollbar that
        // narrows the viewport and redraws every canvas twice
        const observer = new ResizeObserver(() => flushSync(update));
        observer.observe(element);
        return () => {
            observer.disconnect();
            unsubscribe();
            if (clipped) element.style.overflowY = "";
        };
    }, [ref]);
    return height;
};
