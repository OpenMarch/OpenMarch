/**
 * Picks and loads the Noto Sans pieces a drill chart export needs for text
 * Helvetica can't draw (see `pdfFonts.ts`). Runs in the page, on desktop and
 * the web alike; the drawing code gets the bytes.
 *
 * The fonts come from Fontsource, already split by character range. Only the
 * pieces the show's text uses are fetched, so a Japanese show name costs a few
 * small files rather than a whole font. Latin, Greek, Cyrillic and Vietnamese
 * (Noto Sans) come in regular, bold and italic; Japanese, Chinese, Korean and
 * Thai only in regular, drawn heavier where bold is asked for.
 *
 * Load it with `import()`: the file lists hundreds of font pieces.
 */
import {
    helveticaHas,
    needsPdfFonts,
    type PdfFontFace,
    type PdfFontFile,
} from "./pdfFonts";
import pdfFontGaps from "./pdfFontGaps.json";
import { unpackWoff } from "./unpackWoff";

// cspell:words fontsource woff hangul

const NODE_MODULES = "../../../../node_modules/@fontsource";

/** Each family's pieces and their characters, from Fontsource's unicode.json */
const unicodeFiles = import.meta.glob<Record<string, string>>(
    "../../../../node_modules/@fontsource/noto-sans{,-jp,-sc,-tc,-kr,-thai}/unicode.json",
    { eager: true, import: "default" },
);

/** The font files' URLs, by path */
const fontUrls = {
    ...import.meta.glob<string>(
        "../../../../node_modules/@fontsource/noto-sans/files/*-{400,700}-{normal,italic}.woff",
        { eager: true, query: "?url", import: "default" },
    ),
    ...import.meta.glob<string>(
        "../../../../node_modules/@fontsource/noto-sans-{jp,sc,tc,kr,thai}/files/*-400-normal.woff",
        { eager: true, query: "?url", import: "default" },
    ),
};

type CjkFamily =
    | "noto-sans-jp"
    | "noto-sans-sc"
    | "noto-sans-tc"
    | "noto-sans-kr";

const CJK_FAMILIES: CjkFamily[] = [
    "noto-sans-jp",
    "noto-sans-sc",
    "noto-sans-tc",
    "noto-sans-kr",
];

const isKana = (cp: number) =>
    (cp >= 0x3040 && cp <= 0x30ff) || (cp >= 0x31f0 && cp <= 0x31ff);
const isHangul = (cp: number) =>
    (cp >= 0xac00 && cp <= 0xd7af) ||
    (cp >= 0x1100 && cp <= 0x11ff) ||
    (cp >= 0x3130 && cp <= 0x318f);

/**
 * The order to try the Chinese, Japanese and Korean fonts in. Their Han
 * characters look different in each, so kana in the show means Japanese and
 * hangul Korean; otherwise the app's language decides, and Simplified Chinese
 * when that says nothing.
 */
export function cjkOrder(codePoints: Iterable<number>, language: string) {
    let first: CjkFamily = "noto-sans-sc";
    const lang = language.toLowerCase();
    if (lang.startsWith("ja")) first = "noto-sans-jp";
    else if (lang.startsWith("ko")) first = "noto-sans-kr";
    else if (/^zh-(hant|tw|hk|mo)/.test(lang)) first = "noto-sans-tc";
    for (const cp of codePoints) {
        if (isKana(cp)) {
            first = "noto-sans-jp";
            break;
        }
        if (isHangul(cp)) first = "noto-sans-kr";
    }
    return [first, ...CJK_FAMILIES.filter((family) => family !== first)];
}

/** "U+0460-052F,U+20B4" → [[0x460, 0x52f], [0x20b4, 0x20b4]] */
export function parseUnicodeRange(range: string): [number, number][] {
    return range.split(",").map((part) => {
        const [from, to] = part.trim().replace(/^U\+/i, "").split("-");
        const start = parseInt(from!, 16);
        return [start, to ? parseInt(to, 16) : start];
    });
}

/** Code point ranges without the characters in `gaps` */
export function withoutGaps(
    ranges: [number, number][],
    gaps: [number, number][],
): [number, number][] {
    let left = ranges;
    for (const [from, to] of gaps) {
        left = left.flatMap(([start, end]): [number, number][] => {
            if (to < start || from > end) return [[start, end]];
            const rest: [number, number][] = [
                [start, from - 1],
                [to + 1, end],
            ];
            return rest.filter(([a, b]) => a <= b);
        });
    }
    return left;
}

