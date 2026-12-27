import { act, cleanup, render } from "@testing-library/react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    TimelineGridCanvas,
    TimelinePlayedWaveformCanvas,
} from "../TimelineCanvas";

/** A scroller `width` CSS pixels wide; `width.value` can change later */
const makeViewport = (initial: number) => {
    const viewport = document.createElement("div");
    const width = { value: initial };
    Object.defineProperty(viewport, "clientWidth", {
        configurable: true,
        get: () => width.value,
    });
    document.body.appendChild(viewport);
    return { viewport, width, ref: { current: viewport } };
};

/** The layer span the canvas was last drawn for, in CSS pixels */
const drawnSpan = (container: HTMLElement) => {
    const canvas = container.querySelector("canvas")!;
    return {
        left: parseFloat(canvas.style.left),
        right: parseFloat(canvas.style.left) + parseFloat(canvas.style.width),
        pixelWidth: canvas.width,
        cssWidth: parseFloat(canvas.style.width),
    };
};

const flushMicrotasks = () => act(async () => {});

let observers: { callback: ResizeObserverCallback }[] = [];
class FakeResizeObserver {
    constructor(public callback: ResizeObserverCallback) {
        observers.push(this);
    }
    observe() {}
    unobserve() {}
    disconnect() {
        observers = observers.filter((o) => o !== this);
    }
}

let ratio = 1;
let mediaListeners: (() => void)[] = [];

beforeEach(() => {
    observers = [];
    mediaListeners = [];
    ratio = 1;
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    Object.defineProperty(window, "devicePixelRatio", {
        configurable: true,
        get: () => ratio,
    });
    vi.stubGlobal("matchMedia", (query: string) => ({
        matches: query.includes(`${ratio}dppx`),
        media: query,
        addEventListener: (_: string, listener: () => void) =>
            mediaListeners.push(listener),
        removeEventListener: (_: string, listener: () => void) => {
            mediaListeners = mediaListeners.filter((l) => l !== listener);
        },
        addListener: (listener: () => void) => mediaListeners.push(listener),
        removeListener: (listener: () => void) => {
            mediaListeners = mediaListeners.filter((l) => l !== listener);
        },
    }));
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.innerHTML = "";
});

const grid = (ref: { current: HTMLElement }) => (
    <TimelineGridCanvas
        width={20_000}
        height={20}
        pixelsPerBeat={20}
        viewportRef={ref}
        measures={[]}
    />
);

describe("timeline viewport canvases", () => {
    it("redraws before a scroll reaches the edge of the drawn window", async () => {
        const { viewport, ref } = makeViewport(1000);
        const { container } = render(grid(ref));
        await flushMicrotasks();
        const first = drawnSpan(container);
        expect(first.left).toBe(0);
        // The view now ends 8 px short of the drawn window's right edge: a frame of edge-scroll
        // lag would show a blank strip there
        viewport.scrollLeft = first.right - 1000 - 8;
        act(() => {
            viewport.dispatchEvent(new Event("scroll"));
        });
        const next = drawnSpan(container);
        expect(next.left).toBeGreaterThan(0);
        expect(next.right - viewport.scrollLeft - 1000).toBeGreaterThan(250);
    });

    it("redraws when the viewport is wider than the last draw used", async () => {
        const { viewport, ref } = makeViewport(1000);
        // The layout settles wider right after the first draw reads the width, before the
        // passive effect that starts observing reads it
        let reads = 0;
        Object.defineProperty(viewport, "clientWidth", {
            configurable: true,
            get: () => (reads++ === 0 ? 1000 : 4000),
        });
        const actEnvironment = globalThis as {
            IS_REACT_ACT_ENVIRONMENT?: boolean;
        };
        // Outside act(), so the first draw (a microtask after the layout effects) runs before the
        // passive effects, as in the browser
        actEnvironment.IS_REACT_ACT_ENVIRONMENT = false;
        const host = document.createElement("div");
        document.body.appendChild(host);
        const root = createRoot(host);
        try {
            root.render(grid(ref));
            await vi.waitFor(() => expect(observers).toHaveLength(1));
            expect(drawnSpan(host).right).toBe(2000);
            // The observer's first notification, at the settled width
            observers[0].callback(
                [],
                observers[0] as unknown as ResizeObserver,
            );
            await new Promise((resolve) => setTimeout(resolve, 0));
            expect(drawnSpan(host).right).toBeGreaterThanOrEqual(4000);
        } finally {
            root.unmount();
            actEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
        }
    });

    it("redraws at the new device pixel ratio when the screen's changes", async () => {
        const { ref } = makeViewport(1000);
        const { container } = render(grid(ref));
        await flushMicrotasks();
        expect(drawnSpan(container).pixelWidth).toBe(
            drawnSpan(container).cssWidth,
        );
        ratio = 2;
        expect(mediaListeners.length).toBeGreaterThan(0);
        act(() => {
            for (const listener of [...mediaListeners]) listener();
        });
        await flushMicrotasks();
        expect(drawnSpan(container).pixelWidth).toBe(
            2 * drawnSpan(container).cssWidth,
        );
        // Still listening at the new ratio
        expect(mediaListeners.length).toBeGreaterThan(0);
    });
});

