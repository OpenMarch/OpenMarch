/**
 * Fonts for text in drill chart PDFs that Helvetica can't draw.
 *
 * PDFKit's built-in Helvetica only has the Windows-1252 characters (Western
 * European letters). Anything else (Japanese, Chinese, Korean, Thai, Greek,
 * Cyrillic, most of Central Europe) used to come out as junk. Text Helvetica
 * covers still uses it, so those charts look as they always have; the rest is
 * drawn in Noto Sans, one small piece of the font at a time.
 *
 * The page picks and loads the pieces (`pdfFontFiles.ts`) and hands them to the
 * drawing code with the chart's other data, so this file is shared by both and
 * loads nothing itself.
 */

/** One piece of a font: the characters it has, and the font file. */
export interface PdfFontFace {
    /** Unique per piece and style, e.g. `noto-sans-jp-119-400-normal`. */
    id: string;
    /** The Fontsource family, e.g. `noto-sans-jp`. */
    family: string;
    weight: 400 | 700;
    italic: boolean;
    /** Inclusive code point ranges. */
    ranges: [number, number][];
    /** The WOFF file. */
    data: Uint8Array;
}

/** A font piece to load: where its file is, and what it is once loaded. */
export type PdfFontFile = Omit<PdfFontFace, "data"> & { url: string };

/** The style a piece of text asks for. */
export interface PdfTextStyle {
    bold: boolean;
    italic: boolean;
}

/** A run of text drawn in one font: Helvetica (`face` undefined) or a Noto piece. */
export interface PdfFontRun {
    text: string;
    face?: PdfFontFace;
    /** The face is regular where bold was asked for: draw it heavier. */
    fakeBold: boolean;
}

/** Characters outside Latin-1 that PDFKit's standard fonts encode (Windows-1252). */
const WIN_ANSI_EXTRAS = new Set([
    402, 8211, 8212, 8216, 8217, 8218, 8220, 8221, 8222, 8224, 8225, 8226, 8230,
    8364, 8240, 8249, 8250, 710, 8482, 338, 339, 732, 352, 353, 376, 381, 382,
]);

/** Whether Helvetica (and PDFKit's other standard fonts) can draw this character. */
export function helveticaHas(codePoint: number): boolean {
    return codePoint <= 0xff || WIN_ANSI_EXTRAS.has(codePoint);
}

/**
 * Arrows only the Chinese, Japanese and Korean fonts have, which measures use
 * ("1(1) → 3(1)"): drawn as lines (see ./pdfTextLayout.ts), the same in every
 * show, rather than fetch a CJK piece for them.
 */
export const DRAWN_ARROWS = new Set([0x2190, 0x2192]);

/** Whether a PDF draws this character without the Noto pieces. */
export function drawnWithoutFonts(codePoint: number): boolean {
    return helveticaHas(codePoint) || DRAWN_ARROWS.has(codePoint);
}

/** Whether any of these strings has a character Helvetica can't draw. */
export function needsPdfFonts(texts: Iterable<string>): boolean {
    for (const text of texts) {
        for (const char of text.normalize("NFC")) {
            if (!drawnWithoutFonts(char.codePointAt(0)!)) return true;
        }
    }
    return false;
}

export function faceHas(face: PdfFontFace, codePoint: number): boolean {
    for (const [from, to] of face.ranges) {
        if (codePoint >= from && codePoint <= to) return true;
    }
    return false;
}

/**
 * The face to draw a character in: the first (in the order given, which puts
 * the preferred family first) that has it, in the asked-for style if there is
 * one, otherwise that family's regular. Undefined when none has it.
 */
export function faceFor(
    codePoint: number,
    faces: readonly PdfFontFace[],
    style: PdfTextStyle,
): { face: PdfFontFace; fakeBold: boolean } | undefined {
    let fallback: PdfFontFace | undefined;
    for (const face of faces) {
        if (!faceHas(face, codePoint)) continue;
        if (
            face.weight === (style.bold ? 700 : 400) &&
            face.italic === style.italic
        )
            return { face, fakeBold: false };
        // The family's regular, when the style isn't there (CJK and Thai have
        // no italic, and only the regular weight ships)
        if (!fallback && face.weight === 400 && !face.italic) fallback = face;
    }
    return fallback && { face: fallback, fakeBold: style.bold };
}

/**
 * Splits text into runs that each draw in one font. Characters Helvetica has,
 * spaces included, stay in Helvetica, and so do the drawn arrows; a character no face has stays in
 * Helvetica too (and draws wrong, as before).
 */
export function pdfFontRuns(
    text: string,
    faces: readonly PdfFontFace[],
    style: PdfTextStyle,
): PdfFontRun[] {
    const runs: PdfFontRun[] = [];
    for (const char of text.normalize("NFC")) {
        const codePoint = char.codePointAt(0)!;
        const pick = drawnWithoutFonts(codePoint)
            ? undefined
            : faceFor(codePoint, faces, style);
        const last = runs[runs.length - 1];
        if (
            last &&
            last.face === pick?.face &&
            last.fakeBold === (pick?.fakeBold ?? false)
        ) {
            last.text += char;
        } else {
            runs.push({
                text: char,
                face: pick?.face,
                fakeBold: pick?.fakeBold ?? false,
            });
        }
    }
    return runs;
}
