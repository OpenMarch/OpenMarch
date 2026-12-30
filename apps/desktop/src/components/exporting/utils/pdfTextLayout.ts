/**
 * Measures, wraps and draws text in a PDFKit document at positions the
 * caller works out, for layouts PDFKit's own text flow can't do (table
 * cells that wrap, rows that must fit a page). Text is in Helvetica, with
 * characters Helvetica lacks in the Noto pieces (see ./pdfFonts.ts), so a
 * line can hold runs in several fonts: they're measured one by one, and
 * every run sits on the same baseline.
 *
 * Lines break between words, as `Intl.Segmenter` finds them, so Japanese,
 * Chinese and Thai, which don't put spaces between words, break too. A word
 * wider than the line breaks between its characters.
 */
import type PDFDocument from "pdfkit";
import {
    pdfFontRuns,
    type PdfFontFace,
    type PdfFontRun,
    type PdfTextStyle,
} from "./pdfFonts";

type Doc = InstanceType<typeof PDFDocument>;

/**
 * Arrows only the Chinese, Japanese and Korean fonts have, which measures use
 * ("1(1) → 3(1)"): this layout draws them as lines, the same in every show,
 * rather than have the export fetch a CJK piece for them.
 */
const ARROWS = /([\u2190\u2192])/;

/** `text` without what this layout draws itself, to find the fonts it needs. */
export const withoutDrawnArrows = (text: string) =>
    text
        .split(ARROWS)
        .filter((piece) => !ARROWS.test(piece))
        .join(" ");

export interface PdfTextRun extends PdfFontRun {
    width: number;
    /** An arrow drawn as lines (see `ARROWS`), pointing this way. */
    arrow?: "left" | "right";
}

/** A drawn arrow's width, in ems: about the arrows of the fonts that have one. */
const ARROW_WIDTH = 0.8;

/** One line of text, measured at the font size it was laid out at. */
export interface PdfTextLine {
    runs: PdfTextRun[];
    width: number;
}

export const REGULAR: PdfTextStyle = { bold: false, italic: false };
export const BOLD: PdfTextStyle = { bold: true, italic: false };

/** The standard Helvetica font in `style`. */
export function helveticaFont({ bold, italic }: PdfTextStyle): string {
    if (bold && italic) return "Helvetica-BoldOblique";
    if (bold) return "Helvetica-Bold";
    if (italic) return "Helvetica-Oblique";
    return "Helvetica";
}

const wordSegmenter =
    typeof Intl !== "undefined" && "Segmenter" in Intl
        ? new Intl.Segmenter(undefined, { granularity: "word" })
        : null;
const graphemeSegmenter =
    typeof Intl !== "undefined" && "Segmenter" in Intl
        ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
        : null;

/** `text` cut where a line may break: words and the spaces between them. */
export function breakPieces(text: string): string[] {
    if (wordSegmenter)
        return Array.from(wordSegmenter.segment(text), (s) => s.segment);
    return text.split(/(\s+)/).filter(Boolean);
}

/** `text`'s characters, keeping accents and combining marks with their letter. */
function characters(text: string): string[] {
    if (graphemeSegmenter)
        return Array.from(graphemeSegmenter.segment(text), (s) => s.segment);
    return Array.from(text);
}

const isSpace = (piece: string) => /^\s+$/.test(piece);

