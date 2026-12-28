import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
    within,
} from "@testing-library/react";
import { type ComponentProps, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExpandedTimeline } from "../TimelineVariants";
import { PARKED_CLASS } from "../timelineNearBeats";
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
    shown = model,
    ...props
}: {
    start?: number;
    isPlaying?: boolean;
    shown?: TimelineViewModel;
} & Partial<ComponentProps<typeof ExpandedTimeline>>) {
    const [pixelsPerBeat, setPixelsPerBeat] = useState(start);
    return (
        <ExpandedTimeline
            model={shown}
            positionBeat={0}
            isPlaying={isPlaying}
            pixelsPerBeat={pixelsPerBeat}
            onPixelsPerBeatChange={setPixelsPerBeat}
            pageFlagMove={pageFlagMove}
            zoomButtons
            {...props}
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
    screen
        .getAllByTestId("timeline-clip")
        .find(({ dataset }) => dataset.timelineRangeTrack === `move${move}`)!;
/** A measure's number under the page boxes, by where it is drawn */
const measureNumber = (measure: number) =>
    [...document.querySelectorAll<HTMLElement>("span.whitespace-nowrap")].find(
        ({ style, textContent }) =>
            textContent === String(measure) &&
            parseFloat(style.left) === (measure - 1) * 4 * zoomLevel() + 3,
    ) ?? null;
const isLeftOut = (element: HTMLElement) =>
    PARKED_CLASS.split(" ").every((name) => element.classList.contains(name));
/** Where a parked element goes when it takes the focus, in px from the first beat */
const placeOf = ({ style }: HTMLElement, rowWidth: number) => {
    const [left, width] = [style.left, style.width].map((length) => {
        const [, share, sign, px] =
            /^calc\((.+)% ([+-]) (.+)px\)$/.exec(length) ?? [];
        return (Number(share) / 100) * rowWidth + Number(`${sign}${px}`);
    });
    return { left, width };
};
/** How many page boxes, grips and clips are parked off screen */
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

/** jsdom has no layout: puts everything where its style draws it */
const layOut = () => {
    const x = (element: Element | null): number =>
        !element || element === viewport()
            ? 0
            : parseFloat((element as HTMLElement).style.left || "0") +
              x(element.parentElement);
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
        function (this: Element) {
            return this === viewport()
                ? new DOMRect(0, 0, VIEW_WIDTH, 100)
                : new DOMRect(
                      x(this) - viewport().scrollLeft,
                      0,
                      parseFloat((this as HTMLElement).style.width || "0"),
                      20,
                  );
        },
    );
};
const drag = (element: HTMLElement, by: number) => {
    // jsdom's own pointer events have no position
    const send = (type: string, clientX: number) =>
        fireEvent(
            element,
            new MouseEvent(type, { bubbles: true, button: 0, clientX }),
        );
    send("pointerdown", 100);
    send("pointermove", 100 + by / 2);
    send("pointermove", 100 + by);
    send("pointerup", 100 + by);
};
/** The model with move 1 dropped `by` counts later */
const movedBy = (by: number): TimelineViewModel => ({
    ...model,
    tracks: model.tracks.map((track, index) =>
        index > 0
            ? track
            : {
                  ...track,
                  legs: track.legs.map((leg) => ({
                      ...leg,
                      startBeat: leg.startBeat + by,
                      endBeat: leg.endBeat + by,
                  })),
                  activitySpans: track.activitySpans.map((span) => ({
                      ...span,
                      startBeatIndex: span.startBeatIndex + by,
                      endBeatIndex: span.endBeatIndex + by,
                  })),
              },
    ),
});
const moveCommands = {
    onEdit: () => {},
    onRename: () => {},
    onDelete: () => {},
    disabledReason: null,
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
        render(<Timeline />);
        layOut();
        box(40).focus();
        pinch();
        pinch();
        expect(isLeftOut(box(40))).toBe(false);
        expect(box(40).style.left).toBe(`${39 * COUNTS * zoomLevel()}px`);
        expect(isLeftOut(box(30))).toBe(true);
        expect(isLeftOut(box(50))).toBe(true);
        expect(box(40)).toHaveFocus();
    });

    it("keeps everything that takes the focus in the page, so it can take it", () => {
        render(<Timeline />);
        pinch();
        expect(leftOut()).toBeGreaterThan(0);
        // jsdom focuses what isn't displayed, a browser doesn't
        for (const button of viewport().querySelectorAll("button"))
            expect(button).toBeVisible();
    });

    it("parks what is off screen only until it takes the focus, where it is drawn then", () => {
        const home = { id: 0, label: "0", atBeat: 0, isInitial: true };
        const shown = { ...model, pages: [home, ...model.pages] };
        render(<Timeline shown={shown} />);
        const parked = () => [box(PAGES), grip(PAGES - 1), clip(PAGES)];
        pinch();
        const before = parked().map(({ style }) => style.cssText);
        pinch();
        expect(parked().every(isLeftOut)).toBe(true);
        // The same at every step, so the zoom doesn't draw it again
        expect(parked().map(({ style }) => style.cssText)).toEqual(before);
        const surface = beatCount * zoomLevel();
        const ruler = screen.getByTestId("timeline-page-ruler");
        // Percentages are of the row inside its 1px borders
        const inRuler = placeOf(box(PAGES), parseFloat(ruler.style.width) - 2);
        const inSurface = placeOf(clip(PAGES), surface);
        const gripLeft = placeOf(grip(PAGES - 1), surface).left;
        void act(() => vi.advanceTimersByTime(300));
        expect(parked().some(isLeftOut)).toBe(false);
        const [pageBox, , move] = parked().map(({ style }) => ({
            left: parseFloat(style.left),
            width: parseFloat(style.width),
        }));
        expect(parseFloat(ruler.style.left)).toBeLessThan(0);
        expect(inRuler.left).toBeCloseTo(pageBox!.left, 3);
        expect(inRuler.width).toBeCloseTo(pageBox!.width, 3);
        expect(inSurface.left).toBeCloseTo(move!.left, 3);
        expect(inSurface.width).toBeCloseTo(move!.width, 3);
        expect(
            Math.abs(gripLeft - parseFloat(grip(PAGES - 1).style.left)),
        ).toBeLessThanOrEqual(0.5);
    });

    it.each([0, 3000, 6000])(
        "leaves the view to the browser when a button off screen takes the focus, from %i",
        (from) => {
            const scrollTo = vi.fn();
            Element.prototype.scrollIntoView = scrollTo;
            render(<Timeline />);
            layOut();
            viewport().scrollLeft = from;
            pinch();
            const scrollLeft = viewport().scrollLeft;
            const target = grip(from < 6000 ? PAGES : 1);
            expect(isLeftOut(target)).toBe(true);
            act(() => target.focus());
            expect(target).toHaveFocus();
            expect(leftOut()).toBe(0);
            expect(viewport().scrollLeft).toBe(scrollLeft);
            expect(scrollTo).not.toHaveBeenCalled();
        },
    );

    it("never parks the selected clip, whose menu button can take the focus", () => {
        render(
            <Timeline
                moveCommands={moveCommands}
                selection={{
                    kind: "range",
                    range: {
                        startBeatIndex: (PAGES - 1) * COUNTS,
                        endBeatIndex: PAGES * COUNTS,
                    },
                }}
            />,
        );
        pinch();
        expect(isLeftOut(clip(PAGES - 1))).toBe(true);
        expect(isLeftOut(clip(PAGES))).toBe(false);
        expect(clip(PAGES).style.left).toBe(
            `${(PAGES - 1) * COUNTS * zoomLevel()}px`,
        );
    });

    it("goes on through the zoom's own scroll and its modifier key", () => {
        render(<Timeline />);
        pinch();
        fireEvent.scroll(viewport());
        fireEvent.keyDown(document.body, { key: "Control" });
        expect(leftOut()).toBeGreaterThan(0);
    });
});

