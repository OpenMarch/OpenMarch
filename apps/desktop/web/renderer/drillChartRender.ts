// cspell:words fflate Zippable
/**
 * Loaded when a drill chart export starts (see ./drillChartExport.ts). The
 * PDFs are drawn by workers (./drillChartPool.ts), which load PDFKit,
 * svg-to-pdfkit and sanitize-html (about 540 KB gzipped) themselves, so the
 * page never does.
 */
import { zipSync, type Zippable } from "fflate";
import {
    drillChartPdfFileName,
    fieldImageDataUri,
} from "../../src/components/exporting/utils/drillChartPdfFiles";
import type { DrillChartPdfArgs } from "../../src/components/exporting/utils/drillChartPdf";
import { getFieldPropertiesImage } from "../../src/components/exporting/utils/svg-generator";
import { drillChartWorkerCount } from "../../src/components/exporting/utils/drillChartFiles";
import { createDrillChartPool } from "./drillChartPool";

export { drillChartPdfFileName, fieldImageDataUri };

const pool = createDrillChartPool({
    makeWorker: () =>
        new Worker(new URL("./drillChartPdf.worker.ts", import.meta.url), {
            type: "module",
            name: "openmarch-drill-chart",
        }),
    maxWorkers: drillChartWorkerCount(),
});

/**
 * Loads the workers' code, before anything is drawn, and the list of fonts,
 * which the dialog then has if the show's text needs one.
 */
export const prepareWorkers = async () => {
    await Promise.all([
        pool.prepare(),
        import("../../src/components/exporting/utils/pdfFontFiles"),
    ]);
};

/** Draws one drill chart PDF on a worker. */
export const renderDrillChartPdf = (args: DrillChartPdfArgs) =>
    pool.render(args);

/** The show's field image as a data URI, read from the show in the renderer. */
export async function loadFieldImageDataUri(): Promise<string | null> {
    return fieldImageDataUri(await getFieldPropertiesImage());
}

/**
 * One zip of `files`. PDFs are already compressed, so they're stored as
 * they are: compressing them again takes ten times as long and saves nothing.
 */
export async function zipFiles(files: File[], name: string): Promise<File> {
    const entries: Zippable = {};
    for (const file of files)
        entries[file.name] = new Uint8Array(await file.arrayBuffer());
    const zipped = zipSync(entries, { level: 0 });
    return new File([zipped as Uint8Array<ArrayBuffer>], name, {
        type: "application/zip",
    });
}
