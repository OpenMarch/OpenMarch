// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
    createCoordinateSheetExportHandlers,
    type CoordinateSheetExportDeps,
} from "../coordinateSheetExport";
import type { CoordinateSheet } from "../../../src/components/exporting/utils/coordinateSheetPdf";
import type { CoordinateSheetExportRequest } from "../../../src/components/exporting/utils/coordinateSheetFiles";

function setup(overrides: Partial<CoordinateSheetExportDeps> = {}) {
    let id = 0;
    const lib = {
        renderCoordinateSheetPdf: vi.fn(
            async (args: { sheets: CoordinateSheet[] }) =>
                new TextEncoder().encode(
                    `%PDF ${args.sheets.map((s) => s.drillNumber).join(",")}`,
                ),
        ),
        zipPaths: vi.fn(
            (files: { path: string }[], name: string) =>
                new File([files.map((f) => f.path).join("\n")], name, {
                    type: "application/zip",
                }),
        ),
    };
    const deps: CoordinateSheetExportDeps = {
        load: vi.fn(async () => lib),
        share: vi.fn(async () => "shared" as const),
        download: vi.fn(),
        appleTouch: false,
        newId: () => `e${++id}`,
        now: () => new Date("2026-01-15T12:00:00Z"),
        ...overrides,
    };
    return {
        deps,
        lib,
        handlers: createCoordinateSheetExportHandlers(deps),
    };
}

const sheet = (drillNumber: string, section: string): CoordinateSheet => ({
    drillNumber,
    name: "",
    section,
    label: section,
    rows: [{ page: "1", counts: "8", measures: "", x: "", y: "" }],
});

const request = (
    overrides: Partial<CoordinateSheetExportRequest> = {},
): CoordinateSheetExportRequest => ({
    sheets: [sheet("T1", "Brass"), sheet("T2", "Brass"), sheet("D1", "Drums")],
    organizeBySection: false,
    quarterPages: false,
    includeMeasures: true,
    headers: { page: "Pg", counts: "Ct", measures: "M", x: "X", y: "Y" },
    showName: "Fall Show",
    ...overrides,
});

describe("coordinate sheet export on the web", () => {
    it("downloads every sheet in one PDF", async () => {
        const { deps, lib, handlers } = setup();
        const result = await handlers.exportSheets(request());
        expect(result).toMatchObject({ success: true, files: 1 });
        expect(handlers.owns(result.path)).toBe(true);

        await expect(handlers.deliver(result.path)).resolves.toBe("saved");
        const file = vi.mocked(deps.download).mock.calls[0][0];
        expect(file.name).toBe("Fall Show-2026-01-15-coordinate-sheets.pdf");
        expect(file.type).toBe("application/pdf");
        expect(await file.text()).toBe("%PDF T1,T2,D1");
        expect(lib.zipPaths).not.toHaveBeenCalled();
        // Drawn without the export's own options
        expect(
            lib.renderCoordinateSheetPdf.mock.calls[0][0],
        ).not.toHaveProperty("organizeBySection");
    });

    it("zips a PDF per performer in section folders", async () => {
        const { deps, handlers } = setup();
        const result = await handlers.exportSheets(
            request({ organizeBySection: true }),
        );
        expect(result.files).toBe(3);

        await handlers.deliver(result.path);
        const file = vi.mocked(deps.download).mock.calls[0][0];
        expect(file.name).toBe(
            "Fall Show-2026-01-15-coordinate-sheets-by-section.zip",
        );
        expect((await file.text()).split("\n")).toEqual([
            "Brass/Fall Show-2026-01-15-T1.pdf",
            "Brass/Fall Show-2026-01-15-T2.pdf",
            "Drums/Fall Show-2026-01-15-D1.pdf",
        ]);
    });

    it("names quarter-page exports apart from full-page ones", async () => {
        const { deps, handlers } = setup();
        const result = await handlers.exportSheets(
            request({ quarterPages: true }),
        );
        await handlers.deliver(result.path);
        expect(vi.mocked(deps.download).mock.calls[0][0].name).toBe(
            "Fall Show-2026-01-15-coordinate-sheets-quarter.pdf",
        );
    });

    it("shares first on iPads, and can be tried again", async () => {
        const share = vi.fn(async () => "cancelled" as const);
        const { deps, handlers } = setup({ appleTouch: true, share });
        const { path } = await handlers.exportSheets(request());

        await expect(handlers.deliver(path)).resolves.toBe("cancelled");
        expect(deps.download).not.toHaveBeenCalled();
        share.mockResolvedValueOnce("shared" as never);
        await expect(handlers.deliver(path)).resolves.toBe("saved");
    });

    it("reports a drawing failure, and forgets earlier exports", async () => {
        const { lib, handlers } = setup();
        const first = await handlers.exportSheets(request());
        lib.renderCoordinateSheetPdf.mockRejectedValueOnce(new Error("boom"));

        await expect(handlers.exportSheets(request())).resolves.toEqual({
            success: false,
            path: "",
            error: "boom",
        });
        await expect(handlers.deliver(first.path)).resolves.toBe("missing");
    });
});
