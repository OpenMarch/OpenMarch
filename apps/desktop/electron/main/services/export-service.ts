/* eslint-disable max-lines-per-function */
import { dialog, shell } from "electron";
import * as path from "path";
import * as fs from "fs";
import type Page from "../../../src/global/classes/Page";
import {
    drillChartPdfFileName,
    fieldImageDataUri,
    renderDrillChartPdf,
} from "../../../src/components/exporting/utils/drillChartPdf";
import type { PdfFontFace } from "../../../src/components/exporting/utils/pdfFonts";
import { renderCoordinateSheetPdf } from "../../../src/components/exporting/utils/coordinateSheetPdf";
import {
    coordinateSheetFiles,
    type CoordinateSheetExportRequest,
} from "../../../src/components/exporting/utils/coordinateSheetFiles";

import { getOrmConnection } from "../../database/database.services";
import { t } from "../i18n";
import { defaultExportPath, exportDate } from "./exportFileName";

export class PDFExportService {
    // Cache for the field image to avoid repeated DB queries during bulk exports
    private static fieldImageCache: string | null | undefined = undefined;

    /**
     * Clear the field image cache. Call this when starting a new export session
     * or when the field image might have changed.
     */
    public static clearFieldImageCache() {
        this.fieldImageCache = undefined;
    }

    /**
     * Asks where to save, then draws the coordinate sheets (with the same code
     * the web build uses, ../../../src/components/exporting/utils/coordinateSheetPdf.ts)
     * and writes them: one PDF, or with `organizeBySection` a PDF per section
     * (quarter sheets) or per performer in a folder per section.
     */
    public static async export(request: CoordinateSheetExportRequest) {
        try {
            const { organizeBySection, ...drawArgs } = request;
            let result: Electron.SaveDialogReturnValue;
            if (organizeBySection) {
                result = await dialog.showSaveDialog({
                    title: t("exportCoordinates.saveDialog.chooseFolderTitle"),
                    defaultPath: defaultExportPath("-coordinate-sheets"),
                    properties: [
                        "createDirectory",
                        "showOverwriteConfirmation",
                    ],
                    buttonLabel: t("exportCoordinates.saveDialog.exportHere"),
                });
            } else {
                result = await dialog.showSaveDialog({
                    title: t("exportCoordinates.saveDialog.savePdfTitle"),
                    defaultPath: defaultExportPath("-coordinate-sheets.pdf"),
                    // i18n-ignore: a file format's name
                    filters: [{ name: "PDF", extensions: ["pdf"] }],
                    properties: ["showOverwriteConfirmation"],
                });
            }
            if (result.canceled || !result.filePath) {
                return { success: false, path: "", cancelled: true };
            }

            const outputPath = result.filePath;
            const files = coordinateSheetFiles({
                sheets: request.sheets,
                organizeBySection,
                quarterPages: request.quarterPages,
                showName: request.showName,
                date: exportDate(),
                singleName: path.basename(outputPath),
            });
            const exportedOn = new Date();
            for (const file of files) {
                const filePath = organizeBySection
                    ? path.join(outputPath, file.path)
                    : outputPath;
                await fs.promises.mkdir(path.dirname(filePath), {
                    recursive: true,
                });
                const pdf = await renderCoordinateSheetPdf({
                    ...drawArgs,
                    sheets: file.sheets,
                    exportedOn,
                });
                await fs.promises.writeFile(filePath, pdf);
            }
            return { success: true, path: outputPath };
        } catch (error) {
            return {
                success: false,
                path: "",
                error: error instanceof Error ? error.message : String(error),
            };
        }
    }

    /**
     * Open the export directory in the file explorer
     * @param exportDir - The directory to open
     */
    public static async openExportDirectory(
        exportDir: string,
    ): Promise<string> {
        return await shell.openPath(exportDir);
    }

