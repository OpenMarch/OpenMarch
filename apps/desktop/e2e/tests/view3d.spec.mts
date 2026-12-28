/* eslint-disable no-console */
/**
 * 3D View end to end (ADR 0010 Verification, docs/3d P4.3): open the window
 * from the editor; play, pause and seek in the editor and check the window's
 * show time follows within 50 ms; step and play from the window's buttons
 * and keys; change the venue from the window's settings panel, undo and redo
 * it in the editor, and check it persists after reopening the show; and
 * check the window makes no network requests.
 *
 * Headless CI may have no WebGL. The window then shows a fallback message
 * instead of the scene, so the sync and venue checks read the overlay's DOM
 * (the readout and the settings panel's venue and lighting pickers), and the
 * scene wrapper's `data-kit` / `data-lighting` are checked only when WebGL is
 * available. WebGL drawn in software still draws the scene, at low quality,
 * with a notice that says so.
 */
import { test } from "../fixtures.mjs";
import { expect, type Page } from "playwright/test";
import type { ElectronApplication } from "playwright";
import { seedShowSql } from "../browser/seed.mjs";
import { selectTimelinePage as selectPage } from "../utils/timeline.mjs";

/** The largest difference allowed between the window's and the editor's show time. */
const SYNC_TOLERANCE_MS = 50;
/**
 * The same with the windows' own times off, measured by when messages reach
 * main and the window, which a busy machine delays.
 */
const TIMES_OFF_TOLERANCE_MS = 400;
/**
 * How much longer than the median frame any one animation-frame gap may run
 * during playback (ms). The budget is
 * `Math.max(MIN_FRAME_GAP_BUDGET_MS, medianGap + FRAME_GAP_HEADROOM_MS)`, so it
 * follows slow software-WebGL (`llvmpipe`) frames, whose spread above the median
 * was under 200 ms in local runs, while a mid-playback stage mount (400 ms to
 * several seconds on top of a frame) fails.
 */
const FRAME_GAP_HEADROOM_MS = 250;
/** Floor for the frame-gap budget, for fast hardware where the median is tiny. */
const MIN_FRAME_GAP_BUDGET_MS = 300;
/** A gap this far above the median prints the stage marks for diagnosis. */
const STAGE_MARK_GAP_MS = 200;
/** The editor's timeline clock, `MM:SS.mmm`. */
const EDITOR_CLOCK_PATTERN = /^\d{2}:\d{2}\.\d{3}$/;

/** Protocols that never leave the machine. */
const LOCAL_PROTOCOLS = [
    // The app's own files (electron/main/appProtocol.ts)
    "app://openmarch/",
    "file:",
    "devtools:",
    "data:",
    "blob:",
    "chrome:",
    "chrome-extension:",
    "about:",
];
const isLocalUrl = (url: string) =>
    LOCAL_PROTOCOLS.some((protocol) => url.startsWith(protocol));

/** `MM:SS.mmm` to milliseconds. */
function parseEditorClock(text: string): number {
    const [minutes, seconds] = text.split(":");
    return Math.round((Number(minutes) * 60 + Number(seconds)) * 1000);
}

interface EditorSample {
    showMs: number;
    wallMs: number;
}

/**
 * The editor's clock text and the wall time it was read at. Reads after the
 * clock's animation frame and React's render of it, so the text is at most a
 * few milliseconds old.
 */
async function sampleEditor(editor: Page): Promise<EditorSample> {
    const sample = await editor.evaluate(async (pattern) => {
        await new Promise<void>((resolve) =>
            requestAnimationFrame(() => resolve()),
        );
        // React renders the clock's state update in a message task queued
        // during that frame; this one runs after it.
        await new Promise<void>((resolve) => {
            const channel = new MessageChannel();
            channel.port1.onmessage = () => resolve();
            channel.port2.postMessage(null);
        });
        const regex = new RegExp(pattern);
        const clock = [...document.querySelectorAll("span")].find((span) =>
            regex.test(span.textContent ?? ""),
        );
        return {
            text: clock?.textContent ?? null,
            wallMs: Date.now(),
        };
    }, EDITOR_CLOCK_PATTERN.source);
    if (!sample.text) throw new Error("The editor's timeline clock is missing");
    return { showMs: parseEditorClock(sample.text), wallMs: sample.wallMs };
}

