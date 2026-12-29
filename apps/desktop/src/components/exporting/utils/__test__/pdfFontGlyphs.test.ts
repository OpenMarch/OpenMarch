// @vitest-environment node
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { viteAssetFile } from "@/test/viteAssetFile";
import { pdfFontGaps } from "../../../../../scripts/pdf-fonts/gaps.mjs";
import pdfFontGapsFile from "../pdfFontGaps.json";
import { loadPdfFonts, withoutGaps } from "../pdfFontFiles";
import { helveticaHas, pdfFontRuns } from "../pdfFonts";
import { renderCoordinateSheetPdf } from "../coordinateSheetPdf";
import { unpackWoff } from "../unpackWoff";

// cspell:words fontkit Yıldız Ґалина

/** What PDFKit draws embedded fonts with: it says whether a font has a glyph */
const requireHere = createRequire(import.meta.url);
const fontkit = createRequire(requireHere.resolve("pdfkit"))("fontkit") as {
    create(data: Buffer): { hasGlyphForCodePoint(cp: number): boolean };
};

const REGULAR = { bold: false, italic: false };

describe("the Noto pieces a PDF's text is drawn in", () => {
    beforeEach(() => {
        // Under Vite the font URLs are files on disk: read them
        vi.stubGlobal(
            "fetch",
            async (url: string) =>
                new Response(readFileSync(viteAssetFile(url))),
        );
    });
    afterEach(() => vi.unstubAllGlobals());

    it.each([
        ["Turkish", "tr", "Yıldız"],
        ["Ukrainian", "uk", "Ґалина ґ"],
        ["Japanese marks", "ja", "※ここで止まる―‥‐"],
        // In the piece PDFKit's own decompressor can't read
        ["Simplified Chinese", "zh-Hans", "璨瀚萱业華"],
        ["Japanese names without kana, in English", "en", "風間 業"],
        // Traditional Chinese has no glyph for these, though it's listed for them
        ["simplified characters in Traditional Chinese", "zh-Hant", "这个问题"],
    ])("have its characters: %s", async (_, language, text) => {
        const faces = await loadPdfFonts([text], language);
        for (const run of pdfFontRuns(text, faces, REGULAR)) {
            const font = run.face && fontkit.create(Buffer.from(run.face.data));
            for (const char of run.text) {
                const codePoint = char.codePointAt(0)!;
                expect(
                    font
                        ? font.hasGlyphForCodePoint(codePoint)
                        : helveticaHas(codePoint),
                    `${char} in ${run.face?.id ?? "Helvetica"}`,
                ).toBe(true);
            }
        }
    });

    it("print a name in the piece PDFKit can't unpack itself", async () => {
        const fonts = await loadPdfFonts(["璨"], "zh-Hans");
        const pdf = await renderCoordinateSheetPdf({
            sheets: [
                {
                    drillNumber: "T1",
                    name: "璨",
                    section: "Brass",
                    label: "Brass",
                    rows: [
                        { page: "1", counts: "8", measures: "", x: "", y: "" },
                    ],
                },
            ],
            quarterPages: false,
            includeMeasures: false,
            headers: {
                page: "Pg",
                counts: "Ct",
                measures: "M",
                x: "X",
                y: "Y",
            },
            showName: "Show",
            exportedOn: new Date("2026-01-15T12:00:00Z"),
            fonts,
        });
        expect(Buffer.from(pdf).toString("latin1")).toMatch(/NotoSansSC/);
    });
});

describe("pdfFontGaps.json", () => {
    it("matches the installed fonts (else run scripts/pdf-fonts/gaps.mjs)", () => {
        expect(pdfFontGapsFile).toEqual(pdfFontGaps());
    }, 60_000);

    it("is taken out of a piece's ranges", () => {
        expect(
            withoutGaps(
                [
                    [1, 10],
                    [20, 20],
                    [30, 40],
                ],
                [
                    [1, 2],
                    [5, 5],
                    [20, 20],
                    [38, 45],
                ],
            ),
        ).toEqual([
            [3, 4],
            [6, 10],
            [30, 37],
        ]);
    });
});

describe("unpackWoff", () => {
    it("leaves anything that isn't WOFF as it is", () => {
        const data = new Uint8Array(100);
        expect(unpackWoff(data)).toBe(data);
        expect(unpackWoff(new Uint8Array())).toEqual(new Uint8Array());
    });
});