describe("what isn't drawn where the model has it", () => {
    it("keeps a dropped clip drawn and focused until its write lands", () => {
        const pending = {
            onTimelineRangeCommit: () => new Promise<never>(() => {}),
        };
        const { rerender } = render(<Timeline {...pending} />);
        layOut();
        drag(clip(1), 2000);
        clip(1).focus();
        viewport().scrollLeft = 1800;
        const dropped = parseFloat(clip(1).style.left) / 16;
        expect(dropped).toBeGreaterThan(100);
        for (let step = 0; step < 4; step++) {
            pinch(-300);
            expect(isLeftOut(clip(1))).toBe(false);
            expect(clip(1).style.left).toBe(`${dropped * zoomLevel()}px`);
        }
        // Anything could still be drawn elsewhere: nothing is left out
        expect(leftOut()).toBe(0);
        expect(clip(1)).toHaveFocus();
        // Landed, it is known by its new range again
        rerender(<Timeline {...pending} shown={movedBy(dropped)} />);
        pinch(-20);
        expect(leftOut()).toBeGreaterThan(0);
        expect(isLeftOut(clip(1))).toBe(false);
        expect(clip(1)).toHaveFocus();
    });

    it("draws everything while a clip's resize waits for its write", async () => {
        const bound = (beat: number) => ({ beat, reason: "" });
        render(
            <Timeline
                clipResize={{
                    limits: async () => ({
                        startEdge: { min: bound(0), max: bound(7) },
                        endEdge: { min: bound(1), max: bound(beatCount) },
                        taken: [],
                    }),
                    commit: () => new Promise<never>(() => {}),
                }}
            />,
        );
        layOut();
        drag(within(clip(1)).getByTestId("timeline-clip-resize-end"), 160);
        await act(() => Promise.resolve());
        expect(parseFloat(clip(1).style.width)).toBeGreaterThan(COUNTS * 16);
        pinch();
        expect(zoomLevel()).toBeGreaterThan(16);
        expect(leftOut()).toBe(0);
    });

    it("draws everything while a dropped page flag waits for its write", () => {
        render(
            <Timeline
                pageFlagMove={{
                    ...pageFlagMove,
                    limits: () => new Promise<never>(() => {}),
                    commit: () => new Promise<never>(() => {}),
                }}
            />,
        );
        layOut();
        drag(grip(1), 60);
        expect(parseFloat(grip(1).style.left)).toBeGreaterThan(COUNTS * 16);
        pinch();
        expect(zoomLevel()).toBeGreaterThan(16);
        expect(leftOut()).toBe(0);
    });

    it("draws everything when an edit lands during a gesture", () => {
        const { rerender } = render(<Timeline />);
        layOut();
        pinch();
        expect(leftOut()).toBeGreaterThan(0);
        rerender(<Timeline shown={movedBy(400)} />);
        expect(leftOut()).toBe(0);
        clip(1).focus();
        // The next step leaves things out again, with the focus where it is drawn now
        pinch();
        expect(leftOut()).toBeGreaterThan(0);
        expect(isLeftOut(clip(1))).toBe(false);
        expect(clip(1)).toHaveFocus();
    });

    it("draws everything while a clip is renamed", () => {
        render(<Timeline moveCommands={moveCommands} />);
        fireEvent.keyDown(clip(1), { key: "F2" });
        expect(screen.getByTestId("timeline-move-name-field")).toBeVisible();
        pinch();
        expect(zoomLevel()).toBeGreaterThan(16);
        expect(leftOut()).toBe(0);
    });
});

