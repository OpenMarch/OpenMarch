/* eslint-disable max-lines-per-function */
/**
 * Draws coordinate sheet PDFs with PDFKit and returns the bytes. Shared by
 * the Electron main process (which writes the files, see
 * `electron/main/services/export-service.ts`) and the web build (which draws
 * them on a worker and hands them to the person, see
 * `web/renderer/coordinateSheetExport.ts`), so both print the same sheets.
 *
 * The layout follows the sheets desktop printed from HTML before: a grey bar
 * with the performer, then a table of pages, on Letter paper with the show's
 * name at the top and the OpenMarch footer at the bottom. A full-page sheet
 * starts a page and runs on to more, repeating the table's header row. Quarter
 * sheets go four to a page; if a sheet's rows don't fit, its text shrinks, and
 * then it goes on in another quarter.
 */
import PDFDocument from "pdfkit";
// @ts-ignore - svg-to-pdfkit doesn't have types
import SVGtoPDF from "svg-to-pdfkit";
import logoSvgRaw from "../../../assets/open-march-logo.svg?raw";
import type { PdfFontFace, PdfTextStyle } from "./pdfFonts";
import {
    BOLD,
    REGULAR,
    createPdfTextLayout,
    type PdfTextLayout,
    type PdfTextLine,
} from "./pdfTextLayout";

/** One page's row on a sheet, as printed. */
export interface CoordinateSheetRow {
    page: string;
    counts: string;
    measures: string;
    x: string;
    y: string;
}

/** One performer's sheet (or, for quarter sheets, one quarter of theirs). */
export interface CoordinateSheet {
    drillNumber: string;
    /** Empty when the performer has no name. */
    name: string;
    /** The section the sheet is filed under when sheets are organized by section. */
    section: string;
    /** The right of the grey bar: the section's name, or "Page 2" on a quarter sheet. */
    label: string;
    rows: CoordinateSheetRow[];
    /** Printed instead of the table when there are no rows. */
    message?: string;
}

/** The table's column headings, in the app's language. */
export type CoordinateSheetHeaders = CoordinateSheetRow;

export interface CoordinateSheetPdfArgs {
    sheets: CoordinateSheet[];
    quarterPages: boolean;
    includeMeasures: boolean;
    headers: CoordinateSheetHeaders;
    /** Printed at the top of every page. */
    showName: string;
    /** The date in the footer. Defaults to now. */
    exportedOn?: Date;
    /** Font pieces for text Helvetica can't draw, from `loadPdfFonts`. */
    fonts?: PdfFontFace[];
}

type Doc = InstanceType<typeof PDFDocument>;
type Column = keyof CoordinateSheetRow;

const PAGE = { width: 612, height: 792 };
const MARGIN = 36;
const CONTENT = {
    left: MARGIN,
    top: MARGIN,
    width: PAGE.width - 2 * MARGIN,
    bottom: PAGE.height - MARGIN,
};
const BORDER = "#888888";
const BAR = "#dddddd";
// The grey the printed header and footer came out in (their CSS said #999)
const CHROME = "#454545";
const LINE_WIDTH = 0.75;

// Arial's ascent and descent, which the HTML sheets were laid out with: the
// text sits where it did there
const ASCENT = 0.905;
const DESCENT = 0.212;

/** How each look sizes things, in points (the HTML's CSS pixels × 0.75). */
interface Look {
    columns: Record<Column, number>;
    bar: { size: number; padding: number; lineHeight: number };
    table: {
        size: number;
        lineHeight: number;
        headPad: { x: number; y: number };
        cellPad: { x: number; y: number };
        zebra: boolean;
    };
}

const FULL: Look = {
    columns: { page: 0.1, counts: 0.12, measures: 0.15, x: 0.315, y: 0.315 },
    bar: { size: 14.4, padding: 12, lineHeight: 1.15 },
    table: {
        size: 12,
        lineHeight: 1.15,
        headPad: { x: 6, y: 3 },
        cellPad: { x: 6, y: 3 },
        zebra: false,
    },
};

