/**
 * The light parts of drill chart PDF export (./drillChartPdf.ts), apart from PDFKit so the web
 * page can use them without loading it: PDFKit runs in a worker there
 * (`web/renderer/drillChartPdf.worker.ts`).
 */
import sanitize from "sanitize-filename";

/** The field image as the data URI the SVGs' placeholder is replaced with. */
export function fieldImageDataUri(
    image: Uint8Array | null | undefined,
): string | null {
    if (!image || image.length === 0) return null;
    let binary = "";
    for (let i = 0; i < image.length; i += 0x8000)
        binary += String.fromCharCode(...image.subarray(i, i + 0x8000));
    // Adjust the MIME type if the actual format is ever detected
    return `data:image/png;base64,${btoa(binary)}`;
}

/** "Show-T1.pdf", without characters file systems reject. */
export function drillChartPdfFileName(
    showName: string,
    drillNumber: string,
): string {
    return sanitize(`${showName}-${drillNumber}.pdf`);
}
