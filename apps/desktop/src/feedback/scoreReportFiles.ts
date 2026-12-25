/**
 * The score a music import report sends: the MusicXML file that didn't come in right. Shared by
 * the desktop main process (`electron/main/reports.ts`) and the web editor
 * (`web/renderer/report.ts`), which both name the upload here.
 */
import { MAX_SCORE_FILE_BYTES } from "./reportDraft";
import { extensionOf } from "./drillReportFiles";

/** The score as the report form hands it over */
export interface ReportScoreFile {
    /** The file's own name, for its extension; never sent as is */
    readonly name: string;
    readonly bytes: ArrayBuffer;
}

/** The file types MusicXML import reads, with what each is uploaded as */
const CONTENT_TYPES: Readonly<Record<string, string>> = {
    mxl: "application/vnd.recordare.musicxml",
    musicxml: "application/vnd.recordare.musicxml+xml",
    xml: "application/xml",
};

/** What the score picker accepts */
export const SCORE_FILE_ACCEPT = Object.keys(CONTENT_TYPES)
    .map((e) => `.${e}`)
    .join(",");

/** Why a file can't be sent as the score: wrong kind of file or too big; null when it can. */
export function scoreFileProblem(
    name: string,
    byteSize: number,
): "type" | "size" | null {
    if (!Object.hasOwn(CONTENT_TYPES, extensionOf(name))) return "type";
    if (byteSize > MAX_SCORE_FILE_BYTES) return "size";
    return null;
}

/**
 * The name and type the score is uploaded with, or null when it can't be sent. The name is
 * always `score.<ext>`: the real one often holds the school's or the arranger's name.
 */
export function scoreUpload(
    file: ReportScoreFile,
): { filename: string; contentType: string } | null {
    if (scoreFileProblem(file.name, file.bytes.byteLength)) return null;
    const extension = extensionOf(file.name);
    return {
        filename: `score.${extension}`,
        contentType: CONTENT_TYPES[extension],
    };
}
