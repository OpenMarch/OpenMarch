import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExpandedTimeline } from "../TimelineVariants";
import type { TimelineViewModel } from "../TimelineViewModel";

const VIEW_WIDTH = 800;
const PAGES = 64;
const COUNTS = 8;
const beatCount = PAGES * COUNTS;
const model: TimelineViewModel = {
    beatCount,
    pages: Array.from({ length: PAGES }, (_, index) => ({
        id: index + 1,
        label: String(index + 1),
        atBeat: index * COUNTS,
        isInitial: false,
        endBeat: (index + 1) * COUNTS,
    })),
    measures: Array.from({ length: beatCount / 4 }, (_, index) => ({
        id: `m${index + 1}`,
        label: `m${index + 1}`,
        atBeat: index * 4,
    })),
    tracks: Array.from({ length: PAGES }, (_, index) => ({
        id: `move${index + 1}`,
        targetId: "marcher-1",
        targetType: "marcher" as const,
        label: `Move ${index + 1}`,
        color: "#2fc4b2",
        legs: [
            {
                id: `leg${index + 1}`,
                startBeat: index * COUNTS,
                endBeat: (index + 1) * COUNTS,
                texture: "move" as const,
            },
        ],
        activitySpans: [
            {
                startBeatIndex: index * COUNTS,
                endBeatIndex: (index + 1) * COUNTS,
                active: true,
            },
        ],
    })),
    waveform: { peaksByBeat: [] },
};
const pageFlagMove = {
    limits: async () => null,
    commit: async () => {},
};

function Timeline({
    start = 16,
    isPlaying = false,
}: {
    start?: number;
    isPlaying?: boolean;
}) {
    const [pixelsPerBeat, setPixelsPerBeat] = useState(start);
    return (
        <ExpandedTimeline
            model={model}
            positionBeat={0}
            isPlaying={isPlaying}
            pixelsPerBeat={pixelsPerBeat}
            onPixelsPerBeatChange={setPixelsPerBeat}
            pageFlagMove={pageFlagMove}
            zoomButtons
        />
    );
}

const viewport = () => screen.getByTestId("timeline-viewport");
const zoomLevel = () =>
    parseFloat(screen.getByTestId("timeline-pointer-surface").style.width) /
    beatCount;
const box = (page: number) =>
    document.querySelector<HTMLElement>(
        `[data-testid="timeline-page-ruler"] [aria-label="Page ${page}"]`,
    )!;
const grip = (page: number) =>
    document.querySelector<HTMLElement>(
        `[data-testid="timeline-page-flag-grip"][data-page-id="${page}"]`,
    )!;
const clip = (move: number) =>
    screen.getAllByTestId("timeline-clip")[move - 1]!;
/** A measure's number under the page boxes, by where it is drawn */
const measureNumber = (measure: number) =>
    [...document.querySelectorAll<HTMLElement>("span.whitespace-nowrap")].find(
        ({ style, textContent }) =>
            textContent === String(measure) &&
            parseFloat(style.left) === (measure - 1) * 4 * zoomLevel() + 3,
    ) ?? null;
const isLeftOut = (element: HTMLElement) => element.style.display === "none";
/** How many page boxes, grips and clips aren't laid out */
const leftOut = () =>
    [...document.querySelectorAll<HTMLElement>("button")].filter(isLeftOut)
        .length;
/** Every place and size drawn from the zoom, in order */
const drawn = () =>
    [
        ...screen
            .getByTestId("timeline-pointer-surface")
            .querySelectorAll<HTMLElement>("button, span, div"),
    ].map(({ style }) => `${style.left}|${style.width}`);

const pinch = (deltaY = -100, clientX = 400) => {
    fireEvent.wheel(viewport(), { deltaY, clientX, ctrlKey: true });
    void act(() => vi.advanceTimersToNextFrame());
};

beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(
        VIEW_WIDTH,
    );
});
afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
});

