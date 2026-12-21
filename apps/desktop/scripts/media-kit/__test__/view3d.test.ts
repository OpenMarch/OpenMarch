import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { waitForRest, waitForScene } from "../view3d.mjs";
import { recordedWindow } from "./recordedWindow";

/**
 * A 3D View window whose functions run here: `drawing(frame)` says whether a frame draws, and
 * `settledAt` is the frame its scene finishes loading on.
 */
function fakeView({
    drawing,
    settledAt = 0,
}: {
    drawing: (frame: number) => boolean;
    settledAt?: number;
}) {
    document.body.innerHTML = `<div data-testid="view3d-scene" data-kit="stadium"></div>`;
    const scene = document.querySelector<HTMLElement>("div")!;
    const clock = {
        draws: 0,
        frames: 0,
        held: false,
        get holding() {
            return this.held;
        },
        set: () => {},
        holdFrames: () => void (clock.held = true),
        release: () => void (clock.held = false),
        frame: async () => {
            clock.frames++;
            if (drawing(clock.frames)) clock.draws += 60;
            scene.dataset.sceneSettled = String(clock.frames >= settledAt);
        },
    };
    (window as any).__whatsNewClock = clock;
    return {
        scene,
        clock,
        view: {
            evaluate: async (fn: (arg?: unknown) => unknown, arg?: unknown) =>
                fn(arg),
        },
    };
}

/**
 * A 3D View drawn in software, 4 s a frame, on the recorder's real clock and held frames. It
 * follows the app's draw rules (DrawWhenNeeded.tsx): a change keeps it drawing, and redrawing
 * shadows, for 200 ms. Each of its `changes` lands `delayMs` after a frame, as the app's loading
 * stages do (`afterNextPaint` in Scene.tsx, `nextFrame` in precompile.ts).
 */
function softwareView({
    changes,
    delayMs,
    awakeMs = 200,
}: {
    changes: number;
    delayMs: number;
    awakeMs?: number;
}) {
    document.body.innerHTML = `<div data-testid="view3d-scene"></div>`;
    const scene = document.querySelector<HTMLElement>("div")!;
    const { window: page, clock, display } = recordedWindow();
    const gl = new page.WebGL2RenderingContext();
    const app = { casters: 0, casterShadows: 0, frames: 0, aheadMs: -Infinity };
    let awakeUntil = 0;
    let shadowsUntil = 0;
    let asked = false;
    const draw = () => {
        asked = false;
        const now = page.performance.now();
        if (now < shadowsUntil) app.casterShadows = app.casters;
        gl.drawElements();
        app.frames++;
        app.aheadMs = Math.max(
            app.aheadMs,
            page.performance.timeOrigin + now - Date.now(),
        );
        if (now < awakeUntil) invalidate();
    };
    const invalidate = () => {
        if (!asked) page.requestAnimationFrame(draw);
        asked = true;
    };
    const load = () =>
        page.requestAnimationFrame(() =>
            setTimeout(() => {
                app.casters++;
                const now = page.performance.now();
                shadowsUntil = now + 200;
                awakeUntil = now + awakeMs;
                invalidate();
                if (app.casters < changes) load();
                else scene.dataset.sceneSettled = "true";
            }, delayMs),
        );
    // A display frame that draws the scene holds the next one up
    const show = () => {
        const { draws } = clock;
        display();
        setTimeout(show, clock.draws > draws ? 4000 : 16);
    };
    show();
    invalidate();
    load();
    (window as any).__whatsNewClock = clock;
    return {
        app,
        view: {
            evaluate: async (fn: (arg?: unknown) => unknown, arg?: unknown) =>
                fn(arg),
        },
    };
}

