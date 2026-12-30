import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type Page from "../../../../src/global/classes/Page";
import { PDFExportService } from "../export-service";

const { showSaveDialog, show } = vi.hoisted(() => ({
    showSaveDialog: vi.fn(),
    show: { image: undefined as Uint8Array | undefined },
}));
vi.mock("electron", () => ({
    dialog: { showSaveDialog },
    BrowserWindow: { getFocusedWindow: () => null },
    app: { getPath: () => "" },
    shell: {},
}));
vi.mock("electron-store", () => ({ default: class {} }));
// The show has no field image, unless a test sets one
vi.mock("../../../database/database.services", () => ({
    getDbPath: () => "",
    getOrmConnection: () => ({
        query: { field_properties: { findFirst: async () => show } },
    }),
}));
vi.mock("../../i18n", () => ({ t: (key: string) => key }));

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"><rect x="10" y="10" width="20" height="20" fill="red"/></svg>`;

const set = (order: number, overrides: Partial<Page> = {}) =>
    ({
        id: order,
        name: String(order),
        order,
        counts: 8,
        notes: null,
        measures: [
            { number: order * 2 - 1, counts: 4 },
            { number: order * 2, counts: 4 },
        ],
        measureBeatToStartOn: 1,
        measureBeatToEndOn: 4,
        ...overrides,
    }) as Page;

/** The text on each page of the PDF, as PDFKit drew it */
function pagesOf(file: string): string[] {
    const raw = readFileSync(file).toString("latin1");
    return [...raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)].flatMap(
        ([, data]) => {
            let content: string;
            try {
                content = inflateSync(Buffer.from(data!, "latin1")).toString(
                    "latin1",
                );
            } catch {
                return [];
            }
            const lines = [...content.matchAll(/\[([^\]]*)\] TJ/g)].map(
                ([, array]) =>
                    [...array!.matchAll(/<([0-9a-f]*)>/gi)]
                        .map(([, hex]) =>
                            Buffer.from(hex!, "hex").toString("latin1"),
                        )
                        .join(""),
            );
            return lines.length > 0 ? [lines.join("\n")] : [];
        },
    );
}

describe("a drill chart PDF", () => {
    let dir: string;
    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), "drill-chart-test-"));
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    const exportChart = async (pages: Page[]) => {
        await PDFExportService.generateDocForMarcher({
            svgPages: pages.map(() => SVG),
            drillNumber: "T1",
            marcherCoordinates: pages.map(() => "S1: On 40 yard line"),
            pages,
            showName: "Nocturne",
            exportDir: dir,
            individualCharts: true,
        });
        return pagesOf(join(dir, "Nocturne-T1.pdf"));
    };

    it("doesn't call every set the start of a show with no measures", async () => {
        const none = {
            measures: null,
            measureBeatToStartOn: null,
            measureBeatToEndOn: null,
        };
        const pages = await exportChart([
            set(0, { ...none, counts: 0 }),
            set(1, none),
            set(2, none),
        ]);
        expect(pages).toHaveLength(3);
        // Control: page 0 is the start
        expect(pages[0]).toContain("START");
        for (const page of pages.slice(1))
            expect(page).toMatch(/Measures:[\s\S]*?-/);
        for (const page of pages.slice(1)) expect(page).not.toContain("START");
    });

    describe("with a field image", () => {
        /** A 4 by 1 WebP, and the PNG the page converts it to */
        const WEBP =
            "524946461c000000574542505650384c0f0000002f030000000710fd8ffe0722a2ff0100";
        const PNG =
            "89504e470d0a1a0a0000000d4948445200000004000000010802000000765e989a0000000d49444154789c6338a1a10147001efd04610bd608430000000049454e44ae426082";
        const bytes = (hex: string) => Uint8Array.from(Buffer.from(hex, "hex"));
        const IMAGE_SVG = SVG.replace(
            "<rect",
            '<image x="0" y="0" width="200" height="100" xlink:href="OPENMARCH_FIELD_IMAGE_PLACEHOLDER"/><rect',
        ).replace("<svg", '<svg xmlns:xlink="http://www.w3.org/1999/xlink"');

        afterEach(() => {
            show.image = undefined;
            PDFExportService.clearFieldImageCache();
        });

        /** How many images the PDF of an export started as the dialog does has */
        const imagesDrawn = async (fieldImage?: Uint8Array) => {
            showSaveDialog.mockResolvedValue({ filePath: dir });
            const { exportDir } = await PDFExportService.createExportDirectory(
                "Nocturne",
                fieldImage,
            );
            await PDFExportService.generateDocForMarcher({
                svgPages: [IMAGE_SVG],
                drillNumber: "T1",
                marcherCoordinates: [""],
                pages: [set(0)],
                showName: "Nocturne",
                exportDir,
                individualCharts: true,
            });
            const pdf = readFileSync(join(dir, "Nocturne-T1.pdf"));
            return pdf.toString("latin1").split("/Subtype /Image").length - 1;
        };

        it("draws the converted image when the show's is a WebP", async () => {
            show.image = bytes(WEBP);
            expect(await imagesDrawn(bytes(PNG))).toBe(1);
        });

        it("draws the show's own PNG", async () => {
            show.image = bytes(PNG);
            expect(await imagesDrawn()).toBe(1);
        });
    });
});
