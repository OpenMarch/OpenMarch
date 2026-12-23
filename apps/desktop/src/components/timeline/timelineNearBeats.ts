import {
    createContext,
    type RefObject,
    useCallback,
    useContext,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
} from "react";
import { flushSync } from "react-dom";
import { clamp } from "./TimelineGeometry";
import type { TimelineViewModel } from "./TimelineViewModel";
import { overlayOpen } from "./timelineHotkeys";

/*
 * Zooming by a gesture draws only what is near the view. A show has hundreds of page boxes, flags
 * and clips, and each zoom step moves every one, though most are off screen. While the steps keep
 * coming, what is off screen isn't drawn; when they stop, or anything could reach it, everything
 * is. At rest nothing here applies.
 *
 * What can take the focus waits at `PARKED_PX` instead, so it can still take it, and what has it
 * never loses it. The rest (page lines, numbers) is left out.
 *
 * Only what is surely off screen is left out. Where something is drawn follows from its beats in
 * the model, give or take `OVERHANG_PX`. While anything is drawn elsewhere (a drag, or a drop
 * waiting for its write) it calls `useKeepAllDrawn`, and a changed model draws everything until
 * the next step.
 */

/** Beats from `first` to `last` */
interface Beats {
    readonly first: number;
    readonly last: number;
}

export interface TimelineNearBeats extends Beats {
    readonly pixelsPerBeat: number;
    /** What has the focus stays drawn wherever it is, so it keeps the focus */
    readonly focused: Beats | null;
}

/** The beats a zoom gesture draws; null the rest of the time, when everything is drawn */
export const TimelineNearBeatsContext = createContext<TimelineNearBeats | null>(
    null,
);

/** Keeps everything drawn until the function it returns is called */
export const KeepAllDrawnContext = createContext<(() => () => void) | null>(
    null,
);

/**
 * How far past its beats anything in the timeline may draw or take a press: a clip's menu button
 * and edge handles, a flag's grip, a finger's 44 px, a focus ring, a measure's number
 */
const OVERHANG_PX = 128;

/**
 * Where what is off screen waits while a gesture zooms: far left of any timeline, where nothing
 * scrolls. It stays in the page, so it isn't `display: none`, which would drop the focus
 */
export const PARKED_PX = -(2 ** 20);

/**
 * Whether what covers these beats is off screen, and left out for now. `reach` is how far past
 * `end` it draws, in px, for what can go further than `OVERHANG_PX`
 */
export const isOffScreen = (
    near: TimelineNearBeats | null,
    start: number,
    end: number,
    reach = 0,
) => {
    if (!near) return false;
    const from = start - OVERHANG_PX / near.pixelsPerBeat;
    const to = end + (OVERHANG_PX + reach) / near.pixelsPerBeat;
    const outside = (beats: Beats) => to < beats.first || from > beats.last;
    return outside(near) && (near.focused === null || outside(near.focused));
};

/** `isOffScreen` for what is in the timeline */
export const useIsOffScreen = () => {
    const near = useContext(TimelineNearBeatsContext);
    return (start: number, end: number, reach?: number) =>
        isOffScreen(near, start, end, reach);
};

