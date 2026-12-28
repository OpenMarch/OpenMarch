/**
 * Text in drill chart SVGs (performer labels, mostly) that Helvetica can't
 * draw: each such `<text>` is split into `<tspan>`s whose font family names a
 * Noto piece from `pdfFonts.ts`. The drawing code registers those pieces with
 * PDFKit under that name, and svg-to-pdfkit's own font lookup finds them
 * (bold, where only a regular piece ships, it draws heavier itself).
 */
import { pdfFontRuns, type PdfFontFace } from "./pdfFonts";

const ENTITIES: Record<string, string> = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
};

function decodeXml(text: string): string {
    return text.replace(
        /&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi,
        (match, entity: string) => {
            if (entity[0] === "#") {
                const code =
                    entity[1] === "x" || entity[1] === "X"
                        ? parseInt(entity.slice(2), 16)
                        : parseInt(entity.slice(1), 10);
                return code <= 0x10ffff ? String.fromCodePoint(code) : match;
            }
            return ENTITIES[entity] ?? match;
        },
    );
}

function encodeXml(text: string): string {
    return text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}

/**
 * The SVG with its text in the given font pieces where Helvetica can't draw
 * it, and the pieces it now names (to register before drawing). Unchanged
 * when nothing needs them.
 */
export function svgTextInPdfFonts(
    svg: string,
    fonts: readonly PdfFontFace[],
): { svg: string; faces: PdfFontFace[] } {
    const used = new Map<string, PdfFontFace>();
    if (!fonts.length) return { svg, faces: [] };
    const out = svg.replace(
        /<text\b([^>]*)>([^<]*)<\/text>/g,
        (whole, attributes: string, content: string) => {
            const style = {
                bold: /\bfont-weight="(bold|[6-9]00)"/.test(attributes),
                italic: /\bfont-style="(italic|oblique)"/.test(attributes),
            };
            const runs = pdfFontRuns(decodeXml(content), fonts, style);
            if (!runs.some((run) => run.face)) return whole;
            const spans = runs
                .map((run) => {
                    if (!run.face) return encodeXml(run.text);
                    used.set(run.face.id, run.face);
                    return `<tspan font-family="${run.face.id}">${encodeXml(run.text)}</tspan>`;
                })
                .join("");
            return `<text${attributes}>${spans}</text>`;
        },
    );
    return { svg: out, faces: [...used.values()] };
}
