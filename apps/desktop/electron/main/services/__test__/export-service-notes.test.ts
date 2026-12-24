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

async function chartLines(notes: string): Promise<string[]> {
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

        const lines: string[] = [];
        for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
            const pdfPage = await doc.getPage(pageNumber);
            const content = await pdfPage.getTextContent();
            const rows = new Map<number, Array<{ x: number; text: string }>>();
            for (const item of content.items) {
                if (!("str" in item) || !item.str) continue;
                const x = item.transform[4];
                // The notes column is on the right side of the landscape page
                if (x < 500) continue;
                const y = Math.round(item.transform[5]);
                const row = rows.get(y) ?? [];
                row.push({ x, text: item.str });
                rows.set(y, row);
            }
            for (const y of [...rows.keys()].sort((a, b) => b - a)) {
                const row = rows
                    .get(y)!
                    .sort((a, b) => a.x - b.x)
                    .map((item) => item.text)
                    .join("");
                lines.push(row);
            }
        }
        return lines;
    } finally {
        fs.rmSync(exportDir, { recursive: true, force: true });
    }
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
});