    /**
     * Create a directory for exporting files
     * @param defaultName - Default name for the export directory
     * @param fieldImage - The field image to draw, when PDFKit can't draw the show's as it is
     *   (see `convertFieldImageForPdf`)
     * @returns An object containing the export name and directory path
     */
    public static async createExportDirectory(
        defaultName: string,
        fieldImage?: Uint8Array,
    ): Promise<{ exportName: string; exportDir: string }> {
        // Clear the field image cache at the start of a new export session
        this.clearFieldImageCache();
        if (fieldImage) this.fieldImageCache = fieldImageDataUri(fieldImage);

        // Prompt user for export location
        const result = await dialog.showSaveDialog({
            title: t("exportCoordinates.saveDialog.chooseFolderTitle"),
            defaultPath: defaultExportPath("-charts", defaultName || undefined),
            properties: ["createDirectory", "showOverwriteConfirmation"],
            buttonLabel: t("exportCoordinates.saveDialog.exportHere"),
        });

        // Error handling
        if (result.canceled) {
            throw new Error("Export cancelled");
        }
        if (!result.filePath) {
            throw new Error("No file path selected for export");
        }

        // Create export directory
        const exportDir = result.filePath;
        await fs.promises.mkdir(exportDir, { recursive: true });

        // Generate base file name
        const exportName = path.basename(
            path.basename(defaultName) === path.basename(result.filePath)
                ? defaultName
                : result.filePath,
        );

        return { exportName, exportDir };
    }

    /**
     * Helper function to get field image as base64 data URI from the database.
     * This is cached to avoid repeated DB queries during bulk exports.
     * The cache is cleared automatically when starting a new export session.
     */
    private static async getFieldImageDataUri(): Promise<string | null> {
        // Return cached value if available (undefined means not yet fetched, null means no image)
        if (this.fieldImageCache !== undefined) {
            return this.fieldImageCache;
        }

        try {
            // Access the database in the main process
            const db = getOrmConnection();
            const result = await db.query.field_properties.findFirst({
                columns: { image: true },
            });

            if (!result?.image) {
                this.fieldImageCache = null;
                return null;
            }

            const dataUri = fieldImageDataUri(result.image);

            // Cache the result
            this.fieldImageCache = dataUri;
            return dataUri;
        } catch (error) {
            console.error("Error fetching field image:", error);
            this.fieldImageCache = null;
            return null;
        }
    }

    /**
     * Generate a PDF for each marcher based on their SVG pages and coordinates
     * This will create a single PDF for each marcher with their respective pages.
     * @param svgPages
     * @param drillNumber
     * @param marcherCoordinates
     * @param pages
     * @param showName
     * @param exportDir
     * @param individualCharts
     */
    public static async generateDocForMarcher(args: {
        svgPages: string[];
        drillNumber: string;
        marcherCoordinates: string[];
        pages: Page[];
        showName: string;
        exportDir: string;
        individualCharts: boolean;
        notesAppendixPages?: { pageName: string; notes: string }[];
        fonts?: PdfFontFace[];
    }) {
        const {
            svgPages,
            drillNumber,
            marcherCoordinates,
            pages,
            showName,
            exportDir,
            individualCharts,
            notesAppendixPages = [],
            fonts = [],
        } = args;
        // Debug: Confirm this is drill chart export
        console.debug(
            `🎺 DRILL CHART EXPORT - generateDocForMarcher called - ${drillNumber}`,
        );

        // Fetch the field image once from the database in the main process
        const fieldImage = await this.getFieldImageDataUri();

        const pdf = await renderDrillChartPdf({
            svgPages,
            drillNumber,
            marcherCoordinates,
            pages,
            showName,
            individualCharts,
            notesAppendixPages,
            fieldImageDataUri: fieldImage,
            fonts,
        });
        await fs.promises.writeFile(
            path.join(exportDir, drillChartPdfFileName(showName, drillNumber)),
            pdf,
        );

        return { success: true };
    }
}