interface WindowSample extends EditorSample {
    /** Wall time stamped by Readout beside `data-show-ms`, for true clock sync. */
    readWallMs: number;
}

/**
 * The window's show time and Readout's own wall timestamp in the same
 * animation frame. Using `readWallMs` measures true clock sync while
 * `startFrameGapMonitor` / `stopFrameGapMonitor` catches main-thread stalls
 * across the entire playback window (including timer/promise work and gaps
 * between samples).
 */
async function sampleWindow(view3d: Page): Promise<WindowSample> {
    return view3d.evaluate(async () => {
        await new Promise<void>((resolve) =>
            requestAnimationFrame(() => resolve()),
        );
        const el = document.querySelector<HTMLElement>(
            '[data-testid="view3d-show-time"]',
        );
        return {
            showMs: Number(el?.dataset.showMs ?? NaN),
            wallMs: Date.now(),
            readWallMs: Number(el?.dataset.wallMs ?? NaN),
        };
    });
}

interface FrameGapTracker {
    active: boolean;
    raf: number;
    last: number;
    gaps: number[];
}

/** Starts recording every continuous `requestAnimationFrame` gap in `view3d`. */
async function startFrameGapMonitor(view3d: Page): Promise<void> {
    await view3d.evaluate(() => {
        const host = window as unknown as {
            __view3dFrameTracker?: FrameGapTracker;
        };
        if (host.__view3dFrameTracker) {
            host.__view3dFrameTracker.active = false;
            cancelAnimationFrame(host.__view3dFrameTracker.raf);
        }
        const tracker: FrameGapTracker = {
            active: true,
            raf: 0,
            last: performance.now(),
            gaps: [],
        };
        host.__view3dFrameTracker = tracker;
        const tick = () => {
            if (!tracker.active) return;
            const now = performance.now();
            tracker.gaps.push(now - tracker.last);
            tracker.last = now;
            tracker.raf = requestAnimationFrame(tick);
        };
        tracker.raf = requestAnimationFrame(tick);
    });
}

/** Stops the frame-gap monitor and returns every recorded rAF interval (ms). */
async function stopFrameGapMonitor(view3d: Page): Promise<number[]> {
    return view3d.evaluate(() => {
        const host = window as unknown as {
            __view3dFrameTracker?: FrameGapTracker;
        };
        const tracker = host.__view3dFrameTracker;
        if (!tracker) return [];
        tracker.active = false;
        cancelAnimationFrame(tracker.raf);
        return tracker.gaps;
    });
}

/** Formats `view3d:*` performance marks from the 3D window for diagnostics. */
async function view3dStageMarks(view3d: Page): Promise<string> {
    const marks = await view3d.evaluate(() =>
        performance
            .getEntriesByType("mark")
            .filter((m) => m.name.startsWith("view3d:"))
            .map((m) => `${m.name}@${Math.round(m.startTime)}ms`),
    );
    return marks.join(", ") || "(none)";
}

/**
 * Samples the 3D View window while playback runs, checking true clock sync
 * (against Readout's own wall timestamp) and continuous animation-frame gaps
 * across the entire playback window separately. Prints stage marks when any
 * frame gap runs more than `STAGE_MARK_GAP_MS` over the median.
 */
