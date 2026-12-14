import { describe, expect, it } from "vitest";
import { STAND_Y } from "../performerData";
import {
    buildStandInGeometry,
    createStandInMaterial,
    writeStandInMatrices,
} from "../performerStandIn";

describe("performerStandIn", () => {
    it("builds a directional figure standing at y = 0 with part and shade attributes", () => {
        const g = buildStandInGeometry();
        g.computeBoundingBox();
        const box = g.boundingBox!;
        expect(box.min.y).toBeCloseTo(0, 4);
        expect(box.max.y).toBeGreaterThan(1.7);
        expect(box.max.y).toBeLessThan(1.85);
        // Shoulders are wider side-to-side (X) than front-to-back (Z)
        expect(box.max.x - box.min.x).toBeGreaterThan(box.max.z - box.min.z);
        // Forward visor/crest extends further toward +Z than -Z
        expect(box.max.z).toBeGreaterThan(-box.min.z);
        expect(g.getAttribute("aPart")).toBeDefined();
        expect(g.getAttribute("aShade")).toBeDefined();
        g.dispose();
    });

    it("creates a custom satin material with its own program cache key", () => {
        const m = createStandInMaterial();
        expect(m.customProgramCacheKey()).toBe("performer-stand-in");
        m.dispose();
    });

    it("writes yaw-rotated, lifted, scaled matrices and collapses unplaced slots", () => {
        const xz = new Float32Array([10, -5, 3, 4]);
        const headings = new Float32Array([Math.PI / 2, 0]);
        const placed = new Uint8Array([1, 0]);
        const lift = new Float32Array([0.5, 0]);
        const scales = new Float32Array([1.05, 1]);
        const out = new Float32Array(32).fill(99);

        writeStandInMatrices(2, xz, headings, placed, out, lift, scales);

        // Slot 0: placed, turned +90 deg, scaled 1.05, lifted 0.5m
        expect(out[0]).toBeCloseTo(0, 5);
        expect(out[2]).toBeCloseTo(-1.05, 5);
        expect(out[5]).toBeCloseTo(1.05, 5);
        expect(out[8]).toBeCloseTo(1.05, 5);
        expect(out[10]).toBeCloseTo(0, 5);
        expect(out[12]).toBeCloseTo(10, 5);
        expect(out[13]).toBeCloseTo(STAND_Y + 0.5, 5);
        expect(out[14]).toBeCloseTo(-5, 5);
        expect(out[15]).toBe(1);

        // Slot 1: unplaced -> all zeros
        expect(Array.from(out.subarray(16, 32))).toEqual(new Array(16).fill(0));
    });
});
