import { useTranslate } from "@tolgee/react";
import { wheelScrollsSideways } from "./timelineWheel";
import { attachTimelineMiddlePan } from "./timelineMiddlePan";
import {
    memo,
    useCallback,
    useContext,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    type MouseEvent,
    type RefObject,
} from "react";
import { TimelineLoopBar } from "./TimelineLoopBar";
import { useClipDrops } from "./clipDrops";
import { TimelinePaneStretchContext } from "./timelinePaneStretch";
import { flushSync } from "react-dom";
import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";
import { useTimelineFollow, type FollowZoomAnchor } from "./useTimelineFollow";
import { LANE_LABEL_STICKY_CLASS } from "./TimelineBand";
import clsx from "clsx";
import {
    TimelineGridCanvas,
    TimelinePlayedWaveformCanvas,
    TimelineWaveformCanvas,
} from "./TimelineCanvas";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import {
    clamp,
    getPageSnapBeats,
    getWindowCountLabel,
    isPastLastFlag,
    getSelectionRange,
    getTimelineRows,
    getTrackRange,
    sameRange,
    packTimelineTracks,
    TIMELINE_PAGE_ROW_BOTTOM,
    TIMELINE_PAGE_ROW_TOP,
} from "./TimelineGeometry";
import {
    TIMELINE_MAX_PX_PER_BEAT,
    TIMELINE_INITIAL_PAGE_WIDTH,
    TIMELINE_MIN_PX_PER_BEAT,
    TimelinePageLines,
    TimelinePastEndShade,
    TimelinePlayhead,
    TimelineReturnMarker,
    showsReturnMarker,
    TimelineRehearsalMarkers,
    TimelineRangePreview,
    TimelineRuler,
    TimelineSelectionRange,
    TimelineStartFlagMark,
    type TimelineSelectionInteraction,
    TimelineShell,
    TimelineTrackClip,
    TimelineTransport,
    useElementHeight,
    useElementWidth,
    useTimelinePointer,
} from "./TimelinePrimitives";
import { markedRangeAt, useTimelineRangeMenu } from "./TimelineRangeMenu";
import { holdBarPageAt } from "./TimelineHoldBars";
import { overlayOpen } from "./timelineHotkeys";
import { useLatestCallback } from "./useLatestCallback";
import {
    isOffScreen,
    KeepAllDrawnContext,
    TimelineNearBeatsContext,
    useTimelineNearBeats,
} from "./timelineNearBeats";
import {
    attachSelectedClipEdgePress,
    attachTimelineGestures,
    TIMELINE_CONTROL_SELECTOR,
    timelineTouchRegion,
    type TimelineNavigationStep,
} from "./timelineGestures";
import { TimelineAppendAtPlayhead } from "./TimelineAppendAtPlayhead";
import { TimelineTouchZoom } from "./TimelineTouchZoom";
import { useActionHandler } from "@/shortcuts/useActionHandler";
import { useIsTouchMode } from "@/stores/InputModeStore";
import { useViewportExtent } from "./useViewportExtent";
import {
    createLiveValue,
    type TimelineLiveValue,
    useLiveValue,
} from "./timelineLiveValue";
import type {
    TimelineBeatRange,
    TimelineCommonProps,
    TimelineNavigation,
    TimelineTrack,
    TimelineTrackId,
    TimelineViewModel,
} from "./TimelineViewModel";
import {
    basicPointUnderPlayhead,
    TimelineBasicBodies,
    TimelineBasicExpertMarks,
    TimelineBasicPoints,
} from "./TimelineBasicLayers";

type TimelineDensity = "expanded" | "collapsed" | "basic";

/** Timeline's starting zoom, and the least a second Fit zooms in to when it can't go back */
const TIMELINE_DEFAULT_PX_PER_BEAT = 16;

/**
 * Room after the show's last beat, fitted or scrolled to the end, so the playhead on the last
 * beat stays on screen with room to right-click it for **Create page at playhead** (UI-9). Sized for the **+**
 * that used to sit just after the playhead (its 8px gap, its 16px, and 8px to spare).
 */
export const TIMELINE_END_INSET = 32;

/** One zoom asked for before the show's fit was known */
type AskedStep = {
    /** The zoom it takes `zoom` to */
    readonly zoom: (zoom: number, fitValue: number) => number;
    readonly anchorPx: number;
    /** The beat kept at `anchorPx`, or whichever is there */
    readonly anchorBeat?: number;
    /** Kept where it is instead, while it's in view */
    readonly playheadBeat?: number;
    /** Back from Fit, which had scrolled to the start */
    readonly fromFit?: boolean;
    /** How far the view was scrolled since the step before */
    readonly scrolled: number;
};

/** The zoom the show opened at (0 for its fit), and what was asked of it before that was known */
type AskedZoom = { readonly from: number; readonly steps: AskedStep[] };

/**
 * Where `asked` lands in a show that fits at `fitValue`, as `zoomTo` would have taken it there: no
 * step zooms out past the fit
 */
const askedView = (
    { from, steps }: AskedZoom,
    fitValue: number,
    leadingInset: number,
    viewportWidth: number,
): { zoom: number; scrollLeft: number } => {
    let zoom = Math.max(from, fitValue);
    let scrollLeft = 0;
    for (const step of steps) {
        scrollLeft = Math.max(0, scrollLeft + step.scrolled);
        const next = clamp(
            step.zoom(zoom, fitValue),
            fitValue,
            TIMELINE_MAX_PX_PER_BEAT,
        );
        if (Math.abs(next - zoom) < 0.001 && !step.fromFit) continue;
        const playheadPx =
            leadingInset + (step.playheadBeat ?? NaN) * zoom - scrollLeft;
        const anchorPx =
            playheadPx >= 0 && playheadPx <= viewportWidth
                ? playheadPx
                : step.anchorPx;
        const beat =
            step.anchorBeat ?? (scrollLeft + anchorPx - leadingInset) / zoom;
        scrollLeft = Math.max(0, leadingInset + beat * next - anchorPx);
        zoom = next;
    }
    return { zoom, scrollLeft };
};

/** How far above the fitted zoom a remembered zoom must be for a second Fit to go back to it */
const FIT_BACK_MARGIN = 1.05;

/**
 * The zoom a second Fit goes back to (UI-12): the zoom from before Fit when it is visibly closer
 * in than the fit, else twice the fit (at least the starting zoom), so Fit always does something.
 * Zooming out stops at the fit, so going back to a zoom at or under it would do nothing.
 */
export function fitBackZoom(
    zoomBeforeFit: number | null,
    fitValue: number,
): number {
    const back =
        zoomBeforeFit !== null && zoomBeforeFit > fitValue * FIT_BACK_MARGIN
            ? zoomBeforeFit
            : Math.max(TIMELINE_DEFAULT_PX_PER_BEAT, fitValue * 2);
    return Math.min(back, TIMELINE_MAX_PX_PER_BEAT);
}

/**
 * The longest an opening timeline waits for the music's length before it's drawn at the counts'.
 * Eight minutes of music take 1.5 s on a slow Chromebook
 */
const LONGEST_UNSEEN_MS = 3000;

/**
 * Whether the timeline waits to be drawn: as a show opens its counts are in before its music's
 * length, which would then change its width in plain sight
 */
const useUnseenUntilFit = (fitPending: boolean, hasBeats: boolean): boolean => {
    const [phase, setPhase] = useState<"opening" | "waiting" | "seen">(
        "opening",
    );
    // While rendering, so the counts' width isn't painted first
    if (phase === "opening" && hasBeats && fitPending) setPhase("waiting");
    // Seen in the same commit as the fit that the length brings (`useTimelineZoom`'s effect)
    useEffect(() => {
        if (phase === "seen" || !hasBeats) return;
        if (!fitPending) {
            setPhase("seen");
            return;
        }
        const timeout = setTimeout(() => setPhase("seen"), LONGEST_UNSEEN_MS);
        return () => clearTimeout(timeout);
    }, [fitPending, hasBeats, phase]);
    return phase === "waiting";
};

/** How much one pixel of wheel or pinch delta zooms */
const WHEEL_ZOOM_RATE = 0.0025;
/** How much one click of Zoom in or Zoom out zooms */
const ZOOM_STEP = 2;

/**
 * The timeline's zoom (UI-12), native to trackpads and wheels:
 * - A pinch, or Ctrl/Cmd+scroll, zooms smoothly about the pointer. Events are gathered and applied
 *   once a frame, and the scroll that keeps the beat under the pointer is set after React draws
 *   the new width and before the browser paints it, so nothing drifts.
 * - A plain vertical scroll or swipe scrolls the timeline sideways; a sideways swipe already does.
 * - Fit (or Shift+Z) fits the show; again goes back, about the playhead. Zooming out stops at the
 *   fitted zoom, so a show never shows as a sliver; while fitted it stays fitted as the viewport or
 *   the show changes (`fitted`, remembered by the caller).
 */