async function expectPlaybackSyncAndSmoothFrames(
    app: ElectronApplication,
    editor: Page,
    view3d: Page,
    testInfo: { annotations: { type: string; description?: string }[] },
    options: {
        count: number;
        minBracketed: number;
        minAdvanceMs: number;
        label: string;
    },
): Promise<void> {
    await startFrameGapMonitor(view3d);
    const samples: WindowSample[] = [];
    for (let i = 0; i < options.count; i++) {
        samples.push(await sampleWindow(view3d));
        await editor.waitForTimeout(150);
    }
    const frameGaps = await stopFrameGapMonitor(view3d);
    // The next heartbeat brackets the last samples.
    await editor.waitForTimeout(1200);
    const clocks = await editorClocks(app);
    for (const sample of samples) {
        expect(Number.isFinite(sample.readWallMs)).toBe(true);
    }
    const errors = samples.flatMap((sample) => {
        const expected = editorShowMsAt(clocks, sample.readWallMs);
        return expected === null ? [] : [sample.showMs - expected];
    });
    const rounded = errors.map((e) => Math.round(e * 10) / 10);
    const sortedGaps = [...frameGaps].sort((a, b) => a - b);
    const maxGapMs =
        sortedGaps.length > 0
            ? Math.round(sortedGaps[sortedGaps.length - 1] * 10) / 10
            : 0;
    const medianGapMs =
        sortedGaps.length > 0
            ? Math.round(sortedGaps[Math.floor(sortedGaps.length / 2)] * 10) /
              10
            : 0;
    const gapBudgetMs = Math.max(
        MIN_FRAME_GAP_BUDGET_MS,
        medianGapMs + FRAME_GAP_HEADROOM_MS,
    );
    const topGaps = [...sortedGaps]
        .reverse()
        .slice(0, 5)
        .map((g) => Math.round(g * 10) / 10);
    console.log(
        `3D View ${options.label} sync error (ms):`,
        rounded.join(", "),
    );
    console.log(
        `3D View ${options.label} frame gap (ms): max=${maxGapMs}, median=${medianGapMs}, budget=${Math.round(gapBudgetMs)} (top 5: ${topGaps.join(", ")})`,
    );
    if (maxGapMs > medianGapMs + STAGE_MARK_GAP_MS) {
        console.log("3D View stage marks:", await view3dStageMarks(view3d));
    }
    testInfo.annotations.push(
        {
            type: `${options.label} sync error (ms)`,
            description: rounded.join(", "),
        },
        {
            type: `${options.label} frame gap (ms)`,
            description: `max=${maxGapMs}, median=${medianGapMs} (top 5: ${topGaps.join(", ")})`,
        },
    );
    expect(errors.length).toBeGreaterThanOrEqual(options.minBracketed);
    for (const error of errors) {
        expect(Math.abs(error)).toBeLessThanOrEqual(SYNC_TOLERANCE_MS);
    }
    expect(frameGaps.length).toBeGreaterThanOrEqual(5);
    expect(maxGapMs).toBeLessThanOrEqual(gapBudgetMs);
    expect(samples[samples.length - 1].showMs).toBeGreaterThan(
        samples[0].showMs + options.minAdvanceMs,
    );
}

interface EditorClock {
    playing: boolean;
    anchorShowMs: number;
    anchorWallMs: number;
    /** When it reached main, on main's own system clock. */
    receivedWallMs: number;
}

/** What the spec records in main, kept on Electron's `app` object. */
interface MainRecorder {
    __view3dE2eClocks?: EditorClock[];
    __view3dE2eRequests?: { url: string; webContentsId?: number }[];
    __view3dE2eIds?: number[];
}

/**
 * Records every clock the editor publishes, as main receives it. Each one is
 * the editor's own playback position (`anchorShowMs`) at a wall time
 * (`anchorWallMs`), which makes it the reference for the window's show time.
 */
async function recordEditorClocks(app: ElectronApplication) {
    await app.evaluate((electron) => {
        const store = electron.app as unknown as MainRecorder;
        store.__view3dE2eClocks = [];
        electron.ipcMain.on("view3d:clock", (_event, clock: EditorClock) => {
            store.__view3dE2eClocks!.push({
                ...clock,
                receivedWallMs: Date.now(),
            });
        });
    });
}

async function editorClocks(app: ElectronApplication): Promise<EditorClock[]> {
    return app.evaluate(
        (electron) =>
            (electron.app as unknown as MainRecorder).__view3dE2eClocks ?? [],
    );
}

/**
 * The editor's show time at `wallMs`, interpolated between the two playing
 * clocks the editor published around it (it re-sends one every second), or
 * null if `wallMs` isn't between two playing clocks. `stamp` picks whose time
 * the clocks are placed at: the editor's, or main's.
 */
function editorShowMsAt(
    clocks: readonly EditorClock[],
    wallMs: number,
    stamp: "anchorWallMs" | "receivedWallMs" = "anchorWallMs",
): number | null {
    for (let i = 0; i + 1 < clocks.length; i++) {
        const a = clocks[i];
        const b = clocks[i + 1];
        if (!a.playing || !b.playing) continue;
        if (a[stamp] <= wallMs && wallMs < b[stamp]) {
            const t = (wallMs - a[stamp]) / (b[stamp] - a[stamp]);
            return a.anchorShowMs + t * (b.anchorShowMs - a.anchorShowMs);
        }
    }
    return null;
}

