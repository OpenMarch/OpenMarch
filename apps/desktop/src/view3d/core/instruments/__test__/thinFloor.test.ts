// @vitest-environment node
import { describe, expect, it } from "vitest";
import { guardModel } from "../guard";
import {
    THIN_FLOOR_PX,
    THIN_SCALE_GLSL,
    metersPerPixel,
    thinScale,
} from "../thinFloor";

/** A 50 degree camera's projection Y scale, as three.js builds it. */
const FOV_Y = 1 / Math.tan((25 * Math.PI) / 180);

describe("the floor on how narrow a thin piece draws", () => {
    it("sizes a pixel by depth for a perspective camera, and not for an orthographic one", () => {
        // 1080 pixels tall, 60 m away: the picture is 2 * 60 * tan(25 deg) m tall
        const tall = 2 * 60 * Math.tan((25 * Math.PI) / 180);
        expect(metersPerPixel(FOV_Y, 1080, 60)).toBeCloseTo(tall / 1080, 9);
        expect(metersPerPixel(FOV_Y, 1080, 120)).toBeCloseTo(
            2 * metersPerPixel(FOV_Y, 1080, 60),
            9,
        );
        // an orthographic picture 3.2 m tall on 1600 pixels: 2 mm a pixel anywhere
        const ortho = 2 / 3.2;
        expect(metersPerPixel(ortho, 1600, 5, true)).toBeCloseTo(0.002, 9);
        expect(metersPerPixel(ortho, 1600, 50, true)).toBeCloseTo(0.002, 9);
    });

    it("leaves a near camera's blade as modeled", () => {
        // 3 m away a pixel is 2.6 mm: the blade's 2 mm half thickness is over 0.75 of one
        const pixel = metersPerPixel(FOV_Y, 1080, 3);
        expect(thinScale(0.002, THIN_FLOOR_PX, pixel)).toBe(1);
        expect(thinScale(0.0125, THIN_FLOOR_PX, pixel)).toBe(1);
    });

    it("from the press box, draws the blade the floor wide whichever way it is turned", () => {
        const pixel = metersPerPixel(FOV_Y, 1080, 60);
        // about 2 in. a pixel: the blade's 1 in. is half of one, its flat a twelfth
        expect(pixel).toBeGreaterThan(0.04);
        for (const radius of [0.002, 0.006, 0.0125]) {
            const drawn =
                (2 * radius * thinScale(radius, THIN_FLOOR_PX, pixel)) / pixel;
            expect(drawn).toBeCloseTo(THIN_FLOOR_PX, 9);
        }
        // a vertex on the center line has nowhere to go: no division by zero
        expect(Number.isFinite(thinScale(0, THIN_FLOOR_PX, pixel))).toBe(true);
    });

    it("comes in smoothly as the camera backs away: never a jump at the floor", () => {
        let last = 0;
        for (let depth = 1; depth <= 100; depth += 0.25) {
            const pixel = metersPerPixel(FOV_Y, 1080, depth);
            const drawn = 0.002 * thinScale(0.002, THIN_FLOOR_PX, pixel);
            // the drawn half width in meters only grows, and by a little a step
            expect(drawn).toBeGreaterThanOrEqual(last);
            if (last > 0) expect(drawn - last).toBeLessThan(0.0003);
            last = drawn;
        }
    });

    it("writes the same two lines in the shader", () => {
        expect(THIN_SCALE_GLSL).toContain(
            "(orthographic ? 1.0 : -at.z) * 2.0 / (projectionY * px.y)",
        );
        expect(THIN_SCALE_GLSL).toContain(
            "max(1.0, 0.5 * px.x * pixel / max(length(off), 1e-6))",
        );
    });
});

describe("which guard pieces are thin", () => {
    it("the sabre's blade and its tip cap, each vertex within the blade's half width of the center line", () => {
        for (const detail of ["high", "low"] as const) {
            const spined = guardModel("sabre", detail).pieces.filter(
                (p) => p.spine,
            );
            expect(spined).toHaveLength(2);
            for (const p of spined) {
                expect(p.spine).toHaveLength(p.positions.length);
                let widest = 0;
                for (let i = 0; i < p.positions.length; i += 3) {
                    // the center line bends with the blade: same height, straight across
                    expect(p.spine![i + 2]).toBe(p.positions[i + 2]);
                    widest = Math.max(
                        widest,
                        Math.hypot(
                            p.positions[i] - p.spine![i],
                            p.positions[i + 1] - p.spine![i + 1],
                        ),
                    );
                }
                expect(widest).toBeGreaterThan(0.009);
                expect(widest).toBeLessThanOrEqual(0.0126);
            }
        }
    });

    it("no other guard piece: a rifle and a flag draw as modeled", () => {
        for (const id of ["rifle", "flag6", "swingFlag"] as const)
            expect(guardModel(id, "high").pieces.some((p) => p.spine)).toBe(
                false,
            );
    });
});
