// @vitest-environment node
// cspell:ignore Hornsupon
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";

vi.mock("electron", () => ({
    app: { getPath: () => os.tmpdir() },
    BrowserWindow: {},
    dialog: {},
    ipcMain: {},
    shell: {},
}));
vi.mock("electron-store", () => ({
    default: class {
        get() {}
        set() {}
    },
}));

const { PDFExportService } =
    await import("@om-electron/main/services/export-service");

const PAGE_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"></svg>';
const STANDARD_FONTS = path.resolve(
    path.dirname(require.resolve("pdfjs-dist/package.json")),
    "standard_fonts",
);

async function noteRuns(
    notes: string,
): Promise<Array<{ x: number; y: number; text: string }>> {
    const exportDir = fs.mkdtempSync(path.join(os.tmpdir(), "notes-pdf-"));
    try {
        const page = {
            id: 1,
            name: "1",
            counts: 8,
            notes,
            order: 0,
            nextPageId: null,
            previousPageId: null,
            isSubset: false,
            duration: 4,
            beats: [],
            measures: null,
            measureBeatToStartOn: null,
            measureBeatToEndOn: null,
            timestamp: 0,
        };
        await PDFExportService.generateDocForMarcher({
            svgPages: [PAGE_SVG],
            drillNumber: "MAIN",
            marcherCoordinates: [],
            pages: [page as never],
            showName: "Show",
            exportDir,
            individualCharts: true,
        });

        const pdfPath = path.join(exportDir, "Show-MAIN.pdf");
        const pdf = new Uint8Array(fs.readFileSync(pdfPath));
        const doc = await pdfjs.getDocument({
            data: pdf,
            useSystemFonts: true,
            standardFontDataUrl: `${STANDARD_FONTS}/`,
        }).promise;

        const runs: Array<{ x: number; y: number; text: string }> = [];
        for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
            const pdfPage = await doc.getPage(pageNumber);
            const content = await pdfPage.getTextContent();
            for (const item of content.items) {
                if (!("str" in item) || !item.str) continue;
                const x = item.transform[4];
                // The notes column is on the right side of the landscape page
                if (x < 500) continue;
                runs.push({
                    x,
                    y: Math.round(item.transform[5]),
                    text: item.str,
                });
            }
        }
        return runs;
    } finally {
        fs.rmSync(exportDir, { recursive: true, force: true });
    }
}

async function chartLines(notes: string): Promise<string[]> {
    const rows = new Map<number, Array<{ x: number; text: string }>>();
    for (const run of await noteRuns(notes)) {
        const row = rows.get(run.y) ?? [];
        row.push(run);
        rows.set(run.y, row);
    }
    return [...rows.keys()]
        .sort((a, b) => b - a)
        .map((y) =>
            rows
                .get(y)!
                .sort((a, b) => a.x - b.x)
                .map((item) => item.text)
                .join(""),
        );
}

describe("drill chart PDF notes", () => {
    beforeEach(() => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        PDFExportService.clearFieldImageCache();
    });

    afterEach(() => {
        PDFExportService.clearFieldImageCache();
        vi.restoreAllMocks();
    });

    it("keeps the spaces around bold inline words", async () => {
        const lines = await chartLines(
            "<p>Horns <strong>up</strong> on count 5</p>",
        );
        expect(lines).toContain("Horns up on count 5");
        expect(lines.join(" ")).not.toContain("Hornsupon");
    });

    it("keeps list bullets on the same line as their item text", async () => {
        const lines = await chartLines(
            "<ul><li><p>First item</p></li><li><p>Horns <strong>up</strong> on count 5</p></li></ul>",
        );
        expect(lines).toContain("• First item");
        expect(lines).toContain("• Horns up on count 5");
        expect(lines).not.toContain("•");
    });

    it("keeps a nested list's parent item on one line", async () => {
        const lines = await chartLines(
            "<ul><li><p>Parent</p><ul><li><p>Child</p></li></ul></li></ul>",
        );
        expect(lines).toContain("• Parent");
        expect(lines).toContain("• Child");
        expect(lines).not.toContain("•");
    });

    it("keeps paragraph text when a list item contains a heading", async () => {
        const lines = await chartLines(
            "<ul><li><p>First</p><h2>Second</h2></li></ul>",
        );
        expect(lines).toContain("• First");
        expect(lines).toContain("Second");
    });

    it("trims whitespace across inline runs before filtering empty runs", async () => {
        const lines = await chartLines(
            "<p><strong> </strong> <em>Text</em> <strong> </strong></p>",
        );
        expect(lines).toContain("Text");
        // The leading bold space run must be trimmed, not drawn before "Text".
        const runs = await noteRuns(
            "<p><strong> </strong> <em>Text</em> <strong> </strong></p>",
        );
        const leadingX = runs.find((run) => run.text === "Notes:")!.x;
        const textRun = runs.find((run) => run.text === "Text")!;
        expect(textRun.x).toBeCloseTo(leadingX);
    });
});