/**
 * Plays with the editor's own times off by `offMs`, and checks the window still
 * follows. The reference is when each clock reached main, on main's system
 * clock: the check above goes by times the two windows took themselves, so it
 * can't see them disagree (#1338).
 */
async function expectSyncWithEditorTimesOff(
    app: ElectronApplication,
    editor: Page,
    view3d: Page,
    offMs: { pageStart?: number; systemClock?: number },
) {
    await editor.evaluate(({ pageStart = 0, systemClock = 0 }) => {
        const { timeOrigin } = performance;
        const now = Date.now.bind(Date);
        // What a sleep does to a page that was open through it
        Object.defineProperty(performance, "timeOrigin", {
            configurable: true,
            get: () => timeOrigin + pageStart,
        });
        // What a clock correction does until every window has read it
        Date.now = () => now() + systemClock;
        (window as unknown as { __restoreTimes: () => void }).__restoreTimes =
            () => {
                Reflect.deleteProperty(performance, "timeOrigin");
                Date.now = now;
            };
    }, offMs);
    const readout = view3d.getByTestId("view3d-sync-readout");
    await editor.getByTestId("timeline-play").click();
    await expect(readout).toHaveAttribute("data-playing", "true");
    const samples: WindowSample[] = [];
    for (let i = 0; i < 8; i++) {
        samples.push(await sampleWindow(view3d));
        await editor.waitForTimeout(150);
    }
    // The next heartbeat brackets the last samples.
    await editor.waitForTimeout(1200);
    const clocks = await editorClocks(app);
    await editor.getByTestId("timeline-play").click();
    await expect(readout).toHaveAttribute("data-playing", "false");
    await editor.evaluate(() =>
        (window as unknown as { __restoreTimes: () => void }).__restoreTimes(),
    );
    const errors = samples.flatMap((sample) => {
        const expected = editorShowMsAt(
            clocks,
            sample.readWallMs,
            "receivedWallMs",
        );
        return expected === null ? [] : [Math.round(sample.showMs - expected)];
    });
    console.log(
        `3D View sync error with the editor's times off by ${JSON.stringify(offMs)} (ms):`,
        errors.join(", "),
    );
    expect(errors.length).toBeGreaterThanOrEqual(4);
    for (const error of errors)
        expect(Math.abs(error)).toBeLessThanOrEqual(TIMES_OFF_TOLERANCE_MS);
    // A readout that stopped would keep matching the moment it stopped at
    expect(samples[samples.length - 1].showMs).toBeGreaterThan(
        samples[0].showMs + 500,
    );
}

/** Paused: the window's show time equals the editor's clock. */
async function expectPausedInSync(editor: Page, view3d: Page) {
    await expect(view3d.getByTestId("view3d-sync-readout")).toHaveAttribute(
        "data-playing",
        "false",
    );
    await expect
        .poll(
            async () => {
                const [ed, win] = await Promise.all([
                    sampleEditor(editor),
                    sampleWindow(view3d),
                ]);
                // The editor's clock truncates to whole ms; the window rounds.
                return Math.abs(win.showMs - ed.showMs);
            },
            { message: "paused show time matches the editor's clock" },
        )
        .toBeLessThanOrEqual(1);
}

/** The window's readout shows `pageName` as the selected page. */
async function expectWindowPage(view3d: Page, pageName: string) {
    const readout = view3d.getByTestId("view3d-sync-readout");
    const selected = view3d.getByTestId("view3d-selected-page");
    await expect(selected).toHaveText(`Page ${pageName}`);
    const selectedId = await readout.getAttribute("data-selected-page-id");
    expect(selectedId).toBeTruthy();
    await expect(selected).toHaveAttribute("data-page-id", selectedId!);
}

/**
 * Records every request main sees, with the web contents that made it.
 * Installed before the window opens, so it covers the window's first load.
 */
async function recordRequests(app: ElectronApplication) {
    await app.evaluate((electron) => {
        const store = electron.app as unknown as MainRecorder;
        store.__view3dE2eRequests = [];
        electron.session.defaultSession.webRequest.onBeforeRequest(
            (details, callback) => {
                store.__view3dE2eRequests!.push({
                    url: details.url,
                    webContentsId: details.webContentsId,
                });
                callback({});
            },
        );
    });
}

