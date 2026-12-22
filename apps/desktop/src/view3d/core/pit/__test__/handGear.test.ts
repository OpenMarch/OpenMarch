import { describe, expect, it } from "vitest";
import {
    MALLET_HEAD_RADIUS,
    STICK_LENGTH,
    malletLine,
    pitMallets,
    pitSticks,
} from "../handGear";
import { PLAYING_SPOT_STANDOFF_M } from "../playingSpot";
import { bounds } from "@/view3d/core/instruments/mesh";

/** The keyboards' bars, about this high (marimba, vibraphone, xylophone models: 0.94 to 0.98 m) */
const BARS_Y = 0.98;

describe("pitMallets", () => {
    it("rests each head just above the bars, out over the instrument", () => {
        for (const side of ["right", "left"] as const) {
            const { head } = malletLine(side);
            expect(head[1] - MALLET_HEAD_RADIUS).toBeGreaterThan(BARS_Y - 0.01);
            expect(head[1] - MALLET_HEAD_RADIUS).toBeLessThan(BARS_Y + 0.06);
            // past the instrument's near edge, which is the standoff ahead of the player
            expect(head[2]).toBeGreaterThan(PLAYING_SPOT_STANDOFF_M + 0.2);
        }
    });

    it("holds the two mallets as mirror images, heads apart and in front of the hands", () => {
        const r = malletLine("right");
        const l = malletLine("left");
        expect(r.head[0]).toBeCloseTo(-l.head[0], 6);
        expect(r.head[1]).toBeCloseTo(l.head[1], 6);
        expect(r.head[0]).toBeLessThan(-0.1);
        expect(r.head[2]).toBeGreaterThan(r.grip[2]);
    });

    it("puts each mallet on its own hand", () => {
        const pieces = pitMallets();
        expect(pieces).toHaveLength(4);
        const right = pieces.filter((p) => p.bone === "handR");
        const left = pieces.filter((p) => p.bone === "handL");
        expect(right).toHaveLength(2);
        expect(left).toHaveLength(2);
        expect(bounds(right).max[0]).toBeLessThan(0);
        expect(bounds(left).min[0]).toBeGreaterThan(0);
        for (const p of pieces)
            expect(p.colors).toHaveLength(p.positions.length);
    });
});

describe("pitSticks", () => {
    it("puts a 16-inch stick in each hand, ahead of the fist, mirrored", () => {
        const pieces = pitSticks();
        expect(pieces.map((p) => p.bone)).toEqual(["handR", "handL"]);
        const [r, l] = pieces.map((p) => bounds([p]));
        expect(r.max[0]).toBeLessThan(0);
        expect(l.min[0]).toBeGreaterThan(0);
        expect(r.max[0]).toBeCloseTo(-l.min[0], 5);
        const span = Math.hypot(
            r.max[0] - r.min[0],
            r.max[1] - r.min[1],
            r.max[2] - r.min[2],
        );
        expect(span).toBeGreaterThan(STICK_LENGTH * 0.95);
        // most of it ahead of the grip
        expect(r.max[2]).toBeGreaterThan(malletLine("right").grip[2] + 0.25);
    });
});