const useTimelineZoom = ({
    viewportRef,
    pixelsPerBeat,
    beatCount,
    model,
    fitPending,
    unseen,
    leadingInset,
    trailingInset,
    playheadBeat,
    onPixelsPerBeatChange,
    fitted: rememberedFitted,
    onFittedChange,
    followAnchor,
}: {
    viewportRef: React.RefObject<HTMLDivElement | null>;
    pixelsPerBeat: number;
    beatCount: number;
    /** What is drawn, whose counts can run past the ones Fit fits */
    model: TimelineViewModel;
    /** Whether `beatCount` may still grow, as the show opens and its music is read */
    fitPending: boolean;
    /** The timeline isn't drawn yet (`useUnseenUntilFit`) */
    unseen: boolean;
    leadingInset: number;
    /** Room after the last beat (`TIMELINE_END_INSET`), left out of the fit */
    trailingInset: number;
    playheadBeat: number;
    onPixelsPerBeatChange?: (pixelsPerBeat: number) => void;
    fitted?: boolean;
    onFittedChange?: (fitted: boolean) => void;
    /** While the view follows the playhead, the playhead to zoom about instead of the pointer */
    followAnchor?: () => FollowZoomAnchor | null;
}) => {
    const viewportWidth = useElementWidth(viewportRef);
    const fitValue =
        beatCount > 0 && viewportWidth > 0
            ? clamp(
                  Math.max(0, viewportWidth - leadingInset - trailingInset) /
                      beatCount,
                  TIMELINE_MIN_PX_PER_BEAT,
                  TIMELINE_MAX_PX_PER_BEAT,
              )
            : null;
    /** The view is at a scale, saved or asked for since, rather than at Fit or zoomed from it */
    const [atScale, setAtScale] = useState(!rememberedFitted);
    // Until the music is read, the counts' fit only bounds how a scale is drawn: it isn't where
    // zooming out stops, nor what makes it fitted. What's asked of it meanwhile is worked out again
    // from the whole show's fit (`askedView`)
    const asking = fitPending && atScale;
    const asked = useRef<AskedZoom | null>({ from: pixelsPerBeat, steps: [] });
    const minimum = fitValue ?? TIMELINE_MIN_PX_PER_BEAT;
    const isFitted =
        !asking &&
        fitValue !== null &&
        Math.abs(pixelsPerBeat - fitValue) < 0.01;
    const latest = useRef({
        pixelsPerBeat,
        minimum,
        onPixelsPerBeatChange,
        asking,
        unseen,
    });
    latest.current = {
        pixelsPerBeat,
        minimum,
        onPixelsPerBeatChange,
        asking,
        unseen,
    };
    /** Where the view was scrolled to at the last of `asked`'s steps */
    const scrolledTo = useRef(0);
    /** The beat to keep at `anchorPx` once `pixelsPerBeat` lands on `next` */
    const pendingScroll = useRef<{
        next: number;
        anchorBeat: number;
        anchorPx: number;
    } | null>(null);
    const pendingWheel = useRef<{
        factor: number;
        anchorPx: number;
        /** A mouse button is down: what it drags may be off screen by now */
        pressed: boolean;
    } | null>(null);
    const frame = useRef(0);
    /**
     * The zoom from before Fit, so a second Fit goes back to it. Per surface: switching compact
     * remounts it, and a second Fit then zooms in from the fit instead.
     */
    const zoomBeforeFit = useRef<number | null>(null);
    /** Set when the effect below fits a resized show, so the remember effect skips that commit */
    const autoFitted = useRef(false);

    const { near, drawNear, drawAll, drawReached, keepAllDrawn } =
        useTimelineNearBeats({
            viewportRef,
            viewportWidth,
            pixelsPerBeat,
            model,
            leadingInset,
            trailingInset,
        });

    /**
     * Zooms to `next`, keeping `anchorBeat` at `anchorPx` from the viewport's left. In a `gesture`,
     * with more steps to come, what is off screen waits for its end (`useTimelineNearBeats`)
     */
    const zoomTo = useCallback(
        (
            next: number,
            anchorPx: number,
            anchorBeat?: number,
            gesture = false,
        ) => {
            const viewport = viewportRef.current;
            const {
                pixelsPerBeat: current,
                minimum: floor,
                onPixelsPerBeatChange: change,
            } = latest.current;
            if (!viewport || !change) return;
            const bounded = clamp(next, floor, TIMELINE_MAX_PX_PER_BEAT);
            const step = {
                zoom: (zoom: number) => zoom * (next / current),
                anchorPx,
                anchorBeat,
                scrolled: viewport.scrollLeft - scrolledTo.current,
            };
            scrolledTo.current = viewport.scrollLeft;
            if (latest.current.asking) asked.current?.steps.push(step);
            if (Math.abs(bounded - current) < 0.001) return;
            const beat =
                anchorBeat ??
                (viewport.scrollLeft + anchorPx - leadingInset) / current;
            if (latest.current.unseen && !latest.current.asking) {
                // From the fit, which nobody has seen: the show's own, not the counts'
                asked.current = { from: 0, steps: [step] };
                latest.current.asking = true;
                setAtScale(true);
            }
            pendingScroll.current = {
                next: bounded,
                anchorPx,
                anchorBeat: beat,
            };
            latest.current = { ...latest.current, pixelsPerBeat: bounded };
            // Drawn now, in this frame, rather than in a later task once the frame has painted
            // with the old zoom, so the zoom isn't a frame behind the gesture (h-dom H4)
            flushSync(() => {
                if (gesture)
                    drawNear(bounded, leadingInset + beat * bounded - anchorPx);
                else drawAll();
                change(bounded);
            });
        },
        [drawAll, drawNear, leadingInset, viewportRef],
    );

    // After React has drawn the new width, before the browser paints: keep the anchor in place
    useLayoutEffect(() => {
        const pending = pendingScroll.current;
        const viewport = viewportRef.current;
        if (!pending || !viewport) return;
        if (Math.abs(pending.next - pixelsPerBeat) > 0.001) return;
        pendingScroll.current = null;
        viewport.scrollLeft = Math.max(
            0,
            leadingInset +
                pending.anchorBeat * pixelsPerBeat -
                pending.anchorPx,
        );
        // Read only then: it lays the page out again
        if (latest.current.asking) scrolledTo.current = viewport.scrollLeft;
    }, [leadingInset, pixelsPerBeat, viewportRef]);

    useEffect(() => {
        const viewport = viewportRef.current;
        if (!viewport) return;
        const onWheel = (event: WheelEvent) => {
            if (event.ctrlKey || event.metaKey) {
                event.preventDefault();
                const anchorPx =
                    event.clientX - viewport.getBoundingClientRect().left;
                // Lines (some mice) are about 16px each
                const delta =
                    event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
                const factor = Math.exp(-delta * WHEEL_ZOOM_RATE);
                pendingWheel.current = {
                    factor: (pendingWheel.current?.factor ?? 1) * factor,
                    anchorPx,
                    pressed: event.buttons !== 0,
                };
                if (frame.current) return;
                frame.current = requestAnimationFrame(() => {
                    frame.current = 0;
                    const wheel = pendingWheel.current;
                    pendingWheel.current = null;
                    if (!wheel) return;
                    // Following, the playhead stays put on screen (UI-23)
                    const follow = followAnchor?.();
                    zoomTo(
                        latest.current.pixelsPerBeat * wheel.factor,
                        follow?.anchorPx ?? wheel.anchorPx,
                        follow?.anchorBeat,
                        !wheel.pressed,
                    );
                });
                return;
            }
            // A vertical scroll or swipe scrolls the timeline sideways, unless the tracks overflow
            // the pane and have rows to scroll
            if (wheelScrollsSideways(viewport, event.deltaX, event.deltaY)) {
                event.preventDefault();
                viewport.scrollLeft +=
                    event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
            }
        };
        viewport.addEventListener("wheel", onWheel, { passive: false });
        return () => {
            viewport.removeEventListener("wheel", onWheel);
            cancelAnimationFrame(frame.current);
            frame.current = 0;
        };
    }, [followAnchor, viewportRef, zoomTo]);

    // Drawn before the length is known, a zoom from the counts' fit stays as it's seen
    useEffect(() => {
        if (unseen || !fitPending || asked.current?.from !== 0) return;
        asked.current = null;
        setAtScale(false);
    }, [fitPending, unseen]);

    // Never smaller than the show: a remembered zoom from a longer show, a wider window, or a
    // remembered Fit fits this one. A scale waits for the show's whole length, and lands where it
    // would have with that known all along
    useEffect(() => {
        if (fitValue === null || !onPixelsPerBeatChange) return;
        const viewport = viewportRef.current;
        let next = rememberedFitted
            ? fitValue
            : Math.max(pixelsPerBeat, fitValue);
        // Until then it's only drawn no smaller than the counts, and not taken for a zoom
        let scrollLeft: number | null = null;
        if (!fitPending && asked.current) {
            const view = askedView(
                asked.current,
                fitValue,
                leadingInset,
                viewport?.clientWidth ?? 0,
            );
            const { zoom } = view;
            asked.current = null;
            if (viewport && atScale)
                scrollLeft =
                    view.scrollLeft + viewport.scrollLeft - scrolledTo.current;
            if (atScale) next = zoom;
            // Fit was pressed meanwhile: a second Fit goes back to it
            else if (zoomBeforeFit.current !== null)
                zoomBeforeFit.current = zoom;
        }
        if (Math.abs(pixelsPerBeat - next) > 0.01) {
            autoFitted.current = true;
            if (viewport && next > fitValue)
                pendingScroll.current = {
                    next,
                    anchorPx: 0,
                    anchorBeat: ((scrollLeft ?? 0) - leadingInset) / next,
                };
            else if (viewport) viewport.scrollLeft = scrolledTo.current = 0;
            onPixelsPerBeatChange(next);
        } else if (viewport && scrollLeft !== null)
            viewport.scrollLeft = scrollLeft;
        // Only when the fit itself changes, or on the first measure
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fitValue, fitPending]);

    // Remember whether the timeline is fitted, so the next show opens fitted too. Not in the
    // commit where the effect above fits a resize: the zoom here is still the old one, and
    // writing "not fitted" then "fitted" again would save twice on every resize.
    useEffect(() => {
        if (autoFitted.current) {
            autoFitted.current = false;
            return;
        }
        if (fitValue === null || rememberedFitted === isFitted) return;
        onFittedChange?.(isFitted);
        // The zoom too: the commit skipped above may have been the only one to change `isFitted`
    }, [
        fitPending,
        fitValue,
        isFitted,
        onFittedChange,
        pixelsPerBeat,
        rememberedFitted,
    ]);

    // The same function across zooms and beats, so the transport and the Fit action stay put
    const fit = useLatestCallback(() => {
        const viewport = viewportRef.current;
        if (!viewport || !onPixelsPerBeatChange || fitValue === null) return;
        if (isFitted) {
            const before = zoomBeforeFit.current;
            zoomBeforeFit.current = null;
            const scale = asked.current;
            if (fitPending && scale && before !== null) {
                // Back to the scale itself: how it compares with the fit isn't known yet
                asked.current = null;
                setAtScale(true);
                zoomTo(
                    fitBackZoom(before, fitValue),
                    viewport.clientWidth / 2,
                    playheadBeat,
                );
                scale.steps.push({
                    zoom: fitBackZoom,
                    anchorPx: viewport.clientWidth / 2,
                    anchorBeat: playheadBeat,
                    fromFit: true,
                    scrolled: 0,
                });
                asked.current = scale;
                return;
            }
            const back = fitBackZoom(before, fitValue);
            // Back about the playhead, where the work is
            zoomTo(back, viewport.clientWidth / 2, playheadBeat);
            const [step] = (unseen && asked.current?.steps) || [];
            if (step)
                asked.current = {
                    from: 0,
                    steps: [
                        { ...step, zoom: (_, fit) => fitBackZoom(before, fit) },
                    ],
                };
            return;
        }
        zoomBeforeFit.current = pixelsPerBeat;
        if (!asking) asked.current = null;
        setAtScale(false);
        onPixelsPerBeatChange(fitValue);
        viewport.scrollLeft = 0;
    })!;

    /**
     * One click of the zoom buttons (tempo mode, for mouse users): twice or half the zoom, about
     * the playhead when it's in view (or followed), else about the middle of the view
     */
    const step = useLatestCallback((direction: 1 | -1) => {
        const viewport = viewportRef.current;
        if (!viewport) return;
        const next = pixelsPerBeat * ZOOM_STEP ** direction;
        const follow = followAnchor?.();
        if (follow) return zoomTo(next, follow.anchorPx, follow.anchorBeat);
        const playheadPx =
            leadingInset + playheadBeat * pixelsPerBeat - viewport.scrollLeft;
        const inView = playheadPx >= 0 && playheadPx <= viewport.clientWidth;
        const middle = viewport.clientWidth / 2;
        if (inView) zoomTo(next, playheadPx, playheadBeat);
        else zoomTo(next, middle);
        // The playhead may be elsewhere once the zoom before is known
        const { steps } = asked.current ?? {};
        const last = steps?.at(-1);
        if (steps && last && latest.current.asking)
            steps[steps.length - 1] = {
                ...last,
                anchorPx: middle,
                anchorBeat: undefined,
                playheadBeat,
            };
    })!;

    /**
     * Two fingers' navigation (tablet 3.1, `timelineGestures.ts`): the limits a pinch zooms within,
     * and the move to a step, zooming about its anchor when the zoom changed. Without a zoom owner
     * a pinch only pans.
     */
    const clampZoom = useLatestCallback((next: number) =>
        clamp(
            next,
            asking ? TIMELINE_MIN_PX_PER_BEAT : latest.current.minimum,
            TIMELINE_MAX_PX_PER_BEAT,
        ),
    )!;
    const navigate = useLatestCallback((target: TimelineNavigationStep) => {
        const viewport = viewportRef.current;
        if (!viewport) return;
        viewport.scrollTop = target.scrollTop;
        if (
            onPixelsPerBeatChange &&
            Math.abs(target.pixelsPerBeat - latest.current.pixelsPerBeat) >
                0.001
        ) {
            zoomTo(
                target.pixelsPerBeat,
                target.anchorPx,
                target.anchorBeat,
                true,
            );
            // A pinch asks for a zoom from where it began, not from the step before
            if (latest.current.asking)
                asked.current?.steps.push({
                    ...target,
                    zoom: () => target.pixelsPerBeat,
                    scrolled: 0,
                });
            return;
        }
        viewport.scrollLeft = target.scrollLeft;
    })!;

    const canZoomIn = pixelsPerBeat < TIMELINE_MAX_PX_PER_BEAT - 0.001;
    const canZoomOut = asking || pixelsPerBeat > minimum + 0.01;
    // Tablet 3.2 (#885): the touch layout's ± buttons and the palette step the zoom as tempo
    // mode's transport buttons do. Only a timeline that owns its zoom registers them
    useActionHandler(
        "timelineZoomIn",
        () => step(1),
        {
            enabled: canZoomIn,
        },
        onPixelsPerBeatChange !== undefined,
    );
    useActionHandler(
        "timelineZoomOut",
        () => step(-1),
        {
            enabled: canZoomOut,
        },
        onPixelsPerBeatChange !== undefined,
    );
    // Tablet 3.5 (#888): the touch transport's Fit, the palette's and its key (Shift+Z, #1493).
    // The key does nothing while a popover, menu or dialog has the keys
    useActionHandler(
        "timelineFit",
        () => fit(),
        {
            onPress: () => {
                if (!overlayOpen()) fit();
            },
        },
        onPixelsPerBeatChange !== undefined,
    );

    return {
        fit,
        fitted: isFitted,
        near,
        drawReached,
        keepAllDrawn,
        clampZoom: onPixelsPerBeatChange ? clampZoom : undefined,
        navigate,
        /** The zoom the view is drawn at, or about to be */
        currentPixelsPerBeat: () => latest.current.pixelsPerBeat,
        viewportWidth,
        step,
        canZoomIn,
        canZoomOut,
    };
};

