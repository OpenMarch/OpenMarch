// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    faceFor,
    helveticaHas,
    needsPdfFonts,
    pdfFontRuns,
    type PdfFontFace,
} from "../pdfFonts";
import { withoutDrawnArrows } from "../pdfTextLayout";
import { cjkOrder, loadPdfFonts, parseUnicodeRange } from "../pdfFontFiles";
import { svgTextInPdfFonts } from "../pdfFontsSvg";

// cspell:words fontsource tspans łřğα Ñandú żłćการแสดง Zażółć การแสดง

const face = (
    id: string,
    ranges: [number, number][],
    weight: 400 | 700 = 400,
    italic = false,
): PdfFontFace => ({
    id,
    family: id.split(":")[0]!,
    weight,
    italic,
    ranges,
    data: new Uint8Array(),
});

const greek = face("noto-sans:greek", [[0x370, 0x3ff]]);
const greekBold = face("noto-sans:greek", [[0x370, 0x3ff]], 700);
const kana = face("noto-sans-jp:kana", [[0x3040, 0x30ff]]);

describe("helveticaHas", () => {
    it("has Latin-1 and the Windows-1252 extras, nothing else", () => {
        for (const char of "Aé€—“”ŒšŸ ")
            expect(helveticaHas(char.codePointAt(0)!)).toBe(true);
        for (const char of "łřğαЖの夏ก")
            expect(helveticaHas(char.codePointAt(0)!)).toBe(false);
    });

    it("needs fonts only for text Helvetica lacks", () => {
        expect(needsPdfFonts(["Fall Show", "Été — “Ñandú”"])).toBe(false);
        expect(needsPdfFonts(["Fall Show", "夏のショー"])).toBe(true);
        // A decomposed é composes to Latin-1
        expect(needsPdfFonts(["Ete\u0301"])).toBe(false);
        // Drill charts have no arrows without one; coordinate sheets draw theirs
        expect(needsPdfFonts(["Closer → Finale"])).toBe(true);
        expect(
            needsPdfFonts(["1(1) → 3(1)", "← A"].map(withoutDrawnArrows)),
        ).toBe(false);
    });
});

describe("pdfFontRuns", () => {
    it("keeps Helvetica text in Helvetica and splits out the rest", () => {
        const runs = pdfFontRuns("Show: αβ ショー!", [greek, kana], {
            bold: false,
            italic: false,
        });
        expect(runs.map((run) => [run.text, run.face?.id])).toEqual([
            ["Show: ", undefined],
            ["αβ", "noto-sans:greek"],
            [" ", undefined],
            ["ショー", "noto-sans-jp:kana"],
            ["!", undefined],
        ]);
    });

    it("uses the bold piece where there is one, and draws regular heavier where not", () => {
        const style = { bold: true, italic: false };
        expect(faceFor(0x3b1, [greek, greekBold], style)).toEqual({
            face: greekBold,
            fakeBold: false,
        });
        expect(faceFor(0x30b7, [kana], style)).toEqual({
            face: kana,
            fakeBold: true,
        });
    });

    it("leaves characters no piece has in Helvetica", () => {
        const runs = pdfFontRuns("ก", [greek], { bold: false, italic: false });
        expect(runs).toEqual([{ text: "ก", face: undefined, fakeBold: false }]);
    });
});

describe("svgTextInPdfFonts", () => {
    it("splits labels Helvetica can't draw into tspans named for their piece", () => {
        const svg = `<svg><text x="1" y="2" font-weight="bold">A&amp;αの</text><text>T1</text></svg>`;
        const out = svgTextInPdfFonts(svg, [greek, kana]);
        expect(out.svg).toBe(
            `<svg><text x="1" y="2" font-weight="bold">A&amp;<tspan font-family="noto-sans:greek">α</tspan><tspan font-family="noto-sans-jp:kana">の</tspan></text><text>T1</text></svg>`,
        );
        expect(out.faces).toEqual([greek, kana]);
    });

    it("leaves the SVG alone when Helvetica draws all of it", () => {
        const svg = `<svg><text>Été</text></svg>`;
        expect(svgTextInPdfFonts(svg, [greek]).svg).toBe(svg);
    });
});

describe("pdfFontFiles", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("reads Fontsource's ranges", () => {
        expect(parseUnicodeRange("U+0460-052F,U+20B4")).toEqual([
            [0x460, 0x52f],
            [0x20b4, 0x20b4],
        ]);
    });

    it("tries Japanese first for kana, Korean for hangul, else the app's language", () => {
        const codes = (text: string) =>
            [...text].map((char) => char.codePointAt(0)!);
        expect(cjkOrder(codes("夏の"), "en")[0]).toBe("noto-sans-jp");
        expect(cjkOrder(codes("여름"), "en")[0]).toBe("noto-sans-kr");
        expect(cjkOrder(codes("夏"), "zh-Hant")[0]).toBe("noto-sans-tc");
        expect(cjkOrder(codes("夏"), "ja")[0]).toBe("noto-sans-jp");
        expect(cjkOrder(codes("夏"), "en")).toEqual([
            "noto-sans-sc",
            "noto-sans-jp",
            "noto-sans-tc",
            "noto-sans-kr",
        ]);
    });

    it("loads only the pieces the text uses, in the order to try them", async () => {
        // Under Vite the font URLs are files on disk: read them
        const root = join(__dirname, "../../../../..");
        const fetch = vi.fn(async (url: string) => {
            const file = url.startsWith("/@fs/")
                ? url.slice("/@fs".length)
                : join(root, url);
            return new Response(readFileSync(file));
        });
        vi.stubGlobal("fetch", fetch);

        expect(await loadPdfFonts(["Fall Show"], "en")).toEqual([]);
        expect(fetch).not.toHaveBeenCalled();

        const faces = await loadPdfFonts(
            ["Zażółć", "夏のショー", "การแสดง"],
            "en",
        );
        const families = faces.map((f) => f.family);
        // Noto Sans (all four styles), then Thai, then Japanese (kana)
        expect(families.indexOf("noto-sans")).toBe(0);
        expect(families.lastIndexOf("noto-sans")).toBeLessThan(
            families.indexOf("noto-sans-thai"),
        );
        expect(families.at(-1)).toBe("noto-sans-jp");
        expect(new Set(families)).toEqual(
            new Set(["noto-sans", "noto-sans-thai", "noto-sans-jp"]),
        );
        expect(
            faces
                .filter((f) => f.family === "noto-sans")
                .map((f) => [f.weight, f.italic]),
        ).toEqual(
            expect.arrayContaining([
                [400, false],
                [700, false],
                [400, true],
                [700, true],
            ]),
        );
        // A handful of small pieces, not whole fonts
        expect(faces.length).toBeLessThan(12);
        for (const f of faces) expect(f.data.byteLength).toBeGreaterThan(1000);
        // Every character Helvetica lacks is in one of them (ó is Helvetica's)
        for (const char of "żłćการแสดง夏のショー")
            expect(
                faces.some((f) =>
                    f.ranges.some(
                        ([a, b]) =>
                            char.codePointAt(0)! >= a &&
                            char.codePointAt(0)! <= b,
                    ),
                ),
            ).toBe(true);
    });
});
