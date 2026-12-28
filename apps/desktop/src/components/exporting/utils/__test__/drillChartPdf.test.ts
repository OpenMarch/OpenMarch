// @vitest-environment node
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadPdfFonts } from "../pdfFontFiles";

// cspell:words การแสดง Zażółć gęślą Ελληνικά
import {
    drillChartPdfFileName,
    fieldImageDataUri,
    renderDrillChartPdf,
    type DrillChartPdfArgs,
} from "../drillChartPdf";

const PLACEHOLDER = "OPENMARCH_FIELD_IMAGE_PLACEHOLDER";

// A 1x1 PNG
const PNG = Uint8Array.from(
    Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
        "base64",
    ),
);

const svg = (withImage: boolean) =>
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="200" height="100" viewBox="0 0 200 100">` +
    (withImage
        ? `<image x="0" y="0" width="200" height="100" xlink:href="${PLACEHOLDER}"/>`
        : "") +
    `<rect x="10" y="10" width="20" height="20" fill="red"/>` +
    `<text x="40" y="50" font-size="12">T1</text></svg>`;

const page = (name: string, notes: string | null = null) => ({
    name,
    counts: 8,
    notes,
    measures: [
        { number: 1, counts: 4 },
        { number: 2, counts: 4 },
    ],
    measureBeatToStartOn: 1,
    measureBeatToEndOn: 4,
});

const args = (
    overrides: Partial<DrillChartPdfArgs> = {},
): DrillChartPdfArgs => ({
    svgPages: [svg(true), svg(true)],
    drillNumber: "T1",
    marcherCoordinates: ["Prev coord", "Here coord"],
    pages: [page("0"), page("1", "<p><strong>Big</strong> hit</p>")],
    showName: "Fall Show",
    individualCharts: true,
    exportedOn: new Date(2026, 0, 15),
    ...overrides,
});

const latin1 = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1");

/** The page objects in the PDF (their dictionaries aren't compressed). */
const pageCount = (pdf: Uint8Array) =>
    latin1(pdf).match(/\/Type \/Page\b/g)?.length ?? 0;

/** The text PDFKit drew: hex strings in the inflated content streams. */
function drawnText(pdf: Uint8Array): string {
    const raw = latin1(pdf);
    const text: string[] = [];
    const streams = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
    for (let match; (match = streams.exec(raw)); ) {
        let content: string;
        try {
            content = inflateSync(Buffer.from(match[1], "latin1")).toString(
                "latin1",
            );
        } catch {
            continue;
        }
        for (const array of content.matchAll(/\[([^\]]*)\] TJ/g)) {
            const parts = [...array[1].matchAll(/<([0-9a-f]*)>/gi)].map(
                ([, hex]) => Buffer.from(hex, "hex").toString("latin1"),
            );
            text.push(parts.join(""));
        }
    }
    return text.join("\n");
}

describe("renderDrillChartPdf", () => {
    it("draws a landscape Letter PDF with a page per SVG", async () => {
        const pdf = await renderDrillChartPdf(args());

        expect(latin1(pdf.subarray(0, 5))).toBe("%PDF-");
        expect(latin1(pdf.subarray(-6)).trim()).toBe("%%EOF");
        expect(pageCount(pdf)).toBe(2);
        expect(latin1(pdf)).toContain("/MediaBox [0 0 792 612]");
    });

    it("writes the title bar, details, notes and footer", async () => {
        const text = drawnText(await renderDrillChartPdf(args()));

        for (const expected of [
            "T1",
            "Fall Show",
            "Set: 1",
            "Counts:",
            "Measures:",
            "1 - 2",
            "Previous Coordinate:",
            "Prev coord",
            "Current Coordinate:",
            "Here coord",
            "Big",
            `Exported ${new Date(2026, 0, 15).toLocaleDateString()}`,
            "Made with OpenMarch",
            "Page 1 of 2",
            "Page 2 of 2",
        ])
            expect(text).toContain(expected);
    });

    it("keeps the spaces around bold and italic words in notes", async () => {
        const text = drawnText(
            await renderDrillChartPdf(
                args({
                    pages: [
                        page("0"),
                        page(
                            "1",
                            "<p><strong>Big</strong> hit, <em>then</em> <b>hold</b> &amp; turn</p>",
                        ),
                    ],
                }),
            ),
        ).replace(/\n/g, "");

        expect(text).toContain("Big hit, then hold & turn");
    });

    it("prints angle brackets and ampersands in notes as typed", async () => {
        const pdf = await renderDrillChartPdf(
            args({
                pages: [
                    page("0"),
                    page(
                        "1",
                        "<h2>Set &lt;A&gt;</h2><p>Horns up &lt;fast&gt; &amp; <strong>x &lt; y</strong> &amp;lt;</p>",
                    ),
                ],
                notesAppendixPages: [
                    { pageName: "1", notes: "<p>Then &lt;p&gt; slow</p>" },
                ],
            }),
        );
        const text = drawnText(pdf).replace(/\n/g, "");

        expect(text).toContain("Set <A>");
        expect(text).toContain("Horns up <fast> & x < y &lt;");
        expect(text).toContain("Then <p> slow");
    });

    it("prints the text after a heading in notes", async () => {
        const text = drawnText(
            await renderDrillChartPdf(
                args({
                    pages: [
                        page("0"),
                        page("1", "<h1>Opener</h1><p>Horns up</p>"),
                    ],
                }),
            ),
        );

        expect(text).toContain("Opener");
        expect(text).toContain("Horns up");
    });

    describe("lines of notes", () => {
        /** Each line drawn in the notes column, with its bold text in *asterisks* */
        const noteLines = async (notes: string): Promise<string[]> => {
            const pdf = await renderDrillChartPdf(
                args({ svgPages: [svg(false)], pages: [page("0", notes)] }),
            );
            const raw = latin1(pdf);
            const boldFonts = new Set(
                [...raw.matchAll(/\/(F\d+) (\d+) 0 R/g)]
                    .filter(([, , id]) =>
                        raw.match(
                            new RegExp(
                                `\\n${id} 0 obj\\s*<<[^>]*Helvetica-Bold`,
                            ),
                        ),
                    )
                    .map(([, name]) => name),
            );
            expect(boldFonts.size).toBeGreaterThan(0);

            const content = [
                ...raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g),
            ]
                .map(([, data]) => {
                    try {
                        return inflateSync(
                            Buffer.from(data!, "latin1"),
                        ).toString("latin1");
                    } catch {
                        return "";
                    }
                })
                .join("\n");
            const lines = new Map<string, { text: string; bold: boolean }[]>();
            for (const [, x, y, font, array] of content.matchAll(
                /1 0 0 1 ([\d.]+) ([\d.]+) Tm\s+\/(F\d+) [\d.]+ Tf[^[]*\[([^\]]*)\] TJ/g,
            )) {
                // The notes column, above the footer
                if (Number(x) < 500 || Number(y) < 22) continue;
                const text = [...array!.matchAll(/<([0-9a-f]*)>/gi)]
                    .map(([, hex]) =>
                        Buffer.from(hex!, "hex").toString("latin1"),
                    )
                    .join("")
                    // PDFKit writes "•" as WinAnsi's 0x95
                    .replace("", "•");
                const line = lines.get(y!) ?? [];
                const bold = boldFonts.has(font!);
                if (line.at(-1)?.bold === bold) line.at(-1)!.text += text;
                else line.push({ text, bold });
                lines.set(y!, line);
            }
            const all = [...lines.values()].map((line) =>
                line
                    .map(({ text, bold }) => (bold ? `*${text}*` : text))
                    .join(""),
            );
            return all.slice(all.indexOf("*Notes:*") + 1);
        };

        it.each([
            [
                "a line break",
                "<p><strong>One<br>Two</strong> three</p>",
                ["*One*", "*Two* three"],
            ],
            [
                "several line breaks",
                "<p>Go <b>one<br><br>two<br>three</b></p><p>four</p>",
                ["Go *one*", "*two*", "*three*", "four"],
            ],
            [
                "a line break in a list item",
                "<ul><li><p><strong>One<br>Two</strong></p></li></ul>",
                ["• *One*", "*Two*"],
            ],
            [
                "paragraphs",
                "<strong><p>One</p><p>Two</p></strong><p>three</p>",
                ["*One*", "*Two*", "three"],
            ],
            [
                "bold inside it",
                "<p><strong>One <b>two</b> three</strong> four</p>",
                ["*One two three* four"],
            ],
        ])("keeps bold across %s", async (_, html, expected) => {
            expect(await noteLines(html)).toEqual(expected);
        });

        it.each([
            [
                "items without paragraphs",
                "<ul><li>One</li><li>Two</li></ul><p>After</p>",
                ["• One", "• Two", "After"],
            ],
            [
                "nested items without paragraphs",
                "<ul><li>Parent<ul><li>Child</li></ul></li><li>Next</li></ul>",
                ["• Parent", "• Child", "• Next"],
            ],
            [
                "text around a list",
                "Before<ul><li>One</li></ul>After",
                ["Before", "• One", "After"],
            ],
            [
                "a heading that starts an item",
                "<ul><li><h2>Head</h2><p>Text</p></li></ul>",
                ["*• Head*", "Text"],
            ],
            [
                "a line break that starts an item",
                "<ul><li><p><br>One</p></li></ul>",
                ["• One"],
            ],
            [
                "an empty item",
                "<ul><li><p></p></li><li><p>Two</p></li></ul>",
                ["•", "• Two"],
            ],
            [
                "a line break in a heading",
                "<h1>One<br>Two</h1><p>Three</p>",
                ["*One*", "*Two*", "Three"],
            ],
            ["a small heading", "<h4>One</h4><p>Two</p>", ["One", "Two"]],
        ])("prints %s on the right lines", async (_, html, expected) => {
            expect(await noteLines(html)).toEqual(expected);
        });
    });

    describe("long notes", () => {
        /** What's drawn in the notes column of a one-page chart, piece by piece */
        const notesOf = async (
            notes: string,
            overrides: Partial<DrillChartPdfArgs> = {},
        ) => {
            const pdf = await renderDrillChartPdf(
                args({
                    svgPages: [svg(false)],
                    pages: [page("0", notes)],
                    ...overrides,
                }),
            );
            const text = drawnText(pdf);
            return {
                pages: pageCount(pdf),
                notes: text
                    .slice(text.indexOf("Notes:\n") + "Notes:\n".length)
                    .split("\nExported ")[0]!
                    .split("\n"),
            };
        };
        // PDFKit writes "…" as WinAnsi's 0x85
        const ELLIPSIS = "\x85";
        const lines = (count: number) =>
            Array.from({ length: count }, (_, i) => `Line ${i}`);

        it.each([
            [
                "a 600-character paragraph",
                `<p>${"Horns up on four. ".repeat(34)}</p>`,
            ],
            [
                "twelve short paragraphs",
                lines(12)
                    .map((line) => `<p>${line}</p>`)
                    .join(""),
            ],
            ["twelve lines", `<p>${lines(12).join("<br>")}</p>`],
            [
                "bold and plain words",
                `<p>${"Horns <strong>up on</strong> four. ".repeat(34)}</p>`,
            ],
            ["a long word", `<p>${"a".repeat(600)}</p>`],
            [
                "headings",
                lines(6)
                    .map((line) => `<h1>${line}</h1>`)
                    .join(""),
            ],
        ])("cuts %s to its page", async (_, html) => {
            const marcher = await notesOf(html);
            expect(marcher.pages).toBe(1);
            expect(marcher.notes.at(-1)!.endsWith(ELLIPSIS)).toBe(true);

            // The overview's wider column holds some of these whole
            const overview = await notesOf(html, { individualCharts: false });
            expect(overview.pages).toBe(1);
        });

        it.each([15, 17, 40])(
            "prints notes that start with %i blank lines above the footer",
            async (blank) => {
                const html = `<p>${"<br>".repeat(blank)}Hello</p>`;
                for (const individualCharts of [true, false]) {
                    const { pages, notes } = await notesOf(html, {
                        individualCharts,
                    });
                    expect(pages).toBe(1);
                    expect(notes).toEqual(["Hello"]);
                }
            },
        );

        it("keeps notes that fit whole", async () => {
            const { pages, notes } = await notesOf(
                "<p>One</p><p>Two</p><p>Three</p><p>Four</p>",
            );
            expect(pages).toBe(1);
            expect(notes).toEqual(["One", "Two", "Three", "Four"]);
        });

        it("marks the last line that fits when the rest is left out", async () => {
            const { notes } = await notesOf(
                lines(12)
                    .map((line) => `<p>${line}</p>`)
                    .join(""),
            );
            expect(notes).toEqual([
                "Line 0",
                "Line 1",
                "Line 2",
                "Line 3",
                `Line 4${ELLIPSIS}`,
            ]);
        });

        it("still prints them whole in the appendix", async () => {
            const html = lines(80)
                .map((line) => `<p>${line}.</p>`)
                .join("");
            const pdf = await renderDrillChartPdf(
                args({
                    svgPages: [svg(false)],
                    pages: [page("0", html)],
                    notesAppendixPages: [{ pageName: "0", notes: html }],
                }),
            );
            const text = drawnText(pdf);
            // One chart, then the appendix over two pages
            expect(pageCount(pdf)).toBe(3);
            for (const line of lines(80)) expect(text).toContain(`${line}.`);
        });
    });

    it("leaves out coordinates on the overview chart", async () => {
        const text = drawnText(
            await renderDrillChartPdf(
                args({ drillNumber: "MAIN", individualCharts: false }),
            ),
        );

        expect(text).toContain("MAIN");
        expect(text).not.toContain("Current Coordinate:");
    });

    it("adds a notes appendix page, counted in the footer", async () => {
        const pdf = await renderDrillChartPdf(
            args({
                notesAppendixPages: [
                    { pageName: "1", notes: "<p>Horns up on 4</p>" },
                    { pageName: "2", notes: "   " },
                ],
            }),
        );
        const text = drawnText(pdf);

        // Notes that are only spaces get no page
        expect(pageCount(pdf)).toBe(3);
        expect(text).toContain("Set 1");
        expect(text).toContain("Horns up on 4");
        expect(text).toContain("Page 3 of 3");
    });

    it("puts the field image in place of the placeholder", async () => {
        const withImage = await renderDrillChartPdf(
            args({ fieldImageDataUri: fieldImageDataUri(PNG) }),
        );
        const onePage = await renderDrillChartPdf(
            args({
                svgPages: [svg(true)],
                fieldImageDataUri: fieldImageDataUri(PNG),
            }),
        );
        const withoutImage = await renderDrillChartPdf(
            args({ svgPages: [svg(false), svg(false)] }),
        );
        const images = (pdf: Uint8Array) =>
            latin1(pdf).match(/\/Subtype \/Image/g)?.length ?? 0;

        expect(images(withImage)).toBeGreaterThan(0);
        // Embedded once, however many pages use it
        expect(images(withImage)).toBe(images(onePage));
        expect(images(withoutImage)).toBe(0);
    });

    it("draws a page whose SVG can't be read, with the details", async () => {
        const pdf = await renderDrillChartPdf(
            args({ svgPages: ["not an svg", svg(false)] }),
        );

        expect(pageCount(pdf)).toBe(2);
        expect(drawnText(pdf)).toContain("Set: 0");
    });
});

describe("fieldImageDataUri", () => {
    it("is null without an image", () => {
        expect(fieldImageDataUri(null)).toBeNull();
        expect(fieldImageDataUri(new Uint8Array())).toBeNull();
    });

    it.each([
        ["png", "89504e470d0a1a0a"],
        ["jpeg", "ffd8ffe000104a46"],
        ["gif", "474946383961"],
        ["webp", "524946461c00000057454250"],
        // Not one it knows: as before
        ["png", "00000020667479706176"],
    ])("says the image is a %s", (type, hex) => {
        const image = Uint8Array.from(Buffer.from(hex, "hex"));
        expect(fieldImageDataUri(image)).toMatch(
            new RegExp(`^data:image/${type};base64,`),
        );
    });

    it("encodes large images like Node's base64", () => {
        const image = Uint8Array.from({ length: 100_000 }, (_, i) => i % 251);
        expect(fieldImageDataUri(image)).toBe(
            `data:image/png;base64,${Buffer.from(image).toString("base64")}`,
        );
    });
});

describe("drillChartPdfFileName", () => {
    it("names the file after the show and drill number", () => {
        expect(drillChartPdfFileName("Fall Show", "T1")).toBe(
            "Fall Show-T1.pdf",
        );
    });

    it("drops characters file systems reject", () => {
        expect(drillChartPdfFileName("A/B: <Show>?", "T1")).toBe(
            "AB Show-T1.pdf",
        );
    });
});

describe("text Helvetica can't draw", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    /** The Noto pieces for these strings, read from the packages on disk */
    async function fontsFor(texts: string[]) {
        const root = join(__dirname, "../../../../..");
        vi.stubGlobal(
            "fetch",
            async (url: string) =>
                new Response(
                    readFileSync(
                        url.startsWith("/@fs/")
                            ? url.slice("/@fs".length)
                            : join(root, url),
                    ),
                ),
        );
        return loadPdfFonts(texts, "en");
    }

    const embeddedFonts = (pdf: Uint8Array) =>
        [...latin1(pdf).matchAll(/\/BaseFont \/([^\s/]+)/g)].map(([, name]) =>
            name!.replace(/^[A-Z]{6}\+/, ""),
        );

    it("draws Latin charts exactly as before when fonts are given", async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(new Date(2026, 0, 15));
        const fonts = await fontsFor(["Zażółć", "夏"]);
        expect(fonts.length).toBeGreaterThan(0);

        const without = await renderDrillChartPdf(args());
        const withFonts = await renderDrillChartPdf(args({ fonts }));

        expect(Buffer.from(withFonts).equals(Buffer.from(without))).toBe(true);
        expect(embeddedFonts(withFonts).some((f) => f.includes("Noto"))).toBe(
            false,
        );
    });

    it("draws Japanese, Thai, Greek and Central European text in Noto Sans", async () => {
        const japaneseLabelSvg =
            `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100">` +
            `<text x="40" y="50" font-size="12" font-weight="bold">夏1</text></svg>`;
        const custom = args({
            svgPages: [japaneseLabelSvg, svg(false)],
            drillNumber: "Ж1",
            showName: "夏のショー Été",
            pages: [
                page("Ελληνικά"),
                page(
                    "1",
                    "<p><strong>การแสดง</strong> Zażółć <em>gęślą</em></p>",
                ),
            ],
        });
        const fonts = await fontsFor([
            custom.showName,
            custom.drillNumber,
            ...custom.pages.flatMap((p) => [p.name, p.notes ?? ""]),
            ...custom.svgPages,
        ]);
        const pdf = await renderDrillChartPdf({ ...custom, fonts });
        if (process.env.OM_PDF_FONTS_OUT)
            writeFileSync(process.env.OM_PDF_FONTS_OUT, pdf);

        const names = embeddedFonts(pdf);
        expect(names).toEqual(
            expect.arrayContaining([
                expect.stringMatching(/^NotoSansJP/),
                expect.stringMatching(/^NotoSansThai/),
                expect.stringMatching(/^NotoSans-/),
                "Helvetica-Bold",
            ]),
        );
        // Latin text around them is still Helvetica
        expect(drawnText(pdf)).toContain("Set: ");
        expect(pageCount(pdf)).toBe(2);
    });
});
