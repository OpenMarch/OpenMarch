/**
 * The light parts of drill chart PDF export (./drillChartPdf.ts), apart from PDFKit so the web
 * page can use them without loading it: PDFKit runs in a worker there
 * (`web/renderer/drillChartPdf.worker.ts`).
 */
import sanitize from "sanitize-filename";

/** The image type from its first bytes, or undefined for one that isn't PNG, JPEG, GIF or WebP */
export function imageMimeType(bytes: Uint8Array): string | undefined {
    const startsWith = (text: string, at = 0) =>
        [...text].every((char, i) => bytes[at + i] === char.charCodeAt(0));
    if (startsWith("\x89PNG")) return "image/png";
    if (startsWith("\xff\xd8")) return "image/jpeg";
    if (startsWith("GIF8")) return "image/gif";
    if (startsWith("RIFF") && startsWith("WEBP", 8)) return "image/webp";
    return undefined;
}

/** The field image as the data URI the SVGs' placeholder is replaced with. */
export function fieldImageDataUri(
    image: Uint8Array | null | undefined,
): string | null {
    if (!image || image.length === 0) return null;
    let binary = "";
    for (let i = 0; i < image.length; i += 0x8000)
        binary += String.fromCharCode(...image.subarray(i, i + 0x8000));
    return `data:${imageMimeType(image) ?? "image/png"};base64,${btoa(binary)}`;
}

/** "Show-T1.pdf", without characters file systems reject. */
export function drillChartPdfFileName(
    showName: string,
    drillNumber: string,
): string {
    return sanitize(`${showName}-${drillNumber}.pdf`);
}
