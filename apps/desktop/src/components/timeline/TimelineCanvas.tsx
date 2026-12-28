import {
    memo,
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    type RefObject,
} from "react";
import { useTranslate } from "@tolgee/react";
import {
    beatToX,
    canvasWindowCovers,
    getBeatsInSpan,
    getCanvasWindow,
    type TimelineSpan,
} from "./TimelineGeometry";
import type { TimelineMarker, TimelineWaveform } from "./TimelineViewModel";
import {
    forEachWaveformBar,
    waveformBarHalfHeight,
    waveformBarRadius,
    type WaveformStyle,
} from "@/timeline/timelineWaveform";

/*
 * The timeline's canvases are layers as wide as the show, but each draws only a window of it: what
 * the scroller shows, plus some overscan either side. A whole-show canvas at a deep zoom is tens of
 * megabytes, is reallocated on every zoom step, and past the browser's largest canvas (65,535
 * device pixels a side in Chromium) draws nothing at all.
 *
 * - The window moves, and the canvas redraws, only when a scroll comes within half the overscan
 *   of its edge.
 * - A change of zoom, size, data, theme or device pixel ratio redraws once, in a microtask
 *   queued from the layout effect: after the whole commit (and the zoom's own scroll fix-up) and
 *   before the browser paints, so a zoom never shows a stale or stretched frame and draws once.
 * - Colors are read once per theme, not on every draw.
 */

/** Bumped when the document's theme class changes, so each canvas reads its colors again */
let themeVersion = 0;
const themeListeners = new Set<() => void>();
let themeObserver: MutationObserver | null = null;
const subscribeToTheme = (listener: () => void) => {
    themeListeners.add(listener);
    if (
        !themeObserver &&
        typeof MutationObserver !== "undefined" &&
        typeof document !== "undefined"
    ) {
        themeObserver = new MutationObserver(() => {
            themeVersion++;
            for (const notify of themeListeners) notify();
        });
        themeObserver.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ["class", "data-theme"],
        });
    }
    return () => {
        themeListeners.delete(listener);
        if (themeListeners.size > 0) return;
        themeObserver?.disconnect();
        themeObserver = null;
    };
};

/**
 * Calls the listeners when the device pixel ratio changes (the window moves to a screen with
 * another scale), so each canvas redraws at the new resolution. A `resolution` media query matches
 * only one ratio, so it is watched again at the new ratio after each change.
 */
const ratioListeners = new Set<() => void>();
let stopWatchingRatio: (() => void) | null = null;
const watchRatio = () => {
    if (
        typeof window === "undefined" ||
        typeof window.matchMedia !== "function"
    )
        return;
    const query = window.matchMedia(
        `(resolution: ${window.devicePixelRatio || 1}dppx)`,
    );
    const onChange = () => {
        stopWatchingRatio?.();
        stopWatchingRatio = null;
        if (ratioListeners.size > 0) watchRatio();
        for (const notify of ratioListeners) notify();
    };
    query.addEventListener("change", onChange);
    stopWatchingRatio = () => query.removeEventListener("change", onChange);
};
const subscribeToPixelRatio = (listener: () => void) => {
    ratioListeners.add(listener);
    if (!stopWatchingRatio) watchRatio();
    return () => {
        ratioListeners.delete(listener);
        if (ratioListeners.size > 0) return;
        stopWatchingRatio?.();
        stopWatchingRatio = null;
    };
};

type ReadColor = (property: string, fallback: string) => string;

/**
 * Reads theme colors from the canvas's computed style, once per theme: again when the document's
 * theme changes, or the canvas moves in or out of a `.dark` subtree (stories theme a wrapper).
 */
const useThemeColors = (canvasRef: RefObject<HTMLCanvasElement | null>) => {
    const cache = useRef<{ key: string; values: Map<string, string> }>({
        key: "",
        values: new Map(),
    });
    return useCallback<ReadColor>(
        (property, fallback) => {
            const canvas = canvasRef.current;
            if (!canvas) return fallback;
            const key = `${themeVersion}:${canvas.closest(".dark") ? "dark" : "light"}`;
            if (cache.current.key !== key)
                cache.current = { key, values: new Map() };
            let value = cache.current.values.get(property);
            if (value === undefined) {
                value = getComputedStyle(canvas)
                    .getPropertyValue(property)
                    .trim();
                cache.current.values.set(property, value);
            }
            return value || fallback;
        },
        [canvasRef],
    );
};