describe("what draws past its beats", () => {
    it("keeps a narrow clip's focused menu button, past the clip's end", () => {
        render(
            <Timeline
                start={4}
                moveCommands={moveCommands}
                selection={{
                    kind: "range",
                    range: { startBeatIndex: 0, endBeatIndex: COUNTS },
                    onClip: true,
                }}
            />,
        );
        layOut();
        const menu = screen.getByTestId("timeline-clip-menu-button");
        const anchor = screen.getByTestId("timeline-clip-menu-anchor");
        expect(parseFloat(anchor.style.left)).toBeGreaterThan(COUNTS * 4);
        viewport().scrollLeft = 1200;
        menu.focus();
        pinch(-20);
        expect(leftOut()).toBeGreaterThan(0);
        expect(isLeftOut(clip(1))).toBe(false);
        expect(isLeftOut(anchor)).toBe(false);
        expect(menu).toHaveFocus();
    });

    it("scrolls to what reaches in from either side, drawn", () => {
        render(<Timeline />);
        viewport().scrollLeft = 3000;
        /** The numbers and grips on screen, were each to reach 60 px past its place */
        const seen = () =>
            [
                ...document.querySelectorAll<HTMLElement>(
                    'span.whitespace-nowrap, [data-testid="timeline-page-flag-grip"]',
                ),
            ]
                .filter(({ style }) => {
                    const x = parseFloat(style.left) - viewport().scrollLeft;
                    return x > -60 && x < VIEW_WIDTH + 60;
                })
                .map(
                    ({ style, textContent }) => `${textContent}@${style.left}`,
                );
        let partial = 0;
        // The view's edge around what a gesture draws, 400 px past the view here
        for (const side of [-1, 1])
            for (let past = 360; past <= 440; past += 8) {
                viewport().scrollLeft = 3000;
                pinch(past % 16 === 0 ? -20 : 20);
                expect(leftOut()).toBeGreaterThan(0);
                viewport().scrollLeft += side * past;
                fireEvent.scroll(viewport());
                if (leftOut() > 0) partial++;
                const during = seen();
                void act(() => vi.advanceTimersByTime(400));
                expect(leftOut()).toBe(0);
                expect(during).toEqual(seen());
            }
        expect(partial).toBeGreaterThan(0);
    });

    it("keeps a measure number set far right of its bar line by a rehearsal tab", () => {
        // The tab is 60 letters wide, so the number is some 400 px from its beat
        const measures = model.measures
            .filter((_, index) => index < 24 || index > 40)
            .map((measure, index) =>
                index === 23
                    ? { ...measure, rehearsalMark: "A".repeat(60) }
                    : measure,
            );
        render(<Timeline shown={{ ...model, measures }} />);
        const number = () =>
            [
                ...document.querySelectorAll<HTMLElement>(
                    "span.whitespace-nowrap",
                ),
            ].find(({ textContent }) => textContent === "24");
        // Its beat is out of what a gesture draws, its number in it
        viewport().scrollLeft = 23 * 4 * 16 + 40 + 400 + 200;
        pinch(-1);
        expect(leftOut()).toBeGreaterThan(0);
        expect(number()).toBeDefined();
    });
});