// eslint-disable-next-line max-lines-per-function
export function createPdfTextLayout(doc: Doc, fonts: readonly PdfFontFace[]) {
    // The Noto pieces are registered the first time they're used, so unused
    // ones stay out of the file
    const registered = new Set<string>();
    const fontFor = (run: PdfFontRun, style: PdfTextStyle) => {
        if (!run.face) return helveticaFont(style);
        if (!registered.has(run.face.id)) {
            doc.registerFont(run.face.id, run.face.data);
            registered.add(run.face.id);
        }
        return run.face.id;
    };
    // PDFKit keeps these to itself
    const state = doc as unknown as {
        _fontSize: number;
        _fillColor?: [PDFKit.Mixins.ColorValue, number?];
    };

    /** `text` in runs by font, each with its width at the current size. */
    function measure(text: string, style: PdfTextStyle): PdfTextRun[] {
        return text.split(ARROWS).flatMap((piece): PdfTextRun[] => {
            if (ARROWS.test(piece))
                return [
                    {
                        text: piece,
                        fakeBold: false,
                        width: ARROW_WIDTH * state._fontSize,
                        arrow: piece === "\u2190" ? "left" : "right",
                    },
                ];
            return pdfFontRuns(piece, fonts, style).map((run) => {
                doc.font(fontFor(run, style));
                return { ...run, width: doc.widthOfString(run.text) };
            });
        });
    }

    /** An arrow as lines, in the text's color, at the middle of lowercase letters. */
    function drawArrow(run: PdfTextRun, x: number, baseline: number) {
        const size = state._fontSize;
        const y = baseline - 0.26 * size;
        const [from, to] =
            run.arrow === "left"
                ? [x + run.width - 0.1 * size, x + 0.1 * size]
                : [x + 0.1 * size, x + run.width - 0.1 * size];
        const back = from < to ? -0.22 * size : 0.22 * size;
        doc.save()
            .lineWidth(0.07 * size)
            .lineCap("round")
            .lineJoin("round");
        if (state._fillColor) doc.strokeColor(...state._fillColor);
        doc.moveTo(from, y).lineTo(to, y).stroke();
        doc.moveTo(to + back, y - 0.2 * size)
            .lineTo(to, y)
            .lineTo(to + back, y + 0.2 * size)
            .stroke();
        doc.restore();
    }

    /** In points: a thousandth of a point is far below anything visible. */
    const FIT_TOLERANCE = 0.001;

    const lineOf = (runs: PdfTextRun[]): PdfTextLine => ({
        runs,
        width: runs.reduce((sum, run) => sum + run.width, 0),
    });

    /** Without the spaces at its end, which take no room at a line break. */
    function trimEnd(runs: PdfTextRun[], style: PdfTextStyle): PdfTextRun[] {
        const text = runs.map((run) => run.text).join("");
        const trimmed = text.trimEnd();
        return trimmed === text ? runs : measure(trimmed, style);
    }

    /** The width of `text` on one line, at the current font size. */
    function width(text: string, style: PdfTextStyle): number {
        return lineOf(measure(text, style)).width;
    }

    /**
     * `text` in lines no wider than `maxWidth`, at the current font size.
     * Line breaks in the text start a new line.
     */
    function wrap(
        text: string,
        style: PdfTextStyle,
        maxWidth: number,
    ): PdfTextLine[] {
        const lines: PdfTextLine[] = [];
        // Room measured as text width plus padding, less the padding, can come
        // out a hair short of the text width; that still fits
        const fits = (candidate: string) =>
            width(candidate, style) <= maxWidth + FIT_TOLERANCE;
        for (const paragraph of text.split(/\r?\n/)) {
            let current = "";
            const pieces = breakPieces(paragraph);
            const push = (line: string) => {
                lines.push(lineOf(trimEnd(measure(line, style), style)));
            };
            for (let i = 0; i < pieces.length; i++) {
                const piece = pieces[i];
                // A line doesn't start with spaces
                if (!current && isSpace(piece)) continue;
                const next = current + piece;
                if (fits(next.trimEnd())) {
                    current = next;
                    continue;
                }
                if (current) {
                    push(current);
                    current = "";
                    if (isSpace(piece)) continue;
                }
                // A word wider than the line: break it between characters
                if (!fits(piece)) {
                    for (const char of characters(piece)) {
                        if (current && !fits(current + char)) {
                            push(current);
                            current = "";
                        }
                        current += char;
                    }
                } else current = piece;
            }
            if (current.trim() || lines.length === 0 || !paragraph.trim())
                push(current);
        }
        return lines;
    }

    /**
     * Draws `line` with its baseline at `baseline`, starting at `x`. Bold
     * where a Noto piece only has regular is drawn heavier, outlined.
     */
    function draw(
        line: PdfTextLine,
        style: PdfTextStyle,
        x: number,
        baseline: number,
    ): void {
        let runX = x;
        for (const run of line.runs) {
            if (run.arrow) {
                drawArrow(run, runX, baseline);
                runX += run.width;
                continue;
            }
            doc.font(fontFor(run, style));
            if (run.fakeBold) {
                doc.save();
                doc.lineWidth(state._fontSize * 0.03);
                if (state._fillColor) doc.strokeColor(...state._fillColor);
            }
            doc.text(run.text, runX, baseline, {
                lineBreak: false,
                baseline: "alphabetic",
                fill: true,
                stroke: run.fakeBold,
            });
            if (run.fakeBold) doc.restore();
            runX += run.width;
        }
    }

    return { measure, width, wrap, draw, lineOf };
}

export type PdfTextLayout = ReturnType<typeof createPdfTextLayout>;
