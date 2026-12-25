import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type Page from "../../../../src/global/classes/Page";
import { PDFExportService } from "../export-service";

vi.mock("electron", () => ({
    dialog: {},
    BrowserWindow: { getFocusedWindow: () => null },
    app: { getPath: () => "" },
    shell: {},
}));
vi.mock("electron-store", () => ({ default: class {} }));
// The show has no field image
vi.mock("../../../database/database.services", () => ({
    getOrmConnection: () => ({
        query: { field_properties: { findFirst: async () => undefined } },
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
});