/** While `active`, everything stays drawn: something isn't drawn where the model has it */
export const useKeepAllDrawn = (active: boolean) => {
    const keepAllDrawn = useContext(KeepAllDrawnContext);
    useLayoutEffect(
        () => (active ? keepAllDrawn?.() : undefined),
        [active, keepAllDrawn],
    );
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
    model,
    leadingInset,
    trailingInset,
}: {
    viewportRef: RefObject<HTMLDivElement | null>;
    viewportWidth: number;
    pixelsPerBeat: number;
    model: TimelineViewModel;
    leadingInset: number;
    trailingInset: number;
}) => {
    const [step, setStep] = useState<{
        near: TimelineNearBeats;
        model: TimelineViewModel;
        viewportWidth: number;
    } | null>(null);
    const latest = useRef({ model, viewportWidth, pixelsPerBeat });
    latest.current = { model, viewportWidth, pixelsPerBeat };
    const steps = useRef(0);
    /** Where the gesture, or a scroll since its last step, put the view */
    const scrolledTo = useRef(0);
    /** The beats drawn now; null when everything is */
    const drawn = useRef<TimelineNearBeats | null>(null);
    const drawAll = useCallback(() => setStep(null), []);
    /** How many keep everything drawn (`useKeepAllDrawn`) */
    const keeping = useRef(0);
    const keepAllDrawn = useCallback(() => {
        keeping.current++;
        drawAll();
        return () => {
            keeping.current--;
        };
    }, [drawAll]);

    /** Draws a gesture's step to `next` that scrolls to `scrollLeft`, with what is near it */
    const drawNear = useCallback(
        (next: number, scrollLeft: number) => {
            const viewport = viewportRef.current;
            const { model: drawnModel, viewportWidth: width } = latest.current;
            if (!viewport || width <= 0 || keeping.current > 0)
                return drawAll();
            // Something open may be placed by what is off screen. Nothing opens during a gesture
            // without a press or a key, so only its first step looks
            if (drawn.current === null && overlayOpen()) return drawAll();
            steps.current++;
            const left = clamp(
                scrollLeft,
                0,
                Math.max(
                    0,
                    leadingInset +
                        drawnModel.beatCount * next +
                        trailingInset -
                        width,
                ),
            );
            scrolledTo.current = left;
            const margin = Math.max(NEAR_MARGIN_PX, width * NEAR_MARGIN);
            setStep({
                near: {
                    pixelsPerBeat: next,
                    first: (left - margin - leadingInset) / next,
                    last: (left + width + margin - leadingInset) / next,
                    focused: focusedBeats(
                        viewport,
                        leadingInset,
                        latest.current.pixelsPerBeat,
                    ),
                },
                model: drawnModel,
                viewportWidth: width,
            });
        },
        [drawAll, leadingInset, trailingInset, viewportRef],
    );

    const near =
        step?.near.pixelsPerBeat === pixelsPerBeat &&
        step.model === model &&
        step.viewportWidth === viewportWidth
            ? step.near
            : null;
    const zooming = near !== null;
    drawn.current = near;
    // A step whose zoom, view or model is gone never applies again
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
        scrolledTo,
        drawAll,
    });

    return { near, drawNear, drawAll, keepAllDrawn };
};

/** Draws everything when a gesture's steps stop, or before anything can reach what is off screen */
const useDrawAllWhenReached = ({
    zooming,
    viewportRef,
    leadingInset,
    pixelsPerBeat,
    steps,
    drawn,
    scrolledTo,
    drawAll,
}: {
    zooming: boolean;
    viewportRef: RefObject<HTMLDivElement | null>;
    leadingInset: number;
    pixelsPerBeat: number;
    /** Counts the gesture's steps */
    steps: RefObject<number>;
    drawn: RefObject<TimelineNearBeats | null>;
    scrolledTo: RefObject<number>;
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
            scrolledTo.current = viewport.scrollLeft;
            const beats = drawn.current;
            if (!beats) return;
            const zoom = latestZoom.current;
            const first = (viewport.scrollLeft - leadingInset) / zoom;
            const last = first + viewport.clientWidth / zoom;
            if (first < beats.first || last > beats.last) drawAllNow();
        };
        const onFocusIn = ({ target }: FocusEvent) => {
            const parked =
                target instanceof HTMLElement &&
                viewport.contains(target) &&
                target.getBoundingClientRect().right < PARKED_PX / 2;
            if (!parked) return drawAll();
            // Unless told not to, the browser has scrolled to where it waited, so to the start.
            // Scrolls to where it is drawn instead
            const scrolled = viewport.scrollLeft < scrolledTo.current - 1;
            const back = scrolledTo.current;
            drawAllNow();
            if (!scrolled) return;
            viewport.scrollLeft = back;
            target.scrollIntoView({ block: "nearest", inline: "center" });
        };
        window.addEventListener("pointerdown", drawAllNow, true);
        window.addEventListener("keydown", onKeyDown, true);
        window.addEventListener("focusin", onFocusIn, true);
        viewport.addEventListener("scroll", onScroll);
        return () => {
            clearInterval(timer);
            window.removeEventListener("pointerdown", drawAllNow, true);
            window.removeEventListener("keydown", onKeyDown, true);
            window.removeEventListener("focusin", onFocusIn, true);
            viewport.removeEventListener("scroll", onScroll);
        };
    }, [drawAll, drawn, leadingInset, scrolledTo, steps, viewportRef, zooming]);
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