/**
 * Characters Fontsource lists for a piece that has no glyph for them, by piece, where another
 * piece does (made by `scripts/pdf-fonts/gaps.mjs`)
 */
const GAPS: Partial<Record<string, string>> = pdfFontGaps;

interface FontPiece {
    family: string;
    /** The Fontsource subset, e.g. `latin-ext` or `119` */
    subset: string;
    ranges: [number, number][];
}

let piecesByFamily: Map<string, FontPiece[]> | undefined;
function pieces(family: string): FontPiece[] {
    if (!piecesByFamily) {
        piecesByFamily = new Map();
        for (const [path, subsets] of Object.entries(unicodeFiles)) {
            const name = path.split("/").at(-2)!;
            piecesByFamily.set(
                name,
                Object.entries(subsets).map(([key, range]) => {
                    const subset = key.replace(/[[\]]/g, "");
                    const gaps = GAPS[`${name}-${subset}`];
                    const listed = parseUnicodeRange(range);
                    return {
                        family: name,
                        subset,
                        ranges: gaps
                            ? withoutGaps(listed, parseUnicodeRange(gaps))
                            : listed,
                    };
                }),
            );
        }
    }
    return piecesByFamily.get(family) ?? [];
}

async function fetchFont(url: string): Promise<Uint8Array> {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url} answered ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
}

/** Whether a family is one of the large ones, left out of the web editor's offline copy */
export const isLargeFont = (family: string) =>
    (CJK_FAMILIES as string[]).includes(family);

/** Where every font piece is */
export const allPdfFontUrls = () => Object.values(fontUrls);

/**
 * The font pieces these strings need, in the order the drawing code should try
 * them. Empty when Helvetica draws everything. `showTexts`, all of the show's
 * text, decides which Chinese, Japanese or Korean font comes first, so every
 * export of a show has the same one.
 */
export function pdfFontFilesFor(
    texts: Iterable<string>,
    language: string,
    showTexts: Iterable<string> = texts,
): PdfFontFile[] {
    const list = [...texts];
    if (!needsPdfFonts(list)) return [];

    const codePoints = new Set<number>();
    for (const text of list) {
        for (const char of text.normalize("NFC")) {
            const cp = char.codePointAt(0)!;
            if (!helveticaHas(cp)) codePoints.add(cp);
        }
    }

    const showCodePoints = [...showTexts].flatMap((text) =>
        [...text].map((char) => char.codePointAt(0)!),
    );
    const families = [
        "noto-sans",
        "noto-sans-thai",
        ...cjkOrder(showCodePoints, language),
    ];
    const wanted = new Map<string, FontPiece>();
    for (const cp of codePoints) {
        for (const family of families) {
            const piece = pieces(family).find((p) =>
                p.ranges.some(([from, to]) => cp >= from && cp <= to),
            );
            if (piece) {
                wanted.set(`${piece.family}-${piece.subset}`, piece);
                break;
            }
        }
    }

    const styles: { weight: 400 | 700; italic: boolean }[] = [
        { weight: 400, italic: false },
        { weight: 700, italic: false },
        { weight: 400, italic: true },
        { weight: 700, italic: true },
    ];
    const files: PdfFontFile[] = [];
    for (const { family, subset, ranges } of wanted.values()) {
        for (const { weight, italic } of styles) {
            const id = `${family}-${subset}-${weight}-${italic ? "italic" : "normal"}`;
            const url = fontUrls[`${NODE_MODULES}/${family}/files/${id}.woff`];
            if (url) files.push({ id, family, weight, italic, ranges, url });
        }
    }
    return files.sort(
        (a, b) => families.indexOf(a.family) - families.indexOf(b.family),
    );
}

/**
 * `pdfFontFilesFor`, loaded. Throws if one can't be: its characters would
 * print as junk.
 */
export async function loadPdfFonts(
    texts: Iterable<string>,
    language: string,
    showTexts: Iterable<string> = texts,
    load: (url: string) => Promise<Uint8Array> = fetchFont,
): Promise<PdfFontFace[]> {
    return Promise.all(
        pdfFontFilesFor(texts, language, showTexts).map(
            async ({ url, ...file }) => ({
                ...file,
                data: unpackWoff(await load(url)),
            }),
        ),
    );
}
