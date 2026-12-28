// @vitest-environment node
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    renderCoordinateSheetPdf,
    type CoordinateSheet,
    type CoordinateSheetPdfArgs,
} from "../coordinateSheetPdf";
import { coordinateSheetFiles } from "../coordinateSheetFiles";
import { loadPdfFonts } from "../pdfFontFiles";

// cspell:words ページ カウント 歩 側線 Ελληνικά การแสดง

const headers = {
    page: "Pg",
    counts: "Ct",
    measures: "Measure",
    x: "Side to Side",
    y: "Front to Back",
};

const sheet = (
    drillNumber: string,
    rows: number,
    overrides: Partial<CoordinateSheet> = {},
): CoordinateSheet => ({
    drillNumber,
    name: `Name ${drillNumber}`,
    section: "Brass",
    label: "Trumpet",
    rows: Array.from({ length: rows }, (_, i) => ({
        page: String(i + 1),
        counts: "8",
        measures: `${i * 2 + 1}(1) → ${i * 2 + 3}(1)`,
        x: `S1: ${i % 5}.25 steps inside 35 yard line`,
        y: `${i % 7}.5 steps behind front hash (HS)`,
    })),
    ...overrides,
});

const args = (
    overrides: Partial<CoordinateSheetPdfArgs> = {},
): CoordinateSheetPdfArgs => ({
    sheets: [sheet("T1", 10), sheet("T2", 3)],
    quarterPages: false,
    includeMeasures: true,
    headers,
    showName: "Fall Show",
    exportedOn: new Date(2026, 0, 15),
    ...overrides,
});

const latin1 = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1");
const pageCount = (pdf: Uint8Array) =>
    latin1(pdf).match(/\/Type \/Page\b/g)?.length ?? 0;

/** The PDF's compressed streams that can be read as they are: the pages' drawing, mostly. */
function streamsOf(pdf: Uint8Array): string[] {
    const raw = latin1(pdf);
    const contents: string[] = [];
    const streams = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
    for (let match; (match = streams.exec(raw)); ) {
        try {
            contents.push(
                inflateSync(Buffer.from(match[1], "latin1")).toString("latin1"),
            );
        } catch {
            // Not compressed
        }
    }
    return contents;
}

/** The outlined rectangles on every page, as [x, y, width, height]. */
const outlinedBoxes = (pdf: Uint8Array) =>
    streamsOf(pdf).flatMap((content) =>
        [
            ...content.matchAll(
                /([\d.-]+) ([\d.-]+) ([\d.-]+) ([\d.-]+) re\s+S\b/g,
            ),
        ].map((match) => match.slice(1, 5).map(Number)),
    );

/** The text PDFKit drew, one string per `doc.text` call, page by page. */
function drawnText(pdf: Uint8Array): string[] {
    const text: string[] = [];
    for (const content of streamsOf(pdf)) {
        for (const array of content.matchAll(/\[([^\]]*)\] TJ/g))
            text.push(
                [...array[1].matchAll(/<([0-9a-f]*)>/gi)]
                    .map(([, hex]) =>
                        Buffer.from(hex, "hex").toString("latin1"),
                    )
                    .join(""),
            );
    }
    return text;
}

const embeddedFonts = (pdf: Uint8Array) =>
    new Set(
        [...latin1(pdf).matchAll(/\/BaseFont \/(?:[A-Z]{6}\+)?([\w-]+)/g)].map(
            ([, name]) => name,
        ),
    );