/** The device pixels a canvas shows, from the copies and clears made on it */
const watchPixels = () => {
    const shown = new Map<HTMLCanvasElement, Set<number>>();
    const contexts = new Map<HTMLCanvasElement, unknown>();
    let copied = 0;
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
        function (this: HTMLCanvasElement) {
            const known = contexts.get(this);
            if (known) return known as never;
            const pixels = new Set<number>();
            shown.set(this, pixels);
            let transform = { a: 1 };
            const context = {
                canvas: this,
                setTransform: (a: number | { a: number }) => {
                    transform = typeof a === "number" ? { a } : a;
                },
                getTransform: () => transform,
                fillRect: () => {},
                beginPath: () => {},
                roundRect: () => {},
                fill: () => {},
                clearRect: (x: number, _y: number, w: number) => {
                    for (let i = x; i < x + w; i++) pixels.delete(i);
                },
                drawImage: (
                    _image: unknown,
                    sx: number,
                    _sy: number,
                    sw: number,
                    _sh: number,
                    dx: number,
                ) => {
                    // Each pixel is copied from the same place in the whole waveform
                    expect(dx).toBe(sx);
                    copied += sw;
                    for (let i = dx; i < dx + sw; i++) pixels.add(i);
                },
            };
            contexts.set(this, context);
            return context as never;
        },
    );
    return {
        /** How many pixels show from the canvas's left edge; fails if there is a gap */
        shownTo: (canvas: HTMLCanvasElement) => {
            const pixels = shown.get(canvas) ?? new Set<number>();
            for (let i = 0; i < pixels.size; i++)
                expect(pixels.has(i)).toBe(true);
            return pixels.size;
        },
        copied: () => copied,
    };
};

describe("the played waveform", () => {
    const WAVEFORM = {
        peaksByBeat: Array.from({ length: 100 }, () => [0.5]),
    } as unknown as Parameters<
        typeof TimelinePlayedWaveformCanvas
    >[0]["waveform"];
    const played = (
        props: Partial<Parameters<typeof TimelinePlayedWaveformCanvas>[0]>,
    ) => (
        <TimelinePlayedWaveformCanvas
            waveform={WAVEFORM}
            waveformStyle="simple"
            width={1000}
            height={20}
            pixelsPerBeat={10}
            playedBeat={() => 0}
            live={false}
            {...props}
        />
    );
    const canvasOf = (container: HTMLElement) =>
        container.querySelector("canvas")!;

    it("shows the waveform up to the playhead, on whole device pixels", async () => {
        const pixels = watchPixels();
        ratio = 2;
        const { container, rerender } = render(
            played({ playedBeat: () => 12.52 }),
        );
        await flushMicrotasks();
        // 12.52 beats of 10 px at 2 device pixels each: 250.4
        expect(pixels.shownTo(canvasOf(container))).toBe(250);
        // Back, and forward again
        rerender(played({ playedBeat: () => 3 }));
        expect(pixels.shownTo(canvasOf(container))).toBe(60);
        rerender(played({ playedBeat: () => 4 }));
        expect(pixels.shownTo(canvasOf(container))).toBe(80);
        // Never past the waveform, or before it
        rerender(played({ playedBeat: () => 5000 }));
        expect(pixels.shownTo(canvasOf(container))).toBe(2000);
        rerender(played({ playedBeat: () => -4 }));
        expect(pixels.shownTo(canvasOf(container))).toBe(0);
    });

    it("keeps to the pixels it was drawn with until a new pixel ratio redraws it", async () => {
        const pixels = watchPixels();
        const { container, rerender } = render(played({ playedBeat: () => 1 }));
        await flushMicrotasks();
        ratio = 2;
        rerender(played({ playedBeat: () => 5 }));
        expect(pixels.shownTo(canvasOf(container))).toBe(50);
        act(() => {
            for (const listener of [...mediaListeners]) listener();
        });
        await flushMicrotasks();
        expect(pixels.shownTo(canvasOf(container))).toBe(100);
    });

    it("draws again at the played beat after a zoom", async () => {
        const pixels = watchPixels();
        const { container, rerender } = render(
            played({ playedBeat: () => 10 }),
        );
        await flushMicrotasks();
        expect(pixels.shownTo(canvasOf(container))).toBe(100);
        rerender(
            played({
                playedBeat: () => 10,
                pixelsPerBeat: 25,
                width: 2500,
            }),
        );
        await flushMicrotasks();
        expect(pixels.shownTo(canvasOf(container))).toBe(250);
    });

    it("follows playback every frame, copying only what the playhead passed", async () => {
        const frames: FrameRequestCallback[] = [];
        vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) =>
            frames.push(run),
        );
        vi.stubGlobal("cancelAnimationFrame", () => (frames.length = 0));
        const pixels = watchPixels();
        let beat = 10;
        const { container, unmount } = render(
            played({ playedBeat: () => beat, live: true }),
        );
        await flushMicrotasks();
        expect(pixels.shownTo(canvasOf(container))).toBe(100);
        const before = pixels.copied();
        for (const next of [10.1, 10.3, 11]) {
            beat = next;
            frames.shift()!(0);
            expect(pixels.shownTo(canvasOf(container))).toBe(
                Math.round(next * 10),
            );
        }
        expect(pixels.copied() - before).toBe(10);
        // A loop going back clears what is ahead again
        beat = 2;
        frames.shift()!(0);
        expect(pixels.shownTo(canvasOf(container))).toBe(20);
        unmount();
        expect(frames).toHaveLength(0);
    });

    it("moves with a scrub without rendering", async () => {
        const pixels = watchPixels();
        const listeners = new Set<() => void>();
        let beat = 1;
        const { container } = render(
            played({
                playedBeat: () => beat,
                scrubLine: {
                    subscribe: (listener) => {
                        listeners.add(listener);
                        return () => listeners.delete(listener);
                    },
                },
            }),
        );
        await flushMicrotasks();
        beat = 7;
        for (const listener of listeners) listener();
        expect(pixels.shownTo(canvasOf(container))).toBe(70);
    });
});
