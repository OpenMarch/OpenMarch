// TEMPORARY, fork only (see README.md). Drives the bench page in headless
// Chromium on the real GPU and measures one tree's scenarios.
// cspell:ignore backgrounding palettegen paletteuse rasterizers
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { CAMERAS, HERO, ORBIT, VENUES } from "./scenarios.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const median = (xs) => {
    const s = xs.filter(Number.isFinite).sort((a, b) => a - b);
    if (!s.length) return NaN;
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const r3 = (x) => Math.round(x * 1000) / 1000;

/** Software rasterizers: numbers from them say nothing about a GPU. */
const SOFTWARE = /swiftshader|llvmpipe|software|basic render|softpipe/i;

export const BROWSER_ARGS = [
    ...(process.platform === "darwin"
        ? ["--use-angle=metal"]
        : ["--use-angle=vulkan", "--enable-features=Vulkan"]),
    "--ignore-gpu-blocklist",
    "--enable-gpu-rasterization",
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
    "--disable-backgrounding-occluded-windows",
];

export const scenarioId = (s) =>
    `${s.venue}--${s.quality}--dpr${s.dpr}--${s.camera}`;

/** The venue JSON the show opens with (`core/venueSettings.ts`, version 1). */
function venueSettings(venue) {
    const { kit, lighting } = VENUES[venue];
    return {
        version: 1,
        kit,
        lighting,
        crowd: true,
        params: {
            homeColor: "#1f3a93",
            awayColor: "#b22222",
            endZoneText: "OPENMARCH",
            endZoneColor: "#1f3a93",
        },
    };
}

/**
 * Opens one venue at one quality and pixel ratio on a fresh page, waits for
 * the scene to build and settle, and returns the page with load stats.
 */
export async function openScene(
    browser,
    tree,
    show,
    { venue, quality, dpr },
    opts,
) {
    const { kit, lighting } = VENUES[venue];
    const ctx = await browser.newContext({
        viewport: {
            width: opts.width + (opts.chromeW ?? 0),
            height: opts.height + opts.chromeH,
        },
        deviceScaleFactor: dpr,
    });
    await ctx.addInitScript(
        ({ quality }) => {
            try {
                localStorage.setItem("view3d.quality", quality);
                localStorage.setItem("view3d.resolution", "sharp");
                localStorage.setItem("view3d.pausedPose", "step");
            } catch {
                // the bench checks the quality it got below
            }
            // Mains power whatever this Mac is on: battery saving would cap
            // the pixel ratio and frame rate (the run records the real power).
            navigator.getBattery = () =>
                Promise.resolve({
                    charging: true,
                    addEventListener() {},
                    removeEventListener() {},
                });
        },
        { quality },
    );
    const page = await ctx.newPage();
    const logs = [];
    page.on("console", (m) => {
        if (m.type() === "error" || m.type() === "warning")
            logs.push(`${m.type()}: ${m.text()}`);
    });
    page.on("pageerror", (e) => logs.push(`pageerror: ${e.message}`));
    const url = `${tree.url}bench/page/bench.html?show=${encodeURIComponent(
        show.url,
    )}&venue=${encodeURIComponent(JSON.stringify(venueSettings(venue)))}${opts.urlExtra ?? ""}`;
    const t0 = Date.now();
    await page.goto(url);
    const ev = (f, a) => page.evaluate(f, a);
    let status;
    for (;;) {
        const err = await ev(() => window.__benchError ?? null);
        if (err)
            throw new Error(`bench page failed: ${err}\n${logs.join("\n")}`);
        status = await ev(() => window.__bench?.status() ?? null);
        if (
            status?.mounted &&
            status.kitId === kit &&
            status.lighting === lighting &&
            status.marchers >= show.performers
        )
            break;
        if (Date.now() - t0 > 180_000)
            throw new Error(
                `scene never got ready: ${JSON.stringify(status)}\n${logs.join("\n")}`,
            );
        await sleep(200);
    }
    // The canvas must be exactly width x height CSS pixels: the title bar
    // above it takes some of the window, measured once by the first page.
    const size = await ev(() => {
        const c = document.querySelector("canvas");
        return c ? [c.clientWidth, c.clientHeight] : [0, 0];
    });
    if (size[0] !== opts.width || size[1] !== opts.height) {
        if (!opts.probing)
            throw new Error(
                `canvas is ${size.join("x")}, not ${opts.width}x${opts.height}`,
            );
        opts.chromeW = opts.width - size[0];
        opts.chromeH += opts.height - size[1];
    }
    const renderer = await ev(() => window.__bench.rendererString());
    if (SOFTWARE.test(renderer))
        throw new Error(
            `WebGL is drawing in software (${renderer}): GPU numbers would be meaningless. Run on the Mac itself, not over SSH or in a VM.`,
        );
    if (status.quality !== quality)
        throw new Error(`asked for ${quality} quality, got ${status.quality}`);
    const atMs = await ev(
        ([p, f]) => window.__bench.seek(p, f),
        [opts.page, opts.fraction],
    );
    // Bake, shadows and the background compile of other lighting presets
    const settled = await ev(() => window.__bench.settle(2000, 60_000));
    const draws = await ev(() => window.__bench.firstDraws());
    const first = draws.find((d) => d.kit && d.marchers);
    const compile = draws.filter(
        (d, i) => i > 0 && d.programs > draws[i - 1].programs,
    );
    const finalStatus = await ev(() => window.__bench.status());
    const load = {
        readyAtMs: first ? r3(first.t) : null,
        firstFrameMs: first ? r3(first.ms) : null,
        programsAtFirstFrame: first?.programs ?? null,
        compileFrames: compile.length,
        compileFramesMs: r3(compile.reduce((n, d) => n + d.ms, 0)),
        programsSettled: finalStatus.programs,
        settled,
        wallToSettledS: (Date.now() - t0) / 1000,
    };
    show.atMs = atMs;
    return { ctx, page, renderer, load, logs, status: finalStatus };
}