const write = (pdf: Uint8Array, name: string) => {
    if (process.env.OM_SHEET_OUT)
        writeFileSync(join(process.env.OM_SHEET_OUT, name), pdf);
};

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("renderCoordinateSheetPdf", () => {
    it("starts each full-page sheet on a page, with its bar, table and footer", async () => {
        const pdf = await renderCoordinateSheetPdf(args());
        write(pdf, "full.pdf");
        const text = drawnText(pdf);

        expect(pageCount(pdf)).toBe(2);
        for (const expected of [
            "T1",
            "Name T1",
            "Trumpet",
            "Pg",
            "Side to Side",
            "1(1) ",
            "S1: 0.25 steps inside 35 ",
            "Fall Show",
            `Exported ${new Date(2026, 0, 15).toLocaleDateString()}`,
            "Made with OpenMarch",
            "Page 1 of 2",
            "Page 2 of 2",
        ])
            expect(text.join("\n")).toContain(expected);
    });

    it("runs a long sheet on to more pages, repeating the headings", async () => {
        const pdf = await renderCoordinateSheetPdf(
            args({ sheets: [sheet("T1", 40)] }),
        );
        write(pdf, "long.pdf");

        expect(pageCount(pdf)).toBeGreaterThan(1);
        const headings = drawnText(pdf).filter((t) => t === "Side to Side");
        expect(headings).toHaveLength(pageCount(pdf));
        // The bar is only at the start
        expect(drawnText(pdf).filter((t) => t === "Name T1")).toHaveLength(1);
    });

    it("leaves out the measures column when asked", async () => {
        const text = drawnText(
            await renderCoordinateSheetPdf(args({ includeMeasures: false })),
        );
        expect(text).not.toContain("Measure");
        expect(text.join("\n")).not.toContain("→");
    });

    it("puts quarter sheets four to a page and fits 28 rows", async () => {
        // Quarter sheets use short coordinates
        const sheets = Array.from({ length: 6 }, (_, i) => {
            const quarter = sheet(`B${i + 1}`, 28, { label: "Page 1" });
            quarter.rows = quarter.rows.map((row, n) => ({
                ...row,
                measures: `${n * 2 + 1}-${n * 2 + 3}`,
                x: `S1: ${n % 5}.25 in 35`,
                y: `${n % 7}.5 BFH`,
            }));
            return quarter;
        });
        const pdf = await renderCoordinateSheetPdf(
            args({ sheets, quarterPages: true }),
        );
        write(pdf, "quarter.pdf");

        expect(pageCount(pdf)).toBe(2);
        const text = drawnText(pdf);
        for (let i = 1; i <= 6; i++) expect(text).toContain(`B${i}`);
        // Every row of every sheet
        expect(text.filter((t) => t === "28")).toHaveLength(6);
    });

    // Measured from 0.2.2's quarter sheets, which the browser laid out
    it.each([
        { includeMeasures: true, shares: [0.13, 0.086, 0.173, 0.306, 0.306] },
        { includeMeasures: false, shares: [0.157, 0.105, 0.369, 0.369] },
    ])(
        "shares a quarter sheet's table as the old sheets did (measures: $includeMeasures)",
        async ({ includeMeasures, shares }) => {
            const pdf = await renderCoordinateSheetPdf(
                args({
                    quarterPages: true,
                    includeMeasures,
                    sheets: [sheet("T1", 1)],
                }),
            );
            const [box, ...cells] = outlinedBoxes(pdf);
            const widths = cells
                .slice(0, shares.length)
                .map(([, , width]) => width);
            const table = widths.reduce((sum, width) => sum + width, 0);

            // The box's own line is inside its quarter of the page
            expect(box).toEqual([36.375, 36.375, 269.25, 359.25]);
            widths.forEach((width, i) =>
                expect(width / table).toBeCloseTo(shares[i], 2),
            );
        },
    );

    it("keeps a drill number on one line in its bar", async () => {
        const numbers = ["G1", "G10", "G14", "W7", "M12"];
        const text = drawnText(
            await renderCoordinateSheetPdf(
                args({ sheets: numbers.map((n) => sheet(n, 2)) }),
            ),
        );
        numbers.forEach((n) => expect(text).toContain(n));
    });

    it("prints a sheet's message when it has no rows", async () => {
        const text = drawnText(
            await renderCoordinateSheetPdf(
                args({
                    sheets: [
                        sheet("T1", 0, {
                            message: "No marcher pages provided",
                        }),
                    ],
                }),
            ),
        );
        expect(text.join(" ")).toContain("No marcher pages provided");
    });

    it("draws Japanese, Greek and Thai in Noto Sans", async () => {
        // The font files are read from node_modules
        vi.stubGlobal("fetch", async (url: string) => {
            const path = decodeURIComponent(url.replace(/^\/@fs/, ""));
            const bytes = readFileSync(path);
            return new Response(new Uint8Array(bytes));
        });
        const japanese = sheet("Ж1", 30, {
            name: "山田 花子",
            label: "トランペット",
            rows: Array.from({ length: 30 }, (_, i) => ({
                page: String(i + 1),
                counts: "8",
                measures: "1-3",
                x: `S1: 35ヤードラインの内側${i}歩`,
                y: "前の側線から後ろへ5歩 Ελληνικά การแสดง",
            })),
        });
        const japaneseHeaders = {
            page: "ページ",
            counts: "カウント",
            measures: "小節",
            x: "サイドトゥサイド",
            y: "フロントトゥバック",
        };
        const texts = [
            ...Object.values(japaneseHeaders),
            japanese.name,
            japanese.label,
            japanese.drillNumber,
            ...japanese.rows.flatMap((row) => Object.values(row)),
        ];
        const fonts = await loadPdfFonts(texts, "ja");
        const pdf = await renderCoordinateSheetPdf(
            args({
                sheets: [japanese],
                headers: japaneseHeaders,
                showName: "夏のショー",
                fonts,
            }),
        );
        write(pdf, "japanese.pdf");

        const names = embeddedFonts(pdf);
        expect([...names].some((n) => n.startsWith("NotoSansJP"))).toBe(true);
        expect([...names].some((n) => n.startsWith("NotoSansThai"))).toBe(true);
        expect(names.has("NotoSans-Regular")).toBe(true);
    });
});

