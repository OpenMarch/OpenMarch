import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { convertFieldImageForPdf } from "../fieldImageForPdf";

const bytes = (hex: string) => Uint8Array.from(Buffer.from(hex, "hex"));
const WEBP = bytes("524946461c00000057454250");
const PNG = bytes("89504e470d0a1a0a");
const JPEG = bytes("ffd8ffe0");

/** What the fake browser decodes and encodes: sizes in bytes, one byte per type. */
let decoded: { width: number; height: number };
let encodedSize: Record<string, number>;
/** The index of a pixel that's see-through, if any */
let seeThrough: number | null;
const close = vi.fn();
const canvasSizes: number[][] = [];

/**
 * jsdom has no image codecs or canvas, so these stand in for them; the browser scenario
 * `field-image-export.spec.mts` uses the real ones.
 */
class FakeCanvas {
    constructor(
        readonly width: number,
        readonly height: number,
    ) {
        canvasSizes.push([width, height]);
    }
    getContext() {
        return {
            drawImage: () => {},
            getImageData: () => {
                const data = new Uint8ClampedArray(
                    this.width * this.height * 4,
                ).fill(255);
                if (seeThrough !== null) data[seeThrough * 4 + 3] = 254;
                return { data };
            },
        };
    }
    async convertToBlob({ type }: { type: string }) {
        return new FakeBlob(type, encodedSize[type]!);
    }
}
class FakeBlob {
    constructor(
        readonly type: string,
        readonly size: number,
    ) {}
    async arrayBuffer() {
        return new TextEncoder().encode(this.type).buffer;
    }
}

/** The type a WebP is converted to, or undefined when it isn't converted. */
const convertedTo = async () => {
    const image = await convertFieldImageForPdf(WEBP);
    return image && new TextDecoder().decode(image);
};

describe("convertFieldImageForPdf", () => {
    beforeEach(() => {
        decoded = { width: 400, height: 200 };
        encodedSize = { "image/png": 100, "image/jpeg": 200 };
        seeThrough = null;
        canvasSizes.length = 0;
        close.mockClear();
        vi.stubGlobal(
            "createImageBitmap",
            vi.fn(async () => ({ ...decoded, close })),
        );
        vi.stubGlobal("OffscreenCanvas", FakeCanvas);
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("leaves PNG, JPEG and no image alone", async () => {
        for (const image of [null, new Uint8Array(), PNG, JPEG])
            expect(await convertFieldImageForPdf(image)).toBeUndefined();
        expect(createImageBitmap).not.toHaveBeenCalled();
    });

    it("takes the smaller file for a small opaque image", async () => {
        expect(await convertedTo()).toBe("image/png");
        encodedSize["image/png"] = 300;
        expect(await convertedTo()).toBe("image/jpeg");
    });

    it("makes a large opaque image a JPEG, even if its PNG is smaller", async () => {
        decoded = { width: 1000, height: 1000 };
        expect(await convertedTo()).toBe("image/png");
        decoded = { width: 1001, height: 1000 };
        expect(await convertedTo()).toBe("image/jpeg");
    });

    it("keeps an image with one see-through pixel a PNG, however large", async () => {
        encodedSize["image/png"] = 300;
        for (const [width, height] of [
            [400, 200],
            [1600, 1000],
        ] as const) {
            decoded = { width, height };
            for (const pixel of [0, width * height - 1]) {
                seeThrough = pixel;
                expect(await convertedTo()).toBe("image/png");
            }
        }
    });

    it.each([
        [6000, 1500, [3000, 750]],
        [1000, 4000, [750, 3000]],
        [3000, 100, [3000, 100]],
        [9000, 1, [3000, 1]],
    ])("draws a %i by %i image at %j", async (width, height, size) => {
        decoded = { width, height };
        await convertedTo();
        expect(canvasSizes).toEqual([size]);
        expect(close).toHaveBeenCalledTimes(1);
    });

    it("leaves an image the browser can't decode", async () => {
        vi.stubGlobal(
            "createImageBitmap",
            vi.fn().mockRejectedValue(new Error("no")),
        );
        const errors = vi.spyOn(console, "error").mockImplementation(() => {});
        expect(await convertedTo()).toBeUndefined();
        expect(errors).toHaveBeenCalled();
    });
});