export async function placeCameraOn(page, camera) {
    return placeCamera(page, camera);
}

async function placeCamera(page, camera) {
    const spec = CAMERAS[camera];
    if (!spec) throw new Error(`unknown camera ${camera}`);
    const cams = await page.evaluate(() => window.__bench.cameras());
    const center = cams.find((c) => c.id === "topDown")?.target ?? [0, 0, 0];
    const add = (v) => v.map((x, i) => x + center[i]);
    let pose = spec.pose && {
        ...spec.pose,
        position: add(spec.pose.position),
        target: add(spec.pose.target),
    };
    if (spec.kit) {
        const seat = cams.find((c) => c.id === spec.kit);
        if (!seat) throw new Error(`venue has no ${spec.kit} camera`);
        pose = {
            position: seat.position,
            target: seat.target,
            fovDeg: seat.fovDeg ?? 45,
        };
    }
    await page.evaluate((p) => window.__bench.setPose(p), pose);
    await page.evaluate(() => window.__bench.settle(500, 10_000));
}

/**
 * The timings per camera: [name, redraw the shadow map, read after every
 * frame]. "playing" ones only above low quality (low has no shadows).
 */
export const KINDS = [
    ["still", false, false],
    ["playing", true, false],
    ["stillSynced", false, true],
    ["playingSynced", true, true],
];

/**
 * Keeps the GPU busy for `warmMs` first (Apple GPUs take a second or so to
 * clock up from idle), then times `batches` rounds of every kind, the kinds
 * alternating so drift hits them alike.
 */
