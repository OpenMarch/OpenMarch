import {
    createContext,
    type RefObject,
    useCallback,
    useContext,
    useEffect,
    useRef,
    useState,
} from "react";
import { flushSync } from "react-dom";
import { clamp } from "./TimelineGeometry";
import { overlayOpen } from "./timelineHotkeys";

/*
 * Zooming by a gesture draws only what is near the view. A show has hundreds of page boxes, flags
 * and clips, and each zoom step moves every one, though most are off screen. While the steps keep
 * coming, what is off screen isn't drawn; when they stop, or anything could reach it, everything
 * is. At rest nothing here applies.
 */

/** Beats from `first` to `last` */
interface Beats {
    readonly first: number;
    readonly last: number;
}

export interface TimelineNearBeats extends Beats {
    /** What has the focus stays drawn wherever it is, so it keeps the focus */
    readonly focused: Beats | null;
}

/** The beats a zoom gesture draws; null the rest of the time, when everything is drawn */
export const TimelineNearBeatsContext = createContext<TimelineNearBeats | null>(
    null,
);

/** Whether what covers these beats is off screen, and left out for now */
export const isOffScreen = (
    near: TimelineNearBeats | null,
    start: number,
    end: number,
) => {
    if (!near) return false;
    const outside = (beats: Beats) => end < beats.first || start > beats.last;
    return outside(near) && (near.focused === null || outside(near.focused));
};

/** `isOffScreen` for what is in the timeline */
export const useIsOffScreen = () => {
    const near = useContext(TimelineNearBeatsContext);
    return (start: number, end: number) => isOffScreen(near, start, end);
};

/** How far past the view's sides counts as near it, as a share of the view, and at the least */
const NEAR_MARGIN = 0.5;
const NEAR_MARGIN_PX = 256;
/** How often a gesture is checked for steps: with none since, everything is drawn */
const SETTLE_MS = 150;
/** Keys held for the gesture itself */
const MODIFIER_KEYS = new Set(["Control", "Meta", "Shift", "Alt"]);

/**
 * The near beats while a gesture zooms. Whatever could reach what is off screen draws everything
 * first: a press, a key, the focus moving, a scroll past the near beats, or a zoom or a resize
 * that isn't the gesture's.
 */
export const useTimelineNearBeats = ({
    viewportRef,
    viewportWidth,
    pixelsPerBeat,
    beatCount,
    leadingInset,
    trailingInset,
}: {
    viewportRef: RefObject<HTMLDivElement | null>;
    viewportWidth: number;
    pixelsPerBeat: number;
    beatCount: number;
    leadingInset: number;
    trailingInset: number;
}) => {
    const [step, setStep] = useState<{
        near: TimelineNearBeats;
        pixelsPerBeat: number;
        viewportWidth: number;
    } | null>(null);
    const latest = useRef({ beatCount, viewportWidth, pixelsPerBeat });
    latest.current = { beatCount, viewportWidth, pixelsPerBeat };
    const steps = useRef(0);
    /** The beats drawn now; null when everything is */
    const drawn = useRef<TimelineNearBeats | null>(null);
    const drawAll = useCallback(() => setStep(null), []);

    /** Draws a gesture's step to `next` that scrolls to `scrollLeft`, with what is near it */
    const drawNear = useCallback(
        (next: number, scrollLeft: number) => {
            const viewport = viewportRef.current;
            const { beatCount: beats, viewportWidth: width } = latest.current;
            if (!viewport || width <= 0) return drawAll();
            // Something open may be placed by what is off screen. Nothing opens during a gesture
            // without a press or a key, so only its first step looks
            if (drawn.current === null && overlayOpen()) return drawAll();
            steps.current++;
            const left = clamp(
                scrollLeft,
                0,
                Math.max(
                    0,
                    leadingInset + beats * next + trailingInset - width,
                ),
            );
            const margin = Math.max(NEAR_MARGIN_PX, width * NEAR_MARGIN);
            setStep({
                near: {
                    first: (left - margin - leadingInset) / next,
                    last: (left + width + margin - leadingInset) / next,
                    focused: focusedBeats(
                        viewport,
                        leadingInset,
                        latest.current.pixelsPerBeat,
                    ),
                },
                pixelsPerBeat: next,
                viewportWidth: width,
            });
        },
        [drawAll, leadingInset, trailingInset, viewportRef],
    );

    const near =
        step?.pixelsPerBeat === pixelsPerBeat &&
        step.viewportWidth === viewportWidth
            ? step.near
            : null;
    const zooming = near !== null;
    drawn.current = near;
    // A step whose zoom or view is gone never applies again
    const passed = step !== null && !zooming;
    useEffect(() => {
        if (passed) drawAll();
    }, [drawAll, passed]);

    useDrawAllWhenReached({
        zooming,
        viewportRef,
        leadingInset,
        pixelsPerBeat,
        steps,
        drawn,
        drawAll,
    });

    return { near, drawNear, drawAll };
};

