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

/** The longest file name Windows, macOS and Linux all take, in bytes. */
const MAX_NAME_BYTES = 255;

const byteLength = (text: string) => new TextEncoder().encode(text).length;

/** The start of `text` that fits in `bytes`, without cutting a character. */
function startOf(text: string, bytes: number): string {
    let start = "";
    let left = bytes;
    for (const char of text) {
        left -= byteLength(char);
        if (left < 0) break;
        start += char;
    }
    return start;
}

/**
 * Names PDFs so that none replaces another: names can come out the same once
 * the characters file systems reject are gone ("A/B" and "AB"), or where
 * capitals don't count. The later one gets a number, "Brass (2).pdf". A name
 * that's too long loses the end of the show's name, not what tells it apart.
 */
function pdfNamer(showName: string) {
    const taken = new Set<string>();
    return (folder: string, rest: string): string => {
        for (let copy = 1; ; copy++) {
            const end = `${copy > 1 ? ` (${copy})` : ""}.pdf`;
            const room = MAX_NAME_BYTES - byteLength(end);
            const kept = startOf(sanitize(rest), room);
            const show = startOf(showName, room - byteLength(kept));
            const path = `${folder}${sanitize(show + kept)}${end}`;
            const key = path.normalize("NFC").toLowerCase();
            if (taken.has(key)) continue;
            taken.add(key);
            return path;
        }
    };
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

    const pathFor = pdfNamer(showName);
    const files: CoordinateSheetFile[] = [];
    for (const [section, sectionSheets] of bySection) {
        if (quarterPages) {
            files.push({
                path: pathFor("", `-${date}-${section}`),
                sheets: sectionSheets,
            });
            continue;
        }
        const folder = `${sanitize(section) || "Other"}/`;
        for (const sheet of sectionSheets) {
            const performer = `${sheet.drillNumber}${sheet.name ? ` - ${sheet.name}` : ""}`;
            files.push({
                path: pathFor(folder, `-${date}-${performer}`),
                sheets: [sheet],
            });
        }
    }
    return files;
}

/** The day by this computer's clock, as export file names write it ("YYYY-MM-DD") */
export const exportDate = (now = new Date()) => localDay(now.getTime());