/**
 * Fingers on the timeline (tablet 3.1, `timelineGestures.ts`): the ruler and page row scrub, bare
 * track space pans, a control takes its own press, and two fingers pan and pinch. Mouse and pen
 * presses never reach it. Also sends a mouse's press on a line to the selected clip's edge under it
 * (`attachSelectedClipEdgePress`, #593).
 */
const useTimelineGestures = ({
    viewportRef,
    headerHeight,
    leadingInset,
    zoom,
    seekAt,
}: {
    viewportRef: React.RefObject<HTMLDivElement | null>;
    /** The pinned header's height: the ruler, page row and measure row */
    headerHeight: number;
    leadingInset: number;
    zoom: Pick<
        ReturnType<typeof useTimelineZoom>,
        "clampZoom" | "navigate" | "currentPixelsPerBeat"
    >;
    seekAt: (surface: Element, clientX: number) => void;
}) => {
    const latest = useRef({ headerHeight, leadingInset, zoom, seekAt });
    latest.current = { headerHeight, leadingInset, zoom, seekAt };
    useEffect(() => {
        const viewport = viewportRef.current;
        if (!viewport) return;
        const detachMiddlePan = attachTimelineMiddlePan(viewport);
        const detachClipEdges = attachSelectedClipEdgePress(viewport);
        const detachGestures = attachTimelineGestures(viewport, {
            region: (event) =>
                timelineTouchRegion({
                    onControl:
                        event.target instanceof Element &&
                        event.target.closest(TIMELINE_CONTROL_SELECTOR) !==
                            null,
                    offsetY:
                        event.clientY - viewport.getBoundingClientRect().top,
                    headerHeight: latest.current.headerHeight,
                }),
            view: () => ({
                scrollLeft: viewport.scrollLeft,
                scrollTop: viewport.scrollTop,
                pixelsPerBeat: latest.current.zoom.currentPixelsPerBeat(),
            }),
            navigate: (step) => latest.current.zoom.navigate(step),
            leadingInset: () => latest.current.leadingInset,
            // Without a zoom owner a pinch keeps the zoom, and only pans
            clampZoom: (next) =>
                latest.current.zoom.clampZoom?.(next) ??
                latest.current.zoom.currentPixelsPerBeat(),
            tap: (clientX) => {
                const surface = viewport.querySelector(
                    '[data-testid="timeline-pointer-surface"]',
                );
                if (!surface) return;
                // Only where a click would seek: off the surface (left of beat 0, or past its
                // end) a click does nothing
                const { left, right } = surface.getBoundingClientRect();
                if (clientX < left || clientX > right) return;
                latest.current.seekAt(surface, clientX);
            },
        });
        return () => {
            detachGestures();
            detachClipEdges();
            detachMiddlePan();
        };
    }, [viewportRef]);
};