describe("quarter sheets whose rows don't fit", () => {
    // As custom checkpoints with long names print
    const long = "3.25 steps behind the front edge of the drum major's podium";
    const longRows = (count: number) =>
        sheet("T1", count).rows.map((row, i) => ({
            ...row,
            page: `P${i + 1}`,
            x: long,
            y: `${long}, ${long}`,
        }));

    it("go on in another quarter, with every row", async () => {
        const pdf = await renderCoordinateSheetPdf(
            args({
                sheets: [sheet("T1", 28, { rows: longRows(28) })],
                quarterPages: true,
            }),
        );
        write(pdf, "quarter-long.pdf");
        const text = drawnText(pdf);
        for (let i = 1; i <= 28; i++) expect(text).toContain(`P${i}`);
        // The bar and headings are on each quarter
        const quarters = text.filter((word) => word === "Name T1").length;
        expect(quarters).toBeGreaterThan(1);
        expect(text.filter((word) => word === "Pg")).toHaveLength(quarters);
        // No cell runs past its box: the boxes end halfway down the page and
        // at its margin
        for (const [, y, , height] of outlinedBoxes(pdf)) {
            const boxBottom = y < 396 ? 396 : 792 - 36;
            expect(y + height).toBeLessThanOrEqual(boxBottom + 0.01);
        }
    });

    it("stay on one quarter when smaller text is enough", async () => {
        const pdf = await renderCoordinateSheetPdf(
            args({ sheets: [sheet("T1", 28)], quarterPages: true }),
        );
        expect(
            drawnText(pdf).filter((word) => word === "Name T1"),
        ).toHaveLength(1);
    });
});

describe("coordinateSheetFiles", () => {
    const sheets = [
        sheet("T1", 1),
        sheet("T2", 1, { name: "" }),
        sheet("D1", 1, { section: "Snare/Drum" }),
    ];
    const common = {
        sheets,
        showName: "Fall Show",
        date: "2026-01-15",
        singleName: "Fall Show-2026-01-15-coordinate-sheets.pdf",
    };

    it("makes one PDF with every sheet", () => {
        expect(
            coordinateSheetFiles({
                ...common,
                organizeBySection: false,
                quarterPages: false,
            }),
        ).toEqual([{ path: common.singleName, sheets }]);
    });

    it("makes a PDF per section for quarter sheets", () => {
        const files = coordinateSheetFiles({
            ...common,
            organizeBySection: true,
            quarterPages: true,
        });
        expect(files.map((file) => file.path)).toEqual([
            "Fall Show-2026-01-15-Brass.pdf",
            "Fall Show-2026-01-15-SnareDrum.pdf",
        ]);
        expect(files[0]!.sheets).toHaveLength(2);
    });

    it("makes a PDF per performer in section folders", () => {
        const files = coordinateSheetFiles({
            ...common,
            organizeBySection: true,
            quarterPages: false,
        });
        expect(files.map((file) => file.path)).toEqual([
            "Brass/Fall Show-2026-01-15-T1 - Name T1.pdf",
            "Brass/Fall Show-2026-01-15-T2.pdf",
            "SnareDrum/Fall Show-2026-01-15-D1 - Name D1.pdf",
        ]);
    });

    it("keeps PDFs apart whose names would be the same", () => {
        const organized = { ...common, organizeBySection: true };
        expect(
            coordinateSheetFiles({
                ...organized,
                quarterPages: true,
                sheets: ["A/B", "AB", "ab"].map((section) =>
                    sheet("T1", 1, { section }),
                ),
            }).map((file) => file.path),
        ).toEqual([
            "Fall Show-2026-01-15-AB.pdf",
            "Fall Show-2026-01-15-AB (2).pdf",
            "Fall Show-2026-01-15-ab (3).pdf",
        ]);
        expect(
            coordinateSheetFiles({
                ...organized,
                quarterPages: false,
                sheets: [
                    sheet("T1", 1, { name: "Ann?" }),
                    sheet("T1", 1, { name: "Ann" }),
                    sheet("T1", 1, { name: "Ann", section: "??" }),
                ],
            }).map((file) => file.path),
        ).toEqual([
            "Brass/Fall Show-2026-01-15-T1 - Ann.pdf",
            "Brass/Fall Show-2026-01-15-T1 - Ann (2).pdf",
            "Other/Fall Show-2026-01-15-T1 - Ann.pdf",
        ]);
    });

    it.each([true, false])(
        "shortens a long show name, not what tells files apart (quarter: %s)",
        (quarterPages) => {
            const files = coordinateSheetFiles({
                ...common,
                showName: "夏".repeat(200),
                organizeBySection: true,
                quarterPages,
                sheets: [sheet("T1", 1), sheet("D1", 1, { section: "Snare" })],
            });
            const names = files.map((file) => file.path.split("/").at(-1)!);
            const ends = quarterPages
                ? ["-2026-01-15-Brass.pdf", "-2026-01-15-Snare.pdf"]
                : [
                      "-2026-01-15-T1 - Name T1.pdf",
                      "-2026-01-15-D1 - Name D1.pdf",
                  ];
            names.forEach((name, i) => {
                expect(name.endsWith(ends[i])).toBe(true);
                expect(name.startsWith("夏夏夏")).toBe(true);
                expect(Buffer.byteLength(name)).toBeLessThanOrEqual(255);
            });
        },
    );
});