/** Draws everything when a gesture's steps stop, or before anything can reach what is off screen */
const useDrawAllWhenReached = ({
    zooming,
    viewportRef,
    leadingInset,
    pixelsPerBeat,
    steps,
    drawn,
    drawAll,
}: {
    zooming: boolean;
    viewportRef: RefObject<HTMLDivElement | null>;
    leadingInset: number;
    pixelsPerBeat: number;
    /** Counts the gesture's steps */
    steps: RefObject<number>;
    drawn: RefObject<TimelineNearBeats | null>;
    drawAll: () => void;
}) => {
    const latestZoom = useRef(pixelsPerBeat);
    latestZoom.current = pixelsPerBeat;
    useEffect(() => {
        const viewport = viewportRef.current;
        if (!zooming || !viewport) return;
        // One timer for the whole gesture
        let seen = steps.current;
        const timer = setInterval(() => {
            if (seen === steps.current) drawAll();
            seen = steps.current;
        }, SETTLE_MS);
        const drawAllNow = () => flushSync(drawAll);
        const onKeyDown = (event: KeyboardEvent) => {
            if (!MODIFIER_KEYS.has(event.key)) drawAllNow();
        };
        const onScroll = () => {
            const beats = drawn.current;
            if (!beats) return;
            const zoom = latestZoom.current;
            const first = (viewport.scrollLeft - leadingInset) / zoom;
            const last = first + viewport.clientWidth / zoom;
            if (first < beats.first || last > beats.last) drawAllNow();
        };
        window.addEventListener("pointerdown", drawAllNow, true);
        window.addEventListener("keydown", onKeyDown, true);
        window.addEventListener("focusin", drawAll, true);
        viewport.addEventListener("scroll", onScroll);
        return () => {
            clearInterval(timer);
            window.removeEventListener("pointerdown", drawAllNow, true);
            window.removeEventListener("keydown", onKeyDown, true);
            window.removeEventListener("focusin", drawAll, true);
            viewport.removeEventListener("scroll", onScroll);
        };
    }, [drawAll, drawn, leadingInset, steps, viewportRef, zooming]);
};

/** The beats under what has the focus in the timeline, at the zoom it is drawn at */
const focusedBeats = (
    viewport: HTMLElement,
    leadingInset: number,
    pixelsPerBeat: number,
): Beats | null => {
    const { activeElement } = document;
    if (
        !activeElement ||
        activeElement === viewport ||
        !viewport.contains(activeElement)
    )
        return null;
    const { left, right } = activeElement.getBoundingClientRect();
    const start =
        viewport.getBoundingClientRect().left -
        viewport.scrollLeft +
        leadingInset;
    return {
        first: (left - start) / pixelsPerBeat,
        last: (right - start) / pixelsPerBeat,
    };
};