/** Remembers the open 3D View window's web contents, so its requests count after it closes. */
async function rememberView3dWindow(app: ElectronApplication) {
    await app.evaluate((electron) => {
        const store = electron.app as unknown as MainRecorder;
        const ids = electron.BrowserWindow.getAllWindows()
            .filter((w) => w.webContents.getURL().includes("view=3d"))
            .map((w) => w.webContents.id);
        store.__view3dE2eIds = [...(store.__view3dE2eIds ?? []), ...ids];
    });
}

/** Requests main saw from the 3D View windows' web contents. */
async function view3dRequests(app: ElectronApplication): Promise<string[]> {
    return app.evaluate((electron) => {
        const store = electron.app as unknown as MainRecorder;
        const ids = new Set(store.__view3dE2eIds ?? []);
        return (store.__view3dE2eRequests ?? [])
            .filter((r) => r.webContentsId && ids.has(r.webContentsId))
            .map((r) => r.url);
    });
}

/** Opens the 3D View from the button beside the workspace switch and returns its page. */
async function openView3d(
    app: ElectronApplication,
    editor: Page,
    networkUrls: string[],
): Promise<Page> {
    const opened = app.waitForEvent("window");
    await editor.getByTestId("open-view3d").click();
    const view3d = await opened;
    view3d.on("request", (request) => {
        if (!isLocalUrl(request.url())) networkUrls.push(request.url());
    });
    await view3d.waitForLoadState();
    expect(view3d.url()).toContain("view=3d");
    await rememberView3dWindow(app);
    await expect(view3d.getByTestId("view3d-overlay")).toBeVisible({
        timeout: 20_000,
    });
    // The venue and lighting pickers live in the settings panel.
    await view3d.getByTestId("view3d-settings-button").click();
    await expect(view3d.getByTestId("view3d-settings")).toBeVisible();
    return view3d;
}

/** The active option's value in one of the overlay's segmented pickers. */
async function pickerValue(view3d: Page, testId: string) {
    const active = view3d.getByTestId(testId).locator('[data-state="on"]');
    await expect(active).toHaveCount(1);
    return active.getAttribute("data-value");
}

/**
 * How long a venue or lighting change may take to show in the window. Each change rebuilds the
 * scene, and with software WebGL (CI) that stalls the window, and the editor with it, for up to
 * about 5 s: the default 5 s timeout made this spec flaky.
 */
const VENUE_SWITCH_TIMEOUT_MS = 20_000;

async function expectVenue(
    view3d: Page,
    kit: string,
    lighting: string,
    webgl: boolean,
) {
    const venue = view3d.getByTestId("view3d-venue-picker");
    const light = view3d.getByTestId("view3d-lighting-picker");
    await expect(venue.locator(`[data-value="${kit}"]`)).toHaveAttribute(
        "data-state",
        "on",
        { timeout: VENUE_SWITCH_TIMEOUT_MS },
    );
    await expect(light.locator(`[data-value="${lighting}"]`)).toHaveAttribute(
        "data-state",
        "on",
        { timeout: VENUE_SWITCH_TIMEOUT_MS },
    );
    if (webgl) {
        // The scene reports the kit and lighting it actually built.
        const scene = view3d.getByTestId("view3d-scene");
        await expect(scene).toHaveAttribute("data-kit", kit, {
            timeout: VENUE_SWITCH_TIMEOUT_MS,
        });
        await expect(scene).toHaveAttribute("data-lighting", lighting);
    }
}

/**
 * What draws WebGL in the window: none (no scene), software (the scene at
 * low quality) or hardware. Mirrors `classifyGlRenderer` in `src/field/fieldQuality.ts`; the spec can't
 * import it, as Playwright loads app sources as CommonJS.
 */
type GlKind = "hardware" | "software" | "none";
const SOFTWARE_RENDERERS = /swiftshader|llvmpipe|softpipe|basic render/i;
async function glKind(view3d: Page): Promise<GlKind> {
    const renderer = await view3d.evaluate(() => {
        const canvas = document.createElement("canvas");
        const gl = (canvas.getContext("webgl2") ??
            canvas.getContext("webgl")) as WebGLRenderingContext | null;
        if (!gl) return null;
        const debug = gl.getExtension("WEBGL_debug_renderer_info");
        return String(
            gl.getParameter(
                debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER,
            ),
        );
    });
    if (renderer === null) return "none";
    return SOFTWARE_RENDERERS.test(renderer) ? "software" : "hardware";
}

