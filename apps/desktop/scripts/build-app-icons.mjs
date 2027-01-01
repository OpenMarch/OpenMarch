/* eslint-disable no-console -- a command-line script: it reports progress */
// Draws the rounded-square Windows and Linux app icon at every size those systems show, plus the
// web editor's PWA icons, from the marcher in the macOS icon (build/icon.icon/Assets), and writes:
//   build/icon.ico                   Windows app and installer (electron-builder's default)
//   web/public/favicon.ico           the same file: Windows' window icon and the web editor's tab
//   build/icons/<n>x<n>.png          Linux, one file a size, with a clear margin around the tile
//   web/public/icon-{192,512}.png    desktop PWA icons (rounded square, matching Windows/Linux)
//   web/public/apple-touch-icon.png  iOS/iPadOS home screen (opaque square; iOS masks it)
//   web/public/icon-maskable-512.png Android/ChromeOS adaptive icon (opaque square, safe-zone top)
//
// Each size is drawn on its own rather than scaled down, as a button row is thinner than a pixel
// at small sizes and would blur away. Up to 48 px the gap between hat and visor is snapped to one
// whole pixel; from 28 to 48 px the button rows are too; at 20 and 24 px the whole jacket is
// placed on the pixel grid, and at 16 px the whole marcher, with room for one button row. After
// changing the marcher or this file, run it and commit the result:
//   pnpm --dir apps/desktop run icon:desktop
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";

const desktop = new URL("../", import.meta.url);
const WINDOWS_SIZES = [16, 20, 24, 32, 40, 48, 64, 72, 96, 128, 256];
/**
 * Icon size → tile width: about 7/8 of the icon, centered on whole pixels. At 16 px there's no
 * margin, as the marcher needs every pixel.
 */
const LINUX_SIZES = {
    16: 16,
    22: 20,
    24: 20,
    32: 28,
    48: 42,
    64: 56,
    128: 112,
    256: 224,
    512: 448,
};

/** The drawing's canvas, corner radius (~22%, matching macOS), and the marcher's own coordinates */
const CANVAS = 1024;
const CORNER_RADIUS = 228;
const MARCHER = {
    centerX: 179.85,
    hatTop: 60.6,
    hatWidth: 84,
    hatBottom: 122,
    visorTop: 123.85,
};
const HAT_HEIGHT = MARCHER.visorTop - MARCHER.hatTop;

const layer = async (name) => {
    const svg = await readFile(
        new URL(`build/icon.icon/Assets/${name}.svg`, desktop),
        "utf8",
    );
    return svg.match(/<g[^>]*>(.*)<\/g>/s)[1];
};
const shapes = (markup) => markup.match(/<(?:path|polygon)[^>]*\/>/g);
const [hat, visor] = shapes(await layer("hat"));
const strap = await layer("strap");
const [jacket, ...buttons] = shapes(await layer("body"));
// The first two button bars stop just short of the buttons at their right end, which leaves
// pinholes at large sizes
const jacketWithButtons = [jacket, ...buttons]
    .join("")
    .replace("197.54", "199")
    .replace("197.7 ", "199 ")
    .replace("195.78", "197.3")
    .replace("195.92", "197.3");

/**
 * The small tiles, in pixels: the clear rows above the hat (`top`), the hat's height down to the
 * visor (`hat`) and, where it isn't in proportion, its width. The jacket is the logo's with
 * `buttons` on those rows, or `cells` from the row `cellsTop` down: "X" is white, "x" and "o" are
 * softer. Without `hat`, the cells are the whole marcher.
 */
const SMALL = {
    16: {
        cellsTop: 2,
        cells: [
            "xXXXXx",
            "XXXXXX",
            "XXXXXX",
            "......",
            "XXXXXX",
            "XxXXxX",
            "X....X",
            "xXXXXx",
            "......",
            "XX..XX",
            "XxXXxX",
            "X....X",
            "X.XX.X",
            "X....X",
        ],
    },
    20: {
        top: 2,
        hat: 5,
        width: 8,
        cellsTop: 14,
        cells: [
            "XX....XX",
            "XXXXXXXX",
            "X......X",
            "X.XXXX.X",
            "X......X",
            "X.XXXX.X",
        ],
    },
    24: {
        top: 2,
        hat: 6,
        width: 8,
        cellsTop: 17,
        cells: [
            "XX....XX",
            "XXXXXXXX",
            "X......X",
            "X.XXXX.X",
            "X......X",
            "X.XXXX.X",
            "X......X",
        ],
    },
    28: { top: 2, hat: 7, buttons: [24, 26] },
    32: { top: 2, hat: 8, buttons: [27, 29] },
};
/** The rows of the buttons, and their width, in tiles that are otherwise the full logo */
const BUTTON_ROWS = {
    40: { rows: [36, 38], cells: "XXXXXX" },
    42: { rows: [38, 40], cells: "XXXXXX" },
    48: { rows: [43, 46], cells: "XXXXXXXX" },
};
const CELL_OPACITY = { X: 1, x: 0.6, o: 0.3 };

