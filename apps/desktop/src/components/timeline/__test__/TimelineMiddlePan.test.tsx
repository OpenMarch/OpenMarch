import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExpandedTimeline } from "../TimelineVariants";
import { timelineStoryModel } from "../TimelineStoryFixtures";

afterEach(cleanup);

const onSeek = vi.fn();
let surface: HTMLElement;
let viewport: HTMLElement;
let unmount: () => void;

beforeEach(() => {
    onSeek.mockClear();
    ({ unmount } = render(
        <ExpandedTimeline
            model={timelineStoryModel}
            positionBeat={11}
            isPlaying={false}
            pixelsPerBeat={16}
            showTransport={false}
            onSeek={onSeek}
        />,
    ));
    surface = screen.getByTestId("timeline-pointer-surface");
    viewport = screen.getByTestId("timeline-viewport");
    viewport.scrollLeft = 200;
    viewport.scrollTop = 40;
});

/** Sends `type` with the middle button, unless told otherwise; false if it was prevented */
const send = (
    target: Element,
    type: string,
    init: MouseEventInit = {},
): boolean =>
    fireEvent(
        target,
        new MouseEvent(type, {
            bubbles: true,
            cancelable: true,
            button: 1,
            buttons: 4,
            ...init,
        }),
    );

const scroll = () => [viewport.scrollLeft, viewport.scrollTop];

describe("dragging the timeline with the middle button", () => {
    it("pans it one to one, and seeks nowhere", () => {
        send(surface, "pointerdown", { clientX: 300, clientY: 50 });
        send(surface, "pointermove", { clientX: 250, clientY: 60 });
        expect(scroll()).toEqual([250, 30]);
        send(surface, "pointermove", { clientX: 310, clientY: 50 });
        expect(scroll()).toEqual([190, 40]);
        send(surface, "pointerup", { clientX: 310, clientY: 50, buttons: 0 });
        send(surface, "pointermove", { clientX: 100, buttons: 0 });
        expect(scroll()).toEqual([190, 40]);
        expect(onSeek).not.toHaveBeenCalled();
    });

    it("starts on a page's box too, without pressing it", () => {
        const box = screen.getByRole("button", { name: "Page 2" });
        send(box, "pointerdown", { clientX: 130 });
        send(box, "pointermove", { clientX: 90 });
        send(box, "pointerup", { clientX: 90, buttons: 0 });
        expect(viewport.scrollLeft).toBe(240);
        expect(onSeek).not.toHaveBeenCalled();
    });

    it("ends when the button is let go with another one held", () => {
        send(surface, "pointerdown", { clientX: 300 });
        send(surface, "pointermove", { clientX: 200, buttons: 1 });
        send(surface, "pointermove", { clientX: 100, buttons: 4 });
        expect(viewport.scrollLeft).toBe(200);
    });

    it("keeps the browser's own middle-click scrolling away", () => {
        expect(send(surface, "mousedown")).toBe(false);
        expect(send(surface, "mousedown", { button: 0 })).toBe(true);
    });

    it("leaves the left button to the timeline", () => {
        const left = { button: 0, buttons: 1 };
        send(surface, "pointerdown", { ...left, clientX: 48 });
        send(surface, "pointermove", { ...left, clientX: 112 });
        expect(viewport.scrollLeft).toBe(200);
        expect(onSeek).toHaveBeenCalled();
    });

    it("leaves a middle-click in a text field alone, which pastes on Linux", () => {
        const input = document.createElement("input");
        surface.appendChild(input);
        expect(send(input, "mousedown")).toBe(true);
        send(input, "pointerdown", { clientX: 300 });
        send(input, "pointermove", { clientX: 200 });
        expect(viewport.scrollLeft).toBe(200);
        input.remove();
    });

    it.each(["pointercancel", "lostpointercapture"])("ends on %s", (type) => {
        send(surface, "pointerdown", { clientX: 300 });
        expect(viewport.style.cursor).toBe("grabbing");
        send(surface, type);
        expect(viewport.style.cursor).toBe("");
        send(surface, "pointermove", { clientX: 200 });
        expect(viewport.scrollLeft).toBe(200);
    });

    it("ends when the timeline goes away mid-drag", () => {
        send(surface, "pointerdown", { clientX: 300 });
        unmount();
        send(viewport, "pointermove", { clientX: 200 });
        expect(viewport.scrollLeft).toBe(200);
    });
});