// eslint-disable-next-line max-lines-per-function
// Music and pages 1-3 (eight counts each), built before the app opens.
test.use({
    seedSql: seedShowSql({
        beats: 40,
        measureStarts: Array.from({ length: 10 }, (_, i) => i * 4 + 1),
        pageStarts: [1, 9, 17],
    }),
});

test("3D View follows the editor and saves the venue", async ({
    electronApp,
}, testInfo) => {
    test.setTimeout(240_000);
    const { app, page: editor, databasePath } = electronApp;
    const networkUrls: string[] = [];
    await recordRequests(app);
    await recordEditorClocks(app);

    // Wide enough that the timeline's transport shows its clock, which a
    // narrow window folds into its "More controls" menu.
    await app.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()[0]?.setBounds({
            x: 0,
            y: 0,
            width: 1600,
            height: 1000,
        });
    });

    // A show with several pages (seeded above).
    await expect(editor.getByTestId("timeline-page-ruler")).toBeVisible({
        timeout: 20_000,
    });
    for (const name of ["1", "2", "3"])
        await expect(
            editor
                .getByTestId("timeline-page-ruler")
                .getByRole("button", { name: `Page ${name}`, exact: true }),
        ).toBeVisible();

    // Open the window from the editor.
    let view3d = await openView3d(app, editor, networkUrls);
    const kind = await glKind(view3d);
    const webgl = kind !== "none";
    console.log(`3D View WebGL: ${kind}`);
    testInfo.annotations.push({
        type: "webgl",
        description: webgl ? kind : `${kind} (fallback shown)`,
    });
    if (!webgl) {
        await expect(
            view3d.getByText("3D View needs WebGL", { exact: false }),
        ).toBeVisible();
    } else if (kind === "software") {
        // Drawn on the CPU: low quality, and the window says so.
        await expect(
            view3d.getByTestId("view3d-quality-notice"),
        ).toHaveAttribute("data-reason", "software");
        await expect(view3d.getByTestId("view3d-scene")).toHaveAttribute(
            "data-quality",
            "low",
            { timeout: 60_000 },
        );
    }

    if (webgl) {
        // Wait for progressive launch stages to settle before running the
        // steady-state seek and playback sync checks; immediate Play during
        // load is covered by its own test below.
        await expect(view3d.getByTestId("view3d-scene")).toHaveAttribute(
            "data-scene-settled",
            "true",
            { timeout: 60_000 },
        );
    }

    // Seek: selecting pages moves the window to that page's set, exactly.
    await selectPage(editor, "3");
    await expectWindowPage(view3d, "3");
    await expectPausedInSync(editor, view3d);
    await selectPage(editor, "1");
    await expectWindowPage(view3d, "1");
    await expectPausedInSync(editor, view3d);
    await editor.getByTestId("timeline-initial-page").click();
    await expectWindowPage(view3d, "0");
    await expectPausedInSync(editor, view3d);

    // Play: the window's clock runs with the editor's.
    await editor.getByTestId("timeline-play").click();
    await expect(view3d.getByTestId("view3d-sync-readout")).toHaveAttribute(
        "data-playing",
        "true",
    );
    // Sample the window's show time for a few seconds of playback, and
    // compare each sample with the editor's playback position at Readout's
    // own wall timestamp, interpolated between the clocks the editor
    // published around it. Frame render duration is checked separately so a
    // render stall is reported distinctly from clock drift.
    await expectPlaybackSyncAndSmoothFrames(app, editor, view3d, testInfo, {
        count: 24,
        minBracketed: 15,
        minAdvanceMs: 2000,
        label: "while playing",
    });

    // Pause: the window holds where the editor holds.
    await editor.getByTestId("timeline-play").click();
    await expectPausedInSync(editor, view3d);

    // The editor open through a short or a long sleep, and system times apart.
    for (const offMs of [
        { pageStart: -1500 },
        { pageStart: -7_200_000 },
        { systemClock: -7_200_000 },
    ])
        await expectSyncWithEditorTimesOff(app, editor, view3d, offMs);
    await expectPausedInSync(editor, view3d);

    // Seek again after playing.
    await selectPage(editor, "2");
    await expectWindowPage(view3d, "2");
    await expectPausedInSync(editor, view3d);

    // Playback from the window: its buttons and the editor's shortcuts run
    // the editor's own actions, and the window follows the result.
    await view3d.getByTestId("view3d-next").click();
    await expectWindowPage(view3d, "3");
    // As in the editor, Next stays enabled at the last page and does nothing
    await view3d.getByTestId("view3d-next").click();
    await expectWindowPage(view3d, "3");
    await view3d.getByTestId("view3d-previous").click();
    await expectWindowPage(view3d, "2");
    await view3d.keyboard.press("Alt+KeyQ");
    await expectWindowPage(view3d, "0");
    await view3d.keyboard.press("Alt+KeyE");
    await expectWindowPage(view3d, "3");
    await view3d.keyboard.press("KeyQ");
    await expectWindowPage(view3d, "2");
    await expectPausedInSync(editor, view3d);
    // Space plays and pauses, even with a window button focused.
    await view3d.keyboard.press("Space");
    await expect(view3d.getByTestId("view3d-sync-readout")).toHaveAttribute(
        "data-playing",
        "true",
    );
    await view3d.keyboard.press("Space");
    await expectPausedInSync(editor, view3d);
    await selectPage(editor, "2");
    await expectWindowPage(view3d, "2");

    // 3D View settings: the show's tabs, then this computer's Preferences.
    await view3d.getByTestId("view3d-settings-tab-preferences").click();
    await expect(view3d.getByTestId("view3d-quality-picker")).toBeVisible();
    await expect(view3d.getByTestId("view3d-controls-picker")).toBeVisible();
    await view3d.getByTestId("view3d-settings-tab-venue").click();

    // Venue and lighting from the window's settings panel.
    const initialKit = (await pickerValue(view3d, "view3d-venue-picker"))!;
    const initialLighting = (await pickerValue(
        view3d,
        "view3d-lighting-picker",
    ))!;
    await expectVenue(view3d, initialKit, initialLighting, webgl);

    const kit = initialKit === "college" ? "bighs" : "college";
    await view3d
        .getByTestId("view3d-venue-picker")
        .locator(`[data-value="${kit}"]`)
        .click();
    await expect(
        view3d
            .getByTestId("view3d-venue-picker")
            .locator(`[data-value="${kit}"]`),
    ).toHaveAttribute("data-state", "on", { timeout: VENUE_SWITCH_TIMEOUT_MS });
    const kitLighting = (await pickerValue(view3d, "view3d-lighting-picker"))!;
    // college and bighs both offer day, dusk and night.
    const lighting = kitLighting === "dusk" ? "night" : "dusk";
    await view3d
        .getByTestId("view3d-lighting-picker")
        .locator(`[data-value="${lighting}"]`)
        .click();
    await expectVenue(view3d, kit, lighting, webgl);

    // Undo in the editor reverts each change; redo puts it back.
    // The title bar's buttons (the File tab no longer has its own)
    const titleBar = editor.locator(".titlebar-button");
    const undo = titleBar.getByRole("button", { name: "Undo", exact: true });
    const redo = titleBar.getByRole("button", { name: "Redo", exact: true });
    await undo.click();
    await expectVenue(view3d, kit, kitLighting, webgl);
    await undo.click();
    await expectVenue(view3d, initialKit, initialLighting, webgl);
    await redo.click();
    await expectVenue(view3d, kit, kitLighting, webgl);
    await redo.click();
    await expectVenue(view3d, kit, lighting, webgl);

    // Close the show (which closes the window) and reopen both.
    const closed = view3d.waitForEvent("close");
    await editor.getByRole("tab", { name: "File" }).click();
    await editor.getByRole("button", { name: "Exit File" }).click();
    await closed;
    await expect(editor.getByText("Recent Files")).toBeVisible({
        timeout: 20_000,
    });
    // What the launch page's recent-file card does.
    const code = await editor.evaluate(
        (path) =>
            (
                window as unknown as {
                    electron: {
                        openRecentFile: (p: string) => Promise<number>;
                    };
                }
            ).electron.openRecentFile(path),
        databasePath,
    );
    expect(code).toBe(200);
    await expect(
        editor.getByRole("button", { name: /^Page \d/ }).first(),
    ).toBeVisible({ timeout: 20_000 });

    view3d = await openView3d(app, editor, networkUrls);
    await expectVenue(view3d, kit, lighting, webgl);
    // The reopened window picks up the editor's selection.
    const selectedName = (
        await editor
            .getByRole("heading", { name: /^Page / })
            .first()
            .textContent()
    )
        ?.replace(/^Page /, "")
        .trim();
    expect(selectedName).toBeTruthy();
    await expectWindowPage(view3d, selectedName!);
    await expectPausedInSync(editor, view3d);

    // No network requests from the window, by Playwright or by main.
    const mainSeen = await view3dRequests(app);
    // The window did load its files through main, so the recorder works.
    expect(mainSeen.some((url) => url.startsWith("app://openmarch/"))).toBe(
        true,
    );
    const mainNetwork = mainSeen.filter((url) => !isLocalUrl(url));
    expect(networkUrls, "window requests seen by Playwright").toEqual([]);
    expect(mainNetwork, "window requests seen by main").toEqual([]);
});

