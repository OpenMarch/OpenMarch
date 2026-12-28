// cspell:words EXIF AVIF
import {
    hasTooManyPixels,
    readImageHeader,
} from "@/showAssets/modelImport/imageSize";

/**
 * Fitting a `.3dz` field picture to the field it is drawn over. The picture is not the field: it
 * shows a ground plane 200 yards wide, centered on the field's center, at the same scale both ways.
 * That is the source's rule as measured on every surface picture in the drill corpus (painted
 * goal and yard lines), not something the file says. Cropping the picture to the field's own
 * rectangle under that rule puts its painted lines on the grid's.
 */

/** Width over height of the measured surface pictures (4400 × 2314 px) */
const SURFACE_ASPECT = 4400 / 2314;
/** How far a picture's shape may be from {@link SURFACE_ASPECT} and still follow the rule */
const ASPECT_TOLERANCE = 0.01;
/** The yards a surface picture's width shows */
const SURFACE_WIDTH_YARDS = 200;

/** A rectangle in the picture's pixels */
export interface PictureRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

/**
 * The part of a surface picture the field covers: the field's width and depth in yards, centered
 * on the picture, at `picture.width / 200` pixels a yard both ways. Null when the picture isn't
 * the measured shape (within 1%), the field is larger than the picture shows, or either has no
 * size: such a picture doesn't follow the rule, so it is kept whole.
 */
export function fieldPictureCrop(
    picture: { width: number; height: number },
    field: { widthYards: number; depthYards: number },
): PictureRect | null {
    const sized = (n: number) => Number.isFinite(n) && n > 0;
    if (
        ![
            picture.width,
            picture.height,
            field.widthYards,
            field.depthYards,
        ].every(sized)
    )
        return null;
    const aspect = picture.width / picture.height;
    if (Math.abs(aspect / SURFACE_ASPECT - 1) > ASPECT_TOLERANCE) return null;
    const pixelsPerYard = picture.width / SURFACE_WIDTH_YARDS;
    const width = field.widthYards * pixelsPerYard;
    const height = field.depthYards * pixelsPerYard;
    if (width > picture.width || height > picture.height) return null;
    return {
        x: (picture.width - width) / 2,
        y: (picture.height - height) / 2,
        width,
        height,
    };
}

/**
 * The middle of a picture with the frame's shape: the whole height of a picture wider than the
 * frame, or the whole width of a taller one, centered. Null when the picture already has the
 * frame's shape (within half a percent) or either has no size.
 */
export function frameCrop(
    picture: { width: number; height: number },
    frame: { width: number; height: number },
): PictureRect | null {
    const sized = (n: number) => Number.isFinite(n) && n > 0;
    if (
        ![picture.width, picture.height, frame.width, frame.height].every(sized)
    )
        return null;
    const frameShape = frame.width / frame.height;
    const pictureShape = picture.width / picture.height;
    if (Math.abs(pictureShape / frameShape - 1) <= 0.005) return null;
    const width =
        pictureShape > frameShape ? picture.height * frameShape : picture.width;
    const height =
        pictureShape > frameShape ? picture.height : picture.width / frameShape;
    return {
        x: (picture.width - width) / 2,
        y: (picture.height - height) / 2,
        width,
        height,
    };
}

/** Cuts `rect` out of a picture and encodes it in the picture's own type. */
export type CropImage = (
    bytes: Uint8Array,
    mimeType: string,
    rect: PictureRect,
) => Promise<Uint8Array>;

/** A JPEG or WebP crop's quality: close to the original, which is re-encoded once */
const LOSSY_QUALITY = 0.92;

/** The types the page can write; a picture of any other (GIF, AVIF, BMP) becomes a PNG */
const WRITABLE = ["image/png", "image/jpeg", "image/webp"];

/** `rect` of a decoded picture, encoded as `mimeType`. */
async function encodeRect(
    bitmap: ImageBitmap,
    rect: PictureRect,
    mimeType: string,
): Promise<Uint8Array> {
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no 2D canvas here");
    context.drawImage(
        bitmap,
        rect.x,
        rect.y,
        rect.width,
        rect.height,
        0,
        0,
        width,
        height,
    );
    const blob = await canvas.convertToBlob({
        type: mimeType,
        quality: mimeType === "image/png" ? undefined : LOSSY_QUALITY,
    });
    if (blob.type !== mimeType) throw new Error(`can't write ${mimeType} here`);
    return new Uint8Array(await blob.arrayBuffer());
}

/** Throws, by the picture's header, before decoding one of too many pixels takes their memory */
function refuseTooLarge(bytes: Uint8Array): void {
    if (hasTooManyPixels(bytes))
        throw new Error("the picture has too many pixels to decode");
}

/** {@link CropImage} with the page's own codecs (`createImageBitmap` and `OffscreenCanvas`). */
export const browserCropImage: CropImage = async (bytes, mimeType, rect) => {
    refuseTooLarge(bytes);
    // The size the crop was planned from came from the header, which ignores EXIF orientation
    const bitmap = await createImageBitmap(
        new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mimeType }),
        { imageOrientation: "none" },
    );
    try {
        return await encodeRect(bitmap, rect, mimeType);
    } finally {
        bitmap.close();
    }
};

/** Cuts a picture to a frame's shape, or null when it already has it. Throws if it can't be read. */
export type CropToFrame = (
    bytes: Uint8Array,
    frame: { width: number; height: number },
) => Promise<Uint8Array | null>;

/**
 * {@link CropToFrame} with the page's own codecs. The crop ({@link frameCrop}) is planned from the
 * picture as it is drawn, so a photo its camera turned (EXIF orientation) is cut the right way up,
 * and any picture the page can draw can be cut.
 */
export const browserCropToFrame: CropToFrame = async (bytes, frame) => {
    refuseTooLarge(bytes);
    const bitmap = await createImageBitmap(
        new Blob([bytes as Uint8Array<ArrayBuffer>]),
    );
    try {
        const rect = frameCrop(bitmap, frame);
        if (!rect) return null;
        const type = readImageHeader(bytes)?.mimeType;
        return await encodeRect(
            bitmap,
            rect,
            type && WRITABLE.includes(type) ? type : "image/png",
        );
    } finally {
        bitmap.close();
    }
};
