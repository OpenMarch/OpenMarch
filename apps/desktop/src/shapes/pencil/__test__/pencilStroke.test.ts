import { describe, expect, it } from "vitest";
import {
    pencilPoints,
    PENCIL_MIN_GAP_STEPS,
    strokeBends,
    strokeGap,
} from "../pencilStroke";
import { thresholdsFor } from "@/field/editor/pointerThresholds";

/**
 * One rule for every drawing by hand (paths, trails, Line shapes): a stroke stays straight until it
 * curves, then its samples become a few smooth points.
 */

const STEP = 10;
/** The thresholds in steps alone, as with no zoom known */
const SCALE = { stepPx: STEP };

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
        const points = pencilPoints(from, samples, SCALE);
        expect(points).toHaveLength(1);
        expect(points[0]!.at).toEqual(samples.at(-1));
        expect(points[0]!.tension).toBe(1);
    });

    it("a curve keeps a handful of points, all smooth, none closer than the gap", () => {
        const samples = halfCircle(from, 8);
        const points = pencilPoints(from, samples, SCALE);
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
        expect(pencilPoints(from, samples, SCALE)).toEqual([]);
    });

    it("samples near the start are dropped, so a stroke begun on the last point carries on", () => {
        const samples = [
            { x: 0.1 * STEP, y: 0 },
            { x: 0.2 * STEP, y: 0 },
            { x: 10 * STEP, y: 0 },
        ];
        expect(pencilPoints(from, samples, SCALE).map((p) => p.at)).toEqual([
            { x: 10 * STEP, y: 0 },
        ]);
    });
});

describe("strokeBends: straight until it curves", () => {
    const line = (wobble: number) =>
        Array.from({ length: 41 }, (_, i) => ({
            x: i * STEP * 0.5,
            y: (i % 2 ? wobble : -wobble) * STEP,
        }));

    it("a hand's wobble along a straight drag stays straight", () => {
        expect(strokeBends(line(0.4), SCALE)).toBe(false);
    });

    it("a drag that strays more than a step off the line bends", () => {
        expect(strokeBends(halfCircle({ x: 0, y: 0 }, 3), SCALE)).toBe(true);
    });

    it("a drag that doubles back toward its press bends", () => {
        const out = Array.from({ length: 11 }, (_, i) => ({
            x: i * STEP,
            y: 0,
        }));
        expect(strokeBends(out, SCALE)).toBe(false);
        expect(strokeBends([...out, { x: 2 * STEP, y: 0 }], SCALE)).toBe(true);
    });
});

describe("stroke thresholds are on screen, per pointer kind (#1429)", () => {
    // Zoomed in, a step is 30 px on screen; zoomed out, 2 px
    const zoomedIn = { stepPx: STEP, zoom: 3 };
    const zoomedOut = { stepPx: STEP, zoom: 0.2 };
    /** A straight drag wobbling just under `px` screen pixels off its line, at `zoom` */
    const wobbly = (px: number, zoom: number) =>
        Array.from({ length: 41 }, (_, i) => ({
            x: i * STEP * 0.5,
            y: i % 2 ? (px * 0.99) / zoom : 0,
        }));

    it("zoomed in, the step floor holds for every pointer", () => {
        for (const kind of ["mouse", "pen", "touch"] as const)
            expect(strokeGap({ ...zoomedIn, kind })).toBe(
                PENCIL_MIN_GAP_STEPS * STEP,
            );
        expect(strokeBends(wobbly(20, 3), zoomedIn)).toBe(false);
        expect(strokeBends(halfCircle({ x: 0, y: 0 }, 3), zoomedIn)).toBe(true);
    });

    it("zoomed out, a mouse's wobble within its slop on screen stays straight", () => {
        const slop = thresholdsFor("mouse").moveThreshold;
        expect(strokeGap(zoomedOut)).toBeCloseTo(slop / 0.2);
        // Wider than a step in the field, inside the mouse's slop on screen
        expect(strokeBends(wobbly(slop, 0.2), zoomedOut)).toBe(false);
        expect(strokeBends(wobbly(slop, 0.2), SCALE)).toBe(true);
    });

    it("a finger gets its wider slop: a wobble a mouse would bend on stays straight", () => {
        const zoom = 1;
        const at = { stepPx: STEP, zoom };
        const touch = thresholdsFor("touch").moveThreshold;
        expect(strokeGap({ ...at, kind: "touch" })).toBe(touch / zoom);
        expect(strokeBends(wobbly(touch, zoom), { ...at, kind: "touch" })).toBe(
            false,
        );
        expect(strokeBends(wobbly(touch, zoom), { ...at, kind: "mouse" })).toBe(
            true,
        );
    });

    it("a finger's points are kept at least its slop apart on screen", () => {
        const scale = { stepPx: STEP, zoom: 0.5, kind: "touch" as const };
        const from = { x: 0, y: 0 };
        const points = pencilPoints(from, halfCircle(from, 8), scale);
        const gap = strokeGap(scale);
        expect(gap).toBeGreaterThan(PENCIL_MIN_GAP_STEPS * STEP);
        [from, ...points.map((p) => p.at)].reduce((a, b) => {
            expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(
                gap - 1e-9,
            );
            return b;
        });
    });
});