const navigateToPage = ({
    direction,
    currentBeat,
    pages,
    beatCount,
}: {
    direction: TimelineNavigation;
    currentBeat: number;
    pages: TimelineCommonProps["model"]["pages"];
    beatCount: number;
}) => {
    if (direction === "previous-beat") return Math.max(currentBeat - 1, 0);
    if (direction === "next-beat") return Math.min(currentBeat + 1, beatCount);
    if (pages.length === 0) return 0;
    const timedPages = pages.filter((page) => !page.isInitial);
    const ordered = [...(timedPages.length > 0 ? timedPages : pages)].sort(
        (a, b) => a.atBeat - b.atBeat,
    );
    if (direction === "first-page") return ordered[0].atBeat;
    if (direction === "last-page") return ordered[ordered.length - 1].atBeat;
    if (direction === "previous-page") {
        return (
            [...ordered].reverse().find((page) => page.atBeat < currentBeat)
                ?.atBeat ?? ordered[0].atBeat
        );
    }
    return (
        ordered.find((page) => page.atBeat > currentBeat)?.atBeat ??
        ordered[ordered.length - 1].atBeat
    );
};

const transportNavigation = (props: TimelineCommonProps) =>
    props.onNavigate ??
    (props.onSeek
        ? (direction: TimelineNavigation) =>
              props.onSeek?.(
                  navigateToPage({
                      direction,
                      currentBeat: props.positionBeat,
                      pages: props.model.pages,
                      beatCount: props.model.beatCount,
                  }),
              )
        : undefined);

/**
 * The waveform lane (UI-12): the waveform in the rest tone, with the played tone laid over it up
 * to the playhead. While playing the played part follows the live position every frame; its canvas
 * copies only the pixels the playhead passed.
 */
const TimelineWaveformLane = memo(function TimelineWaveformLane({
    waveform,
    top,
    width,
    height,
    pixelsPerBeat,
    positionBeat,
    livePositionBeat,
    scrubLine,
    viewportRef,
    layerLeft,
}: {
    waveform: TimelineCommonProps["model"]["waveform"];
    viewportRef: React.RefObject<HTMLDivElement | null>;
    /** How far into the scroller's content the lane's left edge is */
    layerLeft: number;
    top: number;
    width: number;
    height: number;
    pixelsPerBeat: number;
    positionBeat: number;
    livePositionBeat?: () => number | null;
    /** While a scrub is down, the played part follows its line (`scrubLineBeat`) */
    scrubLine?: TimelineLiveValue<number | null>;
}) {
    const waveformStyle = useUiSettingsStore(
        (state) => state.uiSettings.timelineWaveformStyle,
    );
    // While playing, and under the pointer while it is down on the timeline (`TimelinePlayhead`)
    const playedBeat = useCallback(
        () => scrubLine?.get() ?? livePositionBeat?.() ?? positionBeat,
        [livePositionBeat, positionBeat, scrubLine],
    );
    const canvas = {
        waveform,
        width,
        height,
        pixelsPerBeat,
        viewportRef,
        layerLeft,
        waveformStyle,
    };
    return (
        <div
            className="rounded-4 pointer-events-none absolute left-0 overflow-hidden"
            style={{ top, width, height }}
        >
            <TimelineWaveformCanvas {...canvas} />
            <TimelinePlayedWaveformCanvas
                {...canvas}
                playedBeat={playedBeat}
                live={livePositionBeat !== undefined}
                scrubLine={scrubLine}
            />
        </div>
    );
});

const sameInteraction = (
    a: TimelineSelectionInteraction | null,
    b: TimelineSelectionInteraction | null,
) =>
    a === b ||
    (a !== null &&
        b !== null &&
        sameRange(a.range, b.range) &&
        a.activeHandle === b.activeHandle &&
        a.dragging === b.dragging);

/**
 * The window's count, beside the window's end, or its start while the start flag is dragged. It
 * follows a dragged flag (`interaction`) on its own, without re-rendering the timeline on each
 * move.
 */
const TimelineSelectionActions = memo(function TimelineSelectionActions({
    model,
    range,
    interaction,
    pixelsPerBeat,
    expanded,
    snapBeats,
}: {
    model: TimelineCommonProps["model"];
    range: TimelineBeatRange;
    interaction: TimelineLiveValue<TimelineSelectionInteraction | null>;
    pixelsPerBeat: number;
    expanded: boolean;
    snapBeats: readonly number[];
}) {
    const current = useLiveValue(interaction);
    const displayedRange = current?.range ?? range;
    const dragging = current?.dragging ?? false;
    const countFollowsStart = dragging && current?.activeHandle === "start";
    const countRendersToLeft = countFollowsStart
        ? displayedRange.startBeatIndex > 0
        : displayedRange.endBeatIndex >= model.beatCount;
    // UI-13: the window's count shows while a handle is dragged, or when the window starts off a
    // page line; from a page line, it is the playhead's count, which the transport already shows.
    // Past the last flag it shows anyway: the designer reads off how long the next page would be
    const showWindowCount =
        dragging ||
        !snapBeats.includes(displayedRange.startBeatIndex) ||
        isPastLastFlag(model, displayedRange.endBeatIndex);
    return (
        <div
            data-testid="timeline-selection-actions"
            className="absolute z-40 flex flex-col gap-4"
            style={{
                left:
                    (countFollowsStart
                        ? displayedRange.startBeatIndex
                        : displayedRange.endBeatIndex) *
                        pixelsPerBeat +
                    (countRendersToLeft ? -6 : 6),
                top: TIMELINE_PAGE_ROW_BOTTOM + (expanded ? 3 : 1),
                alignItems: countRendersToLeft ? "flex-end" : "flex-start",
                transform: countRendersToLeft ? "translateX(-100%)" : undefined,
            }}
        >
            {showWindowCount && (
                <span
                    data-testid="timeline-selection-count"
                    className={clsx(
                        "border-stroke bg-bg-1 text-text rounded-6 border font-mono whitespace-nowrap",
                        "text-micro",
                        expanded ? "px-8 py-2" : "px-6 py-0",
                    )}
                >
                    {getWindowCountLabel(model, displayedRange)}
                </span>
            )}
        </div>
    );
});

/**
 * Shown at the edge the playhead is off (UI-23), playing or stopped: a click brings the view back
 * to it, and following resumes.
 */
const TimelinePlayheadChip = memo(function TimelinePlayheadChip({
    side,
    top,
    onClick,
}: {
    side: "left" | "right";
    top: number;
    onClick: () => void;
}) {
    const { t } = useTranslate();
    const Caret = side === "left" ? CaretLeftIcon : CaretRightIcon;
    return (
        <button
            type="button"
            data-testid="timeline-playhead-chip"
            data-side={side}
            aria-label={t("timeline.playheadChip.label")}
            title={t("timeline.playheadChip.label")}
            // As the transport's buttons: a click doesn't take keyboard focus, so Space after it
            // is still the app's Play, not a second press of the chip
            onMouseDown={(event) => event.preventDefault()}
            onClick={onClick}
            className={clsx(
                "bg-bg-1 border-stroke text-text hover:text-accent focus-visible:ring-accent text-sub absolute z-[70] flex items-center gap-2 rounded-full border px-8 py-2 leading-none whitespace-nowrap shadow-sm outline-hidden focus-visible:ring-2",
                side === "left"
                    ? "left-12 flex-row"
                    : "right-12 flex-row-reverse",
            )}
            style={{ top }}
        >
            <Caret size={10} weight="bold" />
            {t("timeline.playheadChip.text")}
        </button>
    );
});

