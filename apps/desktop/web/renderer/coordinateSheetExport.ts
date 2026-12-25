/**
 * The web build's end of coordinate sheet export: the `export:pdf` channel
 * Electron's `PDFExportService` answers, answered in the page.
 *
 * The renderer sends the sheets as data. Each PDF is drawn by the same code
 * Electron uses (src/components/exporting/utils/coordinateSheetPdf.ts), on a
 * worker (./drillChartPool.ts), and kept in memory. As with drill charts
 * (./drillChartExport.ts), saving needs a fresh tap, so the dialog shows
 * "Save coordinate sheets" when they're done, which calls
 * `open-export-directory` with the export's id. One PDF is saved as it is;
 * several (organized by section) go in one zip, in their section folders.
 */
import {
    coordinateSheetFiles,
    exportDate,
    type CoordinateSheetExportRequest,
} from "../../src/components/exporting/utils/coordinateSheetFiles";
import type { CoordinateSheetPdfArgs } from "../../src/components/exporting/utils/coordinateSheetPdf";

export interface CoordinateSheetExportDeps {
    /** Loads the PDF code (a separate chunk). */
    load: () => Promise<{
        renderCoordinateSheetPdf: (
            args: CoordinateSheetPdfArgs,
        ) => Promise<Uint8Array>;
        zipPaths: (
            files: { path: string; bytes: Uint8Array }[],
            name: string,
        ) => File;
    }>;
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

// eslint-disable-next-line max-lines-per-function
export function createCoordinateSheetExportHandlers(
    deps: CoordinateSheetExportDeps,
) {
    const sessions = new Map<string, Session>();

    return {
        /** Draws every PDF and keeps them for saving. */
        async exportSheets(request: CoordinateSheetExportRequest): Promise<{
            success: boolean;
            path: string;
            files?: number;
            error?: string;
        }> {
            // One export at a time: drop earlier ones
            sessions.clear();
            try {
                const lib = await deps.load();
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
                const files = await Promise.all(
                    planned.map(async (file) => ({
                        path: file.path,
                        bytes: await lib.renderCoordinateSheetPdf({
                            ...drawArgs,
                            sheets: file.sheets,
                            exportedOn,
                        }),
                    })),
                );
                const path = `${ID_PREFIX}${deps.newId()}`;
                sessions.set(path, { name, files, ready: null });
                return { success: true, path, files: files.length };
            } catch (error) {
                console.error("Drawing coordinate sheets failed:", error);
                return {
                    success: false,
                    path: "",
                    error: error instanceof Error ? error.message : "",
                };
            }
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
                              only.path,
                              { type: "application/pdf" },
                          )
                        : (await deps.load()).zipPaths(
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
