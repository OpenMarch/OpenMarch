import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PDFExportService } from "../export-service";
import { exportShowName } from "../exportFileName";
import { VideoExportService } from "../video-export-service";

const { showSaveDialog, printToPDF, openShow, SHOW } = vi.hoisted(() => ({
    showSaveDialog: vi.fn(),
    printToPDF: vi.fn(),
    openShow: { path: "" },
    SHOW: "/Users/ada/Shows/Nocturne.dots",
}));
vi.mock("electron", () => ({
    dialog: { showSaveDialog },
    // The hidden window each sheet is printed in
    BrowserWindow: class {
        // The editor's title, which isn't the show's name
        static getFocusedWindow = () => ({
            getTitle: () => `OpenMarch - ${SHOW}`,
        });
        loadFile = async () => {};
        loadURL = async () => {};
        isDestroyed = () => false;
        close = () => {};
        destroy = () => {};
        webContents = {
            on: () => {},
            once: () => {},
            executeJavaScript: async () => {},
            printToPDF,
        };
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
        printToPDF.mockReset().mockResolvedValue(Buffer.from("%PDF-"));
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    /** The save dialog's starting path, with "/" on Windows too */
    const suggestedPath = () =>
        showSaveDialog.mock.calls[0]![0].defaultPath.replaceAll("\\", "/");

    const sheet = {
        name: "Ada",
        drillNumber: "T1",
        section: "Trumpet",
        renderedPage: "<p>T1</p>",
    };

    it("names each marcher's sheet after the show, not its folders", async () => {
        showSaveDialog.mockResolvedValue({ canceled: false, filePath: dir });
        const result = await PDFExportService.export([sheet], true, false);
        expect(result).toMatchObject({ success: true });
        expect(readdirSync(join(dir, "Trumpet"))).toEqual([
            expect.stringMatching(/^Nocturne-[\d-]+-T1 - Ada\.pdf$/),
        ]);
    });

    it("heads each printed sheet with the show's name, not its path", async () => {
        showSaveDialog.mockResolvedValue({
            canceled: false,
            filePath: join(dir, "sheets.pdf"),
        });
        await PDFExportService.export([sheet], false, false);
        const { headerTemplate } = printToPDF.mock.calls[0]![0];
        expect(headerTemplate).toContain("Nocturne");
        expect(headerTemplate).not.toContain("/Users/ada");
    });

    it("suggests saving the coordinate sheets beside the show", async () => {
        showSaveDialog.mockResolvedValue({ canceled: true });
        await PDFExportService.export([sheet], false, false);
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
        await PDFExportService.export([sheet], false, false);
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
            await PDFExportService.export([sheet], false, false);
            expect(showSaveDialog.mock.calls[0]![0].defaultPath).toContain(
                "2026-12-24",
            );
        } finally {
            vi.useRealTimers();
            vi.unstubAllEnvs();
        }
    });
});
