import { describe, expect, it } from "vitest";
import { fieldPictureCrop } from "../drillFieldPicture";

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