/** Whole pixels, centered in a tile `size` pixels across */
function cellRects(size, rows, top) {
    const pixel = CANVAS / size;
    return rows
        .flatMap((row, y) =>
            [...row].map((cell, x) =>
                cell in CELL_OPACITY
                    ? `<rect x="${(size / 2 - row.length / 2 + x) * pixel}" y="${(top + y) * pixel}" width="${pixel}" height="${pixel}" fill-opacity="${CELL_OPACITY[cell]}"/>`
                    : "",
            ),
        )
        .join("");
}

/** The logo's marcher, with its hat `top` down the canvas, and a jacket if it's drawn from paths */
function marcherSvg(size, { scaleX, scaleY, top, body }) {
    const pixel = CANVAS / size;
    const x = CANVAS / 2 - MARCHER.centerX * scaleX;
    const y = top - MARCHER.hatTop * scaleY;
    const toMarcher = (canvasY) => (canvasY - y) / scaleY;
    let hatEnd = MARCHER.hatBottom;
    let visorStart = MARCHER.visorTop - 0.85;
    if (size <= 48) {
        const row = Math.ceil((MARCHER.visorTop * scaleY + y) / pixel - 0.05);
        hatEnd = toMarcher((row - 1) * pixel);
        visorStart = toMarcher(row * pixel);
    }
    return `<clipPath id="hat"><rect x="90" y="40" width="180" height="${hatEnd - 40}"/></clipPath>
<clipPath id="visor"><rect x="90" y="${visorStart}" width="180" height="90"/></clipPath>
<g transform="translate(${x} ${y}) scale(${scaleX} ${scaleY})"><g clip-path="url(#hat)">${hat}</g><g clip-path="url(#visor)">${visor}</g>${strap}${body}</g>`;
}

function figureSvg(size, { scale = 4.1877, top = 92 } = {}) {
    const small = SMALL[size];
    if (!small) {
        if (size < 40) throw new Error(`no small drawing for ${size} px`);
        const snapped = BUTTON_ROWS[size];
        const marcher = marcherSvg(size, {
            scaleX: scale,
            scaleY: scale,
            top,
            body: snapped ? jacket : jacketWithButtons,
        });
        if (!snapped) return marcher;
        return (
            marcher +
            snapped.rows
                .map((row) => cellRects(size, [snapped.cells], row))
                .join("")
        );
    }
    const pixel = CANVAS / size;
    const {
        top: topPixels,
        hat: hatPixels,
        width,
        cells,
        cellsTop,
        buttons = [],
    } = small;
    const cellsSvg = cells ? cellRects(size, cells, cellsTop) : "";
    if (!hatPixels) return cellsSvg;
    const scaleY = (hatPixels * pixel) / HAT_HEIGHT;
    const marcher = marcherSvg(size, {
        scaleX: width ? (width * pixel) / MARCHER.hatWidth : scaleY,
        scaleY,
        top: topPixels * pixel,
        body: cells ? "" : jacket,
    });
    return (
        marcher +
        cellsSvg +
        buttons.map((row) => cellRects(size, ["XXXX"], row)).join("")
    );
}

