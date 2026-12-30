// @vitest-environment node
import { describe, expect, it } from "vitest";
import { LANE_TONES } from "@/cues/laneTones";
import { DOT_RADIUS } from "@/field/editor/hitTest";
import { PIP_TONES, pipColors, pipSizes } from "../fieldPips";
import { ringReach } from "../selectionRing";

describe("pipSizes: the Equipment pip beside a dot (UI-35)", () => {
    it("sits clear of the dot, and of a selected marcher's ring", () => {
        for (const zoom of [0.25, 0.6, 1, 2.5]) {
            const pip = pipSizes(zoom);
            // The whole pip, its halo included, is outside the dot's edge and the ring's
            expect(pip.reach - pip.radius - pip.halo).toBeGreaterThanOrEqual(
                DOT_RADIUS - 1e-9,
            );
            expect(
                pip.selectedReach - pip.radius - pip.halo,
            ).toBeGreaterThanOrEqual(ringReach(zoom) - 1e-9);
            expect(pip.rim).toBeLessThan(pip.radius);
        }
    });

    it("stays big enough to see zoomed out, and smaller than the dot zoomed in", () => {
        // On screen, a pip is never under 5.5 px across: the dot's own size at 100%
        expect(pipSizes(0.3).radius * 0.3 * 2).toBeGreaterThanOrEqual(
            5.5 - 1e-9,
        );
        expect(pipSizes(0.3).rim * 0.3).toBeGreaterThanOrEqual(0.9 - 1e-9);
        expect(pipSizes(3).radius).toBeLessThan(DOT_RADIUS);
    });
});

describe("pipColors: the lanes' tones on the field", () => {
    const colors = pipColors({
        colorOf: (name) =>
            ({
                accent: { r: 100, g: 66, b: 255 },
                yellow: { r: 200, g: 170, b: 0 },
                green: { r: 72, g: 158, b: 51 },
                red: { r: 176, g: 51, b: 51 },
            })[name],
        ink: { r: 0, g: 0, b: 0 },
        background: { r: 255, g: 255, b: 255 },
    });
    const of = (array: Float32Array, tone: (typeof PIP_TONES)[number]) => {
        const i = PIP_TONES.indexOf(tone) * 3;
        return [...array.slice(i, i + 3)].map((c) => Math.round(c * 255));
    };

    it("has a color for every tone the lanes have", () => {
        expect([...PIP_TONES].sort()).toEqual(Object.keys(LANE_TONES).sort());
        expect(colors.fill).toHaveLength(PIP_TONES.length * 3);
        expect(colors.rim).toHaveLength(PIP_TONES.length * 3);
    });

    it("fills with the lane's color at the lane's strength over the field", () => {
        // Flag: the accent at 60% over white
        expect(of(colors.fill, "flag")).toEqual([162, 142, 255]);
        // Nothing held: the field's own ink at 10% (229.5 of 255)
        for (const c of of(colors.fill, "none"))
            expect(Math.abs(c - 229.5)).toBeLessThanOrEqual(0.5);
    });

    it("rims each pip in the same color, stronger and toward the field's ink", () => {
        // Flag: the accent, 30% of the way to black, at full strength
        expect(of(colors.rim, "flag")).toEqual([70, 46, 178]);
        // Nothing held: the ink at 55%
        expect(of(colors.rim, "none")).toEqual([115, 115, 115]);
        for (const tone of PIP_TONES)
            expect(
                of(colors.rim, tone).reduce((a, b) => a + b),
                tone,
            ).toBeLessThan(of(colors.fill, tone).reduce((a, b) => a + b));
    });
});
