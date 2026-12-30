// TEMPORARY (see ../README.md). A contact sheet of hair styles from the hair page: a row a style,
// from the front, the side, the back and three-quarter, on both frames, in a spread of skin tones
// and colors.
// usage (from apps/desktop, with `pnpm run view3d-web:dev` running):
//   node view3d-web/hair/sheet.mjs --out sheet.png [--styles lowBun,braid] [--tile 210]
//     [--quality high|low] [--url http://localhost:5173/hair/] [--columns 2]
/* eslint-disable no-console -- a command-line script: it reports to the terminal */
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(path.join(here, "../../package.json"))(
    "playwright",
);
const args = process.argv.slice(2);
const opt = (name, def) => {
    const i = args.indexOf(`--${name}`);
    return i < 0 ? def : args[i + 1];
};
const url = opt("url", "http://localhost:5173/hair/");
const tile = Number(opt("tile", "210"));
const columns = Number(opt("columns", "2"));
const out = path.resolve(opt("out", "hair-sheet.png"));

const COLORS = [
    ["honey", 0],
    ["darkBrown", 2],
    ["auburn", 1],
    ["softBlack", 4],
    ["chestnut", 1],
    ["espresso", 3],
    ["copper", 0],
    ["black", 5],
    ["blond", 0],
    ["coolBrown", 1],
];
// hair most often textured, on the skin tones it is mostly drawn for
const TEXTURED = [
    "afro",
    "twists",
    "puff",
    "boxBraids",
    "locs",
    "curlyPony",
    "braidsDown",
    "locsDown",
];
const DARK = [
    ["softBlack", 5],
    ["espresso", 3],
    ["black", 4],
    ["darkBrown", 2],
];
// which way they face, degrees: the light and the camera stay at the front
const VIEWS = [0, 90, 180, 140];

const browser = await chromium.launch({
    args: ["--use-gl=angle", "--ignore-gpu-blocklist"],
});
try {
    const page = await browser.newPage();
    const errors = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url, { timeout: 120000 });
    await page
        .waitForFunction(() => window.hair, null, { timeout: 60000 })
        .catch(() => {
            throw new Error(`the hair page didn't load: ${errors.join(" | ")}`);
        });
    const all = await page.evaluate(() => window.hair.styles);
    const styles = opt("styles") ? opt("styles").split(",") : all;
    const guards = styles.flatMap((style, i) =>
        ["feminine-average", "masculine-average"].map((body, k) => {
            const from = TEXTURED.includes(style) ? DARK : COLORS;
            const [color, tone] =
                from[(all.indexOf(style) * 3 + k) % from.length];
            return { style, body, color, tone, i, k };
        }),
    );
    const cells = await page.evaluate(
        ([guards, views, tile, quality]) => {
            window.hair.cast(
                guards.flatMap((g, n) =>
                    views.map((deg, v) => ({
                        ...g,
                        path: [[(n * 4 + v) * 6, 0]],
                        heading: [deg],
                    })),
                ),
                { counts: 4, quality },
            );
            return guards.map((g, n) =>
                views.map((_, v) => {
                    const x = (n * 4 + v) * 6;
                    return window.hair.shot(
                        {
                            count: 1,
                            from: [x, 1.68, 3.4],
                            at: [x, 1.6, 0],
                            fov: 12.5,
                        },
                        tile,
                        tile,
                    );
                }),
            );
        },
        [guards, VIEWS, tile, opt("quality", "high")],
    );
    const rows = styles.map((style, i) => {
        const pics = [0, 1]
            .map((k) =>
                cells[i * 2 + k]
                    .map(
                        (u) =>
                            `<img src="${u}" width="${tile}" height="${tile}">`,
                    )
                    .join(""),
            )
            .join('<span class="gap"></span>');
        return `<div class="row"><b>${style}</b><div>${pics}</div></div>`;
    });
    const sheet = await browser.newPage({
        viewport: { width: columns * (tile * 8 + 40) + 16, height: 600 },
    });
    await sheet.setContent(`<!doctype html><style>
        body { margin: 8px; background: #111827; color: #f3f4f6; font: 600 15px system-ui; }
        main { columns: ${columns}; column-gap: 24px; }
        .row { break-inside: avoid; padding-bottom: 8px; }
        .row div { display: flex; gap: 2px; margin-top: 3px; }
        .gap { width: 8px; }
    </style><main>${rows.join("")}</main>`);
    await sheet.screenshot({ path: out, fullPage: true });
    console.log(out, errors.length ? `errors: ${errors.join(" | ")}` : "");
    if (errors.length) process.exitCode = 1;
} finally {
    await browser.close();
}