const QUARTER: Look = {
    // Shares, not percentages: the HTML's added up to more than its table, and
    // these come out as the browser shared it, with or without measures
    columns: { page: 0.15, counts: 0.1, measures: 0.2, x: 0.355, y: 0.355 },
    bar: { size: 12, padding: 6, lineHeight: 1.15 },
    table: {
        size: 7.5,
        lineHeight: 1.1,
        headPad: { x: 3, y: 1.5 },
        cellPad: { x: 2.25, y: 0.75 },
        zebra: true,
    },
};

/** Four quarter sheets to a page, in a 2 × 2 grid with a gap inside each box. */
const QUARTER_BOX = {
    width: CONTENT.width / 2,
    height: (CONTENT.bottom - CONTENT.top) / 2,
    /** 0.1 in inside the box's own line */
    padding: 7.2 + LINE_WIDTH,
};
/** Quarter sheet text shrinks no smaller than this to fit its rows. */
const QUARTER_MIN_SIZE = 5;

// svg-to-pdfkit prefers the root width/height attributes over the options,
// so strip them to make the logo scale to the size asked for
const logoSvg = (color: string) => {
    const rootTagEnd = logoSvgRaw.indexOf(">");
    const rootTag = logoSvgRaw
        .slice(0, rootTagEnd)
        .replace(/\s(width|height)="[^"]*"/g, "");
    return (rootTag + logoSvgRaw.slice(rootTagEnd)).replace(
        /currentColor/g,
        color,
    );
};
const LOGO_ASPECT = 54 / 32;
const FOOTER_BRANDING = "Made with OpenMarch";

const baselineIn = (lineTop: number, lineHeight: number, size: number) =>
    lineTop + (lineHeight - (ASCENT + DESCENT) * size) / 2 + ASCENT * size;

export async function renderCoordinateSheetPdf(
    args: CoordinateSheetPdfArgs,
): Promise<Uint8Array> {
    const {
        sheets,
        quarterPages,
        includeMeasures,
        headers,
        showName,
        exportedOn = new Date(),
        fonts = [],
    } = args;

    const doc = new PDFDocument({
        size: "LETTER",
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
        bufferPages: true,
        autoFirstPage: false,
    });
    const chunks: Uint8Array[] = [];
    doc.on("data", (chunk: Uint8Array) => chunks.push(chunk));
    const finished = new Promise<void>((resolve, reject) => {
        doc.on("end", () => resolve());
        doc.on("error", reject);
    });

    const text = createPdfTextLayout(doc, fonts);
    const columns: Column[] = [
        "page",
        "counts",
        ...(includeMeasures ? (["measures"] as const) : []),
        "x",
        "y",
    ];

    if (sheets.length === 0) doc.addPage();
    if (quarterPages) {
        const quarters = sheets.flatMap((sheet) =>
            layoutQuarterSheets(doc, text, sheet, columns, headers),
        );
        quarters.forEach((quarter, i) => {
            if (i % 4 === 0) doc.addPage();
            const boxX = CONTENT.left + (i % 2) * QUARTER_BOX.width;
            const boxY =
                CONTENT.top + (Math.floor(i / 2) % 2) * QUARTER_BOX.height;
            // Each box has its own line, so the two between boxes make a
            // thicker one to cut along
            doc.lineWidth(LINE_WIDTH)
                .strokeColor("#333333")
                .rect(
                    boxX + LINE_WIDTH / 2,
                    boxY + LINE_WIDTH / 2,
                    QUARTER_BOX.width - LINE_WIDTH,
                    QUARTER_BOX.height - LINE_WIDTH,
                )
                .stroke();
            drawQuarterSheet(
                doc,
                text,
                quarter,
                boxX + QUARTER_BOX.padding,
                boxY + QUARTER_BOX.padding,
            );
        });
    } else {
        for (const sheet of sheets) {
            doc.addPage();
            drawFullSheet(doc, text, sheet, columns, headers);
        }
    }

    drawChrome(doc, text, showName, exportedOn);
    doc.end();
    await finished;

    const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    const pdf = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        pdf.set(chunk, offset);
        offset += chunk.length;
    }
    return pdf;
}

