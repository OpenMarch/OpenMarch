// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    groundDistanceAt,
    groundTrack,
    groundVelocityAt,
} from "../groundMotion";

// stand 2 counts, march 4 counts at 0.5 m a count along +x, stand 2 counts
const xs = [0, 0, 0, 0.5, 1, 1.5, 2, 2, 2];
const positions = Float64Array.from(xs.flatMap((x) => [x, 3]));
const half = () => 0.5; // 120 bpm
const track = groundTrack(positions, half);

describe("ground motion", () => {
    it("adds up the distance covered by each count boundary", () => {
        expect([...track.distance]).toEqual([0, 0, 0, 0.5, 1, 1.5, 2, 2, 2]);
        expect([...track.speed]).toEqual([0, 0, 1, 1, 1, 1, 0, 0]);
    });

    it("reads the distance between boundaries linearly", () => {
        expect(groundDistanceAt(track, 3.5)).toBeCloseTo(0.75, 12);
        expect(groundDistanceAt(track, -1)).toBe(0);
        expect(groundDistanceAt(track, 100)).toBe(2);
    });

    it("gives the velocity its direction, eased between count middles, with no jump at a boundary", () => {
        expect([...track.velocity]).toEqual([
            0, 0, 0, 0, 1, 0, 1, 0, 1, 0, 1, 0, 0, 0, 0, 0,
        ]);
        expect(groundVelocityAt(track, 2.5)).toEqual([1, 0]);
        expect(groundVelocityAt(track, 2)[0]).toBeCloseTo(0.5, 12);
        const e = 1e-9;
        expect(groundVelocityAt(track, 2 - e)[0]).toBeCloseTo(
            groundVelocityAt(track, 2 + e)[0],
            6,
        );
        expect(groundVelocityAt(track, 4)).toEqual([1, 0]);
        expect(groundVelocityAt(track, 7.5)).toEqual([0, 0]);
        expect(groundVelocityAt(track, 0.5)).toEqual([0, 0]);
        expect(groundVelocityAt(track, 100)).toEqual([0, 0]);
        // a corner: +x then +z, half of each at the boundary between them
        const corner = groundTrack(
            Float64Array.from([0, 0, 1, 0, 1, 1]),
            () => 1,
        );
        const v = groundVelocityAt(corner, 1);
        expect(v[0]).toBeCloseTo(0.5, 12);
        expect(v[1]).toBeCloseTo(0.5, 12);
        // into the array it is handed
        const out: [number, number] = [9, 9];
        expect(groundVelocityAt(corner, 1.5, out)).toBe(out);
        expect(out).toEqual([0, 1]);
    });

    it("gives the same answer however the clock got there", () => {
        const a = [
            ...groundVelocityAt(track, 2.3),
            groundDistanceAt(track, 2.3),
        ];
        groundVelocityAt(track, 6.1);
        groundDistanceAt(track, 0.2);
        expect([
            ...groundVelocityAt(track, 2.3),
            groundDistanceAt(track, 2.3),
        ]).toEqual(a);
    });
});
