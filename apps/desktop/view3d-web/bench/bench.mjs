// TEMPORARY, fork only (see README.md). GPU benchmark and visual capture of
// the 3D View, in headless Chromium on this Mac's GPU. From apps/desktop:
//
//   pnpm run view3d-bench                          # this tree
//   pnpm run view3d-bench -- --compare <worktree path | git ref>
//   pnpm run view3d-bench -- compare <base results dir> <feature results dir>
//
// Options: --venues hs-night,college-day,pro-dome --quality high,low
//   --dpr 1,2 --cameras pressBox,field,wide --rounds 3 --frames 60
//   --batches 5 --warm-ms 1500 --performers 300 --page 8 --fraction 0.5 --label <name>
//   --out <dir> --no-shots --no-gif --quick (1 round, 1x, high, press box)
//   --hero <venue> (the orbit GIF's venue) --gif (a GIF even with --quick)
//   --orbit 110,40 (the GIF orbit's radius and height, m)
// cspell:ignore Chipset machdep pmset
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { execFileSync, execSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { BROWSER_ARGS, measureContext, openScene } from "./driver.mjs";
import {
    aggregate,
    compareDirs,
    contactSheet,
    summaryMarkdown,
} from "./report.mjs";
import { benchShow } from "./show.mjs";
import {
    measureSwitches,
    runLadder,
    switchMarkdown,
    writeExtra,
} from "./extras.mjs";
import { DEFAULTS, HERO, ORBIT, VENUES } from "./scenarios.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const desktop = path.resolve(here, "../..");
const req = createRequire(path.join(desktop, "package.json"));
const { chromium } = req("playwright");

const LOCK = "/tmp/openmarch-view3d-bench.lock";
const FFMPEG = fs.existsSync("/opt/homebrew/bin/ffmpeg")
    ? "/opt/homebrew/bin/ffmpeg"
    : "ffmpeg";

// ------------------------------------------------------------------ options

const argv = process.argv.slice(2).filter((a) => a !== "--");
const flag = (name) => argv.includes(`--${name}`);
const opt = (name, def) => {
    const i = argv.indexOf(`--${name}`);
    return i < 0 ? def : argv[i + 1];
};
const list = (name, def, f = String) =>
    opt(name) ? opt(name).split(",").map(f) : def;

function options() {
    const quick = flag("quick");
    const o = {
        venues: list("venues", DEFAULTS.venues),
        quality: list("quality", quick ? ["high"] : DEFAULTS.quality),
        dpr: list("dpr", quick ? [1] : DEFAULTS.dpr, Number),
        cameras: list("cameras", quick ? ["pressBox"] : DEFAULTS.cameras),
        rounds: Number(opt("rounds", quick ? 1 : DEFAULTS.rounds)),
        frames: Number(opt("frames", DEFAULTS.frames)),
        syncedFrames: Number(opt("synced-frames", DEFAULTS.syncedFrames)),
        batches: Number(opt("batches", DEFAULTS.batches)),
        warmup: Number(opt("warmup", DEFAULTS.warmup)),
        warmMs: Number(opt("warm-ms", DEFAULTS.warmMs)),
        performers: Number(opt("performers", DEFAULTS.performers)),
        page: Number(opt("page", DEFAULTS.page)),
        fraction: Number(opt("fraction", DEFAULTS.fraction)),
        width: DEFAULTS.width,
        height: DEFAULTS.height,
        idleMs: DEFAULTS.idleMs,
        shots: !flag("no-shots"),
        gif: flag("gif") || (!flag("no-gif") && !quick),
        hero: opt("hero", HERO.venue),
        orbit: list("orbit", [ORBIT.radius, ORBIT.height], Number),
        ffmpeg: FFMPEG,
    };
    for (const v of [...o.venues, o.hero])
        if (!VENUES[v])
            throw new Error(
                `unknown venue ${v}; one of ${Object.keys(VENUES).join(", ")}`,
            );
    return o;
}

// ------------------------------------------------------------------ lock

const alive = (pid) => {
    try {
        process.kill(pid, 0);
        return true;
    } catch (e) {
        return e.code === "EPERM";
    }
};

/** One benchmark at a time on this machine, across worktrees: waits its turn. */
async function acquireLock() {
    let told = false;
    for (;;) {
        try {
            fs.mkdirSync(LOCK);
            fs.writeFileSync(
                path.join(LOCK, "owner.json"),
                JSON.stringify({
                    pid: process.pid,
                    cwd: process.cwd(),
                    started: new Date().toISOString(),
                }),
            );
            const release = () =>
                fs.rmSync(LOCK, { recursive: true, force: true });
            process.on("exit", release);
            for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"])
                process.on(sig, () => {
                    release();
                    process.exit(130);
                });
            return;
        } catch (e) {
            if (e.code !== "EEXIST") throw e;
            let owner = null;
            try {
                owner = JSON.parse(
                    fs.readFileSync(path.join(LOCK, "owner.json"), "utf8"),
                );
            } catch {
                // being written, or left half-made
            }
            const ageMs = Date.now() - fs.statSync(LOCK).mtimeMs;
            if ((owner && !alive(owner.pid)) || (!owner && ageMs > 30_000)) {
                console.log(
                    `removing a stale bench lock (${JSON.stringify(owner)})`,
                );
                fs.rmSync(LOCK, { recursive: true, force: true });
                continue;
            }
            if (!told) {
                console.log(
                    `waiting for the bench lock ${LOCK}, held by ${JSON.stringify(owner)}`,
                );
                told = true;
            }
            await new Promise((r) => setTimeout(r, 5000));
        }
    }
}

// ------------------------------------------------------------------ machine

const sh = (cmd, cwd) => {
    try {
        return execSync(cmd, {
            cwd,
            encoding: "utf8",
            stdio: ["ignore", "pipe", "ignore"],
        }).trim();
    } catch {
        return "";
    }
};

function machineInfo() {
    const displays = sh("system_profiler SPDisplaysDataType");
    const batt = sh("pmset -g batt");
    return {
        cpu: sh("sysctl -n machdep.cpu.brand_string") || os.cpus()[0]?.model,
        gpuCores:
            Number(displays.match(/Total Number of Cores:\s*(\d+)/)?.[1]) ||
            null,
        gpu: displays.match(/Chipset Model:\s*(.+)/)?.[1] ?? null,
        macos: sh("sw_vers -productVersion"),
        power: /AC Power/.test(batt)
            ? "on AC power"
            : /Battery Power/.test(batt)
              ? "on battery"
              : "power unknown",
        onAc: /AC Power/.test(batt),
        hostMemGB: Math.round(os.totalmem() / 2 ** 30),
    };
}

/** What a run records of a tree: no absolute paths, they name the user. */
function treeInfo(dir) {
    return {
        name: path.basename(sh("git rev-parse --show-toplevel", dir) || dir),
        sha: sh("git rev-parse HEAD", dir),
        branch: sh("git rev-parse --abbrev-ref HEAD", dir),
        dirty: sh("git status --porcelain --untracked-files=no", dir) !== "",
        tiers: treeTiers(dir),
    };
}

/**
 * The qualities a tree's 3D View offers: low and high, plus medium where its
 * quality preference has it (fork #1267 item 7). A base without medium skips
 * the medium rows.
 */
function treeTiers(dir) {
    const file = path.join(dir, "src/view3d/window/qualityPreference.ts");
    const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
    return text.includes('"medium"')
        ? ["low", "medium", "high"]
        : ["low", "high"];
}

// ------------------------------------------------------------------ trees

/**
 * The apps/desktop of what `--compare` names: a worktree path as it is, or
 * a git ref checked out (detached) into a reusable temporary worktree.
 */
function resolveOther(spec) {
    const asPath = path.resolve(spec);
    if (fs.existsSync(asPath)) {
        const top = sh("git rev-parse --show-toplevel", asPath);
        if (!top) throw new Error(`${spec} is not in a git checkout`);
        return path.join(top, "apps/desktop");
    }
    const repo = path.resolve(desktop, "../..");
    const sha = sh(
        `git rev-parse --verify ${JSON.stringify(`${spec}^{commit}`)}`,
        repo,
    );
    if (!sha) throw new Error(`${spec} is neither a path nor a git ref`);
    const dir = path.join(
        fs.realpathSync(os.tmpdir()),
        "openmarch-view3d-bench-trees",
        sha.slice(0, 12),
    );
    if (!fs.existsSync(path.join(dir, ".git"))) {
        fs.mkdirSync(path.dirname(dir), { recursive: true });
        console.log(`checking out ${spec} (${sha.slice(0, 10)}) into ${dir}`);
        execFileSync("git", ["worktree", "add", "--detach", dir, sha], {
            cwd: repo,
            stdio: "inherit",
        });
    }
    if (!fs.existsSync(path.join(dir, "packages/core/dist"))) {
        execSync("pnpm install --frozen-lockfile --prefer-offline", {
            cwd: dir,
            stdio: "inherit",
        });
        execSync('pnpm exec turbo run build --filter="./packages/*"', {
            cwd: dir,
            stdio: "inherit",
        });
    }
    return path.join(dir, "apps/desktop");
}

/**
 * Builds `tree`'s bench page into `outDir`. A tree without this harness gets
 * a copy of this tree's bench page for the build, removed after it.
 */
function buildTree(treeDesktop, outDir) {
    const pageDir = path.join(treeDesktop, "view3d-web/bench/page");
    const copied = !fs.existsSync(path.join(pageDir, "bench.html"));
    if (copied) {
        fs.mkdirSync(pageDir, { recursive: true });
        fs.cpSync(path.join(here, "page"), pageDir, { recursive: true });
    }
    try {
        console.log(`building the bench page of ${treeDesktop}`);
        execFileSync(
            process.execPath,
            [path.join(here, "build-page.mjs"), treeDesktop, outDir],
            {
                cwd: treeDesktop,
                stdio: "inherit",
            },
        );
    } finally {
        if (copied) {
            fs.rmSync(pageDir, { recursive: true, force: true });
            // and the bench folder, if the copy made it
            const benchDir = path.dirname(pageDir);
            if (fs.readdirSync(benchDir).length === 0) fs.rmdirSync(benchDir);
        }
    }
}

const MIME = {
    ".html": "text/html",
    ".js": "text/javascript",
    ".mjs": "text/javascript",
    ".css": "text/css",
    ".wasm": "application/wasm",
    ".json": "application/json",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
    ".woff": "font/woff",
    ".glb": "model/gltf-binary",
    ".ktx2": "image/ktx2",
    ".hdr": "application/octet-stream",
};

/** A static server of a production build (as `vite preview` serves it), plus the show. */
function serve(root, showFile) {
    const server = http.createServer((rq, rs) => {
        const url = decodeURIComponent(new URL(rq.url, "http://x").pathname);
        const file =
            url === "/bench-show.dots"
                ? showFile
                : path.join(
                      root,
                      path.normalize(url).replace(/^(\.\.[/\\])+/, ""),
                  );
        if (!file.startsWith(root) && file !== showFile)
            return rs.writeHead(403).end();
        fs.readFile(file, (err, data) => {
            if (err) return rs.writeHead(404).end();
            rs.writeHead(200, {
                "content-type":
                    MIME[path.extname(file)] ?? "application/octet-stream",
                "cache-control": "no-store",
            });
            rs.end(data);
        });
    });
    return new Promise((resolve) =>
        server.listen(0, "127.0.0.1", () =>
            resolve({
                server,
                url: `http://127.0.0.1:${server.address().port}/`,
            }),
        ),
    );
}

// ------------------------------------------------------------------ run

/** Writes `text` as the repository's Prettier formats it, so results commit clean. */
export async function writeFormatted(file, text) {
    let out = text;
    try {
        const mod = await import(pathToFileURL(req.resolve("prettier")).href);
        const prettier = mod.default ?? mod;
        const config = (await prettier.resolveConfig(file)) ?? {};
        out = await prettier.format(text, { ...config, filepath: file });
    } catch (e) {
        console.log(`warning: couldn't format ${file}: ${e.message}`);
    }
    fs.writeFileSync(file, out);
}

const combos = (o) =>
    o.venues.flatMap((venue) =>
        o.quality.flatMap((quality) =>
            o.dpr.map((dpr) => ({ venue, quality, dpr })),
        ),
    );

async function prepare(treeDesktop, info, buildDir, show) {
    buildTree(treeDesktop, buildDir);
    const { server, url } = await serve(buildDir, show.file);
    return { desktop: treeDesktop, info, server, url };
}

function newRun(tree, o, label, outDir, common) {
    return {
        tree,
        outDir,
        o: { ...o, largeDir: path.join(outDir, "large") },
        label,
        contexts: [],
        common,
    };
}

async function finishRun(browser, run, meta) {
    const { scenarios, venueLoads } = aggregate(run.contexts);
    const warnings = [...meta.warnings];
    for (const s of scenarios)
        for (const [name, st] of Object.entries(s.ms))
            if (st && st.spreadPct > 10)
                warnings.push(
                    `${s.id} ${name}: rounds spread ${st.spreadPct}% (> 10%)`,
                );
    for (const l of venueLoads)
        if (!l.idleOk)
            warnings.push(
                `${l.key}: drew ${l.idleDraws.join("/")} frames while idle (should be 0)`,
            );
    const result = {
        meta: {
            ...meta,
            label: run.label,
            tree: run.tree.info,
            durationS: (Date.now() - meta.t0) / 1000,
        },
        warnings,
        scenarios,
        venueLoads,
        contexts: run.contexts,
    };
    fs.mkdirSync(run.outDir, { recursive: true });
    await writeFormatted(
        path.join(run.outDir, "results.json"),
        JSON.stringify(result, null, 2),
    );
    await writeFormatted(
        path.join(run.outDir, "summary.md"),
        summaryMarkdown(result),
    );
    await contactSheet(
        browser,
        path.join(run.o.largeDir, "shots"),
        path.join(run.outDir, "sheet.jpg"),
    );
    console.log(`wrote ${run.outDir}/summary.md`);
    for (const w of warnings) console.log(`warning: ${w}`);
    return result;
}

async function main() {
    if (argv[0] === "compare") {
        const [, a, b] = argv;
        const out = path.resolve(
            opt(
                "out",
                path.join(
                    path.resolve(b),
                    "..",
                    `compare-${path.basename(a)}-vs-${path.basename(b)}`,
                ),
            ),
        );
        const browser = await chromium.launch({ args: BROWSER_ARGS });
        try {
            const r = await compareDirs(
                browser,
                path.resolve(a),
                path.resolve(b),
                out,
                writeFormatted,
            );
            console.log(r.md);
            console.log(`wrote ${out} (${r.sideBySide} side-by-side images)`);
        } finally {
            await browser.close();
        }
        return;
    }

    const o = options();
    const compareSpec = opt("compare");
    const self = treeInfo(desktop);
    const stamp = new Date().toISOString().slice(0, 10);
    const otherDesktop = compareSpec ? resolveOther(compareSpec) : null;
    const otherInfo = otherDesktop ? treeInfo(otherDesktop) : null;
    // A ref checked out detached is named by the ref given
    if (otherInfo && otherInfo.branch === "HEAD")
        otherInfo.branch = compareSpec;
    const slug = (t) =>
        `${t.branch.replace(/[^\w.-]+/g, "_")}-${t.sha.slice(0, 8)}`;
    const label = opt(
        "label",
        compareSpec
            ? `ab-${stamp}-${slug(otherInfo)}-vs-${slug(self)}`
            : `${stamp}-${slug(self)}`,
    );
    const outRoot = path.resolve(opt("out", path.join(here, "results", label)));

    await acquireLock();
    const t0 = Date.now();
    const warnings = [];
    const machine = machineInfo();
    const loadAvg = os.loadavg();
    const cpuCount = os.cpus().length;
    if (loadAvg[0] > cpuCount * 0.25)
        warnings.push(
            `load average ${loadAvg[0].toFixed(1)} on ${cpuCount} CPUs at start: other work may skew the numbers`,
        );
    if (!machine.onAc)
        warnings.push(
            `this Mac is ${machine.power}: GPU clocks may differ from AC power`,
        );
    for (const t of [self, otherInfo].filter(Boolean))
        if (t.dirty) warnings.push(`${t.name} has uncommitted changes`);
    for (const w of warnings) console.log(`warning: ${w}`);

    // Builds and the generated show live outside the tree, so formatters
    // and linters never see them; one folder per checkout.
    const cache = path.join(
        fs.realpathSync(os.tmpdir()),
        "openmarch-view3d-bench",
        createHash("sha1").update(desktop).digest("hex").slice(0, 10),
    );
    const show = benchShow(
        path.join(desktop, "view3d-web/public/demos/part1-demo.dots"),
        cache,
        o.performers,
    );
    show.url = "/bench-show.dots";
    console.log(`show: ${show.performers} performers`);

    const trees = [];
    const runs = [];
    if (otherDesktop) {
        trees.push(
            await prepare(
                otherDesktop,
                otherInfo,
                path.join(cache, "build-base"),
                show,
            ),
        );
        trees.push(
            await prepare(
                desktop,
                self,
                path.join(cache, "build-feature"),
                show,
            ),
        );
        runs.push(
            newRun(
                trees[0],
                o,
                `base ${slug(otherInfo)}`,
                path.join(outRoot, "base"),
            ),
        );
        runs.push(
            newRun(
                trees[1],
                o,
                `feature ${slug(self)}`,
                path.join(outRoot, "feature"),
            ),
        );
    } else {
        trees.push(
            await prepare(desktop, self, path.join(cache, "build"), show),
        );
        runs.push(newRun(trees[0], o, label, outRoot));
    }

    const browser = await chromium.launch({ args: BROWSER_ARGS });
    const chromiumVersion = browser.version();
    let renderer = "";
    try {
        // Probe: how much of the window the title bar takes, and the GPU.
        const probeOpts = { ...o, chromeH: 0, chromeW: 0, probing: true };
        const first = combos(o).find((c) =>
            trees[0].info.tiers.includes(c.quality),
        );
        const probe = await openScene(
            browser,
            trees[0],
            show,
            first,
            probeOpts,
        );
        renderer = probe.renderer;
        await probe.ctx.close();
        const sizing = {
            chromeH: probeOpts.chromeH,
            chromeW: probeOpts.chromeW,
        };
        console.log(`renderer: ${renderer}; title bar ${sizing.chromeH}px`);
        for (const run of runs) Object.assign(run.o, sizing);

        // The extras instead of the rounds (extras.mjs).
        if (flag("switch")) {
            const results = [];
            for (const run of runs) {
                const tiers = run.tree.info.tiers;
                const steps = tiers.includes("medium")
                    ? [
                          { mode: "medium" },
                          { mode: "high" },
                          { mode: "medium" },
                          { mode: "low" },
                          { mode: "medium" },
                          { mode: "auto" },
                          { rung: 0 },
                          { rung: 3 },
                          { rung: 4 },
                          { rung: 2 },
                      ]
                    : [{ mode: "low" }, { mode: "high" }, { mode: "low" }];
                const rows = await measureSwitches(
                    browser,
                    run.tree,
                    show,
                    run.o,
                    { venues: o.venues, dpr: o.dpr, start: "high", steps },
                );
                results.push({ name: run.label, rows });
            }
            const md = switchMarkdown(results);
            await writeExtra(outRoot, "switch", results, md, writeFormatted);
            console.log(md);
            return;
        }
        if (flag("ladder")) {
            const run = runs[runs.length - 1];
            const phases = (opt("phases") ?? "40:400,100:0")
                .split(",")
                .map((p) => p.split(":").map(Number));
            const r = await runLadder(browser, run.tree, show, run.o, {
                venue: o.venues[0],
                dpr: o.dpr[o.dpr.length - 1],
                phases,
            });
            const md = [
                "# Automatic quality under load",
                "",
                `${o.venues[0]}, ${o.dpr[o.dpr.length - 1]}x, camera orbiting; load phases (s:iterations) ${phases.map((p) => p.join(":")).join(", ")}.`,
                "",
                "```text",
                ...r.lines,
                "```",
                "",
                "| t s | Tier | Scale | Canvas px wide | Learned |",
                "| --: | ---- | ----: | -------------: | ------- |",
                ...r.samples.map(
                    (x) =>
                        `| ${x.t.toFixed(0)} | ${x.tier} | ${x.scale} | ${x.width} | ${x.learned ?? ""} |`,
                ),
                "",
            ].join("\n");
            await writeExtra(outRoot, "ladder", r, md, writeFormatted);
            console.log(md);
            return;
        }

        // Rounds outermost, so drift over the run shows up as spread. In an
        // A/B the two trees alternate inside every round, base first in even
        // rounds and feature first in odd ones.
        const all = combos(o);
        for (let round = 0; round < o.rounds; round++) {
            const order = round % 2 ? [...runs].reverse() : runs;
            for (const combo of all)
                for (const run of order) {
                    if (!run.tree.info.tiers.includes(combo.quality)) {
                        if (round === 0)
                            console.log(
                                `${run.label} has no ${combo.quality} quality: skipped`,
                            );
                        continue;
                    }
                    const t = Date.now();
                    const c = await measureContext(
                        browser,
                        run.tree,
                        show,
                        combo,
                        run.o,
                        round,
                    );
                    run.contexts.push(c);
                    console.log(
                        `round ${round + 1}/${o.rounds} ${run.label} ${combo.venue} ${combo.quality} ${combo.dpr}x: ` +
                            c.cameras
                                .map(
                                    (x) =>
                                        `${x.camera} ${[
                                            x.still,
                                            x.playing,
                                            x.stillSynced,
                                            x.playingSynced,
                                        ]
                                            .map(
                                                (t) =>
                                                    t?.wallMs.toFixed(2) ?? "-",
                                            )
                                            .join("/")} ms`,
                                )
                                .join(", ") +
                            `, idle draws ${c.idleDraws} (${((Date.now() - t) / 1000).toFixed(0)} s)`,
                    );
                }
        }
        const meta = {
            startedAt: new Date(t0).toISOString(),
            t0,
            machine,
            loadAvg,
            loadAvgEnd: os.loadavg(),
            cpuCount,
            chromium: chromiumVersion,
            renderer,
            show: { performers: show.performers, atMs: show.atMs },
            options: { ...o, ffmpeg: undefined },
            hero: { ...HERO, venue: o.hero },
            warnings,
        };
        const results = [];
        for (const run of runs)
            results.push(await finishRun(browser, run, meta));
        if (runs.length === 2) {
            const r = await compareDirs(
                browser,
                runs[0].outDir,
                runs[1].outDir,
                path.join(outRoot, "compare"),
                writeFormatted,
            );
            console.log(r.md);
            console.log(`wrote ${path.join(outRoot, "compare")}`);
        }
    } finally {
        await browser.close();
        for (const t of trees) t.server.close();
    }
}

main().catch((e) => {
    console.error(e);
    process.exit(1);
});
