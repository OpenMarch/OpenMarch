/**
 * The files a drill import report sends (om-online#117): the drill that didn't come in right,
 * and coordinate sheets or drill charts to compare it with. Shared by the desktop main process
 * (`electron/main/reports.ts`) and the web editor (`web/renderer/report.ts`), which both name
 * the uploads here.
 */
import { MAX_DRILL_CHART_BYTES, MAX_DRILL_FILE_BYTES } from "./reportDraft";
import type { DrillReportFileSlot } from "./reportUpload";

/** One drill import file as the report form hands it over */
export interface ReportDrillFile {
    readonly slot: DrillReportFileSlot;
    /** The file's own name, for its extension; never sent as is */
    readonly name: string;
    readonly bytes: ArrayBuffer;
}

/** The drill files the app reads, which every picker for one offers */
export const DRILL_EXTENSIONS = ["drl", "3dz", "3dj"];
const CHART_EXTENSIONS = ["pdf", "png", "jpg", "jpeg"];

const CONTENT_TYPES: Readonly<Record<string, string>> = {
    pdf: "application/pdf",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
};

/** Upload names: the real ones often hold the school's name */
const UPLOAD_NAMES: Readonly<Record<DrillReportFileSlot, string>> = {
    drill_file: "drill",
    coordinate_sheets: "coordinate-sheets",
    drill_charts: "drill-charts",
};

/** What the web editor's drill picker accepts */
export const DRILL_FILE_ACCEPT = DRILL_EXTENSIONS.map((e) => `.${e}`).join(",");

/** What the chart pickers accept */
export const DRILL_CHART_ACCEPT = CHART_EXTENSIONS.map((e) => `.${e}`).join(
    ",",
);

export const extensionOf = (name: string) =>
    /\.([^./\\]+)$/.exec(name)?.[1]?.toLowerCase() ?? "";

/** Why a file can't go in a slot: wrong kind of file or too big; null when it can. */
export function drillFileProblem(
    slot: DrillReportFileSlot,
    name: string,
    byteSize: number,
): "type" | "size" | null {
    const drill = slot === "drill_file";
    const extensions = drill ? DRILL_EXTENSIONS : CHART_EXTENSIONS;
    if (!extensions.includes(extensionOf(name))) return "type";
    if (byteSize > (drill ? MAX_DRILL_FILE_BYTES : MAX_DRILL_CHART_BYTES))
        return "size";
    return null;
}

/** The name and type a file is uploaded with, or null when it can't go in its slot. */
export function drillUpload(
    file: ReportDrillFile,
): { filename: string; contentType: string } | null {
    if (!(file.slot in UPLOAD_NAMES)) return null;
    if (drillFileProblem(file.slot, file.name, file.bytes.byteLength))
        return null;
    const extension = extensionOf(file.name);
    return {
        filename: `${UPLOAD_NAMES[file.slot]}.${extension}`,
        contentType: CONTENT_TYPES[extension] ?? "application/octet-stream",
    };
}
