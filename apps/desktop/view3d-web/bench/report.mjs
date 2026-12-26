// TEMPORARY, fork only (see README.md). Folds rounds into per-scenario
// numbers, writes the markdown summary, and compares two result folders.
import fs from "node:fs";
import path from "node:path";
import { KINDS, median, scenarioId } from "./driver.mjs";

const r2 = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);

/** min, median, max and spread (max - min over the median, %). */
function stat(xs) {
    const v = xs.filter(Number.isFinite);
    if (!v.length) return null;
    const m = median(v);
    const lo = Math.min(...v);
    const hi = Math.max(...v);
    return {
        median: r2(m),
        min: r2(lo),
        max: r2(hi),
        spreadPct: r2(((hi - lo) / m) * 100),
        rounds: v.map(r2),
    };
}

/** One entry per scenario (venue, quality, pixel ratio, camera). */
export function aggregate(contexts) {
    const byId = new Map();
    const loads = new Map();
    for (const c of contexts) {
        const key = `${c.venue}--${c.quality}--dpr${c.dpr}`;
        const l = loads.get(key) ?? { key, rounds: [] };
        l.rounds.push({ ...c.load, idleDraws: c.idleDraws });
        loads.set(key, l);
        for (const cam of c.cameras) {
            const id = scenarioId(cam);
            const e = byId.get(id) ?? {
                id,
                venue: cam.venue,
                quality: cam.quality,
                dpr: cam.dpr,
                camera: cam.camera,
                wall: {},
                submit: {},
                info: cam.info,
            };
            for (const [kind] of KINDS)
                if (cam[kind]) {
                    (e.wall[kind] ??= []).push(cam[kind].wallMs);
                    (e.submit[kind] ??= []).push(cam[kind].submitMs);
                }
            byId.set(id, e);
        }
    }
    const scenarios = [...byId.values()].map((e) => ({
        id: e.id,
        venue: e.venue,
        quality: e.quality,
        dpr: e.dpr,
        camera: e.camera,
        /** ms per frame, per kind (`KINDS`): median and spread over rounds */
        ms: Object.fromEntries(KINDS.map(([k]) => [k, stat(e.wall[k] ?? [])])),
        submitMs: Object.fromEntries(
            KINDS.map(([k]) => [k, stat(e.submit[k] ?? [])]),
        ),
        info: e.info,
    }));
    const venueLoads = [...loads.values()].map(({ key, rounds }) => ({
        key,
        readyAtMs: stat(rounds.map((r) => r.readyAtMs)),
        firstFrameMs: stat(rounds.map((r) => r.firstFrameMs)),
        compileFramesMs: stat(rounds.map((r) => r.compileFramesMs)),
        programs: rounds[0].programsSettled,
        idleDraws: rounds.map((r) => r.idleDraws),
        idleOk: rounds.every((r) => r.idleDraws === 0),
    }));
    return { scenarios, venueLoads };
}

/**
 * Synced ms per tier side by side, per venue, pixel ratio and camera, when a
 * run has more than one quality: what each tier costs against the others.
 */
export function tierTable(scenarios) {
    const order = ["low", "medium", "high"];
    const tiers = order.filter((q) => scenarios.some((s) => s.quality === q));
    if (tiers.length < 2) return [];
    const groups = new Map();
    for (const s of scenarios) {
        const key = `${s.venue}|${s.dpr}|${s.camera}`;
        const g = groups.get(key) ?? { s, by: {} };
        g.by[s.quality] = s;
        groups.set(key, g);
    }
    const ms = (s, kind) => s?.ms[kind]?.median;
    const num = (x) => (Number.isFinite(x) ? x.toFixed(2) : "–");
    return [
        "## Tiers side by side",
        "",
        `Synced ms per frame, median of rounds: still / playing (playing redraws the shadow map; low has none). Δ is against ${tiers.includes("medium") ? "medium" : tiers[0]}.`,
        "",
        `| Venue | DPR | Camera | ${tiers.join(" | ")} | ${tiers
            .filter((t) => t !== "medium")
            .map((t) => `Δ ${t} − medium, still`)
            .join(" | ")} |`,
        `| ----- | --: | ------ | ${tiers.map(() => "---:").join(" | ")} | ${tiers
            .filter((t) => t !== "medium")
            .map(() => "---:")
            .join(" | ")} |`,
        ...[...groups.values()].map(({ s, by }) => {
            const cells = tiers.map((t) =>
                by[t]
                    ? `${num(ms(by[t], "stillSynced"))} / ${num(ms(by[t], "playingSynced"))}`
                    : "–",
            );
            const m = ms(by.medium, "stillSynced");
            const deltas = tiers
                .filter((t) => t !== "medium")
                .map((t) => {
                    const v = ms(by[t], "stillSynced");
                    return Number.isFinite(v) && Number.isFinite(m)
                        ? `${v - m >= 0 ? "+" : ""}${(v - m).toFixed(2)}`
                        : "–";
                });
            return `| ${s.venue} | ${s.dpr} | ${s.camera} | ${cells.join(" | ")} | ${deltas.join(" | ")} |`;
        }),
        "",
    ];
}

