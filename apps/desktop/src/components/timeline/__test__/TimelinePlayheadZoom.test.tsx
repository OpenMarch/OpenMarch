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
import { timelineStoryModel } from "../TimelineStoryFixtures";

// Animation frames run only when a test says so, like a browser's frames
let queue: { id: number; cb: FrameRequestCallback }[] = [];
let nextId = 1;
const runFrame = () => {
    const frame = queue;
    queue = [];
    for (const { cb } of frame) cb(performance.now());
};
const actEnvironment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };

beforeEach(() => {
    queue = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
        const id = nextId++;
        queue.push({ id, cb });
        return id;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => {
        queue = queue.filter((f) => f.id !== id);
    });
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    actEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
});

function Playing({
    live = 10.5,
    positionBeat = 10,
    isPlaying = true,
    livePositionBeat = () => live,
}: {
    live?: number | null;
    livePositionBeat?: () => number | null;
    positionBeat?: number;
    isPlaying?: boolean;
}) {
    const [pixelsPerBeat, setPixelsPerBeat] = useState(16);
    return (
        <ExpandedTimeline
            model={timelineStoryModel}
            positionBeat={positionBeat}
            isPlaying={isPlaying}
            livePositionBeat={isPlaying ? livePositionBeat : undefined}
            pixelsPerBeat={pixelsPerBeat}
            onPixelsPerBeatChange={setPixelsPerBeat}
            showTransport={false}
        />
    );
}

/** Where the line is drawn: where it rests, moved by its transform */
const drawnLeft = (element: HTMLElement) =>
    parseFloat(element.style.left) +
    Number(/^translateX\((.+)px\)$/.exec(element.style.transform)?.[1] ?? "0");

describe("the playhead while playing", () => {
    it("is at the live position as soon as it starts following", () => {
        render(<Playing />);
        expect(drawnLeft(screen.getByTestId("timeline-playhead"))).toBe(
            10.5 * 16,
        );
    });

    it("is at the live position in a frame that zooms", () => {
        render(<Playing />);
        act(() => runFrame());
        const playhead = screen.getByTestId("timeline-playhead");
        expect(drawnLeft(playhead)).toBe(10.5 * 16);
        fireEvent.wheel(screen.getByTestId("timeline-viewport"), {
            deltaY: -100,
            ctrlKey: true,
        });
        // One browser frame: the follow loop and the zoom's callback run, then the browser
        // paints. Outside act(), so nothing flushes React work after the frame's callbacks.
        actEnvironment.IS_REACT_ACT_ENVIRONMENT = false;
        runFrame();
        actEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
        const surface = screen.getByTestId("timeline-pointer-surface");
        const pixelsPerBeat =
            parseFloat(surface.style.width) / timelineStoryModel.beatCount;
        expect(pixelsPerBeat).toBeGreaterThan(16);
        expect(drawnLeft(playhead)).toBeCloseTo(10.5 * pixelsPerBeat, 0);
    });

    /** Renders with a stand-in for the browser's animations; `drawn` is where the line is seen. */
    const withAnimations = (
        run: (setup: {
            animate: ReturnType<typeof vi.fn>;
            animation: {
                pause: ReturnType<typeof vi.fn>;
                cancel: ReturnType<typeof vi.fn>;
            };
            drawn: () => number;
        }) => void,
    ) => {
        const animation = {
            currentTime: 0,
            pause: vi.fn(),
            cancel: vi.fn(),
        };
        const animate = vi.fn((..._args: unknown[]) => animation);
        const original = Object.getOwnPropertyDescriptor(
            HTMLElement.prototype,
            "animate",
        );
        Object.defineProperty(HTMLElement.prototype, "animate", {
            configurable: true,
            value: animate,
        });
        try {
            run({
                animate,
                animation,
                // The animation's time is the way along from its first keyframe to its last
                drawn: () => {
                    const [keyframes, { duration }] = animate.mock
                        .calls[0] as unknown as [
                        { transform: string[] },
                        { duration: number },
                    ];
                    const [from, to] = keyframes.transform.map((transform) =>
                        Number(/^translateX\((.+)px\)$/.exec(transform)![1]),
                    );
                    return (
                        parseFloat(
                            screen.getByTestId("timeline-playhead").style.left,
                        ) +
                        from +
                        ((to - from) * animation.currentTime) / duration
                    );
                },
            });
        } finally {
            if (original)
                Object.defineProperty(
                    HTMLElement.prototype,
                    "animate",
                    original,
                );
            else
                delete (HTMLElement.prototype as { animate?: unknown }).animate;
        }
    };

    it("moves by a paused animation where the browser has them, until playback stops", () => {
        withAnimations(({ animate, animation, drawn }) => {
            const { rerender } = render(<Playing live={10.5} />);
            const playhead = screen.getByTestId("timeline-playhead");
            expect(animate.mock.contexts).toEqual([playhead]);
            expect(animation.pause).toHaveBeenCalledOnce();
            expect(drawn()).toBe(10.5 * 16);

            rerender(<Playing live={13.25} />);
            act(() => runFrame());
            expect(drawn()).toBe(13.25 * 16);
            // Behind where it rests, as after a loop
            rerender(<Playing live={2} />);
            act(() => runFrame());
            expect(drawn()).toBe(2 * 16);
            expect(animate).toHaveBeenCalledOnce();
            expect(playhead.style.transform).toBe("");

            expect(animation.cancel).not.toHaveBeenCalled();
            rerender(<Playing isPlaying={false} />);
            expect(animation.cancel).toHaveBeenCalledOnce();
        });
    });

    it("rests at the playhead while there is no live position yet", () => {
        withAnimations(({ drawn }) => {
            const { rerender } = render(<Playing live={null} />);
            expect(drawn()).toBe(10 * 16);
            act(() => runFrame());
            expect(drawn()).toBe(10 * 16);
            rerender(<Playing live={null} positionBeat={12} />);
            expect(drawn()).toBe(12 * 16);
            rerender(<Playing live={12.5} positionBeat={12} />);
            expect(drawn()).toBe(12.5 * 16);
        });
    });

    it("stays where it is when the live position goes away, until it rests elsewhere", () => {
        withAnimations(({ drawn }) => {
            let live: number | null = 13.25;
            const livePositionBeat = () => live;
            const { rerender } = render(
                <Playing livePositionBeat={livePositionBeat} />,
            );
            live = null;
            act(() => runFrame());
            expect(drawn()).toBe(13.25 * 16);
            rerender(
                <Playing
                    livePositionBeat={livePositionBeat}
                    positionBeat={11}
                />,
            );
            expect(drawn()).toBe(11 * 16);
        });
    });

    it("rests again after a zoom while there is no live position", () => {
        withAnimations(({ drawn }) => {
            let live: number | null = 13.25;
            const livePositionBeat = () => live;
            // At the start of the show, where a zoom leaves the resting place on the same pixel
            render(
                <Playing
                    livePositionBeat={livePositionBeat}
                    positionBeat={0}
                />,
            );
            live = null;
            act(() => runFrame());
            expect(drawn()).toBe(13.25 * 16);
            fireEvent.wheel(screen.getByTestId("timeline-viewport"), {
                deltaY: -100,
                ctrlKey: true,
            });
            act(() => runFrame());
            expect(drawn()).toBe(0);
        });
    });
});
