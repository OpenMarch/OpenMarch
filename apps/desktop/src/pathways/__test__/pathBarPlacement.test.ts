import { describe, expect, it } from "vitest";
import { overlaps, type Rect } from "@/components/canvas/fieldLayers";
import {
    EDGE_GAP_PX,
    MARCHER_REACH_PX,
    pathBarPlacement,
} from "../pathBarPlacement";

const FIELD = { fieldWidth: 1000, fieldHeight: 600 };
const BAR = { width: 240, height: 36 };

const rectOf = (place: { left: number; top: number }): Rect => ({
    left: place.left,
    top: place.top,
    ...BAR,
});

describe("pathBarPlacement while drawing (#1374)", () => {
    // Two marchers side by side at mid field: the pen's line starts there, and the next corner
    // usually goes just beside them, under them most of all
    const outline = [
        { x: 400, y: 300 },
        { x: 600, y: 300 },
    ];
    // Where a person clicks the next corner, a few steps under the marchers
    const nextCorner: Rect = { left: 380, top: 310, width: 240, height: 80 };

    it("keeps to the field's bottom edge, off the field under the marchers", () => {
        const place = pathBarPlacement(
            { outline, ...BAR, ...FIELD },
            null,
            true,
        );
        expect(place.top).toBe(FIELD.fieldHeight - BAR.height - EDGE_GAP_PX);
        expect(overlaps(rectOf(place), nextCorner)).toBe(false);
    });

    it("goes to the top edge, under the pen's banner, when the line reaches the bottom", () => {
        const low = [
            { x: 400, y: 560 },
            { x: 600, y: 580 },
        ];
        const banner: Rect = { left: 200, top: 12, width: 600, height: 30 };
        const place = pathBarPlacement(
            { outline: low, ...BAR, ...FIELD, layers: [banner] },
            null,
            true,
        );
        expect(place.above).toBe(true);
        expect(overlaps(rectOf(place), banner)).toBe(false);
        expect(place.top).toBeLessThan(200);
    });

    it("keeps clear of the field's controls along the bottom edge", () => {
        const zoomBox: Rect = { left: 380, top: 540, width: 240, height: 50 };
        const place = pathBarPlacement(
            {
                outline,
                ...BAR,
                ...FIELD,

                layers: [zoomBox],
            },
            null,
            true,
        );
        expect(overlaps(rectOf(place), zoomBox)).toBe(false);
    });

    it("sits beside the line, as before, once it isn't drawing", () => {
        const place = pathBarPlacement(
            { outline, ...BAR, ...FIELD },
            null,
            false,
        );
        expect(place.above).toBe(false);
        expect(place.top).toBeLessThan(360);
        expect(place.left).toBe(380);
    });
});

describe("pathBarPlacement keeps off the marchers (#1375)", () => {
    // T1's own line, from its start to where it is now, and the block's next row just under it
    const outline = [
        { x: 300, y: 300 },
        { x: 600, y: 300 },
    ];
    const nextRow = [
        { x: 500, y: 325 },
        { x: 525, y: 325 },
    ];
    const reach = (m: { x: number; y: number }): Rect => ({
        left: m.x - MARCHER_REACH_PX,
        top: m.y - MARCHER_REACH_PX,
        width: 2 * MARCHER_REACH_PX,
        height: 2 * MARCHER_REACH_PX,
    });

    it("the closed bar moves off the next row of marchers, still beside the line", () => {
        const before = pathBarPlacement(
            { outline, ...BAR, ...FIELD },
            null,
            false,
        );
        // Without the marchers, the bar sits on the next row
        expect(nextRow.some((m) => overlaps(rectOf(before), reach(m)))).toBe(
            true,
        );
        const place = pathBarPlacement(
            { outline, ...BAR, ...FIELD, marchers: nextRow },
            null,
            false,
        );
        for (const m of nextRow)
            expect(overlaps(rectOf(place), reach(m))).toBe(false);
        // Off the line too, and still near it
        expect(place.top).toBeGreaterThan(306);
        expect(Math.abs(place.top - before.top)).toBeLessThan(60);
    });

    it("the closed bar moves off a prop next to the line, as off a marcher", () => {
        // A prop's footprint (a riser's Outline) just under the line, where the bar would sit
        const riser = [
            { x: 440, y: 318 },
            { x: 540, y: 318 },
            { x: 540, y: 348 },
            { x: 440, y: 348 },
        ];
        const footprint: Rect = {
            left: 440 - MARCHER_REACH_PX,
            top: 318 - MARCHER_REACH_PX,
            width: 100 + 2 * MARCHER_REACH_PX,
            height: 30 + 2 * MARCHER_REACH_PX,
        };
        const before = pathBarPlacement(
            { outline, ...BAR, ...FIELD },
            null,
            false,
        );
        expect(overlaps(rectOf(before), footprint)).toBe(true);
        const place = pathBarPlacement(
            { outline, ...BAR, ...FIELD, props: [riser] },
            null,
            false,
        );
        expect(overlaps(rectOf(place), footprint)).toBe(false);
        // Off the line too, and still near it
        expect(place.top).toBeGreaterThan(306);
        expect(Math.abs(place.top - before.top)).toBeLessThan(80);
    });

    it("the drawing bar keeps off a prop along the field's edge", () => {
        const prop = [
            { x: 420, y: 560 },
            { x: 580, y: 560 },
            { x: 580, y: 590 },
            { x: 420, y: 590 },
        ];
        const footprint: Rect = {
            left: 420 - MARCHER_REACH_PX,
            top: 560 - MARCHER_REACH_PX,
            width: 160 + 2 * MARCHER_REACH_PX,
            height: 30 + 2 * MARCHER_REACH_PX,
        };
        const place = pathBarPlacement(
            { outline, ...BAR, ...FIELD, props: [prop] },
            null,
            true,
        );
        expect(overlaps(rectOf(place), footprint)).toBe(false);
    });

    it("marchers off the field don't move it", () => {
        const before = pathBarPlacement(
            { outline, ...BAR, ...FIELD },
            null,
            false,
        );
        const place = pathBarPlacement(
            {
                outline,
                ...BAR,
                ...FIELD,
                marchers: [{ x: 450, y: -40 }],
            },
            null,
            false,
        );
        expect(place).toEqual(before);
    });

    it("the drawing bar keeps off marchers along the field's edge", () => {
        const edgeRow = [450, 500, 550].map((x) => ({ x, y: 580 }));
        const place = pathBarPlacement(
            { outline, ...BAR, ...FIELD, marchers: edgeRow },
            null,
            true,
        );
        for (const m of edgeRow)
            expect(overlaps(rectOf(place), reach(m))).toBe(false);
    });

    it("stays where it would be when no spot clears them", () => {
        const crowd = Array.from({ length: 40 }, (_, i) =>
            Array.from({ length: 24 }, (_, j) => ({ x: i * 25, y: j * 25 })),
        ).flat();
        const before = pathBarPlacement(
            { outline, ...BAR, ...FIELD },
            null,
            false,
        );
        const place = pathBarPlacement(
            { outline, ...BAR, ...FIELD, marchers: crowd },
            null,
            false,
        );
        expect(place).toEqual(before);
    });
});
