import { describe, expect, it } from "vitest";
import { pencilPoints, PENCIL_MIN_GAP_STEPS } from "../pencilStroke";

/**
 * The Pencil's one rule for every drawing (paths, trails, Line shapes): a stroke's samples become
 * a few smooth points.
 */

const STEP = 10;

/** Samples along a half circle of `radius` steps from `from`, bulging down, `n` of them */
function halfCircle(from: { x: number; y: number }, radius: number, n = 60) {
    const r = radius * STEP;
    const cx = from.x + r;
    return Array.from({ length: n + 1 }, (_, i) => {
        const a = Math.PI - (Math.PI * i) / n;
        return { x: cx + r * Math.cos(a), y: from.y + r * Math.sin(a) };
    });
}

describe("pencilPoints: a stroke becomes a few smooth points", () => {
    const from = { x: 0, y: 0 };

    it("a straight stroke is one smooth point at its end", () => {
        const samples = Array.from({ length: 40 }, (_, i) => ({
            x: i * 0.5 * STEP,
            y: 0,
        }));
        const points = pencilPoints(from, samples, STEP);
        expect(points).toHaveLength(1);
        expect(points[0]!.at).toEqual(samples.at(-1));
        expect(points[0]!.tension).toBe(1);
    });

    it("a curve keeps a handful of points, all smooth, none closer than the gap", () => {
        const samples = halfCircle(from, 8);
        const points = pencilPoints(from, samples, STEP);
        expect(points.length).toBeGreaterThan(2);
        expect(points.length).toBeLessThan(15);
        expect(points.every((p) => p.tension === 1)).toBe(true);
        expect(points.at(-1)!.at).toEqual(samples.at(-1));
        [from, ...points.map((p) => p.at)].reduce((a, b) => {
            expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(
                PENCIL_MIN_GAP_STEPS * STEP - 1e-9,
            );
            return b;
        });
    });

    it("a stroke that never leaves the start adds nothing", () => {
        const samples = [
            { x: 0.2 * STEP, y: 0.1 * STEP },
            { x: -0.3 * STEP, y: 0.4 * STEP },
        ];
        expect(pencilPoints(from, samples, STEP)).toEqual([]);
    });

    it("samples near the start are dropped, so a stroke begun on the last point carries on", () => {
        const samples = [
            { x: 0.1 * STEP, y: 0 },
            { x: 0.2 * STEP, y: 0 },
            { x: 10 * STEP, y: 0 },
        ];
        expect(pencilPoints(from, samples, STEP).map((p) => p.at)).toEqual([
            { x: 10 * STEP, y: 0 },
        ]);
    });
});
