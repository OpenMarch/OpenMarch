/**
 * Works out `pdfFontGaps.json`: the characters each Noto Sans piece is listed for in
 * Fontsource's `unicode.json` but has no glyph for, where another piece does have one.
 * The lists overlap (`latin-ext` is listed for the Turkish ı, which only `latin` has), so the
 * first piece listed isn't always one that can draw the character.
 *
 * Run it after updating the `@fontsource/noto-sans*` packages, from `apps/desktop`:
 *
 *     node scripts/pdf-fonts/gaps.mjs
 *
 * `pdfFontGaps.test.ts` fails when the file is out of date.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { unpackWoff } from "../../src/components/exporting/utils/unpackWoff.ts";

// cspell:words fontsource fontkit

const DESKTOP = path.resolve(import.meta.dirname, "../..");
const FONTS = path.join(DESKTOP, "node_modules/@fontsource");
export const GAPS_FILE = path.join(
    DESKTOP,
    "src/components/exporting/utils/pdfFontGaps.json",
);

const FAMILIES = ["", "-thai", "-jp", "-sc", "-tc", "-kr"].map(
    (script) => `noto-sans${script}`,
);

/** What `pdfFontFiles.ts` loads of each family */
const stylesOf = (family) =>
    family === "noto-sans"
        ? ["400-normal", "700-normal", "400-italic", "700-italic"]
        : ["400-normal"];

/**
 * Characters that draw nothing (joiners, direction marks, variation selectors). A font needs
 * no glyph for them, so a missing one isn't a gap.
 */
const drawsNothing = (codePoint) =>
    /\p{Default_Ignorable_Code_Point}/u.test(String.fromCodePoint(codePoint));

function* listed(unicodeRange) {
    for (const part of unicodeRange.split(",")) {
        const [from, to = from] = part.trim().slice(2).split("-");
        for (let cp = parseInt(from, 16); cp <= parseInt(to, 16); cp++)
            yield cp;
    }
}

const hex = (codePoint) =>
    codePoint.toString(16).toUpperCase().padStart(4, "0");

/** [0x2010, 0x2011, 0x203b] → "U+2010-2011,U+203B" */
function toUnicodeRange(codePoints) {
    const ranges = [];
    for (const cp of codePoints) {
        const last = ranges.at(-1);
        if (last && last[1] === cp - 1) last[1] = cp;
        else ranges.push([cp, cp]);
    }
    return ranges
        .map(([a, b]) => `U+${hex(a)}${a === b ? "" : `-${hex(b)}`}`)
        .join(",");
}

/** The gaps, by piece: `{ "noto-sans-latin-ext": "U+0131,…" }` */
export function pdfFontGaps() {
    // The library PDFKit reads fonts with
    const require = createRequire(path.join(DESKTOP, "package.json"));
    const fontkit = createRequire(require.resolve("pdfkit"))("fontkit");

    const missing = new Map();
    const drawable = new Set();
    for (const family of FAMILIES) {
        const dir = path.join(FONTS, family);
        const subsets = JSON.parse(
            fs.readFileSync(path.join(dir, "unicode.json"), "utf8"),
        );
        for (const [key, unicodeRange] of Object.entries(subsets)) {
            const piece = `${family}-${key.replace(/[[\]]/g, "")}`;
            const fonts = stylesOf(family).map((style) =>
                fontkit.create(
                    unpackWoff(
                        fs.readFileSync(
                            path.join(dir, "files", `${piece}-${style}.woff`),
                        ),
                    ),
                ),
            );
            const lacks = [];
            for (const cp of listed(unicodeRange)) {
                if (cp <= 0xff) continue; // Helvetica draws these
                if (fonts.every((font) => font.hasGlyphForCodePoint(cp)))
                    drawable.add(cp);
                else if (!drawsNothing(cp)) lacks.push(cp);
            }
            missing.set(piece, lacks);
        }
    }
    const gaps = {};
    for (const [piece, lacks] of missing) {
        const elsewhere = lacks.filter((cp) => drawable.has(cp));
        if (elsewhere.length > 0)
            gaps[piece] = toUnicodeRange(elsewhere.sort((a, b) => a - b));
    }
    return gaps;
}

if (process.argv[1] === fileURLToPath(import.meta.url))
    fs.writeFileSync(GAPS_FILE, `${JSON.stringify(pdfFontGaps(), null, 4)}\n`);