/**
 * Sizes and places the canvas on `span` of its layer and returns a context that draws in layer
 * coordinates (CSS pixels from the layer's left edge), cleared.
 */
const prepareCanvas = (
    canvas: HTMLCanvasElement,
    span: TimelineSpan,
    height: number,
) => {
    const left = `${span.left}px`;
    const width = `${span.width}px`;
    const cssHeight = `${height}px`;
    if (canvas.style.left !== left) canvas.style.left = left;
    if (canvas.style.width !== width) canvas.style.width = width;
    if (canvas.style.height !== cssHeight) canvas.style.height = cssHeight;

    const dpr = window.devicePixelRatio || 1;
    const pixelWidth = Math.max(0, Math.round(span.width * dpr));
    const pixelHeight = Math.max(0, Math.round(height * dpr));
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    if (pixelWidth === 0 || pixelHeight === 0) return null;
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, pixelWidth, pixelHeight);
    context.setTransform(dpr, 0, 0, dpr, -span.left * dpr, 0);
    context.globalAlpha = 1;
    return context;
};

/** Overscan either side of the viewport: half a viewport, so a redraw comes every half screen */
const overscanFor = (visibleWidth: number) =>
    Math.max(128, Math.round(visibleWidth / 2));

/** What the scroller shows; null without one */
interface CanvasView {
    readonly scrollLeft: number;
    readonly width: number;
}
const readView = (viewport: HTMLElement | null | undefined) =>
    viewport
        ? { scrollLeft: viewport.scrollLeft, width: viewport.clientWidth }
        : null;

/**
 * The canvases waiting to be drawn, each as a read of its view that returns its draw. They are
 * read together before any is drawn: a draw places its canvas, and a read after that would make
 * the browser lay the page out again for each one.
 */
const queuedDraws = new Set<() => () => void>();
const queueDraw = (readThenDraw: () => () => void) => {
    queuedDraws.add(readThenDraw);
    if (queuedDraws.size > 1) return;
    queueMicrotask(() => {
        const reads = [...queuedDraws];
        queuedDraws.clear();
        for (const draw of reads.map((read) => read())) draw();
    });
};

type PaintCanvas = (
    context: CanvasRenderingContext2D,
    span: TimelineSpan,
    color: ReadColor,
) => void;

/**
 * Draws `paint` on a viewport-sized window of a layer `width` wide whose left edge is `layerLeft`
 * pixels into the scroller's content. Without a scroller the whole layer is drawn.
 */