function tileSvg(size, { rounded = true, scale, top = 92 } = {}) {
    const clip = rounded
        ? `<clipPath id="tile"><rect width="${CANVAS}" height="${CANVAS}" rx="${CORNER_RADIUS}" ry="${CORNER_RADIUS}"/></clipPath>`
        : "";
    const groupOpen = rounded ? `<g clip-path="url(#tile)">` : "<g>";
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${CANVAS} ${CANVAS}">
<defs>
${clip}
<linearGradient id="background" x2="0" y2="1"><stop stop-color="#7655ff"/><stop offset="1" stop-color="#5a35f6"/></linearGradient>
<linearGradient id="marcher" gradientUnits="userSpaceOnUse" x1="0" y1="${top}" x2="0" y2="${CANVAS}"><stop stop-color="#fff"/><stop offset="1" stop-color="#f3efff"/></linearGradient>
<mask id="figure" maskUnits="userSpaceOnUse" x="0" y="0" width="${CANVAS}" height="${CANVAS}"><g fill="#fff">${figureSvg(size, { scale, top })}</g></mask>
</defs>
${groupOpen}<rect width="${CANVAS}" height="${CANVAS}" fill="url(#background)"/>
<rect width="${CANVAS}" height="${CANVAS}" fill="url(#marcher)" mask="url(#figure)"/></g></svg>`;
}

/** Draws the tile centered in a transparent square: its RGBA pixels and its PNG */
async function draw(page, iconSize, tileSize, options) {
    const { rgba, png } = await page.evaluate(
        async ({ svg, iconSize, offset }) => {
            const image = new Image();
            image.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
            await image.decode();
            const canvas = document.createElement("canvas");
            canvas.width = canvas.height = iconSize;
            const context = canvas.getContext("2d");
            context.drawImage(image, offset, offset);
            return {
                rgba: Array.from(
                    context.getImageData(0, 0, iconSize, iconSize).data,
                ),
                png: canvas.toDataURL("image/png").split(",")[1],
            };
        },
        {
            svg: tileSvg(tileSize, options),
            iconSize,
            offset: (iconSize - tileSize) / 2,
        },
    );
    return { size: iconSize, rgba, png: Buffer.from(png, "base64") };
}

/** A 32-bit bitmap as .ico files hold it: rows bottom up, blue first, then a mask */
function icoBitmap({ size, rgba }) {
    const maskRow = Math.ceil(size / 32) * 4;
    const header = Buffer.alloc(40);
    header.writeUInt32LE(40, 0);
    header.writeInt32LE(size, 4);
    header.writeInt32LE(size * 2, 8);
    header.writeUInt16LE(1, 12);
    header.writeUInt16LE(32, 14);
    header.writeUInt32LE(size * size * 4 + maskRow * size, 20);
    const pixels = Buffer.alloc(size * size * 4);
    const mask = Buffer.alloc(maskRow * size);
    for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
            const from = ((size - 1 - y) * size + x) * 4;
            const [r, g, b, a] = rgba.slice(from, from + 4);
            pixels.set([b, g, r, a], (y * size + x) * 4);
            if (a === 0) mask[y * maskRow + (x >> 3)] |= 0x80 >> (x & 7);
        }
    return Buffer.concat([header, pixels, mask]);
}

/** Bitmaps, which every Windows icon reader takes, but for the 256 px one, a PNG to save space */
function ico(icons) {
    const directory = Buffer.alloc(6 + icons.length * 16);
    directory.writeUInt16LE(1, 2);
    directory.writeUInt16LE(icons.length, 4);
    const images = icons.map((icon) =>
        icon.size >= 256 ? icon.png : icoBitmap(icon),
    );
    let offset = directory.length;
    images.forEach((image, i) => {
        const entry = 6 + i * 16;
        directory[entry] = directory[entry + 1] = icons[i].size % 256;
        directory.writeUInt16LE(1, entry + 4);
        directory.writeUInt16LE(32, entry + 6);
        directory.writeUInt32LE(image.length, entry + 8);
        directory.writeUInt32LE(offset, entry + 12);
        offset += image.length;
    });
    return Buffer.concat([directory, ...images]);
}

const browser = await chromium.launch();
try {
    const page = await browser.newPage();
    const windows = [];
    for (const size of WINDOWS_SIZES)
        windows.push(await draw(page, size, size));
    const icoFile = ico(windows);
    await writeFile(new URL("build/icon.ico", desktop), icoFile);
    await writeFile(new URL("web/public/favicon.ico", desktop), icoFile);

    const linux = new URL("build/icons/", desktop);
    await rm(linux, { recursive: true, force: true });
    await mkdir(linux, { recursive: true });
    for (const [size, tile] of Object.entries(LINUX_SIZES)) {
        const { png } = await draw(page, Number(size), tile);
        await writeFile(new URL(`${size}x${size}.png`, linux), png);
    }

    const webPublic = new URL("web/public/", desktop);
    for (const size of [192, 512]) {
        const { png } = await draw(page, size, size);
        await writeFile(new URL(`icon-${size}.png`, webPublic), png);
    }
    const { png: appleTouch } = await draw(page, 180, 180, { rounded: false });
    await writeFile(new URL("apple-touch-icon.png", webPublic), appleTouch);
    const { png: maskable } = await draw(page, 512, 512, {
        rounded: false,
        scale: 4.02,
        top: 136,
    });
    await writeFile(new URL("icon-maskable-512.png", webPublic), maskable);
} finally {
    await browser.close();
}
console.log(
    "Wrote build/icon.ico, web/public/favicon.ico, build/icons and PWA icons",
);
