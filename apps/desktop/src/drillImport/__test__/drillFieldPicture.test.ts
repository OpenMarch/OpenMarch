import { afterEach, describe, expect, it, vi } from "vitest";
import {
    fieldPictureCrop,
    frameCrop,
    browserCropToFrame,
} from "../drillFieldPicture";

/** A high school football field without end zones: 100 by 53⅓ yards */
const HIGH_SCHOOL = { widthYards: 100, depthYards: 160 / 3 };

describe("fieldPictureCrop", () => {
    it("crops a measured .3dz picture to the field, so its painted lines land on the grid's", () => {
        // A measured picture: 4400 px across, goal lines painted as stripes over x 1094 to 1102
        // and 3298 to 3306, yard lines every 110 px with the 50 at x 2200
        const crop = fieldPictureCrop(
            { width: 4400, height: 2314 },
            HIGH_SCHOOL,
        );

        expect(crop).not.toBeNull();
        const { x, y, width, height } = crop!;
        expect(width).toBeCloseTo(2200);
        expect(height).toBeCloseTo(2200 * (16 / 30));
        expect(x).toBeCloseTo(1100);
        expect(y).toBeCloseTo((2314 - height) / 2);
        // The crop's goal lines (its edges) sit on the painted goal lines' stripes, 2 px from
        // their centers (the painted stripes lean out into the end zones)
        for (const [goal, from, to] of [
            [x, 1094, 1102],
            [x + width, 3298, 3306],
        ] as const) {
            expect(goal).toBeGreaterThanOrEqual(from);
            expect(goal).toBeLessThanOrEqual(to);
            expect(Math.abs(goal - (from + to) / 2)).toBeLessThanOrEqual(2);
        }
        // Painted yard lines land on the crop's own yard lines within 1 px: 22 px a yard
        const yardInCrop = (yards: number) => (yards / 100) * width;
        for (const [painted, yards] of [
            [1320, 10],
            [2200, 50],
            [3080, 90],
        ] as const)
            expect(
                Math.abs(painted - x - yardInCrop(yards)),
            ).toBeLessThanOrEqual(1);
    });

    it("crops the other measured size the same way, and a field with end zones too", () => {
        const crop = fieldPictureCrop(
            { width: 4400, height: 2320 },
            HIGH_SCHOOL,
        );
        expect(crop?.x).toBeCloseTo(1100);
        expect(crop?.width).toBeCloseTo(2200);

        const withEndZones = fieldPictureCrop(
            { width: 4400, height: 2314 },
            { widthYards: 120, depthYards: 160 / 3 },
        );
        expect(withEndZones?.x).toBeCloseTo(880);
        expect(withEndZones?.width).toBeCloseTo(2640);
    });

    it("scales with the picture: half the pixels, half the crop", () => {
        const crop = fieldPictureCrop(
            { width: 2200, height: 1157 },
            HIGH_SCHOOL,
        );
        expect(crop?.x).toBeCloseTo(550);
        expect(crop?.width).toBeCloseTo(1100);
    });

    it("leaves a picture of another shape whole", () => {
        expect(
            fieldPictureCrop({ width: 4000, height: 3000 }, HIGH_SCHOOL),
        ).toBeNull();
        // 1.5% off the measured shape
        expect(
            fieldPictureCrop({ width: 4400, height: 2349 }, HIGH_SCHOOL),
        ).toBeNull();
    });

    it("leaves the picture whole when the field is larger than the picture shows", () => {
        expect(
            fieldPictureCrop(
                { width: 4400, height: 2314 },
                { widthYards: 210, depthYards: 160 / 3 },
            ),
        ).toBeNull();
        expect(
            fieldPictureCrop(
                { width: 4400, height: 2314 },
                { widthYards: 100, depthYards: 110 },
            ),
        ).toBeNull();
    });

    it("leaves a picture or field with no size whole", () => {
        expect(
            fieldPictureCrop({ width: 0, height: 0 }, HIGH_SCHOOL),
        ).toBeNull();
        expect(
            fieldPictureCrop(
                { width: 4400, height: 2314 },
                { widthYards: 0, depthYards: 0 },
            ),
        ).toBeNull();
    });
});

describe("frameCrop", () => {
    const floor = { width: 540, height: 360 }; // 90 × 60 ft

    it("keeps the middle of a picture too wide for the frame, its whole height", () => {
        expect(frameCrop({ width: 2400, height: 1000 }, floor)).toEqual({
            x: 450,
            y: 0,
            width: 1500,
            height: 1000,
        });
    });

    it("keeps the middle of a picture too tall for the frame, its whole width", () => {
        expect(frameCrop({ width: 1500, height: 1500 }, floor)).toEqual({
            x: 0,
            y: 250,
            width: 1500,
            height: 1000,
        });
    });

    it("leaves a picture of the frame's shape, or one with no size, alone", () => {
        expect(frameCrop({ width: 1800, height: 1200 }, floor)).toBeNull();
        expect(frameCrop({ width: 1801, height: 1200 }, floor)).toBeNull();
        expect(frameCrop({ width: 0, height: 1200 }, floor)).toBeNull();
    });
});

describe("browserCropToFrame", () => {
    afterEach(() => vi.unstubAllGlobals());

    /** A page that decodes any picture to `decoded` and notes what is drawn and written */
    const page = (decoded: { width: number; height: number }) => {
        const drawImage = vi.fn();
        const decode = vi
            .fn()
            .mockResolvedValue({ ...decoded, close: vi.fn() });
        const written: string[] = [];
        vi.stubGlobal("createImageBitmap", decode);
        vi.stubGlobal(
            "OffscreenCanvas",
            class {
                getContext = () => ({ drawImage });
                convertToBlob = ({ type }: { type: string }) => {
                    written.push(type);
                    return Promise.resolve({
                        type,
                        arrayBuffer: () => Promise.resolve(new ArrayBuffer(3)),
                    });
                };
            },
        );
        return { decode, drawImage, written };
    };
    /** A JPEG's first bytes, whose header says 1000 × 2400 */
    const jpeg = new Uint8Array([
        0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, 0x09, 0x60, 0x03, 0xe8, 1, 0, 0,
    ]);
    const floor = { width: 90, height: 60 };

    it("plans the crop from the photo as it is drawn, not from its header", async () => {
        // The camera held sideways: the header says 1000 × 2400, the page draws 2400 × 1000
        const { decode, drawImage, written } = page({
            width: 2400,
            height: 1000,
        });
        expect(await browserCropToFrame(jpeg, floor)).toHaveLength(3);
        // No option that would ignore the photo's orientation
        expect(decode).toHaveBeenCalledWith(expect.any(Blob));
        expect(drawImage.mock.calls[0]!.slice(1)).toEqual([
            450, 0, 1500, 1000, 0, 0, 1500, 1000,
        ]);
        expect(written).toEqual(["image/jpeg"]);
    });

    it("writes a picture of a type the page can't write as a PNG", async () => {
        const { written } = page({ width: 2400, height: 1000 });
        const gif = new TextEncoder().encode("GIF89a");
        expect(await browserCropToFrame(gif, floor)).toHaveLength(3);
        expect(written).toEqual(["image/png"]);
    });

    it("cuts nothing from a picture already the frame's shape", async () => {
        const { drawImage } = page({ width: 1800, height: 1200 });
        expect(await browserCropToFrame(jpeg, floor)).toBeNull();
        expect(drawImage).not.toHaveBeenCalled();
    });
});
