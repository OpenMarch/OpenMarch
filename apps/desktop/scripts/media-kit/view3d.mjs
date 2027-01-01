// Waits for a 3D View window being recorded. Imports nothing: the shot files use it, and
// refresh.mjs loads those to plan without the app's dependencies installed.

/** How long the view must draw nothing to count as at rest (ms). */
const REST_MS = 1000;
/**
 * The most the clock moves from one frame having run to the next (ms). Under the shortest time the
 * app keeps redrawing shadows after a change (200 ms): if that ran out before the next frame, a
 * new venue would be drawn without its shadow map, and everything lit would be missing.
 */
const MAX_GAP_MS = 150;

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Waits for the 3D View to load its whole scene (venue, crowd, field detail, marchers) and stop
 * drawing. With `kit`, waits for that venue to be the one it shows. Throws after `minutes`.
 *
 * Drawn in software, one frame takes 1 to 6 seconds, and while it loads the view asks for another
 * after every step (each part of the venue, each direction change it builds, about 25 ms of
 * work). Drawn at every chance, it spends nearly all its time drawing: loading outlasted every
 * wait, and a click, which needs several frames, ran out of time (timeline#1206). So this holds
 * its frames (page-setup.mjs) and lets one through at a time, with twice as long between them for
 * the work.
 *
 * The clock counts the frames, or what the app draws for a few seconds after a change would take
 * minutes, but little of the time between (`MAX_GAP_MS`). A frame's time is counted one frame
 * late, at the moment the next one has run its callbacks. Counted when it ends, it would pass
 * over a change that landed while it was still drawing, whose shadows would never be drawn.
 */
export async function waitForScene(view, { kit, minutes = 8 } = {}) {
    const end = Date.now() + minutes * 60_000;
    let clockMs = Date.now();
    let drawnAt = clockMs;
    // The last frame's time, not yet on the clock
    let owedMs = 0;
    let quietFrom = null;
    await view.evaluate((ms) => {
        window.__whatsNewClock.set(ms);
        window.__whatsNewClock.holdFrames();
    }, clockMs);
    try {
        for (;;) {
            // Never ahead of real time, which it goes back to at the end
            const now = Date.now();
            clockMs += Math.min(MAX_GAP_MS, now - drawnAt);
            const { drew, loaded, tookMs } = await view.evaluate(
                async ([ms, thenMs, venue]) => {
                    const clock = window.__whatsNewClock;
                    const { draws } = clock;
                    const start = Date.now();
                    clock.set(ms);
                    await clock.frame(thenMs);
                    const scene = document.querySelector(
                        '[data-testid="view3d-scene"]',
                    );
                    return {
                        tookMs: Date.now() - start,
                        drew: clock.draws > draws,
                        loaded:
                            scene?.dataset.sceneSettled === "true" &&
                            (!venue || scene.dataset.kit === venue),
                    };
                },
                [clockMs, clockMs + owedMs, kit],
            );
            clockMs += owedMs;
            owedMs = tookMs;
            drawnAt = Date.now();
            if (drew || !loaded) quietFrom = null;
            else quietFrom ??= drawnAt;
            if (quietFrom !== null && drawnAt - quietFrom >= REST_MS) break;
            if (drawnAt > end)
                throw new Error(
                    `the 3D View was still loading after ${minutes} minutes`,
                );
            await pause(Math.min(3000, Math.max(50, 2 * tookMs)));
        }
    } finally {
        await view.evaluate(() => window.__whatsNewClock.release());
    }
}

/**
 * Waits for the 3D View to stop drawing: the camera has arrived, the last change is on screen.
 * Throws after `minutes`, or at once if the view's frames are held, when none would come.
 */
export async function waitForRest(view, { minutes = 5 } = {}) {
    const end = Date.now() + minutes * 60_000;
    if (await view.evaluate(() => window.__whatsNewClock.holding))
        throw new Error("the 3D View's frames are held: it can't come to rest");
    let last = null;
    let quietFrom = Date.now();
    for (;;) {
        // Two frames, so one that was asked for has been drawn and counts
        const draws = await view.evaluate(
            () =>
                new Promise((resolve) =>
                    requestAnimationFrame(() =>
                        requestAnimationFrame(() =>
                            resolve(window.__whatsNewClock.draws),
                        ),
                    ),
                ),
        );
        const now = Date.now();
        if (draws !== last) quietFrom = now;
        last = draws;
        if (now - quietFrom >= REST_MS) return;
        if (now > end)
            throw new Error(
                `the 3D View was still drawing after ${minutes} minutes`,
            );
        await pause(100);
    }
}