const fmt = (s) =>
    s
        ? `${s.median.toFixed(2)} (${s.min.toFixed(2)}–${s.max.toFixed(2)})`
        : "–";
const cell = (s) => (s ? `${fmt(s)}, ${s.spreadPct.toFixed(0)}%` : "–");

export function summaryMarkdown(result) {
    const { meta, scenarios, venueLoads, warnings } = result;
    const lines = [
        `# 3D View bench: ${meta.label}`,
        "",
        "<!-- cspell:ignore Renderbuffer readPixels -->",
        "",
        `- Tree: \`${meta.tree.branch}\` at \`${meta.tree.sha.slice(0, 10)}\`${meta.tree.dirty ? " (uncommitted changes)" : ""}`,
        `- Machine: ${meta.machine.cpu}, ${meta.machine.gpuCores}-core GPU, macOS ${meta.machine.macos}, ${meta.machine.power}`,
        `- Browser: Chromium ${meta.chromium}; WebGL: ${meta.renderer}`,
        `- Load average at start: ${meta.loadAvg.map((x) => x.toFixed(2)).join(", ")} (${meta.cpuCount} CPUs)`,
        `- Show: ${meta.show.performers} performers (demo repeated), paused ${Math.round(meta.options.fraction * 100)}% through page ${meta.options.page}'s move (${(meta.show.atMs / 1000).toFixed(2)} s)`,
        `- Method: ${meta.options.rounds} rounds (a fresh page per venue, quality and pixel ratio each round); per camera ${meta.options.warmMs} ms of warm-up frames, then ${meta.options.batches} batches of each timing (back to back: ${meta.options.frames} frames and one 1-pixel \`readPixels\`; synced: ${meta.options.syncedFrames} frames with a read after each), the timings alternating; frames are drawn with React Three Fiber's \`advance\`, as the window draws them; a round's value is its batches' median.`,
        `- Started ${meta.startedAt}, took ${meta.durationS.toFixed(0)} s`,
        ...(warnings.length
            ? ["", "**Warnings**", "", ...warnings.map((w) => `- ${w}`)]
            : []),
        "",
        "## GPU ms per frame",
        "",
        "Median of rounds (min–max), and the spread (max − min over the median).",
        "",
        "- **Still**: a frame as the window draws it with the show paused and the camera moving; the shadow map isn't redrawn. **Playing** also redraws the shadow map every frame, as playback does (above low only: low has no shadows).",
        "- **Back to back**: frames drawn back to back, one read at the end: GPU throughput, the spike's method. The GPU may overlap a frame's passes with the next frame's, so a change that adds or removes a pass can look cheaper here than it is. **Synced**: a read after every frame, so frames never overlap, as at the display's rate; it includes the read's round trip (a fixed cost per frame), so compare synced with synced only.",
        "- **Submit**: CPU ms to issue a back-to-back still frame. Far below the wall time means the wall time is GPU time.",
        "",
        "| Venue | Quality | DPR | Camera | Still, back to back | Still, synced | Playing, back to back | Playing, synced | Submit | Draws | Triangles |",
        "| ----- | ------- | --: | ------ | ------------------- | ------------- | --------------------- | --------------- | -----: | ----: | --------: |",
        ...scenarios.map(
            (s) =>
                `| ${s.venue} | ${s.quality} | ${s.dpr} | ${s.camera} | ${cell(s.ms.still)} | ${cell(s.ms.stillSynced)} | ${cell(s.ms.playing)} | ${cell(s.ms.playingSynced)} | ${s.submitMs.still?.median.toFixed(2) ?? "–"} | ${s.info.calls} | ${s.info.triangles.toLocaleString("en-US")} |`,
        ),
        "",
        ...tierTable(scenarios),
        "## Scene and memory",
        "",
        "Per venue, quality and pixel ratio, from the press box camera's frame. Memory is counted from the WebGL calls that allocate it, so it is an estimate (drivers pad and keep mip chains their own way); canvas is the default framebuffer's estimate.",
        "",
        "| Venue | Quality | DPR | Geometries | Textures | Programs | Texture MB | Renderbuffer MB | Buffer MB | Canvas MB | Draws with shadow pass |",
        "| ----- | ------- | --: | ---------: | -------: | -------: | ---------: | --------------: | --------: | --------: | ---------------------: |",
        ...scenarios
            .filter((s) => s.camera === scenarios[0].camera)
            .map(
                (s) =>
                    `| ${s.venue} | ${s.quality} | ${s.dpr} | ${s.info.geometries} | ${s.info.textures} | ${s.info.programs} | ${s.info.textureMB} | ${s.info.renderBufferMB} | ${s.info.bufferMB} | ${s.info.canvasMB} | ${s.info.callsWithShadowPass} |`,
            ),
        "",
        "## Load and idle",
        "",
        "Ready is ms from navigation to the first frame with the venue and the performers in it; first frame is that render call's CPU time (shader compiles block inside it); compile frames is the CPU time of every frame that added shader programs, until the scene settled. Idle draws: render calls in 3 s with the show paused and the camera still, per round. Each must be 0 (frame on demand).",
        "",
        "| Venue, quality, DPR | Ready ms | First frame ms | Compile frames ms | Programs | Idle draws |",
        "| ------------------- | -------- | -------------- | ----------------- | -------: | ---------- |",
        ...venueLoads.map(
            (l) =>
                `| ${l.key} | ${fmt(l.readyAtMs)} | ${fmt(l.firstFrameMs)} | ${fmt(l.compileFramesMs)} | ${l.programs} | ${l.idleDraws.join(", ")}${l.idleOk ? "" : " **FAIL**"} |`,
        ),
        "",
    ];
    return lines.join("\n");
}