const TimelineSurface = memo(function TimelineSurface({
    density,
    ...props
}: TimelineCommonProps & { density: TimelineDensity }) {
    const {
        model,
        pixelsPerBeat,
        positionBeat,
        selection,
        showTransport = true,
        className,
    } = props;
    // UI-19 Basic: one row of page boxes with the music inside them; sized as expanded
    const basic = density === "basic";
    const expanded = density !== "collapsed";
    const viewportRef = useRef<HTMLDivElement>(null);
    const playheadRef = useRef<HTMLButtonElement>(null);
    // UI-19 Basic: the paused playhead covers the tick on its count (it's drawn above the ticks),
    // so its menu offers that tick's Remove too, and the playhead keeps its drag
    const onRemoveBasicPoint = props.onRemoveBasicPoint;
    const playheadTick =
        props.isPlaying || !onRemoveBasicPoint
            ? undefined
            : basicPointUnderPlayhead(
                  props.basicPoints,
                  positionBeat,
                  pixelsPerBeat,
              );
    const playheadPoint = useMemo(
        () =>
            playheadTick && onRemoveBasicPoint
                ? {
                      onRemove: () => onRemoveBasicPoint(playheadTick.beat),
                      reason: playheadTick.removeReason ?? null,
                  }
                : undefined,
        [playheadTick, onRemoveBasicPoint],
    );
    const rows = useMemo(
        () => (basic ? [] : packTimelineTracks(model.tracks)),
        [basic, model.tracks],
    );
    // A move that stopped fitting a page box (the box was split, or a flag deleted) drops out of
    // the page row. A dropping clip draws in its own layer over the pinned header, so it is seen
    // leaving the page box, not sliding out from under the bar; the other clips stay under it
    const { drops: clipDrops, land: endDrop } = useClipDrops(
        model.tracks,
        props.pageMoves,
    );
    // The page row where the drops start, in the tracks' coordinates: the pane may be scrolled
    // down. Read once for the drops, so scrolling mid-drop doesn't restart them
    const dropFrom = useMemo(
        () =>
            clipDrops.size === 0
                ? 0
                : (viewportRef.current?.scrollTop ?? 0) + TIMELINE_PAGE_ROW_TOP,
        [clipDrops],
    );
    const snapBeats = useMemo(
        () =>
            getPageSnapBeats({
                pages: model.pages,
                beatCount: model.beatCount,
            }),
        [model.beatCount, model.pages],
    );
    const width = model.beatCount * pixelsPerBeat;
    const initialPageWidth = model.pages.some((page) => page.isInitial)
        ? TIMELINE_INITIAL_PAGE_WIDTH
        : 0;
    const surfaceWidth = width + initialPageWidth + TIMELINE_END_INSET;
    const showWaveform =
        model.waveform.loading === true ||
        model.waveform.peaksByBeat.some((peaks) => peaks.length > 0);
    // A focused band (tempo mode) has its own measure row, so the timeline leaves its own out
    const measureRow = basic || !props.band?.focus;
    const rowsLayout = getTimelineRows({
        expanded,
        showWaveform,
        rowCount: rows.length,
        measureRow,
    });
    // Basic (UI-19): under each box's header (the page row) its body: the measure numbers, the
    // waveform, then the count ticks along the bottom. With no waveform (no audio, or hidden in
    // settings) the body is just the measure numbers and the ticks, so it is shorter
    const basicBodyHeight = showWaveform ? 60 : 30;
    const basicMeasureRow = 18;
    const basicAudioTop = TIMELINE_PAGE_ROW_BOTTOM + basicMeasureRow;
    const basicWaveformHeight = basicBodyHeight - basicMeasureRow - 12;
    const { rowPitch, trackHeight, clipHitHeight } = rowsLayout;
    // The measure row under the page boxes (as `getTimelineRows`), where the simple-defaults
    // study's mid-page ticks sit
    const railHeight = measureRow ? (expanded ? 20 : 17) : 0;
    const audioTop = basic ? basicAudioTop : rowsLayout.audioTop;
    const waveformHeight = basic
        ? basicWaveformHeight
        : rowsLayout.waveformHeight;
    const trackTop = basic
        ? showWaveform
            ? basicAudioTop + basicWaveformHeight + 4
            : basicAudioTop
        : rowsLayout.trackTop;
    const timelineHeight = basic
        ? TIMELINE_PAGE_ROW_BOTTOM + basicBodyHeight
        : rowsLayout.timelineHeight;
    // The pane can be taller than the tracks (the splitter): the grid, page lines and playhead
    // fill it, the track rows keep their height. Only a pane with its own height: a fitted pane
    // is as tall as the surface (`TimelinePaneStretchContext`)
    const viewportHeight = useElementHeight(viewportRef);
    const stretch = useContext(TimelinePaneStretchContext);
    // Lanes in place of the clip rows (tempo mode's lanes)
    const band = basic ? undefined : props.band;
    // Lanes under the clip rows (the cue lanes), in Basic too
    const lanes = props.lanes;
    const lanesTop = band ? trackTop + band.height : timelineHeight;
    const contentHeight = lanesTop + (lanes?.height ?? 0);
    const surfaceHeight = stretch
        ? Math.max(contentHeight, viewportHeight)
        : contentHeight;
    // The ruler, measure row and the layers spanning the pane stay pinned at the viewport's top
    // while the tracks scroll under them, so they are as tall as the visible pane
    const pinnedHeight =
        viewportHeight > 0
            ? Math.min(viewportHeight, surfaceHeight)
            : surfaceHeight;
    const selectionRange = getSelectionRange(selection);
    // A dragged start flag's range: only the window's count reads it (`TimelineSelectionActions`)
    const [selectionInteraction] = useState(() =>
        createLiveValue<TimelineSelectionInteraction | null>(
            null,
            sameInteraction,
        ),
    );
    const selectionIdentity = selection?.kind ?? "none";
    useEffect(() => {
        selectionInteraction.set(null);
    }, [
        selectionInteraction,
        selectionIdentity,
        selectionRange?.endBeatIndex,
        selectionRange?.startBeatIndex,
    ]);
    // The follow below needs the zoom's viewport width, and the zoom asks the follow where to
    // anchor; this stable callback breaks the cycle, and is only called once both exist
    const followAnchor = useLatestCallback(() => follow.zoomAnchor())!;
    const unseen = useUnseenUntilFit(
        props.fitPending ?? false,
        model.beatCount > 0,
    );
    const zoom = useTimelineZoom({
        viewportRef,
        pixelsPerBeat,
        // Fit fits up to where playback stops (endless counts rule 7), not the counts drawn past it
        beatCount: props.fitBeatCount ?? model.beatCount,
        model,
        fitPending: props.fitPending ?? false,
        unseen,
        leadingInset: initialPageWidth,
        trailingInset: TIMELINE_END_INSET,
        playheadBeat: positionBeat,
        onPixelsPerBeatChange: props.onPixelsPerBeatChange,
        fitted: props.zoomFitted,
        onFittedChange: props.onZoomFittedChange,
        followAnchor,
    });
    const isTouch = useIsTouchMode();
    const touchZoom =
        isTouch && props.onPixelsPerBeatChange !== undefined && !showTransport;
    // UI-23: the view follows the playhead
    const follow = useTimelineFollow({
        viewportRef,
        viewportWidth: zoom.viewportWidth,
        contentWidth: surfaceWidth,
        pixelsPerBeat,
        inset: initialPageWidth,
        pages: model.pages,
        beatCount: model.beatCount,
        isPlaying: props.isPlaying,
        positionBeat,
        livePositionBeat: props.livePositionBeat,
        // A focused band (tempo mode) loops its own selection, not the loop's bar
        loop: props.playLoops && !band?.focus ? (props.loop ?? null) : null,
        selectionRange,
        onFrameScroll: zoom.drawReached,
    });
    // Endless counts rule 7: say how wide a screen is, for the room past the end
    useViewportExtent(viewportRef, props.onViewportExtent);
    // Past the last page's flag, **+ Add N-Count Page** adds the page from it to the playhead
    const lastFlagBeat = Math.min(
        model.beatCount,
        model.pages.reduce(
            (end, page) => Math.max(end, page.endBeat ?? page.atBeat),
            0,
        ),
    );
    // A band being edited (tempo mode) is the only thing in focus: no page editing beside it
    const bandFocus = !!band?.focus;
    // The cue lanes take presses below their top (as a focused band does): the playhead and the
    // start flag are grabbed above them, so a cue's edge under either line is still the cue's
    const lanesTakePresses = lanes?.takesPresses === true;
    const lanesScroll = useScrollTop(viewportRef, lanesTakePresses);
    const linesGrabHeight = bandFocus
        ? trackTop
        : lanesTakePresses
          ? Math.max(0, lanesTop - lanesScroll)
          : undefined;
    const appendAtPlayhead =
        props.isPlaying || bandFocus ? undefined : props.appendAtPlayhead;
    // The owner seeks on a selection (UI-9: to a range's end, or home's beat 0)
    const onSelectionChange = useLatestCallback(props.onSelectionChange);
    // UI-12: clicks and scrubs land on a nearby downbeat or page line; Basic's on any count
    // (UI-19: a mid-page edit happens at a count)
    // A dragged edge's weaker lines, apart from the page lines (`snapEdgeBeat`)
    const measureDownbeats = useMemo(
        () => model.measures.map((measure) => measure.atBeat),
        [model.measures],
    );
    const seekSnapBeats = useMemo(
        () =>
            basic
                ? Array.from({ length: model.beatCount + 1 }, (_, b) => b)
                : [
                      ...new Set([
                          ...snapBeats,
                          ...model.measures.map((measure) => measure.atBeat),
                      ]),
                  ].sort((a, b) => a - b),
        [basic, model.beatCount, model.measures, snapBeats],
    );
    // A dragged page flag also lands on the playhead when near; read when a drag starts, so the
    // ruler doesn't re-render as the playhead moves
    const playheadAt = useLatestCallback(() => positionBeat)!;
    // A finger's scrub that a second finger cancels goes back here (tablet 3.1); while playing a
    // scrub only suspends playback, and ends where it was
    const scrubRestoreBeat = useLatestCallback(() =>
        props.isPlaying ? null : positionBeat,
    )!;
    const pointer = useTimelinePointer({
        seekSnapBeats,
        restoreBeat: scrubRestoreBeat,
        onSeek: props.onSeek,
        // Basic and a read-only timeline draw no ranges: every drag scrubs
        onRangeSelect:
            onSelectionChange && !basic && !props.readOnly
                ? (range) =>
                      onSelectionChange({ kind: "range", range, drawn: true })
                : undefined,
        pixelsPerBeat,
        beatCount: model.beatCount,
        snapBeats,
    });
    useTimelineGestures({
        viewportRef,
        headerHeight: audioTop,
        leadingInset: initialPageWidth,
        zoom,
        seekAt: pointer.seekAt,
    });
    const onNavigate = useLatestCallback(transportNavigation(props));
    // A clip is its timeline: clicking it selects that range (UI-12)
    const selectTrack = useLatestCallback(
        onSelectionChange
            ? (
                  trackId: TimelineTrackId,
                  options?: { readonly extend?: boolean },
              ) => {
                  const track = model.tracks.find((t) => t.id === trackId);
                  const range = track && getTrackRange(track);
                  if (range)
                      onSelectionChange({
                          kind: "range",
                          range,
                          ...(options?.extend ? { extend: true } : {}),
                          // UI-25: the clip's own move, though another may share its range
                          ...(track.linkId === undefined
                              ? {}
                              : { timelineId: Number(track.linkId) }),
                      });
              }
            : undefined,
    );
    const commitSelection = useLatestCallback(
        onSelectionChange
            ? (range: TimelineBeatRange) =>
                  onSelectionChange({ kind: "range", range })
            : undefined,
    );
    // The right-click menu's target: a page box or clip under the pointer, else a dragged range
    // the pointer is inside (UI-9 Adding marchers, Creating a timeline)
    // UI-14: the clip whose inline name field is open
    const [renaming, setRenaming] = useState<string | null>(null);
    const { moveCommands } = props;
    // Stable, so the memoized clips don't redraw on every render
    const startRename = useCallback(
        (trackId: TimelineTrackId) => setRenaming(String(trackId)),
        [],
    );
    const endRename = useCallback(() => setRenaming(null), []);
    const moveActions = (trackId: TimelineTrackId) =>
        moveCommands && {
            onEdit: () => moveCommands.onEdit(trackId),
            onRename: () => setRenaming(String(trackId)),
            onDelete: () => moveCommands.onDelete(trackId),
            ...(moveCommands.onSelectMarchers
                ? {
                      onSelectMarchers: () =>
                          moveCommands.onSelectMarchers!(trackId),
                  }
                : {}),
            // UI-27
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
        };
    const rangeMenu = useTimelineRangeMenu({
        menu: props.pageMenu,
        movesFor: moveCommands
            ? (trackId) => {
                  const track = model.tracks.find(
                      (t) => String(t.id) === trackId,
                  );
                  return track ? (moveActions(track.id) ?? null) : null;
              }
            : undefined,
        // Tablet 3.4: a finger's page box menu offers what a double-click on the box does
        editMove: props.onOpenRange
            ? {
                  onEdit: props.onOpenRange,
                  disabledReason: moveCommands?.disabledReason,
              }
            : undefined,
        resolveRange: (event: MouseEvent<HTMLElement>) => {
            const marked = markedRangeAt(event.target);
            if (marked) return marked;
            // #477: a hold bar opens the menu of the page box it's on, with Define as shown
            const onBar = holdBarPageAt(
                event.currentTarget,
                event.clientX,
                event.clientY,
            );
            if (onBar) {
                const target = markedRangeAt(onBar);
                // #475: the count under the pointer, for Split hold here
                const surface = event.currentTarget.querySelector(
                    '[data-testid="timeline-pointer-surface"]',
                );
                return target && surface
                    ? {
                          ...target,
                          holdBeat: Math.round(
                              (event.clientX -
                                  surface.getBoundingClientRect().left) /
                                  pixelsPerBeat,
                          ),
                      }
                    : target;
            }
            // Basic (UI-19): only page boxes have a menu; the window isn't drawn
            if (basic || selection?.kind !== "range" || !selectionRange)
                return null;
            const surface = event.currentTarget.querySelector(
                '[data-testid="timeline-pointer-surface"]',
            );
            if (!surface) return null;
            const beat =
                (event.clientX - surface.getBoundingClientRect().left) /
                pixelsPerBeat;
            return beat >= selectionRange.startBeatIndex &&
                beat <= selectionRange.endBeatIndex
                ? { range: selectionRange }
                : null;
        },
    });

    // Playing, the view moves by itself: everything is drawn
    const near = props.isPlaying ? null : zoom.near;
    /**
     * A clip is its timeline: it shows selected when its range is the selection, and clicking it
     * selects that range (UI-12)
     */
    const isClipSelected = (track: TimelineTrack) =>
        (sameRange(getTrackRange(track), selectionRange) &&
            // UI-25: of the moves sharing a range, the selected one
            (selection?.kind !== "range" ||
                selection.timelineId === undefined ||
                track.linkId === undefined ||
                selection.timelineId === Number(track.linkId))) ||
        (selection?.kind === "range" &&
            track.linkId !== undefined &&
            selection.pairedTimelineId === Number(track.linkId));
    /** A clip's zoom: off screen one that stays the same, so it isn't drawn again at each step */
    const clipZoom = (track: TimelineTrack) => {
        const range = near && getTrackRange(track);
        return range &&
            !isClipSelected(track) &&
            isOffScreen(near, range.startBeatIndex, range.endBeatIndex)
            ? { offScreen: true, pixelsPerBeat: TIMELINE_DEFAULT_PX_PER_BEAT }
            : { pixelsPerBeat };
    };
    /** A clip in row `rowIndex`, in the tracks or, while it drops, in the drops' layer */
    const renderClip = (track: TimelineTrack, rowIndex: number) => (
        <TimelineTrackClip
            key={track.id}
            track={track}
            {...clipZoom(track)}
            top={
                trackTop +
                rowIndex * rowPitch -
                (clipHitHeight - trackHeight) / 2
            }
            height={clipHitHeight}
            barHeight={expanded ? undefined : trackHeight}
            selected={isClipSelected(track)}
            onSelect={selectTrack}
            onRangeCommit={props.onTimelineRangeCommit}
            resize={props.clipResize}
            peel={props.clipPeel}
            downbeats={seekSnapBeats}
            snapPlayhead={playheadAt}
            beatCount={model.beatCount}
            snapBeats={snapBeats}
            micro={!expanded}
            moveCommands={moveCommands}
            renaming={renaming === String(track.id)}
            onRenameStart={startRename}
            onRenameEnd={endRename}
            dropFrom={clipDrops.has(track.id) ? dropFrom : undefined}
            onDropEnd={endDrop}
        />
    );

    const timeline = (
        <TimelineShell
            header={band?.header}
            viewportRef={viewportRef}
            className={className}
            pinnedHeight={audioTop}
            unseen={unseen}
            overlay={
                <>
                    {follow.offscreen && (
                        <TimelinePlayheadChip
                            side={follow.offscreen}
                            top={TIMELINE_PAGE_ROW_TOP + 4}
                            onClick={follow.revealPlayhead}
                        />
                    )}
                    {/* Tablet 3.2: ± where a thumb reaches, unless the touch transport has them (3.5) */}
                    {touchZoom && (
                        <TimelineTouchZoom className="right-20 bottom-24" />
                    )}
                </>
            }
            corner={lanes?.corner}
            transport={
                showTransport ? (
                    <TimelineTransport
                        model={model}
                        clock={props.transportClock}
                        accessories={props.transportAccessories}
                        secondary={props.transportSecondary}
                        viewControls={props.transportViewControls}
                        onSeek={props.onSeek}
                        onSelectionChange={onSelectionChange}
                        positionBeat={positionBeat}
                        isPlaying={props.isPlaying}
                        onPlayingChange={props.onPlayingChange}
                        playLoops={props.playLoops}
                        onPlayFromPlayhead={props.onPlayFromPlayhead}
                        onPlayOn={props.onPlayOn}
                        playOnly={props.playOnly}
                        onNavigate={onNavigate}
                        onFit={
                            props.onPixelsPerBeatChange ? zoom.fit : undefined
                        }
                        onZoom={
                            props.zoomButtons && props.onPixelsPerBeatChange
                                ? zoom.step
                                : undefined
                        }
                        canZoomIn={zoom.canZoomIn}
                        canZoomOut={zoom.canZoomOut}
                        fitted={zoom.fitted}
                    />
                ) : undefined
            }
        >
            <div
                className={clsx(
                    "relative",
                    // The page row steps back while a band is edited (tempo mode)
                    bandFocus &&
                        "[&_[data-testid=timeline-page-menu-button]]:opacity-50 [&_[data-testid=timeline-page-ruler]]:opacity-50",
                )}
                style={{ width: surfaceWidth, height: surfaceHeight }}
                onContextMenu={rangeMenu.onContextMenu}
                onDoubleClick={(event) => {
                    const marked = markedRangeAt(event.target);
                    if (marked) props.onOpenRange?.(marked);
                }}
            >
                <div
                    {...pointer.pointerHandlers}
                    data-testid="timeline-pointer-surface"
                    className="absolute top-0 touch-none"
                    style={{
                        left: initialPageWidth,
                        width,
                        height: surfaceHeight,
                    }}
                >
                    {basic && (
                        <TimelineBasicBodies
                            top={TIMELINE_PAGE_ROW_BOTTOM}
                            height={timelineHeight - TIMELINE_PAGE_ROW_BOTTOM}
                            width={width}
                        />
                    )}
                    {/* The grid and page lines under the tracks, pinned to the viewport's top
                        so they always fill the visible pane (UI-19 sticky ruler) */}
                    <div
                        data-testid="timeline-pinned-grid"
                        aria-hidden="true"
                        className="pointer-events-none sticky top-0 z-0 h-0"
                    >
                        <TimelineGridCanvas
                            width={width}
                            height={pinnedHeight}
                            pixelsPerBeat={pixelsPerBeat}
                            viewportRef={viewportRef}
                            layerLeft={initialPageWidth}
                            measures={model.measures}
                            lineTop={TIMELINE_PAGE_ROW_BOTTOM}
                            // The beat ticks are in the header's own canvas; Basic's along the
                            // floor of the box bodies (UI-19), below the header
                            topTickY={timelineHeight - 7}
                            showBeatTicks={basic}
                            bottomTickY={null}
                        />
                        <TimelinePageLines
                            pages={model.pages}
                            pixelsPerBeat={pixelsPerBeat}
                            height={pinnedHeight}
                        />
                    </div>
                    {/* The tracks: the waveform and the clip rows, the only part that scrolls
                        vertically, under the pinned ruler */}
                    <div
                        data-testid="timeline-tracks"
                        className="absolute inset-x-0 top-0 z-[1]"
                        style={{ height: surfaceHeight }}
                    >
                        {/* The waveform first, so a clip's resize tag above the first row paints
                            over it */}
                        {showWaveform && (
                            <TimelineWaveformLane
                                waveform={model.waveform}
                                viewportRef={viewportRef}
                                layerLeft={initialPageWidth}
                                top={audioTop}
                                width={width}
                                height={waveformHeight}
                                pixelsPerBeat={pixelsPerBeat}
                                positionBeat={positionBeat}
                                livePositionBeat={
                                    props.isPlaying
                                        ? props.livePositionBeat
                                        : undefined
                                }
                                scrubLine={pointer.scrubLine}
                            />
                        )}
                        {rows.flatMap((row, rowIndex) =>
                            row.flatMap((track) =>
                                clipDrops.has(track.id)
                                    ? []
                                    : [renderClip(track, rowIndex)],
                            ),
                        )}
                        {band?.render({
                            top: trackTop,
                            width,
                            pixelsPerBeat,
                            beatCount: model.beatCount,
                            snapBeats: seekSnapBeats,
                            pageBeats: basic ? seekSnapBeats : snapBeats,
                            downbeats: measureDownbeats,
                            leadingInset: initialPageWidth,
                        })}
                        {!basic &&
                            !band &&
                            rows.length > 0 &&
                            props.movesHeader && (
                                // The Moves lane's heading, at the visible left edge (clear of the
                                // Lanes button) over the first row of move tracks
                                <div
                                    className="pointer-events-none absolute left-0 z-[4] h-0"
                                    style={{ top: trackTop, width }}
                                >
                                    <div
                                        className={clsx(
                                            "pointer-events-auto w-fit",
                                            LANE_LABEL_STICKY_CLASS,
                                        )}
                                    >
                                        {props.movesHeader}
                                    </div>
                                </div>
                            )}
                        {!basic && !band && props.movesHiddenStrip && (
                            // Moves is hidden: it folds into a strip where its tracks were
                            <div
                                className="absolute left-0 z-[4]"
                                style={{
                                    top: trackTop,
                                    width,
                                    height: rowPitch,
                                }}
                            >
                                {props.movesHiddenStrip}
                            </div>
                        )}
                        {lanes?.render({
                            top: lanesTop,
                            width,
                            pixelsPerBeat,
                            beatCount: model.beatCount,
                            snapBeats: seekSnapBeats,
                            pageBeats: basic ? seekSnapBeats : snapBeats,
                            downbeats: measureDownbeats,
                            leadingInset: initialPageWidth,
                            // A click on a cue's bar selects its counts, as a clip's click does
                            // (Basic has no clips and selects no ranges)
                            onSelectRange: basic ? undefined : commitSelection,
                        })}
                    </div>
                    {/* The clips dropping out of a page box (`useClipDrops`), over the pinned
                        header so they are seen leaving it. They take no clicks while they drop */}
                    {clipDrops.size > 0 && (
                        <div
                            data-testid="timeline-clip-drops"
                            className="pointer-events-none absolute inset-x-0 top-0 z-[3]"
                            style={{ height: surfaceHeight }}
                        >
                            {rows.flatMap((row, rowIndex) =>
                                row.flatMap((track) =>
                                    clipDrops.has(track.id)
                                        ? [renderClip(track, rowIndex)]
                                        : [],
                                ),
                            )}
                        </div>
                    )}
                    {/* Pinned to the viewport's top, over the tracks: the ruler and the measure
                        row, which hide the tracks scrolled under them, and the layers that span
                        the pane (playhead, flags, the window and the loop) */}
                    <div
                        data-testid="timeline-pinned"
                        className="sticky top-0 z-[2] h-0"
                    >
                        <div
                            data-testid="timeline-pinned-header"
                            // Opaque, so the tracks scrolled under it don't show through: the card's
                            // fg-1 is a translucent tint over bg-1. Basic has no tracks, and its
                            // box bodies show through
                            className={clsx(
                                "absolute top-0 left-0",
                                !basic && "bg-bg-1 bg-fg-1",
                            )}
                            style={{ width, height: audioTop }}
                        >
                            <TimelineGridCanvas
                                width={width}
                                height={audioTop}
                                pixelsPerBeat={pixelsPerBeat}
                                viewportRef={viewportRef}
                                layerLeft={initialPageWidth}
                                measures={model.measures}
                                lineTop={TIMELINE_PAGE_ROW_BOTTOM}
                                topTickY={TIMELINE_PAGE_ROW_BOTTOM + 6}
                                // UI-12: one row of beat ticks, in the measure row; Basic's are
                                // in the grid under the header
                                showBeatTicks={!basic}
                                bottomTickY={null}
                            />
                            <TimelinePageLines
                                pages={model.pages}
                                pixelsPerBeat={pixelsPerBeat}
                                height={audioTop}
                            />
                        </div>
                        <TimelineRuler
                            pages={model.pages}
                            // Tablet 3.4: the selected page box's "…" chip opens its menu
                            onOpenPageMenu={
                                props.pageMenu || props.onOpenRange
                                    ? rangeMenu.openPageMenu
                                    : undefined
                            }
                            measures={model.measures}
                            beatCount={model.beatCount}
                            pixelsPerBeat={pixelsPerBeat}
                            selection={selection}
                            onSelectionChange={onSelectionChange}
                            onSeek={props.onSeek}
                            initialPageWidth={initialPageWidth}
                            showMeasures={expanded && measureRow}
                            seekSnapBeats={seekSnapBeats}
                            scrubLine={pointer.scrubLine}
                            pageFlagMove={
                                props.isPlaying || bandFocus
                                    ? undefined
                                    : props.pageFlagMove
                            }
                            height={pinnedHeight}
                            flagSnapPlayhead={playheadAt}
                            scrubRestoreBeat={scrubRestoreBeat}
                            // Only a show without measures numbers the playhead page's counts
                            positionBeat={
                                expanded &&
                                !basic &&
                                model.measures.length === 0
                                    ? positionBeat
                                    : undefined
                            }
                            keyframes={props.keyframes}
                            keyframeMenu={props.keyframeMenu}
                            lineBeats={[
                                positionBeat,
                                ...(selectionRange && !basic && !bandFocus
                                    ? [
                                          (selection?.kind === "range"
                                              ? selection.startFlagBeatIndex
                                              : undefined) ??
                                              selectionRange.startBeatIndex,
                                      ]
                                    : []),
                            ]}
                            holds={props.holds}
                            holdEdges={
                                props.isPlaying || bandFocus
                                    ? undefined
                                    : props.holdEdges
                            }
                        />
                        <TimelinePastEndShade
                            pages={model.pages}
                            pixelsPerBeat={pixelsPerBeat}
                            width={width}
                        />
                        {measureRow && (
                            <TimelineRehearsalMarkers
                                model={model}
                                pixelsPerBeat={pixelsPerBeat}
                                // Basic's measure row is at the top of the box bodies, as expanded's
                                top={
                                    TIMELINE_PAGE_ROW_BOTTOM +
                                    (expanded ? 2 : 1)
                                }
                                onSeek={props.onSeek}
                            />
                        )}
                        {basic && props.expertMarks && (
                            <TimelineBasicExpertMarks
                                pages={model.pages}
                                marks={props.expertMarks}
                                pixelsPerBeat={pixelsPerBeat}
                            />
                        )}
                        {props.basicPoints && (
                            <TimelineBasicPoints
                                points={props.basicPoints}
                                // In the box bodies (Basic), else across the measure row
                                top={TIMELINE_PAGE_ROW_BOTTOM}
                                height={
                                    basic
                                        ? timelineHeight -
                                          TIMELINE_PAGE_ROW_BOTTOM
                                        : railHeight
                                }
                                pixelsPerBeat={pixelsPerBeat}
                                onSeek={props.onSeek}
                                onRemove={props.onRemoveBasicPoint}
                            />
                        )}
                        {props.isPlaying &&
                            !bandFocus &&
                            props.returnBeat !== undefined &&
                            showsReturnMarker(
                                props.returnBeat,
                                model.pages,
                                model.beatCount,
                                basic,
                            ) && (
                                <TimelineReturnMarker
                                    beat={props.returnBeat}
                                    pixelsPerBeat={pixelsPerBeat}
                                    height={pinnedHeight}
                                />
                            )}
                        <TimelinePlayhead
                            model={model}
                            positionBeat={positionBeat}
                            livePositionBeat={
                                props.isPlaying
                                    ? props.livePositionBeat
                                    : undefined
                            }
                            pixelsPerBeat={pixelsPerBeat}
                            height={pinnedHeight}
                            grabHeight={linesGrabHeight}
                            beatCount={model.beatCount}
                            anchorRef={playheadRef}
                            onSeek={props.onSeek}
                            isPlaying={props.isPlaying}
                            scrubLine={pointer.scrubLine}
                            onAddPage={
                                props.isPlaying || bandFocus
                                    ? undefined
                                    : props.onAddPageFlag
                            }
                            onAddSubsetPage={props.onAddSubsetPage}
                            addPageNames={props.addPageNames}
                            basicPoint={playheadPoint}
                        />
                        {appendAtPlayhead && (
                            <TimelineAppendAtPlayhead
                                append={appendAtPlayhead}
                                positionBeat={positionBeat}
                                lastFlagBeat={lastFlagBeat}
                                pixelsPerBeat={pixelsPerBeat}
                                height={pinnedHeight}
                                windowShowsPage={
                                    !basic &&
                                    sameRange(selectionRange, {
                                        startBeatIndex: lastFlagBeat,
                                        endBeatIndex: positionBeat,
                                    })
                                }
                                scrubLine={pointer.scrubLine}
                            />
                        )}
                        <TimelineRangePreview
                            preview={pointer.rangePreview}
                            pixelsPerBeat={pixelsPerBeat}
                            height={pinnedHeight}
                        />
                        {props.loop && !bandFocus && (
                            <TimelineLoopBar
                                loop={props.loop}
                                beatCount={model.beatCount}
                                pixelsPerBeat={pixelsPerBeat}
                                snapBeats={snapBeats}
                                onChange={props.onLoopChange}
                            />
                        )}
                        {props.readOnly &&
                            props.startFlagBeat !== undefined && (
                                <TimelineStartFlagMark
                                    beat={props.startFlagBeat}
                                    pixelsPerBeat={pixelsPerBeat}
                                    height={pinnedHeight}
                                />
                            )}
                        {/* A focused band (tempo mode) has one playhead: no start flag or window */}
                        {selectionRange && !basic && !bandFocus && (
                            <TimelineSelectionRange
                                range={selectionRange}
                                startFlagBeatIndex={
                                    selection?.kind === "range"
                                        ? selection.startFlagBeatIndex
                                        : undefined
                                }
                                beatCount={model.beatCount}
                                pixelsPerBeat={pixelsPerBeat}
                                height={pinnedHeight}
                                // Tempo mode: the band's count handles win over the flag
                                grabHeight={linesGrabHeight}
                                snapBeats={snapBeats}
                                onCommit={commitSelection}
                                onLineDrag={props.onSeek}
                                onInteractionChange={selectionInteraction.set}
                                positionBeat={positionBeat}
                                scrubLine={pointer.scrubLine}
                            />
                        )}
                        {selectionRange && !basic && !bandFocus && (
                            <TimelineSelectionActions
                                model={model}
                                range={selectionRange}
                                interaction={selectionInteraction}
                                pixelsPerBeat={pixelsPerBeat}
                                expanded={expanded}
                                snapBeats={snapBeats}
                            />
                        )}
                    </div>
                </div>
                {rangeMenu.element}
            </div>
        </TimelineShell>
    );
    return (
        <TimelineNearBeatsContext.Provider value={near}>
            <KeepAllDrawnContext.Provider value={zoom.keepAllDrawn}>
                {timeline}
            </KeepAllDrawnContext.Provider>
        </TimelineNearBeatsContext.Provider>
    );
});

export const ExpandedTimeline = memo(function ExpandedTimeline(
    props: TimelineCommonProps,
) {
    return <TimelineSurface {...props} density="expanded" />;
});

/** UI-19 Basic: one row of page boxes with the music inside them (research/basic-mode) */
export const BasicTimeline = memo(function BasicTimeline(
    props: TimelineCommonProps,
) {
    return <TimelineSurface {...props} density="basic" />;
});

export const CollapsedTimeline = memo(function CollapsedTimeline(
    props: TimelineCommonProps,
) {
    return <TimelineSurface {...props} density="collapsed" />;
});

/** The element's vertical scroll, kept while `watch` (the cue lanes show); 0 otherwise. */
function useScrollTop(
    ref: RefObject<HTMLElement | null>,
    watch: boolean,
): number {
    const [top, setTop] = useState(0);
    useEffect(() => {
        const element = ref.current;
        if (!watch || !element) return;
        const read = () => setTop(element.scrollTop);
        read();
        element.addEventListener("scroll", read, { passive: true });
        return () => element.removeEventListener("scroll", read);
    }, [ref, watch]);
    return watch ? top : 0;
}