const useViewportCanvas = ({
    canvasRef,
    viewportRef,
    layerLeft = 0,
    width,
    height,
    paint,
}: {
    canvasRef: RefObject<HTMLCanvasElement | null>;
    viewportRef?: RefObject<HTMLElement | null>;
    layerLeft?: number;
    width: number;
    height: number;
    paint: PaintCanvas;
}) => {
    const color = useThemeColors(canvasRef);
    const latest = useRef({ viewportRef, layerLeft, width, height, paint });
    latest.current = { viewportRef, layerLeft, width, height, paint };
    const drawn = useRef<TimelineSpan | null>(null);
    /** The viewport width the last draw sized its window for */
    const drawnForWidth = useRef<number | null>(null);

    /** Draws the window around the viewport; unless `force`, only if the viewport nears its edge */
    const draw = useCallback(
        (force: boolean, view: CanvasView | null) => {
            const canvas = canvasRef.current;
            if (!canvas) return;
            const { layerLeft, width, height, paint } = latest.current;
            const visible = {
                layerWidth: width,
                visibleLeft: view ? view.scrollLeft - layerLeft : 0,
                visibleWidth: view ? view.width : width,
            };
            const overscan = overscanFor(visible.visibleWidth);
            // Redrawn once the view comes within half the overscan of an edge, not once it has
            // left the window: a scroll set in an animation frame only reports itself in the
            // next frame, and a scrollbar drag can run ahead of the main thread
            if (
                !force &&
                drawn.current &&
                canvasWindowCovers(drawn.current, visible, overscan / 2)
            )
                return;
            const span = getCanvasWindow({ ...visible, overscan });
            drawn.current = span;
            drawnForWidth.current = visible.visibleWidth;
            const context = prepareCanvas(canvas, span, height);
            if (context) paint(context, span, color);
        },
        [canvasRef, color],
    );

    const readThenDraw = useCallback(() => {
        const view = readView(latest.current.viewportRef?.current);
        return () => draw(true, view);
    }, [draw]);
    const invalidate = useCallback(
        () => queueDraw(readThenDraw),
        [readThenDraw],
    );

    useLayoutEffect(
        () => invalidate(),
        [invalidate, layerLeft, width, height, paint],
    );

    useEffect(() => subscribeToTheme(invalidate), [invalidate]);
    useEffect(() => subscribeToPixelRatio(invalidate), [invalidate]);

    // One listener and one observer for the canvas's life; they call the latest draw
    useEffect(() => {
        const viewport = viewportRef?.current;
        if (!viewport) return;
        // Scroll events come once a frame, before its animation frames and paint
        const onScroll = () => draw(false, readView(viewport));
        viewport.addEventListener("scroll", onScroll, { passive: true });
        let observer: ResizeObserver | undefined;
        if (typeof ResizeObserver !== "undefined") {
            // Against the width the last draw used, not the width now: the first draw comes
            // before this effect, and the layout can settle in between
            observer = new ResizeObserver(() => {
                if (viewport.clientWidth === drawnForWidth.current) return;
                invalidate();
            });
            observer.observe(viewport);
        }
        return () => {
            viewport.removeEventListener("scroll", onScroll);
            observer?.disconnect();
        };
    }, [draw, invalidate, viewportRef]);
};

interface TimelineCanvasLayerProps {
    /** The layer's full width: the whole show */
    width: number;
    height: number;
    pixelsPerBeat: number;
    /** The timeline's scroller; the canvas draws only what it shows, plus overscan */
    viewportRef?: RefObject<HTMLElement | null>;
    /** How far into the scroller's content the layer's left edge is */
    layerLeft?: number;
}

interface TimelineGridCanvasProps extends TimelineCanvasLayerProps {
    measures: readonly TimelineMarker[];
    lineTop?: number;
    showMeasureLines?: boolean;
    showBeatTicks?: boolean;
    topTickY?: number;
    /** Where the lower row of beat ticks ends; `null` for none */
    bottomTickY?: number | null;
}

export const TimelineGridCanvas = memo(function TimelineGridCanvas({
    width,
    height,
    pixelsPerBeat,
    viewportRef,
    layerLeft,
    measures,
    lineTop = 0,
    showMeasureLines = true,
    showBeatTicks = true,
    topTickY = lineTop,
    bottomTickY = height - 1,
}: TimelineGridCanvasProps) {
    const canvasRef = useRef<HTMLCanvasElement>(null);

    const paint = useCallback<PaintCanvas>(
        (context, span, color) => {
            const spanEnd = span.left + span.width;
            context.lineWidth = 1;
            if (showMeasureLines) {
                context.strokeStyle = color(
                    "--color-stroke",
                    "rgba(255, 255, 255, 0.06)",
                );
                context.beginPath();
                for (const measure of measures) {
                    const x = Math.round(
                        beatToX(measure.atBeat, pixelsPerBeat),
                    );
                    if (x < 0 || x > width || x + 1 < span.left || x > spanEnd)
                        continue;
                    context.moveTo(x + 0.5, lineTop);
                    context.lineTo(x + 0.5, height);
                }
                context.stroke();
            }

            if (!showBeatTicks) return;
            context.strokeStyle = color("--color-text", "rgb(208, 208, 208)");
            context.globalAlpha = 0.22;
            const beats = getBeatsInSpan(
                span,
                pixelsPerBeat,
                Math.floor(width / pixelsPerBeat),
            );
            context.beginPath();
            for (let beat = beats.first; beat <= beats.last; beat++) {
                const x = Math.round(beatToX(beat, pixelsPerBeat));
                context.moveTo(x + 0.5, topTickY);
                context.lineTo(x + 0.5, topTickY + 4);
                if (bottomTickY !== null) {
                    context.moveTo(x + 0.5, bottomTickY - 4);
                    context.lineTo(x + 0.5, bottomTickY);
                }
            }
            context.stroke();
            context.globalAlpha = 1;
        },
        [
            bottomTickY,
            height,
            lineTop,
            measures,
            pixelsPerBeat,
            showBeatTicks,
            showMeasureLines,
            topTickY,
            width,
        ],
    );

    useViewportCanvas({
        canvasRef,
        viewportRef,
        layerLeft,
        width,
        height,
        paint,
    });

    return (
        <canvas
            ref={canvasRef}
            data-testid="timeline-grid-canvas"
            aria-hidden="true"
            className="pointer-events-none absolute top-0"
        />
    );
});

