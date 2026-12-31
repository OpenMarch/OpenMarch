/**
 * The web build's end of coordinate sheet export: the `export:pdf` channel
 * Electron's `PDFExportService` answers, answered in the page.
 *
 * The renderer sends the sheets as data. Each PDF is drawn by the same code
 * Electron uses (src/components/exporting/utils/coordinateSheetPdf.ts), on a
 * worker (./drillChartPool.ts), and kept in memory. As with drill charts
 * (./drillChartExport.ts), saving needs a fresh tap, so the dialog shows
 * "Save coordinate sheets" when they're done, which calls
 * `open-export-directory` with the export's id. One PDF is saved as it is,
 * without its section folder; several (organized by section) go in one zip,
 * in their section folders.
 */
import {
    coordinateSheetFiles,
    exportDate,
    type CoordinateSheetExportRequest,
} from "../../src/components/exporting/utils/coordinateSheetFiles";
import type { CoordinateSheetPdfArgs } from "../../src/components/exporting/utils/coordinateSheetPdf";
import { WorkerLoadError } from "./drillChartPool";

interface CoordinateSheetRender {
    prepareWorkers: () => Promise<void>;
    renderCoordinateSheetPdf: (
        args: CoordinateSheetPdfArgs,
    ) => Promise<Uint8Array>;
    zipPaths: (
        files: { path: string; bytes: Uint8Array }[],
        name: string,
    ) => File;
    /** How many PDFs are drawn at once. */
    workers: number;
    /** Stops the PDFs being drawn, which then fail. */
    stopWorkers: () => void;
}

export interface CoordinateSheetExportDeps {
    /** Loads the PDF code (a separate chunk). */
    load: () => Promise<CoordinateSheetRender>;
    /** The error to report when that code didn't load (see ./exportCode.ts). */
    explainLoadFailure: (cause: unknown) => Promise<unknown>;
    /** Offers the share sheet (see ./filePicking.ts `shareFile`). */
    share: (
        file: File,
    ) => Promise<"shared" | "cancelled" | "expired" | "unavailable">;
    download: (file: File) => void;
    /** iPad/iPhone: share first. */
    appleTouch: boolean;
    newId: () => string;
    now?: () => Date;
}

interface Session {
    lib: CoordinateSheetRender;
    /** The zip's name, without ".zip". */
    name: string;
    files: { path: string; bytes: Uint8Array }[];
    /** The file to save, made once on the first Save. */
    ready: File | null;
}

const ID_PREFIX = "coordinate-sheets:";

/** The show's name, or a stand-in, without characters file systems reject. */
function showNameFor(showName: string | null | undefined): string {
    const cleaned = (showName ?? "")
        // eslint-disable-next-line no-control-regex
        .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "")
        .trim();
    return cleaned || "OpenMarch show";
}

/** A PDF's own name: browsers turn the slash after its folder into "_". */
const fileNameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

// eslint-disable-next-line max-lines-per-function
export function createCoordinateSheetExportHandlers(
    deps: CoordinateSheetExportDeps,
) {
    const sessions = new Map<string, Session>();
    /** The export being drawn: an older or cancelled one stops. */
    let current: symbol | null = null;
    /** Its drawing code, once that has loaded. */
    let currentLib: CoordinateSheetRender | null = null;

    async function loadLib(): Promise<CoordinateSheetRender> {
        try {
            const lib = await deps.load();
            await lib.prepareWorkers();
            return lib;
        } catch (error) {
            console.error("Loading the coordinate sheet code failed:", error);
            throw await deps.explainLoadFailure(error);
        }
    }

    return {
        /**
         * Loads the code for an export as it starts, before the sheets are
         * read and their fonts loaded. Throws if it can't.
         */
        async prepare(): Promise<void> {
            await loadLib();
        },

        /**
         * Draws every PDF and keeps them for saving. Throws if the code for
         * that can't be loaded. Stops when cancelled, or when another export starts.
         */
        async exportSheets(request: CoordinateSheetExportRequest): Promise<{
            success: boolean;
            path: string;
            files?: number;
            cancelled?: boolean;
            error?: string;
        }> {
            // One export at a time: drop earlier ones
            sessions.clear();
            const drawing = Symbol("export");
            current = drawing;
            currentLib = null;
            const lib = await loadLib();
            currentLib = lib;
            try {
                const { organizeBySection, ...drawArgs } = request;
                const exportedOn = deps.now?.() ?? new Date();
                // Exports with other layouts don't save over each other
                const kind = [
                    "coordinate-sheets",
                    ...(request.quarterPages ? ["quarter"] : []),
                    ...(organizeBySection ? ["by-section"] : []),
                ].join("-");
                const name = `${showNameFor(request.showName)}-${exportDate(exportedOn)}-${kind}`;
                const planned = coordinateSheetFiles({
                    sheets: request.sheets,
                    organizeBySection,
                    quarterPages: request.quarterPages,
                    showName: showNameFor(request.showName),
                    date: exportDate(exportedOn),
                    singleName: `${name}.pdf`,
                });
                // Each PDF is handed to a worker as one is free, so that
                // nothing is left waiting once the export stops
                const files: Session["files"] = [];
                let next = 0;
                const drawInTurn = async () => {
                    while (current === drawing && next < planned.length) {
                        const i = next++;
                        const { path, sheets } = planned[i];
                        const bytes = await lib.renderCoordinateSheetPdf({
                            ...drawArgs,
                            sheets,
                            exportedOn,
                        });
                        files[i] = { path, bytes };
                    }
                };
                await Promise.all(
                    Array.from({ length: lib.workers }, drawInTurn),
                );
                if (current !== drawing)
                    return { success: false, path: "", cancelled: true };
                const path = `${ID_PREFIX}${deps.newId()}`;
                sessions.set(path, { lib, name, files, ready: null });
                return { success: true, path, files: files.length };
            } catch (error) {
                if (current !== drawing)
                    return { success: false, path: "", cancelled: true };
                console.error("Drawing coordinate sheets failed:", error);
                if (error instanceof WorkerLoadError)
                    throw await deps.explainLoadFailure(error);
                return {
                    success: false,
                    path: "",
                    error: error instanceof Error ? error.message : "",
                };
            } finally {
                if (current === drawing) current = null;
            }
        },

        /** Stops the export being drawn. Files already made can still be saved. */
        cancel(): void {
            if (!current) return;
            current = null;
            currentLib?.stopWorkers();
        },

        /** Whether `exportDir` is a coordinate sheet export. */
        owns: (exportDir: string) => exportDir.startsWith(ID_PREFIX),

        /**
         * Saves a finished export, from a tap. Returns "saved", "cancelled"
         * (the share sheet was closed; it can be tried again) or "missing".
         */
        async deliver(
            exportDir: string,
        ): Promise<"saved" | "cancelled" | "missing"> {
            const session = sessions.get(exportDir);
            if (!session || session.files.length === 0) return "missing";
            if (!session.ready) {
                const [only] = session.files;
                session.ready =
                    session.files.length === 1
                        ? new File(
                              [only.bytes as Uint8Array<ArrayBuffer>],
                              fileNameOf(only.path),
                              { type: "application/pdf" },
                          )
                        : session.lib.zipPaths(
                              session.files,
                              `${session.name}.zip`,
                          );
            }
            const file = session.ready;
            if (deps.appleTouch) {
                const shared = await deps.share(file);
                // Too long after the tap: tapping Save again works
                if (shared === "cancelled" || shared === "expired")
                    return "cancelled";
                if (shared === "shared") return "saved";
            }
            deps.download(file);
            return "saved";
        },
    };
}
