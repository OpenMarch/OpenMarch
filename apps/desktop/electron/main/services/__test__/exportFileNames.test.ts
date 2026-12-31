// @vitest-environment node
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PDFExportService } from "../export-service";
import { exportShowName } from "../exportFileName";
import { VideoExportService } from "../video-export-service";

const { showSaveDialog, openShow, SHOW } = vi.hoisted(() => ({
    showSaveDialog: vi.fn(),
    openShow: { path: "" },
    SHOW: "/Users/ada/Shows/Nocturne.dots",
}));
vi.mock("electron", () => ({
    dialog: { showSaveDialog },
    BrowserWindow: class {
        // The editor's title, which isn't the show's name
        static getFocusedWindow = () => ({
            getTitle: () => `OpenMarch - ${SHOW}`,
        });
    },
    app: { getPath: () => "/Users/ada/Documents" },
    shell: {},
}));
vi.mock("../../../database/database.services", () => ({
    getDbPath: () => openShow.path,
}));
vi.mock("../../i18n", () => ({ t: (key: string) => key }));

describe("export file names for a show at /Users/ada/Shows/Nocturne.dots", () => {
    let dir: string;
    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), "export-names-test-"));
        openShow.path = SHOW;
        showSaveDialog.mockReset();
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    /** The save dialog's starting path, with "/" on Windows too */
    const suggestedPath = () =>
        showSaveDialog.mock.calls[0]![0].defaultPath.replaceAll("\\", "/");

    /** The request the export dialog sends, with the show's name as the app gives it */
    const request = (organizeBySection: boolean) => ({
        sheets: [
            {
                name: "Ada",
                drillNumber: "T1",
                section: "Trumpet",
                label: "Trumpet",
                rows: [
                    {
                        page: "1",
                        counts: "8",
                        measures: "1 - 3",
                        x: "On 50 yard line",
                        y: "On front hash (HS)",
                    },
                ],
            },
        ],
        organizeBySection,
        quarterPages: false,
        includeMeasures: true,
        headers: {
            page: "Pg",
            counts: "Ct",
            measures: "Measure",
            x: "Side to Side",
            y: "Front to Back",
        },
        showName: exportShowName(),
    });

    it("names each marcher's sheet after the show, not its folders", async () => {
        showSaveDialog.mockResolvedValue({ canceled: false, filePath: dir });
        const result = await PDFExportService.export(request(true));
        expect(result).toMatchObject({ success: true });
        expect(readdirSync(join(dir, "Trumpet"))).toEqual([
            expect.stringMatching(/^Nocturne-[\d-]+-T1 - Ada\.pdf$/),
        ]);
    });

    it("heads each sheet with the show's name, not its path", () => {
        // The export dialog asks the app for this name and prints it atop each sheet
        expect(exportShowName()).toBe("Nocturne");
    });

    it("suggests saving the coordinate sheets beside the show", async () => {
        showSaveDialog.mockResolvedValue({ canceled: true });
        await PDFExportService.export(request(false));
        expect(suggestedPath()).toMatch(
            /^\/Users\/ada\/Shows\/Nocturne-[\d-]+-coordinate-sheets\.pdf$/,
        );
    });

    it("suggests saving the drill charts beside the show", async () => {
        showSaveDialog.mockResolvedValue({ canceled: true });
        // As the export dialog does
        await PDFExportService.createExportDirectory(exportShowName()).catch(
            () => {},
        );
        expect(suggestedPath()).toMatch(
            /^\/Users\/ada\/Shows\/Nocturne-[\d-]+-charts$/,
        );
    });

    it("suggests saving the video beside the show", async () => {
        showSaveDialog.mockResolvedValue({ canceled: true });
        await VideoExportService.start("mp4");
        expect(suggestedPath()).toMatch(
            /^\/Users\/ada\/Shows\/Nocturne-[\d-]+\.mp4$/,
        );
    });

    it("suggests Documents when no show is open", async () => {
        openShow.path = "";
        showSaveDialog.mockResolvedValue({ canceled: true });
        await PDFExportService.export(request(false));
        expect(suggestedPath()).toMatch(
            /^\/Users\/ada\/Documents\/untitled-[\d-]+-coordinate-sheets\.pdf$/,
        );
    });

    it("dates the file with today's date in the evening", async () => {
        // Behind UTC, where it is already the 25th
        vi.stubEnv("TZ", "America/New_York");
        vi.useFakeTimers({ toFake: ["Date"] });
        // 9 pm on December 24, by this computer's clock
        vi.setSystemTime(new Date(2026, 11, 24, 21));
        try {
            showSaveDialog.mockResolvedValue({ canceled: true });
            await PDFExportService.export(request(false));
            expect(showSaveDialog.mock.calls[0]![0].defaultPath).toContain(
                "2026-12-24",
            );
        } finally {
            vi.useRealTimers();
            vi.unstubAllEnvs();
        }
    });
});
