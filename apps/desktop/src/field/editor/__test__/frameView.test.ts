import { describe, expect, it } from "vitest";
import { fieldToElement } from "@/field/three/fieldView";
import { FRAME_MARGIN_PX, frameView } from "../view";

/** A 1000 × 600 px pane on the field at 1 px a unit, panned to the origin */
const view = { width: 1000, height: 600, zoom: 1, panX: 0, panY: 0 };

describe("frameView (zoom to selection, #443)", () => {
    it("fills the pane with the box, a margin on each side, and centers it", () => {
        const box = { left: 100, top: 100, right: 300, bottom: 200 };
        const framed = frameView(view, box, 25);
        // Across is the tighter fit: 200 units in 1000 px less the margins
        expect(framed.zoom).toBeCloseTo((1000 - 2 * FRAME_MARGIN_PX) / 200);
        const center = fieldToElement(framed, 200, 150);
        expect(center.x).toBeCloseTo(500);
        expect(center.y).toBeCloseTo(300);
        const corner = fieldToElement(framed, 100, 100);
        expect(corner.x).toBeCloseTo(FRAME_MARGIN_PX);
    });

    it("fits down when the box is the taller fit", () => {
        const box = { left: 0, top: 0, right: 100, bottom: 400 };
        const framed = frameView(view, box, 25);
        expect(framed.zoom).toBeCloseTo((600 - 2 * FRAME_MARGIN_PX) / 400);
    });

    it("zooms in no further than `maxZoom`, for one marcher or a tight group", () => {
        const one = { left: 50, top: 50, right: 50, bottom: 50 };
        const framed = frameView(view, one, 3);
        expect(framed.zoom).toBe(3);
        const at = fieldToElement(framed, 50, 50);
        expect(at.x).toBeCloseTo(500);
        expect(at.y).toBeCloseTo(300);
    });

    it("zooms out when the box is bigger than the pane shows", () => {
        const box = { left: 0, top: 0, right: 4000, bottom: 100 };
        expect(frameView(view, box, 25).zoom).toBeLessThan(1);
    });

    it("keeps the pane's size", () => {
        const framed = frameView(
            view,
            { left: 0, top: 0, right: 10, bottom: 10 },
            25,
        );
        expect([framed.width, framed.height]).toEqual([1000, 600]);
    });
});