describe("while the show opens", () => {
    it.each([true, false])(
        "leaves nothing in view out when the music lengthens the show during a gesture (remembered Fit: %s)",
        (remembered) => {
            const Opening = ({ fitBeatCount }: { fitBeatCount: number }) => {
                const [fitted, setFitted] = useState(remembered);
                return (
                    <Timeline
                        fitBeatCount={fitBeatCount}
                        start={3}
                        zoomFitted={fitted}
                        onZoomFittedChange={setFitted}
                    />
                );
            };
            const { rerender } = render(<Opening fitBeatCount={beatCount} />);
            const expectInViewDrawn = () => {
                const zoom = zoomLevel();
                const { scrollLeft } = viewport();
                for (let page = 1; page <= PAGES; page++) {
                    const start = (page - 1) * COUNTS * zoom;
                    const end = start + COUNTS * zoom;
                    if (end > scrollLeft && start < scrollLeft + VIEW_WIDTH)
                        expect(isLeftOut(box(page))).toBe(false);
                    if (!isLeftOut(box(page)))
                        expect(parseFloat(box(page).style.left)).toBeCloseTo(
                            start,
                        );
                }
            };
            for (let step = 0; step < 4; step++) pinch(-300);
            expect(leftOut()).toBeGreaterThan(0);
            expectInViewDrawn();
            rerender(<Opening fitBeatCount={beatCount * 2} />);
            expectInViewDrawn();
            pinch(-100);
            expectInViewDrawn();
            void act(() => vi.advanceTimersByTime(400));
            expect(leftOut()).toBe(0);
            expectInViewDrawn();
        },
    );

    it("keeps a gesture's zoom from a remembered Fit, and what it leaves out, as the music arrives", () => {
        const onFittedChange = vi.fn();
        const Opening = ({ fitBeatCount }: { fitBeatCount: number }) => {
            const [fitted, setFitted] = useState(true);
            return (
                <Timeline
                    fitBeatCount={fitBeatCount}
                    zoomFitted={fitted}
                    onZoomFittedChange={(next) => {
                        onFittedChange(next);
                        setFitted(next);
                    }}
                />
            );
        };
        // Slow music: the timeline is drawn without it, fitted to the counts
        const { rerender } = render(<Opening fitBeatCount={beatCount} />);
        expect(zoomLevel()).toBeLessThan(2);
        for (let step = 0; step < 4; step++) pinch(-300);
        const mine = zoomLevel();
        expect(mine).toBeGreaterThan(8);
        expect(isLeftOut(box(PAGES))).toBe(true);
        // Mid-gesture the music turns out twice as long as the counts
        rerender(<Opening fitBeatCount={beatCount * 2} />);
        expect(zoomLevel()).toBe(mine);
        expect(isLeftOut(box(PAGES))).toBe(true);
        void act(() => vi.advanceTimersByTime(400));
        expect(leftOut()).toBe(0);
        expect(zoomLevel()).toBe(mine);
        expect(onFittedChange.mock.calls).toEqual([[false]]);
    });

    it.each([true, false])(
        "leaves nothing out of the timeline it draws after a gesture made before that (remembered Fit: %s)",
        async (remembered) => {
            const Opening = (fit: {
                fitBeatCount: number;
                fitPending: boolean;
            }) => {
                const [fitted, setFitted] = useState(remembered);
                return (
                    <Timeline
                        {...fit}
                        start={3}
                        zoomFitted={fitted}
                        onZoomFittedChange={setFitted}
                    />
                );
            };
            const known = { fitBeatCount: beatCount * 2, fitPending: false };
            const { rerender } = render(
                <Opening fitBeatCount={beatCount} fitPending />,
            );
            for (let step = 0; step < 4; step++) pinch(-300);
            expect(viewport()).toHaveClass("opacity-0");
            expect(leftOut()).toBe(0);
            rerender(<Opening {...known} />);
            // The zooms noted before are made once React has drawn it, before the browser paints
            await act(async () => {});
            expect(viewport()).not.toHaveClass("opacity-0");
            expect(leftOut()).toBe(0);
            const zoom = zoomLevel();
            const { scrollLeft } = viewport();
            for (let page = 1; page <= PAGES; page++)
                expect(parseFloat(box(page).style.left)).toBeCloseTo(
                    (page - 1) * COUNTS * zoom,
                );
            // The next step is a gesture again
            pinch(-100);
            expect(leftOut()).toBeGreaterThan(0);
            void act(() => vi.advanceTimersByTime(400));
            expect(leftOut()).toBe(0);
            cleanup();
            // As with the length known all along
            render(<Opening {...known} />);
            for (let step = 0; step < 4; step++) pinch(-300);
            expect(zoomLevel()).toBeCloseTo(zoom);
            expect(viewport().scrollLeft).toBeCloseTo(scrollLeft);
        },
    );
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

    it("draws the place the view jumps back to after a stop, in the same frame", () => {
        const { rerender } = render(
            <Timeline isPlaying livePositionBeat={() => 400} />,
        );
        void act(() => vi.advanceTimersToNextFrame());
        viewport().scrollLeft = 400 * 16;
        fireEvent.scroll(viewport());
        rerender(<Timeline livePositionBeat={() => null} />);
        let wasLeftOut = false;
        for (let frame = 0; frame < 40 && viewport().scrollLeft > 0; frame++) {
            wasLeftOut = isLeftOut(box(1));
            if (frame % 4 === 0) pinch(frame % 8 === 0 ? -25 : 25);
            else void act(() => vi.advanceTimersToNextFrame());
        }
        expect(wasLeftOut).toBe(true);
        expect(viewport().scrollLeft).toBe(0);
        // jsdom sends no scroll event, as a browser sends it only after this frame has painted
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
