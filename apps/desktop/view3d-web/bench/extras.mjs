// TEMPORARY, fork only (see README.md). Two measurements beside the rounds
// (fork #1267 item 7): the hitch a quality change costs (`--switch`), and
// Automatic quality's ladder under an artificial GPU load (`--ladder`).
// cspell:ignore hitchy
import fs from "node:fs";
import path from "node:path";
import { openScene, placeCameraOn } from "./driver.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const r1 = (x) => Math.round(x * 10) / 10;

/**
 * Changes the quality the way another window saving it does (a `storage`
 * event the window's prefs sync picks up), so any tree takes it, then
 * records every animation frame for `ms`: the longest gap between two is the
 * hitch the viewer sees (a rebuild or a shader compile blocks it).
 */
async function timeChange(page, change, ms) {
    return page.evaluate(
        async ({ change, ms }) => {
            const times = [];
            let run = true;
            const loop = (t) => {
                times.push(t);
                if (run) requestAnimationFrame(loop);
            };
            requestAnimationFrame(loop);
            await new Promise((r) => setTimeout(r, 400));
            const before = window.__bench.status().renders;
            const t0 = performance.now();
            if (change.mode) {
                localStorage.setItem("view3d.quality", change.mode);
                window.dispatchEvent(
                    new StorageEvent("storage", { key: "view3d.quality" }),
                );
            } else window.__bench.setRung(change.rung);
            const callMs = performance.now() - t0;
            await new Promise((r) => setTimeout(r, ms));
            run = false;
            const after = times.filter((t) => t >= t0);
            let longest = 0;
            let prev = t0;
            for (const t of after) {
                longest = Math.max(longest, t - prev);
                prev = t;
            }
            const gaps = after.slice(1).map((t, i) => t - after[i]);
            const status = window.__bench.status();
            return {
                longestFrameMs: longest,
                over50: gaps.filter((g) => g > 50).length,
                callMs,
                frames: after.length,
                renders: status.renders - before,
                tier: status.quality,
                build: status.buildQuality ?? status.quality,
                renderScale: status.renderScale ?? 1,
                programs: status.programs,
            };
        },
        { change, ms },
    );
}

const label = (c) => (c.mode ? `mode ${c.mode}` : `rung ${c.rung}`);

/**
 * Opens each venue at `start`, then makes each change in `steps`, waiting
 * for the scene to settle (and the background compile to run) between them.
 */
export async function measureSwitches(browser, tree, show, opts, plan) {
    const out = [];
    for (const venue of plan.venues)
        for (const dpr of plan.dpr) {
            const { ctx, page } = await openScene(
                browser,
                tree,
                show,
                { venue, quality: plan.start, dpr },
                opts,
            );
            try {
                await placeCameraOn(page, "pressBox");
                await page.evaluate(() => window.__bench.settle(3000, 30_000));
                for (const step of plan.steps) {
                    const r = await timeChange(page, step, 3000);
                    out.push({ venue, dpr, change: label(step), ...r });
                    console.log(
                        `switch ${tree.info.branch} ${venue} ${dpr}x ${label(step)}: longest frame ${r1(r.longestFrameMs)} ms, ${r.over50} gaps > 50 ms, ${r.renders} renders, now ${r.tier}/${r.build} @${r.renderScale}`,
                    );
                    // Settle, then let the background compile run.
                    await page.evaluate(() =>
                        window.__bench.settle(2500, 30_000),
                    );
                    await sleep(1500);
                }
            } finally {
                await ctx.close();
            }
        }
    return out;
}

export function switchMarkdown(runs) {
    const lines = [
        "# Quality change hitch",
        "",
        "Longest gap between two animation frames in the 3 s after the change (a rebuild or a shader compile blocks the main thread), gaps over 50 ms, and render calls. Press box camera, paused show, 300 performers.",
        "",
        "| Tree | Venue | DPR | Change | Longest frame ms | Gaps > 50 ms | Renders | After |",
        "| ---- | ----- | --: | ------ | ---------------: | -----------: | ------: | ----- |",
    ];
    for (const { name, rows } of runs)
        for (const r of rows)
            lines.push(
                `| ${name} | ${r.venue} | ${r.dpr} | ${r.change} | ${r1(r.longestFrameMs)} | ${r.over50} | ${r.renders} | ${r.tier}, ${r.build} build, scale ${r.renderScale} |`,
            );
    return lines.join("\n") + "\n";
}

/**
 * Automatic quality under a load: opens `venue` with `?view3dGpuLoad=`,
 * switches to Automatic, orbits the camera so the window draws every frame,
 * and changes the load per `phases` ([seconds, iterations]). Records the
 * ladder's log lines and the tier and scale every second.
 */
export async function runLadder(browser, tree, show, opts, plan) {
    const { ctx, page, logs } = await openScene(
        browser,
        tree,
        show,
        { venue: plan.venue, quality: "high", dpr: plan.dpr },
        { ...opts, urlExtra: `&view3dGpuLoad=${plan.phases[0][1] || 1}` },
    );
    const lines = [];
    const t0 = Date.now();
    page.on("console", (m) => {
        if (m.text().startsWith("3D View:"))
            lines.push(
                `${((Date.now() - t0) / 1000).toFixed(1)} s  ${m.text()}`,
            );
    });
    const samples = [];
    try {
        await page.evaluate(() => {
            localStorage.removeItem("view3d.quality.learned");
            localStorage.setItem("view3d.quality", "auto");
            window.dispatchEvent(
                new StorageEvent("storage", { key: "view3d.quality" }),
            );
        });
        // Orbit: a camera that keeps moving keeps the window drawing.
        await page.evaluate(() => {
            const cams = window.__bench.cameras();
            const [cx, , cz] = cams.find((c) => c.id === "topDown")?.target ?? [
                0, 0, 0,
            ];
            const t0 = performance.now();
            const spin = (t) => {
                const a = ((t - t0) / 1000) * 0.15;
                window.__bench.setPose({
                    position: [
                        cx - Math.sin(a) * 90,
                        35,
                        cz + Math.cos(a) * 90,
                    ],
                    target: [cx, 0, cz],
                    fovDeg: 45,
                });
                requestAnimationFrame(spin);
            };
            requestAnimationFrame(spin);
        });
        for (const [seconds, load] of plan.phases) {
            await page.evaluate((n) => (window.__view3dGpuLoad = n), load);
            lines.push(
                `${((Date.now() - t0) / 1000).toFixed(1)} s  [bench] GPU load ${load} iterations per pixel for ${seconds} s`,
            );
            const end = Date.now() + seconds * 1000;
            while (Date.now() < end) {
                await sleep(1000);
                const s = await page.evaluate(() => {
                    const st = window.__bench.status();
                    const c = document.querySelector("canvas");
                    return {
                        tier: st.quality,
                        scale: st.renderScale,
                        width: c?.width ?? 0,
                        learned: localStorage.getItem("view3d.quality.learned"),
                    };
                });
                samples.push({ t: (Date.now() - t0) / 1000, ...s });
            }
        }
    } finally {
        await ctx.close();
    }
    return { lines, samples, logs: logs.slice(0, 20) };
}

/** Writes `<name>.json` and `<name>.md` with `write` (bench.mjs's formatter). */
export async function writeExtra(dir, name, data, md, write) {
    fs.mkdirSync(dir, { recursive: true });
    await write(path.join(dir, `${name}.json`), JSON.stringify(data, null, 2));
    if (md) await write(path.join(dir, `${name}.md`), md);
}
