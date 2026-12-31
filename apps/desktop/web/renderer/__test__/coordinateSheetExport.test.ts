// @vitest-environment node
import { unzipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    createCoordinateSheetExportHandlers,
    type CoordinateSheetExportDeps,
} from "../coordinateSheetExport";
import { WorkerLoadError } from "../drillChartPool";
import { ExportCodeError } from "../../../src/components/exporting/utils/exportCodeError";
import type { CoordinateSheet } from "../../../src/components/exporting/utils/coordinateSheetPdf";
import type { CoordinateSheetExportRequest } from "../../../src/components/exporting/utils/coordinateSheetFiles";

function setup(overrides: Partial<CoordinateSheetExportDeps> = {}) {
    let id = 0;
    const lib = {
        workers: 2,
        stopWorkers: vi.fn(),
        prepareWorkers: vi.fn(async () => {}),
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
        explainLoadFailure: vi.fn(async (cause: unknown) => cause),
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

    it("leaves the section folder out of a single PDF's name", async () => {
        const { deps, handlers } = setup();
        const { path } = await handlers.exportSheets(
            request({
                organizeBySection: true,
                sheets: [sheet("T1", "Brass")],
            }),
        );
        await handlers.deliver(path);
        expect(vi.mocked(deps.download).mock.calls[0][0].name).toBe(
            "Fall Show-2026-01-15-T1.pdf",
        );
    });

    it("zips every PDF when their names would be the same", async () => {
        const { zipPaths } = await import("../coordinateSheetRender");
        const { deps, lib, handlers } = setup();
        lib.zipPaths.mockImplementation(zipPaths);
        const { path } = await handlers.exportSheets(
            request({
                organizeBySection: true,
                quarterPages: true,
                sheets: [sheet("T1", "A/B"), sheet("T2", "AB")],
            }),
        );
        await handlers.deliver(path);
        const zip = vi.mocked(deps.download).mock.calls[0][0];
        const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
        expect(
            Object.entries(files).map(([name, bytes]) => [
                name,
                new TextDecoder().decode(bytes),
            ]),
        ).toEqual([
            ["Fall Show-2026-01-15-AB.pdf", "%PDF T1"],
            ["Fall Show-2026-01-15-AB (2).pdf", "%PDF T2"],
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

    describe("stopping", () => {
        const perPerformer = () =>
            request({
                organizeBySection: true,
                sheets: Array.from({ length: 20 }, (_, i) =>
                    sheet(`T${i}`, "Brass"),
                ),
            });
        /** Drawing that waits until it's let through */
        const held = (lib: ReturnType<typeof setup>["lib"]) => {
            const waiting: (() => void)[] = [];
            lib.renderCoordinateSheetPdf.mockImplementation(
                () =>
                    new Promise((resolve) =>
                        waiting.push(() => resolve(new Uint8Array([1]))),
                    ),
            );
            return waiting;
        };

        it("draws nothing more once cancelled", async () => {
            const { lib, handlers } = setup();
            const waiting = held(lib);
            const result = handlers.exportSheets(perPerformer());
            await vi.waitFor(() => expect(waiting).toHaveLength(2));

            handlers.cancel();
            expect(lib.stopWorkers).toHaveBeenCalledOnce();
            for (const finish of waiting) finish();
            await expect(result).resolves.toEqual({
                success: false,
                path: "",
                cancelled: true,
            });
            expect(lib.renderCoordinateSheetPdf).toHaveBeenCalledTimes(2);
        });

        it("counts as cancelled when its workers are stopped", async () => {
            const { lib, handlers } = setup();
            let stop = () => {};
            lib.renderCoordinateSheetPdf.mockImplementation(
                () =>
                    new Promise((_, reject) => {
                        stop = () => reject(new Error("Export stopped"));
                    }),
            );
            lib.stopWorkers.mockImplementation(() => stop());
            const result = handlers.exportSheets(request());
            await vi.waitFor(() =>
                expect(lib.renderCoordinateSheetPdf).toHaveBeenCalled(),
            );
            handlers.cancel();
            await expect(result).resolves.toMatchObject({ cancelled: true });
        });

        it("draws nothing more when another export starts", async () => {
            const { lib, handlers } = setup();
            const waiting = held(lib);
            const first = handlers.exportSheets(perPerformer());
            await vi.waitFor(() => expect(waiting).toHaveLength(2));

            const second = handlers.exportSheets(request());
            await vi.waitFor(() => expect(waiting).toHaveLength(3));
            for (const finish of waiting) finish();
            await expect(first).resolves.toMatchObject({ cancelled: true });
            const { success, path } = await second;
            expect(success).toBe(true);
            await expect(handlers.deliver(path)).resolves.toBe("saved");
            expect(lib.renderCoordinateSheetPdf).toHaveBeenCalledTimes(3);
        });

        it("draws nothing more after one fails", async () => {
            const { lib, handlers } = setup();
            lib.renderCoordinateSheetPdf.mockRejectedValueOnce(
                new Error("boom"),
            );
            await expect(
                handlers.exportSheets(perPerformer()),
            ).resolves.toMatchObject({ error: "boom" });
            const drawn = lib.renderCoordinateSheetPdf.mock.calls.length;
            await new Promise((resolve) => setTimeout(resolve, 10));
            expect(drawn).toBeLessThan(20);
            expect(lib.renderCoordinateSheetPdf).toHaveBeenCalledTimes(drawn);
        });

        it("still saves sheets that were already made", async () => {
            const { handlers } = setup();
            const { path } = await handlers.exportSheets(request());
            handlers.cancel();
            await expect(handlers.deliver(path)).resolves.toBe("saved");
        });
    });

    describe("when its code can't be loaded", () => {
        const updated = new ExportCodeError("updated");
        beforeEach(() => {
            vi.spyOn(console, "error").mockImplementation(() => {});
        });
        afterEach(() => vi.restoreAllMocks());

        it.each(["load", "prepareWorkers"] as const)(
            "stops as the export starts (%s)",
            async (part) => {
                const { deps, lib, handlers } = setup({
                    explainLoadFailure: async () => updated,
                });
                const gone = new Error("404");
                if (part === "load")
                    vi.mocked(deps.load).mockRejectedValue(gone);
                else lib.prepareWorkers.mockRejectedValue(gone);

                await expect(handlers.prepare()).rejects.toBe(updated);
                await expect(handlers.exportSheets(request())).rejects.toBe(
                    updated,
                );
                expect(lib.renderCoordinateSheetPdf).not.toHaveBeenCalled();
            },
        );

        it("stops when another worker's can't", async () => {
            const { lib, handlers } = setup({
                explainLoadFailure: async () => updated,
            });
            lib.renderCoordinateSheetPdf.mockRejectedValueOnce(
                new WorkerLoadError(),
            );
            await expect(
                handlers.exportSheets(request({ organizeBySection: true })),
            ).rejects.toBe(updated);
        });

        it("still saves sheets that were already made", async () => {
            const { deps, handlers } = setup();
            const { path } = await handlers.exportSheets(
                request({ organizeBySection: true }),
            );
            vi.mocked(deps.load).mockRejectedValue(new Error("404"));
            await expect(handlers.deliver(path)).resolves.toBe("saved");
        });
    });
});
