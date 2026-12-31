import { describe, expect, it } from "vitest";
import { twoBone } from "../twoBone";

type V = [number, number, number];
const gap = (a: V, b: V) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const HIP: V = [0.1, 0.95, 0.02];
const [THIGH, SHIN] = [0.45, 0.42];

describe("a leg's knee", () => {
    it("keeps the thigh and shin their lengths, the ankle on its target", () => {
        for (const target of [
            [0.12, 0.09, 0],
            [0.3, 0.2, 0.4],
            [-0.2, 0.3, -0.35],
        ] as V[]) {
            const { knee, ankle } = twoBone(
                HIP,
                target,
                [HIP[0], HIP[1], HIP[2] + 1],
                THIGH,
                SHIN,
            );
            expect(gap(HIP, knee)).toBeCloseTo(THIGH, 6);
            expect(gap(knee, ankle)).toBeCloseTo(SHIN, 6);
            expect(gap(ankle, target)).toBeLessThan(1e-6);
        }
    });

    it("bends toward the hint", () => {
        const foot: V = [HIP[0], 0.2, HIP[2]];
        const bent = (z: number) =>
            twoBone(HIP, foot, [HIP[0], HIP[1], HIP[2] + z], THIGH, SHIN).knee;
        expect(bent(1)[2]).toBeGreaterThan(HIP[2] + 0.1);
        expect(bent(-1)[2]).toBeLessThan(HIP[2] - 0.1);
    });

    it("stops the ankle short on the same line when it's out of reach", () => {
        const { knee, ankle } = twoBone(
            HIP,
            [HIP[0], HIP[1] - 2, HIP[2]],
            [HIP[0], HIP[1], HIP[2] + 1],
            THIGH,
            SHIN,
        );
        expect(ankle[0]).toBeCloseTo(HIP[0], 6);
        expect(HIP[1] - ankle[1]).toBeCloseTo(THIGH + SHIN, 5);
        expect(gap(HIP, knee)).toBeCloseTo(THIGH, 6);
    });
});