describe("waits for a recorded 3D View", () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => {
        vi.useRealTimers();
        delete (window as any).__whatsNewClock;
    });

    /** Runs `wait` for `ms`; whether it finished. */
    const finishesWithin = async (wait: Promise<unknown>, ms: number) => {
        let done = false;
        void wait.then(() => (done = true));
        await vi.advanceTimersByTimeAsync(ms);
        return done;
    };

    it("waits past the last stage for the draws still to come", async () => {
        const { view, clock } = fakeView({
            drawing: (frame) => frame <= 40,
            settledAt: 10,
        });
        const wait = waitForScene(view);
        // 40 frames, at least 50 ms apart
        expect(await finishesWithin(wait, 2000)).toBe(false);
        expect(clock.held).toBe(true);
        expect(await finishesWithin(wait, 1500)).toBe(true);
        expect(clock.held).toBe(false);
    });

    it("isn't fooled by a quiet spell while the scene loads", async () => {
        const { view } = fakeView({ drawing: () => false, settledAt: 100 });
        const wait = waitForScene(view);
        expect(await finishesWithin(wait, 4500)).toBe(false);
        expect(await finishesWithin(wait, 2000)).toBe(true);
    });

    it("waits for the venue asked for, not the one it's replacing", async () => {
        const { view, scene } = fakeView({ drawing: () => false });
        const wait = waitForScene(view, { kit: "arena" });
        expect(await finishesWithin(wait, 5000)).toBe(false);
        scene.dataset.kit = "arena";
        expect(await finishesWithin(wait, 2000)).toBe(true);
    });

    it.each([
        ["as soon as the frame has drawn", 0],
        ["while a slow frame is still drawing", 2000],
        ["between two frames", 6000],
    ])("shows a change that lands %s with its shadows", async (_, delayMs) => {
        const { view, app } = softwareView({ changes: 5, delayMs });
        const wait = waitForScene(view);
        await vi.advanceTimersByTimeAsync(400_000);
        await wait;
        expect(app.casters).toBe(5);
        expect(app.casterShadows).toBe(5);
    });

    it("counts every slow frame, so what draws for a while after a change soon ends", async () => {
        const { view, app } = softwareView({
            changes: 1,
            delayMs: 0,
            awakeMs: 12_000,
        });
        const wait = waitForScene(view);
        await vi.advanceTimersByTimeAsync(200_000);
        await wait;
        // 12 s of drawing at 4 s a frame, not at 150 ms a frame (80 of them)
        expect(app.frames).toBeLessThan(10);
        expect(app.aheadMs).toBeLessThanOrEqual(0);
    });

    it("gives up on a scene that never loads, and lets its frames go", async () => {
        const { view, clock } = fakeView({
            drawing: () => true,
            settledAt: Infinity,
        });
        const wait = expect(waitForScene(view, { minutes: 1 })).rejects.toThrow(
            "still loading after 1 minutes",
        );
        await vi.advanceTimersByTimeAsync(62_000);
        await wait;
        expect(clock.held).toBe(false);
    });

    it("rests once a second passes with no draw, at the display's own pace", async () => {
        const { view, clock } = fakeView({ drawing: () => false });
        const drawing = setInterval(() => (clock.draws += 60), 300);
        const wait = waitForRest(view);
        expect(await finishesWithin(wait, 5000)).toBe(false);
        expect(clock.held).toBe(false);
        clearInterval(drawing);
        expect(await finishesWithin(wait, 1500)).toBe(true);
    });
    it("won't wait for rest while frames are held: none would come", async () => {
        const { view, clock } = fakeView({ drawing: () => false });
        clock.holdFrames();
        let failure = "";
        waitForRest(view).catch((error) => (failure = error.message));
        await vi.advanceTimersByTimeAsync(0);
        expect(failure).toContain("frames are held");
    });

    it("leaves a shard time for its other shots when no scene in it loads", async () => {
        const { view } = fakeView({
            drawing: () => true,
            settledAt: Infinity,
        });
        let failed = false;
        waitForScene(view).catch(() => (failed = true));
        // Four to a shard, of the 65 minutes its recording has (docs-media.yaml)
        await vi.advanceTimersByTimeAsync((65 / 2 / 4) * 60_000);
        expect(failed).toBe(true);
    });
});
