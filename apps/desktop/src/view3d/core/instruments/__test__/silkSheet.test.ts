// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    SILK_CUT_SAMPLES,
    SILK_GRID,
    SILK_SHEET_SHADER,
    SILK_WAVE,
    silkCutIndex,
    silkCutProfile,
    silkCutProfiles,
    silkEdges,
    silkPhase,
    silkPlanar,
    silkSeed,
} from "../silkSheet";
import { curveCutPath, silkCutShape } from "../../sizes/silkCuts";
import { SILK_SHAPE_IDS } from "../../sizes/silkShapes";

const TURN = 2 * Math.PI;

describe("a silk's sheet", () => {
    it("uses the fixed defaults", () => {
        expect(SILK_WAVE).toEqual({
            amplitude: 0.055,
            wavelength: 0.9,
            waveSpeed: 0.2,
            speedCoupling: 0.25,
        });
    });

    it("grids silks 24 × 16 at high and 12 × 8 at low", () => {
        expect(SILK_GRID.high).toEqual({ fly: 24, header: 16 });
        expect(SILK_GRID.low).toEqual({ fly: 12, header: 8 });
    });

    it("wraps its ripple's phase into one turn, the same for the same clock", () => {
        const a = silkPhase(612.37, 840.2, silkSeed(7));
        expect(a).toBeGreaterThanOrEqual(0);
        expect(a).toBeLessThan(TURN);
        silkPhase(10, 3, silkSeed(7));
        expect(silkPhase(612.37, 840.2, silkSeed(7))).toBe(a);
    });

    it("sends the ripple along with the clock and with the distance covered", () => {
        const k = TURN / SILK_WAVE.wavelength;
        const d = (a: number, b: number) => (((a - b) % TURN) + TURN) % TURN;
        // 1 s at rest: waveSpeed × 1 s of travel
        expect(d(silkPhase(1.5, 0, 0), silkPhase(0.5, 0, 0))).toBeCloseTo(
            k * SILK_WAVE.waveSpeed,
            9,
        );
        // a steady 2 m/s for 1 s: waveSpeed × (1 + 0.25 × 2)
        expect(d(silkPhase(1.5, 3, 0), silkPhase(0.5, 1, 0))).toBeCloseTo(
            k * SILK_WAVE.waveSpeed * 1.5,
            9,
        );
    });
});

describe("a silk's cut", () => {
    const swing = silkCutProfile("silk-swing-44x66");

    it("profiles a rectangle as the full header across the fly", () => {
        const r = silkCutProfile(curveCutPath(0.9, 1.37));
        expect(r.top).toHaveLength(SILK_CUT_SAMPLES + 1);
        for (let i = 0; i <= SILK_CUT_SAMPLES; i++) {
            expect(r.top[i]).toBeCloseTo(0, 9);
            expect(r.bottom[i]).toBeCloseTo(1, 9);
        }
    });

    it("profiles the swing cut: a flat bottom, the top rounding down to it", () => {
        expect(silkCutShape("silk-swing-44x66")?.path).toBeDefined();
        expect(swing.top[0]).toBeCloseTo(0, 9);
        expect(swing.top[SILK_CUT_SAMPLES]).toBeCloseTo(1, 6);
        for (let i = 0; i <= SILK_CUT_SAMPLES; i++)
            expect(swing.bottom[i]).toBeCloseTo(1, 6);
        for (let i = 1; i <= SILK_CUT_SAMPLES; i++)
            expect(swing.top[i]).toBeGreaterThanOrEqual(swing.top[i - 1]);
        // still most of the header a third of the way out
        expect(swing.top[SILK_CUT_SAMPLES / 4]).toBeLessThan(0.1);
    });

    it("knows every shape, after the rectangle", () => {
        expect(silkCutIndex(undefined)).toBe(0);
        expect(silkCutIndex("swing")).toBe(SILK_SHAPE_IDS.indexOf("swing") + 1);
        expect(silkCutProfiles()).toHaveLength(SILK_SHAPE_IDS.length + 1);
        expect(SILK_SHEET_SHADER).toContain(
            `vec2 SILK_CUTS[${(SILK_SHAPE_IDS.length + 1) * (SILK_CUT_SAMPLES + 1)}]`,
        );
        expect(SILK_SHEET_SHADER).toContain(
            `float SILK_CUT_DEPTH[${SILK_SHAPE_IDS.length + 1}]`,
        );
    });

    it("lays the grid flat as the template does: the pole's top at (0, 0), the lowest point at y = 1", () => {
        expect(silkPlanar(0, 1)).toEqual([0, 0]);
        expect(silkPlanar(1, 0)).toEqual([1, 1]);
        const profiles = silkCutProfiles();
        for (const [k, id] of SILK_SHAPE_IDS.entries()) {
            const p = profiles[k + 1];
            let lowest = 0;
            for (let i = 0; i <= SILK_CUT_SAMPLES; i++) {
                const u = i / SILK_CUT_SAMPLES;
                const [, top] = silkPlanar(u, 1, p);
                const [, bottom] = silkPlanar(u, 0, p);
                expect(top, id).toBeGreaterThanOrEqual(-1e-9);
                expect(bottom, id).toBeLessThanOrEqual(1 + 1e-9);
                lowest = Math.max(lowest, bottom);
            }
            // the sampled columns come within a sample of the lowest point
            expect(lowest, id).toBeGreaterThan(0.85);
        }
    });

    it("gives its edges between the samples too, with their slopes", () => {
        const at = (u: number) => {
            const e = [0, 0, 0, 0];
            silkEdges(u, swing, e);
            return e;
        };
        for (let i = 0; i <= SILK_CUT_SAMPLES; i++) {
            const [top, bottom] = at(i / SILK_CUT_SAMPLES);
            expect(top).toBeCloseTo(swing.top[i], 9);
            expect(bottom).toBeCloseTo(swing.bottom[i], 9);
        }
        for (const u of [0.02, 0.33, 0.47, 0.77, 0.9]) {
            const [, , top, bottom] = at(u);
            const e = 1e-5;
            expect(top).toBeCloseTo((at(u + e)[0] - at(u - e)[0]) / 2 / e, 5);
            expect(bottom).toBeCloseTo(
                (at(u + e)[1] - at(u - e)[1]) / 2 / e,
                5,
            );
        }
        // none is the rectangle's
        const e = [9, 9, 9, 9];
        silkEdges(0.4, undefined, e);
        expect(e).toEqual([0, 1, 0, 0]);
    });
});
