// TEMPORARY (see ../README.md). Makes the looks panel's hair portraits
// (src/view3d/assets/hair-portraits/portraits.webp): the styles in HAIR_STYLES' order, eight a row. Run it again
// after adding or changing a style.
// usage (from apps/desktop, with `pnpm run view3d-web:dev` running):
//   node view3d-web/hair/portraits.mjs [--url http://localhost:5173/hair/]
/* eslint-disable no-console -- a command-line script: it reports to the terminal */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(path.join(here, "../../package.json"))(
    "playwright",
);
const at = process.argv.indexOf("--url");
const url = at < 0 ? "http://localhost:5173/hair/" : process.argv[at + 1];
const SIZE = 128;
const COLUMNS = 8;
const out = path.join(
    here,
    "../../src/view3d/assets/hair-portraits/portraits.webp",
);

const browser = await chromium.launch({
    args: ["--use-gl=angle", "--ignore-gpu-blocklist"],
});
try {
    const page = await browser.newPage();
    await page.goto(url, { timeout: 60000 });
    await page.waitForFunction(() => window.hair, null, { timeout: 60000 });
    const data = await page.evaluate(
        async ([size, columns]) => {
            // drawn at twice the size, so edges are smooth
            const pictures = window.hair.portraits(size * 2);
            const sheet = document.createElement("canvas");
            sheet.width = columns * size;
            sheet.height = Math.ceil(pictures.length / columns) * size;
            const ctx = sheet.getContext("2d");
            ctx.imageSmoothingQuality = "high";
            for (const [i, src] of pictures.entries()) {
                const img = new Image();
                img.src = src;
                await img.decode();
                const x = (i % columns) * size;
                const y = Math.floor(i / columns) * size;
                ctx.drawImage(img, x, y, size, size);
            }
            return sheet.toDataURL("image/webp", 0.9);
        },
        [SIZE, COLUMNS],
    );
    const bytes = Buffer.from(data.split(",")[1], "base64");
    writeFileSync(out, bytes);
    console.log(out, `${(bytes.length / 1024).toFixed(0)} KB`);
} finally {
    await browser.close();
}
