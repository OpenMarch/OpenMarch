/**
 * Which coordinate sheet PDFs an export makes and what they're called, apart
 * from PDFKit so the web page can use it without loading that. Desktop writes
 * the files (`electron/main/services/export-service.ts`); the web puts them in
 * a zip (`web/renderer/coordinateSheetExport.ts`).
 */
import sanitize from "sanitize-filename";
import type {
    CoordinateSheet,
    CoordinateSheetPdfArgs,
} from "./coordinateSheetPdf";
import { localDay } from "@/utilities/webLibrary";

/** What the renderer sends to export coordinate sheets (`export:pdf`). */
export type CoordinateSheetExportRequest = Omit<
    CoordinateSheetPdfArgs,
    "exportedOn"
> & {
    organizeBySection: boolean;
};

export interface CoordinateSheetFile {
    /** Where the file goes, from the folder the person picked: "Brass/Show-2026-01-15-B1 - Ann.pdf". */
    path: string;
    sheets: CoordinateSheet[];
}

/**
 * The files for `sheets`. Without `organizeBySection`, one PDF with every
 * sheet, named `singleName`. With it, quarter sheets make a PDF per section;
 * full-page sheets a PDF per performer, in a folder per section.
 *
 * @param date - the export's date as YYYY-MM-DD, in the file names
 */
export function coordinateSheetFiles({
    sheets,
    organizeBySection,
    quarterPages,
    showName,
    date,
    singleName,
}: {
    sheets: CoordinateSheet[];
    organizeBySection: boolean;
    quarterPages: boolean;
    showName: string;
    date: string;
    singleName: string;
}): CoordinateSheetFile[] {
    if (!organizeBySection) return [{ path: singleName, sheets }];

    const bySection = new Map<string, CoordinateSheet[]>();
    for (const sheet of sheets) {
        const section = sheet.section || "Other";
        const sectionSheets = bySection.get(section) ?? [];
        sectionSheets.push(sheet);
        bySection.set(section, sectionSheets);
    }

    const files: CoordinateSheetFile[] = [];
    for (const [section, sectionSheets] of bySection) {
        if (quarterPages) {
            files.push({
                path: sanitize(`${showName}-${date}-${section}.pdf`),
                sheets: sectionSheets,
            });
            continue;
        }
        for (const sheet of sectionSheets) {
            const name = `${showName}-${date}-${sheet.drillNumber}${sheet.name ? ` - ${sheet.name}` : ""}`;
            files.push({
                path: `${sanitize(section)}/${sanitize(name)}.pdf`,
                sheets: [sheet],
            });
        }
    }
    return files;
}

/** The day by this computer's clock, as export file names write it ("YYYY-MM-DD") */
export const exportDate = (now = new Date()) => localDay(now.getTime());