/** A full-page sheet, running on to more pages if its rows need them. */
function drawFullSheet(
    doc: Doc,
    text: PdfTextLayout,
    sheet: CoordinateSheet,
    columns: Column[],
    headers: CoordinateSheetHeaders,
) {
    let y = CONTENT.top;
    y += drawBar(doc, text, sheet, FULL, CONTENT.left, y, CONTENT.width);
    if (sheet.rows.length === 0) {
        drawMessage(doc, text, sheet, FULL, y);
        return;
    }
    const table = layoutTable(
        doc,
        text,
        sheet,
        columns,
        headers,
        FULL,
        FULL.table.size,
        CONTENT.width,
    );
    drawRow(doc, text, table, table.head, CONTENT.left, y, null);
    y += table.head.height;
    table.rows.forEach((row) => {
        if (y + row.height > CONTENT.bottom) {
            // On to a new page, with the table's headings again
            doc.addPage();
            y = CONTENT.top;
            drawRow(doc, text, table, table.head, CONTENT.left, y, null);
            y += table.head.height;
        }
        drawRow(doc, text, table, row, CONTENT.left, y, null);
        y += row.height;
    });
}

/** Where a quarter sheet's bar and table go, inside its box's padding. */
const QUARTER_INSIDE = {
    width: QUARTER_BOX.width - 2 * QUARTER_BOX.padding,
    height: QUARTER_BOX.height - 2 * QUARTER_BOX.padding,
};

/** A quarter sheet and its table, at the size it's drawn. */
interface QuarterSheet {
    sheet: CoordinateSheet;
    /** Undefined when the sheet has no rows. */
    table?: Table;
}

/**
 * Lays out a quarter sheet. Its text shrinks until the rows fit; if they don't
 * at the smallest size (long checkpoint names, on several lines each), it's
 * split in two, each half with the performer's bar and the table's headings.
 */
function layoutQuarterSheets(
    doc: Doc,
    text: PdfTextLayout,
    sheet: CoordinateSheet,
    columns: Column[],
    headers: CoordinateSheetHeaders,
): QuarterSheet[] {
    if (sheet.rows.length === 0) return [{ sheet }];
    const bar = layoutBar(doc, text, sheet, QUARTER, QUARTER_INSIDE.width);
    const room = QUARTER_INSIDE.height - bar.height;
    let size = QUARTER.table.size;
    for (;;) {
        const table = layoutTable(
            doc,
            text,
            sheet,
            columns,
            headers,
            QUARTER,
            size,
            QUARTER_INSIDE.width,
        );
        if (table.height <= room) return [{ sheet, table }];
        if (size === QUARTER_MIN_SIZE) {
            if (sheet.rows.length === 1) return [{ sheet, table }];
            break;
        }
        size = Math.max(QUARTER_MIN_SIZE, size - 0.25);
    }
    const half = Math.ceil(sheet.rows.length / 2);
    return [sheet.rows.slice(0, half), sheet.rows.slice(half)].flatMap((rows) =>
        layoutQuarterSheets(doc, text, { ...sheet, rows }, columns, headers),
    );
}

/** A quarter sheet in its box, from `x` and `top`. */
function drawQuarterSheet(
    doc: Doc,
    text: PdfTextLayout,
    { sheet, table }: QuarterSheet,
    x: number,
    top: number,
) {
    const { width, height } = QUARTER_INSIDE;
    let y = top + drawBar(doc, text, sheet, QUARTER, x, top, width);
    if (!table) {
        drawMessage(doc, text, sheet, QUARTER, y, x, width);
        return;
    }
    // A single row taller than the box is cut off there, not over the next.
    // The outer half of the table's edge lines is outside the table
    doc.save()
        .rect(
            x - LINE_WIDTH / 2,
            top,
            width + LINE_WIDTH,
            height + LINE_WIDTH / 2,
        )
        .clip();
    drawRow(doc, text, table, table.head, x, y, null);
    y += table.head.height;
    table.rows.forEach((row, i) => {
        drawRow(
            doc,
            text,
            table,
            row,
            x,
            y,
            QUARTER.table.zebra && i % 2 === 0 ? "#f0f0f0" : null,
        );
        y += row.height;
    });
    doc.restore();
}

