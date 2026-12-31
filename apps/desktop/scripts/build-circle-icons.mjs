/* eslint-disable no-console -- a command-line script: it reports progress */
// Draws the round Windows and Linux app icon at every size those systems show, from the marcher
// in the macOS icon (build/icon.icon/Assets), and writes:
//   build/icon.ico             Windows app and installer (electron-builder's default)
//   web/public/favicon.ico     the same file: Windows' window icon and the web editor's tab
//   build/icons/<n>x<n>.png    Linux, one file a size, with a clear margin around the circle
//
// Each size is drawn on its own rather than scaled down. Up to 48 px the gap between hat and
// visor is snapped to one whole pixel; up to 32 px the jacket loses its buttons; up to 16 px
// only the head is drawn. After changing the marcher or this file, run it and commit the result:
//   pnpm --dir apps/desktop run icon:circle
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";

const desktop = new URL("../", import.meta.url);
const WINDOWS_SIZES = [16, 20, 24, 32, 40, 48, 64, 72, 96, 128, 256];
/** Icon size → circle diameter: about 7/8 of the icon, centered on whole pixels */
const LINUX_SIZES = {
    16: 14,
    22: 20,
    24: 20,
    32: 28,
    48: 42,
    64: 56,
    128: 112,
    256: 224,
    512: 448,
};

/** The drawing's canvas, and the marcher's own coordinates (the logo SVG's) within it */
const CANVAS = 1024;
const MARCHER = {
    centerX: 179.85,
    hatTop: 60.6,
    hatBottom: 122,
    visorTop: 123.85,
    bottom: 300,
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

/** The marcher's scale and the pixels above the hat, for a circle `size` pixels across */
function layout(size) {
    const pixel = CANVAS / size;
    if (size <= 16) {
        // The hat, down to the visor, is a whole number of pixels tall
        const hatPixels = size < 16 ? 4 : 5;
        return {
            scale: (hatPixels * pixel) / HAT_HEIGHT,
            top: 2 * pixel,
            body: "",
        };
    }
    if (size <= 32)
        return {
            // A quarter of the circle, which is whole pixels at 20, 24, 28 and 32
            scale: CANVAS / 4 / HAT_HEIGHT,
            top: (size > 20 ? 3 : 2) * pixel,
            body: jacket,
        };
    return { scale: 4.1877, top: 92, body: jacketWithButtons };
}

function circleSvg(size) {
    const pixel = CANVAS / size;
    const { scale, top, body } = layout(size);
    const x = CANVAS / 2 - MARCHER.centerX * scale;
    const y = top - MARCHER.hatTop * scale;
    const toMarcher = (canvasY) => (canvasY - y) / scale;
    let hatEnd = MARCHER.hatBottom;
    let visorStart = MARCHER.visorTop - 0.85;
    if (size <= 48) {
        const row = Math.ceil((MARCHER.visorTop * scale + y) / pixel - 0.05);
        hatEnd = toMarcher((row - 1) * pixel);
        visorStart = toMarcher(row * pixel);
    }
    const fadeEnd = Math.min(MARCHER.bottom, toMarcher(CANVAS));
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${CANVAS} ${CANVAS}">
<defs>
<clipPath id="circle"><circle cx="512" cy="512" r="512"/></clipPath>
<clipPath id="hat"><rect x="90" y="40" width="180" height="${hatEnd - 40}"/></clipPath>
<clipPath id="visor"><rect x="90" y="${visorStart}" width="180" height="90"/></clipPath>
<linearGradient id="background" x2="0" y2="1"><stop stop-color="#7655ff"/><stop offset="1" stop-color="#5a35f6"/></linearGradient>
<linearGradient id="marcher" gradientUnits="userSpaceOnUse" x1="0" y1="60" x2="0" y2="${fadeEnd}"><stop stop-color="#fff"/><stop offset="1" stop-color="#f3efff"/></linearGradient>
</defs>
<g clip-path="url(#circle)"><rect width="${CANVAS}" height="${CANVAS}" fill="url(#background)"/>
<g transform="translate(${x} ${y}) scale(${scale})" fill="url(#marcher)"><g clip-path="url(#hat)">${hat}</g><g clip-path="url(#visor)">${visor}</g>${strap}${body}</g></g></svg>`;
}

/** Draws the circle centered in a transparent square: its RGBA pixels and its PNG */
async function draw(page, iconSize, circleSize) {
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
            svg: circleSvg(circleSize),
            iconSize,
            offset: (iconSize - circleSize) / 2,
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
    for (const [size, circle] of Object.entries(LINUX_SIZES)) {
        const { png } = await draw(page, Number(size), circle);
        await writeFile(new URL(`${size}x${size}.png`, linux), png);
    }
} finally {
    await browser.close();
}
console.log("Wrote build/icon.ico, web/public/favicon.ico and build/icons");
