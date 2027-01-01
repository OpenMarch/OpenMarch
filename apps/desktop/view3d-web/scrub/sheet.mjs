// TEMPORARY (see ../README.md). A contact sheet of a guard move from the scrub page: one PNG, a row
// of front views over a row of side views, a frame every half count from the move's lead to a
// count after its length, each labeled with its count and what the sampler says of it.
// usage (from apps/desktop):
//   pnpm view3d-scrub:sheet --move rifle.toss --turns 4 --length 3 --bpm 120 --out sheet.png
//     [--piece rifle] [--from rifle.rightFlat] [--feet stand|inPlace|forward] [--step 0.5]
//     [--start -0.5] [--end 3] [--again 0] [--zoom fit|close] [--tile 300x460]
//     [--url http://localhost:5173/scrub/] [--software]
//
// --move takes a move or a position; a position other than --from shows the change between them.
// --turns is a toss's number (1 to 10); --length natural gives it the length its number takes at
// the tempo. --again plays the same move a second time, that many counts after the first ends
// (0: on the count of its catch).
// --then is a momentary position after the move: two counts of it, from two counts after the move
// ends.
// --legs position|plie|kneel|lunge|barLunge|rondDeJambe puts the lower body there, --legs-set its
// settings (direction:135,foot:left); --legs-at is the count a cue brings it in on (without it, they
// are in it all along).
// --to is the position a spin settles into, when another arrives as its cue ends.
// --zoom close frames the hands, from the hips to a raised hand, instead of the whole move.
// --step 0.25 shoots quarter counts; --start and --end (counts from the first click) cut the range.
// --views front,side,back,figure picks the rows; figure is the performer from straight above, the silk
// laid out as a 2D figure's is, 3.2 m across.
// Without --url it serves the page itself for the run. --software draws with SwiftShader.
/* eslint-disable no-console -- a command-line script: it reports to the terminal */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const desktop = path.resolve(here, "../..");
const req = createRequire(path.join(desktop, "package.json"));
const { chromium } = req("playwright");

const args = process.argv.slice(2);
const opt = (name, def) => {
    const i = args.indexOf(`--${name}`);
    return i < 0 ? def : args[i + 1];
};
const move = opt("move");
if (!move) {
    console.error("sheet.mjs: --move is required, e.g. --move rifle.toss");
    process.exit(1);
}
const piece = opt("piece", move.includes(".") ? move.split(".")[0] : "rifle");
const bpm = opt("bpm", "120");
const turns = opt("turns");
// `--length natural` is the page's to work out, from the toss's number and the tempo
const length = opt("length", "2");
const feet = opt("feet", "stand");
const step = Number(opt("step", "0.5"));
const [W, H] = opt("tile", "300x460").split("x").map(Number);
const out = path.resolve(opt("out", `${move}-L${length}-${bpm}bpm.png`));

const zoom = opt("zoom", "fit");
const views = opt("views", "front,side").split(",");
const query = new URLSearchParams({ piece, move, length, bpm, feet, zoom });
if (opt("from")) query.set("from", opt("from"));
if (opt("to")) query.set("to", opt("to"));
if (turns) query.set("turns", turns);
if (opt("again")) query.set("again", opt("again"));
if (opt("then")) query.set("then", opt("then"));
if (opt("legs")) query.set("legs", opt("legs"));
if (opt("legs-set")) query.set("legsSet", opt("legs-set"));
if (opt("legs-at")) query.set("legsAt", opt("legs-at"));

let server = null;
let base = opt("url");
if (!base) {
    const { createServer } = req("vite");
    server = await createServer({
        configFile: path.join(here, "..", "vite.config.mts"),
        server: { port: 0, host: "127.0.0.1" },
        logLevel: "error",
    });
    await server.listen();
    base = `${server.resolvedUrls.local[0]}scrub/`;
}

const browser = await chromium.launch({
    args: [
        "--use-gl=angle",
        ...(args.includes("--software")
            ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
            : []),
        "--ignore-gpu-blocklist",
    ],
});
const errors = [];
let failed = false;
try {
    const page = await browser.newPage({
        viewport: { width: 1280, height: 800 },
    });
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${base}?${query}`, { timeout: 180000 });
    await page
        .waitForFunction(() => window.scrub?.ready, null, { timeout: 180000 })
        .catch(() => {
            throw new Error(
                `the scrub page did not get ready: ${errors.join(" | ") || "no bake row for this move?"}`,
            );
        });
    const info = await page.evaluate(() => window.scrub.info());
    const start = Number(opt("start", info.start));
    const end = Number(opt("end", info.end));
    const counts = [];
    for (let t = start; t <= end + 1e-9; t += step)
        counts.push(Math.round(t * 1000) / 1000);
    const tiles = Object.fromEntries(views.map((view) => [view, []]));
    for (const t of counts)
        for (const view of views)
            tiles[view].push(
                await page.evaluate(
                    ([t, view, w, h]) => window.scrub.shot(t, view, w, h),
                    [t, view, W, H],
                ),
            );
    const what =
        info.kind === "hold"
            ? `${move}, held`
            : `${move}, ${info.kind === "move" ? "over" : "from"} ${opt("from", "the default position")}${info.kind === "move" && opt("to") ? ` into ${opt("to")}` : ""}, ${info.length ?? length} counts at ${bpm} bpm`;
    const title =
        what +
        (feet === "stand" ? "" : `, feet: ${feet}`) +
        (info.turns === null
            ? ""
            : `. A ${info.turns}: ${info.length} counts in the air (natural at this tempo: ${info.natural}), caught on count ${info.catchAt}${opt("again") ? `, and again ${opt("again")} counts after` : ""}. Orange line: a ${info.turns}'s height by the table, ${info.tablePeakFt.toFixed(1)} ft; this one peaks at ${info.peakFt.toFixed(1)} ft${info.warning ? ` (${info.warning})` : ""}`);
    const cell = (view, i) => {
        const tile = tiles[view][i];
        const note = tile.note ? ` · ${tile.note}` : "";
        return `<figure><img src="${tile.url}" width="${W}" height="${H}"><figcaption>${view} · count ${counts[i]}${note}</figcaption></figure>`;
    };
    const row = (view) =>
        `<div class="row">${counts.map((_, i) => cell(view, i)).join("")}</div>`;
    const sheet = await browser.newPage({
        viewport: { width: counts.length * (W + 4) + 16, height: 600 },
    });
    await sheet.setContent(`<!doctype html><meta charset="utf-8"><style>
        body { margin: 8px; background: #111827; color: #f3f4f6; font: 13px ui-monospace, monospace; }
        h1 { font: 600 14px ui-monospace, monospace; margin: 0 0 6px; }
        p { margin: 0 0 8px; color: #9ca3af; }
        .row { display: flex; gap: 4px; margin-bottom: 8px; }
        figure { margin: 0; }
        img { display: block; }
        figcaption { padding: 3px 0; }
    </style><h1>${title}</h1><p>${info.rows.join("  ")}</p>${views.map(row).join("")}`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    await sheet.screenshot({ path: out, fullPage: true });
    console.log(`${out}: ${counts.length} frames, counts ${start} to ${end}`);
    if (errors.length) {
        // the sheet is written, for a look at what the page did draw
        failed = true;
        console.error(`the page reported errors: ${errors.join(" | ")}`);
    }
} catch (e) {
    failed = true;
    console.error(e.message);
} finally {
    await browser.close();
    await server?.close();
}
process.exit(failed ? 1 : 0);