/** The grey bar's cells: drill number, name (taking the room left) and label. */
function layoutBar(
    doc: Doc,
    text: PdfTextLayout,
    sheet: CoordinateSheet,
    look: Look,
    width: number,
): { widths: number[]; lines: PdfTextLine[][]; height: number } {
    const { size, padding, lineHeight } = look.bar;
    const line = size * lineHeight;
    doc.fontSize(size);
    const cells = sheet.name.trim()
        ? [sheet.drillNumber, sheet.name, sheet.label]
        : [sheet.drillNumber, sheet.label];
    // The ends are as wide as their text (up to a third of the bar each);
    // the name takes what's left
    const widths = cells.map((cell) =>
        Math.min(text.width(cell, BOLD) + 2 * padding, width / 3),
    );
    if (cells.length === 3)
        widths[1] = Math.max(0, width - widths[0] - widths[2]);
    const lines = cells.map((cell, i) =>
        text.wrap(cell, BOLD, Math.max(1, widths[i] - 2 * padding)),
    );
    const height =
        Math.max(...lines.map((cellLines) => cellLines.length)) * line +
        2 * padding;
    return { widths, lines, height };
}

/** The grey bar with the performer. Returns its height. */
function drawBar(
    doc: Doc,
    text: PdfTextLayout,
    sheet: CoordinateSheet,
    look: Look,
    x: number,
    y: number,
    width: number,
): number {
    const { size, padding, lineHeight } = look.bar;
    const line = size * lineHeight;
    const { widths, lines, height } = layoutBar(doc, text, sheet, look, width);

    doc.rect(x, y, width, height).fill(BAR);
    doc.fillColor("black");
    let cellX = x;
    lines.forEach((cellLines, i) => {
        if (i > 0) {
            doc.save()
                .lineWidth(LINE_WIDTH)
                .dash(LINE_WIDTH, { space: LINE_WIDTH })
                .strokeColor(BORDER)
                .moveTo(cellX + LINE_WIDTH / 2, y)
                .lineTo(cellX + LINE_WIDTH / 2, y + height)
                .stroke()
                .restore();
        }
        cellLines.forEach((cellLine, n) =>
            text.draw(
                cellLine,
                BOLD,
                cellX + padding,
                baselineIn(y + padding + n * line, line, size),
            ),
        );
        cellX += widths[i];
    });
    return height;
}

/** What's printed instead of the table, when the sheet has no rows. */
function drawMessage(
    doc: Doc,
    text: PdfTextLayout,
    sheet: CoordinateSheet,
    look: Look,
    y: number,
    x = CONTENT.left,
    width = CONTENT.width,
) {
    if (!sheet.message) return;
    const size = look.table.size;
    const line = size * look.table.lineHeight;
    doc.fontSize(size).fillColor("black");
    text.wrap(sheet.message, REGULAR, width).forEach((messageLine, n) =>
        text.draw(
            messageLine,
            REGULAR,
            x,
            baselineIn(y + size + n * line, line, size),
        ),
    );
}

interface TableRow {
    cells: PdfTextLine[][];
    height: number;
    style: PdfTextStyle;
}

interface Table {
    columns: Column[];
    widths: number[];
    head: TableRow;
    rows: TableRow[];
    height: number;
    size: number;
    lineHeight: number;
    look: Look;
}

/** The table's rows, wrapped to their columns, at `size`. */
function layoutTable(
    doc: Doc,
    text: PdfTextLayout,
    sheet: CoordinateSheet,
    columns: Column[],
    headers: CoordinateSheetHeaders,
    look: Look,
    size: number,
    width: number,
): Table {
    // Widths as the HTML's fixed table layout shares them: in proportion,
    // filling the table
    const total = columns.reduce(
        (sum, column) => sum + look.columns[column],
        0,
    );
    const widths = columns.map(
        (column) => (look.columns[column] / total) * width,
    );
    const lineHeight = size * look.table.lineHeight;
    const scale = size / look.table.size;
    doc.fontSize(size);
    const rowOf = (
        values: CoordinateSheetRow,
        style: PdfTextStyle,
        pad: { x: number; y: number },
    ): TableRow => {
        const cells = columns.map((column, i) =>
            text.wrap(
                values[column],
                style,
                Math.max(1, widths[i] - 2 * pad.x * scale),
            ),
        );
        const lines = Math.max(1, ...cells.map((cell) => cell.length));
        return {
            cells,
            height: lines * lineHeight + 2 * pad.y * scale + LINE_WIDTH,
            style,
        };
    };
    const head = rowOf(headers, BOLD, look.table.headPad);
    const rows = sheet.rows.map((row) =>
        rowOf(row, REGULAR, look.table.cellPad),
    );
    return {
        columns,
        widths,
        head,
        rows,
        height: head.height + rows.reduce((sum, row) => sum + row.height, 0),
        size,
        lineHeight,
        look,
    };
}