interface TimelineWaveformCanvasProps extends TimelineCanvasLayerProps {
    waveform: TimelineWaveform;
    /** Rounded bars at a fixed pitch, or square bars locked to each beat on a dB scale */
    waveformStyle: WaveformStyle;
}

/**
 * Draws the waveform, centered on a baseline that runs only as far as the audio does. Simplified,
 * it is rounded bars at a fixed pixel pitch (the old WaveSurfer look) on a linear scale; precise,
 * it is square bars locked to each beat on a decibel scale (UI-12). Each bar is the loudest audio
 * it covers, and any sound at all keeps a sliver, so a quiet entrance never reads as silence.
 */
const useWaveformPaint = (
    {
        waveform,
        width,
        height,
        pixelsPerBeat,
        waveformStyle,
    }: Pick<
        TimelineWaveformCanvasProps,
        "waveform" | "width" | "height" | "pixelsPerBeat" | "waveformStyle"
    >,
    colorProperty: string,
    colorFallback: string,
) => {
    /** The beat the audio ends on: the baseline runs to it */
    const audioEnd = useMemo(() => {
        for (let beat = waveform.peaksByBeat.length - 1; beat >= 0; beat--)
            if (waveform.peaksByBeat[beat]!.length > 0) return beat + 1;
        return 0;
    }, [waveform]);

    return useCallback<PaintCanvas>(
        (context, span, color) => {
            const spanEnd = span.left + span.width;
            context.fillStyle = color(colorProperty, colorFallback);
            const centerY = height / 2;
            const audioEndX = Math.min(
                width,
                Math.max(0, beatToX(audioEnd, pixelsPerBeat)),
            );

            context.globalAlpha = 0.25;
            context.fillRect(0, Math.round(centerY), audioEndX, 1);
            context.globalAlpha = 1;
            const radius = waveformBarRadius(waveformStyle);
            context.beginPath();
            forEachWaveformBar(
                waveform.peaksByBeat,
                waveformStyle,
                pixelsPerBeat,
                span.left,
                Math.min(spanEnd, audioEndX),
                (x, barWidth, level) => {
                    const magnitude = waveformBarHalfHeight(level, height);
                    context.roundRect(
                        x,
                        centerY - magnitude,
                        barWidth,
                        magnitude * 2,
                        radius,
                    );
                },
            );
            context.fill();
        },
        [
            audioEnd,
            colorFallback,
            colorProperty,
            height,
            pixelsPerBeat,
            waveform,
            waveformStyle,
            width,
        ],
    );
};

/** The waveform in the rest tone; the timeline lays `TimelinePlayedWaveformCanvas` over it. */
export const TimelineWaveformCanvas = memo(function TimelineWaveformCanvas(
    props: TimelineWaveformCanvasProps,
) {
    const { viewportRef, layerLeft, width, height } = props;
    const { t } = useTranslate();
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const paint = useWaveformPaint(
        props,
        "--color-text-subtitle",
        "rgba(208, 208, 208, 0.6)",
    );
    useViewportCanvas({
        canvasRef,
        viewportRef,
        layerLeft,
        width,
        height,
        paint,
    });
    return (
        <canvas
            ref={canvasRef}
            data-testid="timeline-waveform-canvas"
            role="img"
            aria-label={t("timeline.waveform.label")}
            className="absolute top-0"
        />
    );
});