describe("zooming by a gesture", () => {
    it("draws what is near the view, and leaves the rest out", () => {
        render(<Timeline />);
        expect(leftOut()).toBe(0);
        expect(measureNumber(beatCount / 4)).not.toBeNull();
        pinch();
        const zoom = zoomLevel();
        expect(zoom).toBeGreaterThan(16);
        expect(isLeftOut(box(1))).toBe(false);
        expect(box(3).style.left).toBe(`${2 * COUNTS * zoom}px`);
        expect(isLeftOut(box(PAGES))).toBe(true);
        expect(isLeftOut(grip(1))).toBe(false);
        expect(grip(1).style.left).toBe(`${Math.round(COUNTS * zoom)}px`);
        expect(isLeftOut(grip(PAGES))).toBe(true);
        expect(isLeftOut(clip(1))).toBe(false);
        expect(clip(2).style.left).toBe(`${COUNTS * zoom}px`);
        expect(isLeftOut(clip(PAGES))).toBe(true);
        expect(measureNumber(1)).not.toBeNull();
        expect(measureNumber(beatCount / 4)).toBeNull();
    });

    it("covers the whole view and a margin at every step, in and out", () => {
        render(<Timeline />);
        viewport().scrollLeft = 3000;
        for (const deltaY of [-100, -300, -300, 200, 300, 300, 400]) {
            pinch(deltaY, 700);
            const zoom = zoomLevel();
            const left = viewport().scrollLeft;
            for (let page = 1; page <= PAGES; page++) {
                const start = (page - 1) * COUNTS * zoom;
                const end = page * COUNTS * zoom;
                if (end < left - 256 || start > left + VIEW_WIDTH + 256)
                    continue;
                expect(isLeftOut(box(page))).toBe(false);
                expect(box(page).style.left).toBe(`${start}px`);
                expect(box(page).style.width).toBe(`${COUNTS * zoom}px`);
            }
        }
    });

    it("draws the rest when the steps stop, as a timeline opened at that zoom", () => {
        render(<Timeline />);
        pinch();
        void act(() => vi.advanceTimersByTime(100));
        pinch();
        void act(() => vi.advanceTimersByTime(100));
        // Still zooming: the last step was a moment ago
        expect(leftOut()).toBeGreaterThan(0);
        void act(() => vi.advanceTimersByTime(300));
        expect(leftOut()).toBe(0);
        const zoomed = drawn();
        const zoom = zoomLevel();
        cleanup();
        render(<Timeline start={zoom} />);
        expect(zoomed).toEqual(drawn());
    });

    it.each([
        ["a press", () => fireEvent.pointerDown(document.body)],
        ["a key", () => fireEvent.keyDown(document.body, { key: "Tab" })],
        ["the focus moving", () => fireEvent.focusIn(box(PAGES))],
        [
            "a scroll out of what is laid out",
            () => {
                viewport().scrollLeft = 5000;
                fireEvent.scroll(viewport());
            },
        ],
    ])("draws the rest before %s", (_name, act) => {
        render(<Timeline />);
        pinch();
        expect(isLeftOut(box(PAGES))).toBe(true);
        act();
        expect(leftOut()).toBe(0);
        expect(box(PAGES).style.left).toBe(
            `${(PAGES - 1) * COUNTS * zoomLevel()}px`,
        );
    });

    it("keeps what has the focus drawn, so it keeps the focus", () => {
        // jsdom has no layout: the box is where it is drawn
        vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
            function (this: Element) {
                const { left, width } = (this as HTMLElement).style;
                const x = parseFloat(left || "0") - viewport().scrollLeft;
                return this === viewport()
                    ? new DOMRect(0, 0, VIEW_WIDTH, 100)
                    : new DOMRect(x, 0, parseFloat(width || "0"), 20);
            },
        );
        render(<Timeline />);
        box(40).focus();
        pinch();
        pinch();
        expect(isLeftOut(box(40))).toBe(false);
        expect(box(40).style.left).toBe(`${39 * COUNTS * zoomLevel()}px`);
        expect(isLeftOut(box(30))).toBe(true);
        expect(isLeftOut(box(50))).toBe(true);
        expect(box(40)).toHaveFocus();
    });

    it("goes on through the zoom's own scroll and its modifier key", () => {
        render(<Timeline />);
        pinch();
        fireEvent.scroll(viewport());
        fireEvent.keyDown(document.body, { key: "Control" });
        expect(leftOut()).toBeGreaterThan(0);
    });
});

describe("any other zoom", () => {
    it("draws everything at once while playing", () => {
        render(<Timeline isPlaying />);
        pinch();
        expect(zoomLevel()).toBeGreaterThan(16);
        expect(leftOut()).toBe(0);
    });

    it("draws everything when playback starts during a gesture", () => {
        const { rerender } = render(<Timeline />);
        pinch();
        expect(leftOut()).toBeGreaterThan(0);
        rerender(<Timeline isPlaying />);
        expect(leftOut()).toBe(0);
    });

    it("draws everything while a mouse button is down", () => {
        render(<Timeline />);
        fireEvent.wheel(viewport(), {
            deltaY: -100,
            ctrlKey: true,
            buttons: 1,
        });
        act(() => void vi.advanceTimersToNextFrame());
        expect(zoomLevel()).toBeGreaterThan(16);
        expect(leftOut()).toBe(0);
    });

    it("draws everything while a menu is open", () => {
        render(
            <>
                <Timeline />
                <div role="menu" />
            </>,
        );
        pinch();
        expect(zoomLevel()).toBeGreaterThan(16);
        expect(leftOut()).toBe(0);
    });

    it("draws everything for the buttons and Fit", () => {
        render(<Timeline />);
        pinch();
        fireEvent.click(screen.getByRole("button", { name: /zoom in/i }));
        expect(leftOut()).toBe(0);
        pinch();
        expect(leftOut()).toBeGreaterThan(0);
        fireEvent.click(screen.getByRole("button", { name: /fit/i }));
        expect(leftOut()).toBe(0);
    });

    it("draws everything where the view isn't measured", () => {
        vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(
            0,
        );
        render(<Timeline />);
        pinch();
        expect(zoomLevel()).toBeGreaterThan(16);
        expect(leftOut()).toBe(0);
    });
});