test("3D View keeps following an editor that reloads", async ({
    electronApp,
}) => {
    test.setTimeout(180_000);
    const { app, page: editor } = electronApp;
    await app.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()[0]?.setBounds({
            x: 0,
            y: 0,
            width: 1600,
            height: 1000,
        });
    });
    await expect(editor.getByTestId("timeline-page-ruler")).toBeVisible({
        timeout: 20_000,
    });
    const view3d = await openView3d(app, editor, []);
    await selectPage(editor, "2");
    await expectWindowPage(view3d, "2");

    // What the title bar's Reload button, the plugin reload and the error
    // screen do: the editor reloads, and the window stays open.
    await editor.reload();
    await expect(editor.getByTestId("timeline-page-ruler")).toBeVisible({
        timeout: 20_000,
    });
    expect(view3d.isClosed()).toBe(false);

    // The reloaded editor still drives the window: seek, then play.
    await selectPage(editor, "3");
    await expectWindowPage(view3d, "3");
    await expectPausedInSync(editor, view3d);
    await editor.getByTestId("timeline-initial-page").click();
    await expectWindowPage(view3d, "0");
    await editor.getByTestId("timeline-play").click();
    await expect(view3d.getByTestId("view3d-sync-readout")).toHaveAttribute(
        "data-playing",
        "true",
    );
    await editor.getByTestId("timeline-play").click();
    await expectPausedInSync(editor, view3d);
});