/** Page, counts and measures sit in the middle of their cells; coordinates on the left. */
const centered = (column: Column, isHead: boolean) =>
    isHead || (column !== "x" && column !== "y");

function drawRow(
    doc: Doc,
    text: PdfTextLayout,
    table: Table,
    row: TableRow,
    x: number,
    y: number,
    fill: string | null,
) {
    const isHead = row === table.head;
    const pad = isHead ? table.look.table.headPad : table.look.table.cellPad;
    const scale = table.size / table.look.table.size;
    const rowWidth = table.widths.reduce((sum, width) => sum + width, 0);
    if (fill) doc.rect(x, y, rowWidth, row.height).fill(fill);
    doc.lineWidth(LINE_WIDTH).strokeColor(BORDER).fillColor("black");
    doc.fontSize(table.size);
    let cellX = x;
    table.columns.forEach((column, i) => {
        const width = table.widths[i];
        doc.rect(cellX, y, width, row.height).stroke();
        const lines = row.cells[i];
        // Rows are as tall as their tallest cell; the others' text is in the middle
        const textTop = y + (row.height - lines.length * table.lineHeight) / 2;
        lines.forEach((line, n) => {
            const lineX = centered(column, isHead)
                ? cellX + (width - line.width) / 2
                : cellX + pad.x * scale;
            text.draw(
                line,
                row.style,
                lineX,
                baselineIn(
                    textTop + n * table.lineHeight,
                    table.lineHeight,
                    table.size,
                ),
            );
        });
        cellX += width;
    });
}

/**
 * The show's name at the top of every page and the footer at the bottom,
 * drawn once the page count is known.
 */
function drawChrome(
    doc: Doc,
    text: PdfTextLayout,
    showName: string,
    exportedOn: Date,
) {
    const range = doc.bufferedPageRange();
    const headerLogo = logoSvg("black");
    const footerLogo = logoSvg("#737373");
    for (let i = range.start; i < range.start + range.count; i++) {
        doc.switchToPage(i);
        const logoHeight = 12;
        try {
            SVGtoPDF(doc, headerLogo, 12, 14, {
                width: logoHeight * LOGO_ASPECT,
                height: logoHeight,
            });
        } catch {
            // The show's name alone if the logo fails to draw
        }
        doc.fontSize(6).fillColor(CHROME);
        const name = text.lineOf(text.measure(showName, BOLD));
        text.draw(name, BOLD, (PAGE.width - name.width) / 2, 24.5);

        const footerBaseline = PAGE.height - 18.5;
        const exported = text.lineOf(
            text.measure(
                `Exported ${exportedOn.toLocaleDateString()}`,
                REGULAR,
            ),
        );
        text.draw(exported, REGULAR, 12, footerBaseline);

        const brand = text.lineOf(text.measure(FOOTER_BRANDING, REGULAR));
        const footerLogoHeight = 7.5;
        const footerLogoWidth = footerLogoHeight * LOGO_ASPECT;
        const gap = 3;
        const brandX = (PAGE.width - (footerLogoWidth + gap + brand.width)) / 2;
        try {
            SVGtoPDF(doc, footerLogo, brandX, footerBaseline - 6.5, {
                width: footerLogoWidth,
                height: footerLogoHeight,
            });
        } catch {
            // The words alone if the logo fails to draw
        }
        doc.fillColor(CHROME);
        text.draw(
            brand,
            REGULAR,
            brandX + footerLogoWidth + gap,
            footerBaseline,
        );

        const pageLabel = text.lineOf(
            text.measure(
                `Page ${i - range.start + 1} of ${range.count}`,
                REGULAR,
            ),
        );
        text.draw(
            pageLabel,
            REGULAR,
            PAGE.width - 12 - pageLabel.width,
            footerBaseline,
        );
    }
}