/** Side-by-side shots and a delta table for two result folders. */
export async function compareDirs(
    browser,
    baseDir,
    featDir,
    outDir,
    write = async (f, t) => fs.writeFileSync(f, t),
) {
    const base = JSON.parse(
        fs.readFileSync(path.join(baseDir, "results.json"), "utf8"),
    );
    const feat = JSON.parse(
        fs.readFileSync(path.join(featDir, "results.json"), "utf8"),
    );
    fs.mkdirSync(outDir, { recursive: true });
    const featById = new Map(feat.scenarios.map((s) => [s.id, s]));
    const delta = (a, b) => {
        if (!a || !b) return "–";
        const d = b.median - a.median;
        const p = (d / a.median) * 100;
        // Deltas inside both runs' spread over rounds, or under 2%, are noise.
        const noise = Math.max(a.max - a.min, b.max - b.min, 0.02 * a.median);
        const flag = Math.abs(d) > noise ? "" : " (within spread)";
        return `${d >= 0 ? "+" : ""}${d.toFixed(2)} (${p >= 0 ? "+" : ""}${p.toFixed(0)}%)${flag}`;
    };
    const rows = [];
    for (const a of base.scenarios) {
        const b = featById.get(a.id);
        if (!b) continue;
        rows.push(
            `| ${a.venue} | ${a.quality} | ${a.dpr} | ${a.camera} | ${a.ms.stillSynced?.median.toFixed(2) ?? "–"} | ${b.ms.stillSynced?.median.toFixed(2) ?? "–"} | ${delta(a.ms.stillSynced, b.ms.stillSynced)} | ${delta(a.ms.playingSynced, b.ms.playingSynced)} | ${delta(a.ms.still, b.ms.still)} | ${delta(a.ms.playing, b.ms.playing)} | ${b.info.calls - a.info.calls} | ${(b.info.triangles - a.info.triangles).toLocaleString("en-US")} | ${r2(b.info.textureMB - a.info.textureMB)} |`,
        );
    }
    const loadRows = base.venueLoads.map((a) => {
        const b = feat.venueLoads.find((x) => x.key === a.key);
        return b
            ? `| ${a.key} | ${delta(a.firstFrameMs, b.firstFrameMs)} | ${delta(a.compileFramesMs, b.compileFramesMs)} | ${b.programs - a.programs} | ${b.idleOk ? "ok" : "**FAIL**"} |`
            : `| ${a.key} | – | – | – | – |`;
    });
    const md = [
        `# 3D View bench: ${base.meta.label} vs ${feat.meta.label}`,
        "",
        `- Base: \`${base.meta.tree.branch}\` \`${base.meta.tree.sha.slice(0, 10)}\` (${base.meta.startedAt})`,
        `- Feature: \`${feat.meta.tree.branch}\` \`${feat.meta.tree.sha.slice(0, 10)}\` (${feat.meta.startedAt})`,
        `- Machine: ${feat.meta.machine.cpu}, ${feat.meta.machine.gpuCores}-core GPU; ${feat.meta.renderer}`,
        "",
        "Deltas are feature minus base, in ms per frame, of the medians over rounds (see a run's summary.md for what synced and back to back mean). \"Within spread\" means the change is no bigger than the larger of the two runs' min–max spread over rounds, or 2%: treat it as noise.",
        "",
        "| Venue | Quality | DPR | Camera | Base still synced ms | Feature still synced ms | Δ still synced | Δ playing synced | Δ still back to back | Δ playing back to back | Δ draws | Δ triangles | Δ texture MB |",
        "| ----- | ------- | --: | ------ | -------------------: | ----------------------: | -------------- | ---------------- | -------------------- | ---------------------- | ------: | ----------: | -----------: |",
        ...rows,
        "",
        "| Venue, quality, DPR | Δ first frame ms | Δ compile frames ms | Δ programs | Feature idle |",
        "| ------------------- | ---------------- | ------------------- | ---------: | ------------ |",
        ...loadRows,
        "",
        ...tierTable(feat.scenarios).map((l) =>
            l === "## Tiers side by side" ? "## Feature tiers side by side" : l,
        ),
    ].join("\n");
    await write(path.join(outDir, "compare.md"), md);

    // Side by side, per scenario with a shot on both sides
    const shotsA = path.join(baseDir, "large", "shots");
    const shotsB = path.join(featDir, "large", "shots");
    const sideDir = path.join(outDir, "side-by-side");
    fs.mkdirSync(sideDir, { recursive: true });
    const names = fs.existsSync(shotsA)
        ? fs
              .readdirSync(shotsA)
              .filter(
                  (f) =>
                      f.endsWith(".png") &&
                      f.includes("--dpr1--") &&
                      fs.existsSync(path.join(shotsB, f)),
              )
        : [];
    if (names.length) {
        const page = await browser.newPage({
            viewport: { width: 1920, height: 100 },
        });
        for (const f of names) {
            const img = (p) =>
                `data:image/png;base64,${fs.readFileSync(p).toString("base64")}`;
            await page.setContent(
                `<body style="margin:0;background:#111;color:#eee;font:16px sans-serif"><div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:4px">${[
                    ["base", base.meta, path.join(shotsA, f)],
                    ["feature", feat.meta, path.join(shotsB, f)],
                ]
                    .map(
                        ([side, m, p]) =>
                            `<figure style="margin:0"><img style="width:100%;display:block" src="${img(p)}"><figcaption>${side}: ${m.tree.branch} ${m.tree.sha.slice(0, 8)} · ${f.replace(".png", "")}</figcaption></figure>`,
                    )
                    .join("")}</div></body>`,
            );
            await page.screenshot({
                path: path.join(sideDir, f),
                fullPage: true,
            });
        }
        await page.close();
    }
    return { md, sideBySide: names.length };
}

/** A small labelled sheet of the 1x shots, small enough to commit. */
export async function contactSheet(browser, shotsDir, file) {
    if (!fs.existsSync(shotsDir)) return false;
    const shots = fs
        .readdirSync(shotsDir)
        .filter((f) => f.endsWith(".png") && f.includes("--dpr1--"))
        .sort();
    if (!shots.length) return false;
    const page = await browser.newPage({
        viewport: { width: 1440, height: 100 },
    });
    await page.setContent(
        `<body style="margin:0;background:#111;color:#ddd;font:12px sans-serif"><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:3px;padding:3px">${shots
            .map(
                (f) =>
                    `<figure style="margin:0"><img style="width:100%;display:block" src="data:image/png;base64,${fs.readFileSync(path.join(shotsDir, f)).toString("base64")}"><figcaption>${f.replace(".png", "").replaceAll("--", " · ")}</figcaption></figure>`,
            )
            .join("")}</div></body>`,
    );
    await page.screenshot({
        path: file,
        fullPage: true,
        type: "jpeg",
        quality: 70,
    });
    await page.close();
    return true;
}