test("3D View stays smooth when playback starts immediately during load", async ({
    electronApp,
}, testInfo) => {
    test.setTimeout(180_000);
    const { app, page: editor } = electronApp;
    await recordEditorClocks(app);
    await app.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()[0]?.setBounds({
            x: 0,
            y: 0,
            width: 1600,
            height: 1000,
        });
    });
    await expect(editor.getByTestId("timeline-page-ruler")).toBeVisible({
        timeout: 20_000,
    });

    // Open the 3D View and start playback as soon as Frame 0's preview field
    // is ready — without waiting for the venue, crowd, or full-resolution
    // field to finish streaming in.
    const opened = app.waitForEvent("window");
    await editor.getByTestId("open-view3d").click();
    const view3d = await opened;
    await view3d.waitForLoadState();
    await expect(view3d.getByTestId("view3d-overlay")).toBeVisible({
        timeout: 20_000,
    });
    const webgl = (await glKind(view3d)) !== "none";
    if (webgl) {
        await expect(view3d.getByTestId("view3d-scene")).toHaveAttribute(
            "data-field-ready",
            "true",
            { timeout: 20_000 },
        );
    }

    await editor.getByTestId("timeline-play").click();
    await expect(view3d.getByTestId("view3d-sync-readout")).toHaveAttribute(
        "data-playing",
        "true",
    );

    await expectPlaybackSyncAndSmoothFrames(app, editor, view3d, testInfo, {
        count: 16,
        minBracketed: 10,
        minAdvanceMs: 1200,
        label: "immediate-play",
    });

    // Pausing lets deferred progressive stages finish settling.
    await editor.getByTestId("timeline-play").click();
    await expectPausedInSync(editor, view3d);
    if (webgl) {
        const scene = view3d.getByTestId("view3d-scene");
        await expect(scene).toHaveAttribute("data-scene-settled", "true", {
            timeout: 60_000,
        });
        await expect(scene).toHaveAttribute("data-kit", /.+/);
    }
});