/**
 * The played part of the waveform, in the accent (UI-12), up to `playedBeat`. The window's whole
 * waveform is drawn once, off screen; as the playhead moves, only the pixels it passed are copied
 * here or cleared. Moving it then changes no element's size, which would lay out and layer the
 * timeline again on every frame of playback.
 */
export const TimelinePlayedWaveformCanvas = memo(
    function TimelinePlayedWaveformCanvas({
        playedBeat,
        live,
        scrubLine,
        ...props
    }: TimelineWaveformCanvasProps & {
        /** Where the played part ends, read as it's drawn (view beats, between beats) */
        playedBeat: () => number;
        /** Whether that moves by itself (playing), so it is read every frame */
        live: boolean;
        /** Moves the end when it changes (a scrub) */
        scrubLine?: { subscribe: (listener: () => void) => () => void };
    }) {
        const { viewportRef, layerLeft, width, height, pixelsPerBeat } = props;
        const canvasRef = useRef<HTMLCanvasElement>(null);
        const paintWhole = useWaveformPaint(props, "--color-accent", "#967eff");
        /** The window's whole waveform, and how much of it shows (device pixels) */
        const drawn = useRef<{
            whole: HTMLCanvasElement;
            context: CanvasRenderingContext2D;
            left: number;
            /** Device pixels to a CSS pixel when it was drawn */
            ratio: number;
            shown: number;
        } | null>(null);

        const show = useCallback(() => {
            const current = drawn.current;
            if (!current) return;
            const { whole, context, left, ratio, shown } = current;
            const x = beatToX(playedBeat(), pixelsPerBeat) - left;
            const end = Math.min(
                whole.width,
                Math.max(0, Math.round(x * ratio)),
            );
            if (end === shown) return;
            current.shown = end;
            if (end < shown)
                context.clearRect(end, 0, shown - end, whole.height);
            else {
                const passed = end - shown;
                context.drawImage(
                    whole,
                    shown,
                    0,
                    passed,
                    whole.height,
                    shown,
                    0,
                    passed,
                    whole.height,
                );
            }
        }, [pixelsPerBeat, playedBeat]);
        // The canvas draws in a microtask after the commit: by then this is that commit's
        const showLatest = useRef(show);
        showLatest.current = show;

        const paint = useCallback<PaintCanvas>(
            (context, span, color) => {
                const whole =
                    drawn.current?.whole ?? document.createElement("canvas");
                drawn.current = null;
                // Also clears it
                whole.width = context.canvas.width;
                whole.height = context.canvas.height;
                const wholeContext = whole.getContext("2d");
                if (!wholeContext) return;
                const transform = context.getTransform();
                wholeContext.setTransform(transform);
                paintWhole(wholeContext, span, color);
                context.setTransform(1, 0, 0, 1, 0, 0);
                drawn.current = {
                    whole,
                    context,
                    left: span.left,
                    ratio: transform.a,
                    shown: 0,
                };
                showLatest.current();
            },
            [paintWhole],
        );
        useViewportCanvas({
            canvasRef,
            viewportRef,
            layerLeft,
            width,
            height,
            paint,
        });

        useLayoutEffect(() => {
            show();
            const unsubscribe = scrubLine?.subscribe(show);
            if (!live) return unsubscribe;
            let frame = requestAnimationFrame(function follow() {
                show();
                frame = requestAnimationFrame(follow);
            });
            return () => {
                cancelAnimationFrame(frame);
                unsubscribe?.();
            };
        }, [live, scrubLine, show]);

        return (
            <canvas
                ref={canvasRef}
                data-testid="timeline-waveform-played"
                aria-hidden="true"
                className="absolute top-0"
            />
        );
    },
);