async function timeCamera(page, opts, withPlaying) {
    const ev = (f, a) => page.evaluate(f, a);
    const t0 = Date.now();
    do
        await ev(
            ([k, s]) => window.__bench.timeFrames(k, s),
            [opts.warmup, withPlaying],
        );
    while (Date.now() - t0 < opts.warmMs);
    const kinds = KINDS.filter(([, shadows]) => withPlaying || !shadows);
    const runs = Object.fromEntries(
        kinds.map(([n]) => [n, { wall: [], submit: [] }]),
    );
    for (let b = 0; b < opts.batches; b++)
        for (const [name, shadows, syncEach] of kinds) {
            const r = await ev(
                ([k, s, e]) => window.__bench.timeFrames(k, s, e),
                [syncEach ? opts.syncedFrames : opts.frames, shadows, syncEach],
            );
            runs[name].wall.push(r.wallMs);
            runs[name].submit.push(r.submitMs);
        }
    return Object.fromEntries(
        KINDS.map(([n]) => [
            n,
            runs[n]
                ? {
                      wallMs: r3(median(runs[n].wall)),
                      submitMs: r3(median(runs[n].submit)),
                      batches: runs[n].wall.map(r3),
                  }
                : null,
        ]),
    );
}

/** Saves a data URL PNG. */
function savePng(dataUrl, file) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(dataUrl.split(",")[1], "base64"));
}

/** Measures every camera of one (venue, quality, pixel ratio) on a fresh page. */
export async function measureContext(browser, tree, show, combo, opts, round) {
    const { ctx, page, renderer, load, logs, status } = await openScene(
        browser,
        tree,
        show,
        combo,
        opts,
    );
    try {
        // Idle: a paused show and a still camera must draw nothing.
        await placeCamera(page, opts.cameras[0]);
        const idleDraws = await page.evaluate(
            (ms) => window.__bench.idleDraws(ms),
            opts.idleMs,
        );
        const out = [];
        for (const camera of opts.cameras) {
            await placeCamera(page, camera);
            // Low draws no shadow map, so "playing" only above it.
            const timings = await timeCamera(
                page,
                opts,
                combo.quality !== "low",
            );
            const info = await page.evaluate(() => window.__bench.info());
            const s = { ...combo, camera };
            if (round === 0 && opts.shots) {
                const png = await page.evaluate(() => window.__bench.capture());
                savePng(
                    png,
                    path.join(opts.largeDir, "shots", `${scenarioId(s)}.png`),
                );
            }
            out.push({ ...s, ...timings, info });
        }
        if (
            round === 0 &&
            opts.gif &&
            sameCombo(combo, { ...HERO, venue: opts.hero })
        )
            await orbitGif(page, opts);
        return {
            ...combo,
            round,
            renderer,
            load,
            idleDraws,
            performers: status.marchers,
            cameras: out,
            logs: logs.slice(0, 20),
        };
    } finally {
        await ctx.close();
    }
}

const sameCombo = (a, b) =>
    a.venue === b.venue && a.quality === b.quality && a.dpr === b.dpr;

/** A short orbit around the field, as a GIF (ffmpeg palettegen/paletteuse). */
async function orbitGif(page, opts) {
    const dir = path.join(opts.largeDir, "orbit");
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const frames = 72;
    const cams = await page.evaluate(() => window.__bench.cameras());
    const [cx, , cz] = cams.find((c) => c.id === "topDown")?.target ?? [
        0, 0, 0,
    ];
    const [radius, height] = opts.orbit ?? [ORBIT.radius, ORBIT.height];
    for (let i = 0; i < frames; i++) {
        const a = (i / frames) * Math.PI * 2;
        const pose = {
            position: [
                cx - Math.sin(a) * radius,
                height,
                cz + Math.cos(a) * radius,
            ],
            target: [cx, 0, cz],
            fovDeg: 45,
        };
        await page.evaluate((p) => window.__bench.setPose(p), pose);
        const png = await page.evaluate(() => window.__bench.capture());
        savePng(png, path.join(dir, `f${String(i).padStart(3, "0")}.png`));
    }
    const gif = path.join(opts.largeDir, "orbit.gif");
    const filter =
        "fps=18,scale=720:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4";
    execFileSync(
        opts.ffmpeg,
        [
            "-y",
            "-loglevel",
            "error",
            "-framerate",
            "18",
            "-i",
            path.join(dir, "f%03d.png"),
            "-filter_complex",
            filter,
            gif,
        ],
        { stdio: "inherit" },
    );
}
