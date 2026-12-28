// cspell:words fflate Zippable
/**
 * Loaded when a coordinate sheet export starts (see ./coordinateSheetExport.ts).
 * The PDFs are drawn by workers (./coordinateSheetPdf.worker.ts), which load
 * PDFKit themselves, so the page never does.
 */
import { zipSync, type Zippable } from "fflate";
import type { CoordinateSheetPdfArgs } from "../../src/components/exporting/utils/coordinateSheetPdf";
import { drillChartWorkerCount } from "../../src/components/exporting/utils/drillChartFiles";
import { createDrillChartPool } from "./drillChartPool";

/** How many PDFs are drawn at once. */
export const workers = drillChartWorkerCount();

const pool = createDrillChartPool<CoordinateSheetPdfArgs>({
    makeWorker: () =>
        new Worker(new URL("./coordinateSheetPdf.worker.ts", import.meta.url), {
            type: "module",
            name: "openmarch-coordinate-sheet",
        }),
    maxWorkers: workers,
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

/** Draws one coordinate sheet PDF on a worker. */
export const renderCoordinateSheetPdf = (args: CoordinateSheetPdfArgs) =>
    pool.render(args);

/** Stops the PDFs being drawn, which then fail. The next export starts new workers. */
export const stopWorkers = () => pool.dispose();

/**
 * One zip of `files`, keeping their folders ("Brass/B1.pdf"). PDFs are
 * already compressed, so they're stored as they are.
 */
export function zipPaths(
    files: { path: string; bytes: Uint8Array }[],
    name: string,
): File {
    const entries: Zippable = {};
    for (const file of files) entries[file.path] = file.bytes;
    const zipped = zipSync(entries, { level: 0 });
    return new File([zipped as Uint8Array<ArrayBuffer>], name, {
        type: "application/zip",
    });
}
