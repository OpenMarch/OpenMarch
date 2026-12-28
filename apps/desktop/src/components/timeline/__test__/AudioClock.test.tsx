import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioClock } from "../Clock";

const state = vi.hoisted(() => ({ isPlaying: false, position: 0 }));
vi.mock("@/context/IsPlayingContext", () => ({
    useIsPlaying: () => ({ isPlaying: state.isPlaying }),
}));
vi.mock("@/context/SelectedPageContext", () => ({
    useSelectedPage: () => ({ selectedPage: { timestamp: 4, duration: 2 } }),
}));
vi.mock("@/components/timeline/audio/AudioPlayer", () => ({
    getLivePlaybackPosition: () => state.position,
}));

let frames: FrameRequestCallback[] = [];
const frame = (position: number) => {
    state.position = position;
    act(() => frames.shift()!(0));
};
const clockOf = (container: HTMLElement) =>
    container.querySelector<HTMLElement>("span.font-mono")!;

beforeEach(() => {
    state.isPlaying = false;
    frames = [];
    vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) =>
        frames.push(run),
    );
    vi.stubGlobal("cancelAnimationFrame", () => (frames = []));
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

describe("AudioClock", () => {
    it("shows the paused time, else the selected page's end", () => {
        const { container, rerender } = render(
            <AudioClock pausedSeconds={61.25} />,
        );
        expect(clockOf(container).textContent).toBe("01:01.250");
        rerender(<AudioClock />);
        expect(clockOf(container).textContent).toBe("00:06.000");
    });

    it("shows the time playing on every frame, and the paused time after", () => {
        state.isPlaying = true;
        state.position = 1;
        const { container, rerender } = render(
            <AudioClock pausedSeconds={9} />,
        );
        const clock = clockOf(container);
        expect(clock.textContent).toBe("00:01.000");
        frame(1.017);
        expect(clock.textContent).toBe("00:01.016");
        frame(59.999);
        expect(clock.textContent).toBe("00:59.999");
        state.isPlaying = false;
        rerender(<AudioClock pausedSeconds={9} />);
        expect(clock.textContent).toBe("00:09.000");
        expect(frames).toHaveLength(0);
    });

    it("keeps room for as many digits as it shows", () => {
        state.isPlaying = true;
        state.position = 5999.5;
        const { container } = render(<AudioClock />);
        const clock = clockOf(container);
        expect(clock.dataset.room).toBe("00:00.000");
        frame(6000);
        expect(clock.textContent).toBe("100:00.000");
        expect(clock.dataset.room).toBe("000:00.000");
    });
});
