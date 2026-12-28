import { imageMimeType } from "./drillChartPdfFiles";

/**
 * The longest side of a converted image, in pixels: about 290 dots per inch
 * across a chart, and a canvas an iPad can hold.
 */
const MAX_SIDE = 3000;

/**
 * Opaque images with more pixels than this are always a JPEG. A canvas's PNG
 * has an alpha channel, which PDFKit takes out again in every PDF: about 0.3 s
 * each at 3000 by 1600. A JPEG goes in as it is.
 */
const LARGE_PIXELS = 1_000_000;

/** A JPEG close to the original, which is re-encoded once */
const JPEG_QUALITY = 0.92;

/**
 * The show's field image as one a drill chart PDF can draw, or undefined when
 * it can be used as it is. PDFKit draws only PNG and JPEG, but Import image
 * takes any picture the browser shows, such as a WebP or GIF.
 *
 * Decoding those needs the browser's codecs, so the page converts it, once per
 * export: Electron's main process has none, and the web build's PDF workers
 * would each do it again. An animated image gives its first frame, as on the
 * field. One the browser can't decode isn't on the field either.
 */
export async function convertFieldImageForPdf(
    image: Uint8Array | null,
): Promise<Uint8Array | undefined> {
    if (!image?.length) return undefined;
    const type = imageMimeType(image);
    if (type === "image/png" || type === "image/jpeg") return undefined;

    try {
        return await toPngOrJpeg(image);
    } catch (error) {
        console.error("Couldn't convert the field image for the PDF", error);
        return undefined;
    }
}

/**
 * A PNG if any of it is see-through. Otherwise a JPEG, or for a small image
 * whichever is smaller: it goes in every marcher's PDF, and a photo is many
 * times larger as a PNG, while a small drawing's PNG is usually smaller, and
 * exact.
 */
async function toPngOrJpeg(image: Uint8Array): Promise<Uint8Array> {
    const bitmap = await createImageBitmap(new Blob([image as BlobPart]));
    try {
        const scale = Math.min(
            1,
            MAX_SIDE / Math.max(bitmap.width, bitmap.height),
        );
        const width = Math.max(1, Math.round(bitmap.width * scale));
        const height = Math.max(1, Math.round(bitmap.height * scale));
        const canvas = new OffscreenCanvas(width, height);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("no 2D canvas here");
        context.drawImage(bitmap, 0, 0, width, height);

        const encode = (type: string) =>
            canvas.convertToBlob({ type, quality: JPEG_QUALITY });
        const { data } = context.getImageData(0, 0, width, height);
        let blob: Blob;
        if (!isOpaque(data)) blob = await encode("image/png");
        else {
            blob = await encode("image/jpeg");
            if (width * height <= LARGE_PIXELS) {
                const png = await encode("image/png");
                if (png.size <= blob.size) blob = png;
            }
        }
        return new Uint8Array(await blob.arrayBuffer());
    } finally {
        bitmap.close();
    }
}

function isOpaque(rgba: Uint8ClampedArray): boolean {
    for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) return false;
    return true;
}
