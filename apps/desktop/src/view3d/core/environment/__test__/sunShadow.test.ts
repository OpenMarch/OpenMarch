import { describe, expect, it } from "vitest";
import { Matrix4, OrthographicCamera, Vector3 } from "three";
import {
    fitSunShadow,
    lookBasis,
    shadowDepthBias,
    includePoints,
    shadowRegionForField,
    SHADOW_MARGIN,
    SHADOW_TARGET_TEXEL,
    type ShadowRegion,
} from "../sunShadow";
import { lightingValues } from "../lighting";

/** A football field with end zones: 120 yd by 53 1/3 yd, front edge at z = 0. */
const FIELD = { minX: -54.864, maxX: 54.864, minZ: -48.768, maxZ: 0 };
const OLD_TEXEL = (2 * 420 * 0.3048) / 2048;

const corners = (r: ShadowRegion) =>
    [r.minX, r.maxX].flatMap((x) =>
        [r.minY, r.maxY].flatMap((y) =>
            [r.minZ, r.maxZ].map((z) => new Vector3(x, y, z)),
        ),
    );

/** A three camera set up as the rig sets up the sun's shadow camera. */
function shadowCamera(region: ShadowRegion, offset: [number, number, number]) {
    const fit = fitSunShadow(region, offset);
    const cam = new OrthographicCamera(
        fit.left,
        fit.right,
        fit.top,
        fit.bottom,
        fit.near,
        fit.far,
    );
    cam.position.set(...fit.position);
    cam.up.set(...fit.up);
    cam.lookAt(new Vector3(...fit.target));
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();
    return { fit, cam };
}

describe("shadowRegionForField", () => {
    it("pads the field for the sidelines and near stands", () => {
        const r = shadowRegionForField(FIELD);
        expect(r.minX).toBeCloseTo(FIELD.minX - SHADOW_MARGIN);
        expect(r.maxZ).toBeCloseTo(SHADOW_MARGIN);
        // About ±65 m along the field, as fidelity.md §6 asks.
        expect(r.maxX).toBeGreaterThan(65);
        expect(r.maxX).toBeLessThan(72);
    });
});

describe("includePoints", () => {
    it("grows the region over the stands, never shrinks it", () => {
        const r = includePoints(shadowRegionForField(FIELD), [
            [0, 20, 40],
            [-90, 30, -70],
            [0, 1, -10],
        ]);
        expect(r.maxZ).toBe(40);
        expect(r.minX).toBe(-90);
        expect(r.minZ).toBe(-70);
        expect(r.maxY).toBe(30);
        expect(r.maxX).toBeCloseTo(FIELD.maxX + SHADOW_MARGIN);
    });
});

describe("lookBasis", () => {
    it("matches three's lookAt", () => {
        const eye: [number, number, number] = [30, 80, 40];
        const up: [number, number, number] = [0.3, 0.9, -0.2];
        const b = lookBasis(eye, [0, 0, 0], up)!;
        const m = new Matrix4().lookAt(
            new Vector3(...eye),
            new Vector3(),
            new Vector3(...up).normalize(),
        );
        const x = new Vector3();
        const y = new Vector3();
        const z = new Vector3();
        m.extractBasis(x, y, z);
        expect(x.toArray().map((v, i) => v - b.x[i])).toEqual(
            [0, 0, 0].map(() => expect.closeTo(0, 6)),
        );
        expect(y.toArray().map((v, i) => v - b.y[i])).toEqual(
            [0, 0, 0].map(() => expect.closeTo(0, 6)),
        );
        expect(z.toArray().map((v, i) => v - b.z[i])).toEqual(
            [0, 0, 0].map(() => expect.closeTo(0, 6)),
        );
    });

    it("refuses an up parallel to the view", () => {
        expect(lookBasis([0, 10, 0], [0, 0, 0], [0, 1, 0])).toBeNull();
    });
});

describe("fitSunShadow", () => {
    const region = shadowRegionForField(FIELD);

    for (const preset of ["day", "dusk"] as const) {
        const offset = lightingValues(preset).sun.offset;

        it(`keeps the whole region inside the ${preset} shadow map`, () => {
            const { cam } = shadowCamera(region, offset);
            for (const c of corners(region)) {
                const p = c.clone().project(cam);
                expect(Math.abs(p.x)).toBeLessThanOrEqual(1 + 1e-9);
                expect(Math.abs(p.y)).toBeLessThanOrEqual(1 + 1e-9);
                expect(Math.abs(p.z)).toBeLessThan(1);
            }
        });

        it(`about doubles the ${preset} shadow resolution`, () => {
            const fit = fitSunShadow(region, offset);
            expect(fit.texel).toBeLessThanOrEqual(SHADOW_TARGET_TEXEL + 1e-9);
            expect(fit.texel).toBeLessThan(OLD_TEXEL / 2);
            expect(Math.max(fit.mapWidth, fit.mapHeight)).toBeLessThanOrEqual(
                4096,
            );
        });
    }

    it("snaps to whole, square texels", () => {
        const fit = fitSunShadow(region, lightingValues("day").sun.offset);
        expect((fit.right - fit.left) / fit.texel).toBeCloseTo(fit.mapWidth, 6);
        expect((fit.top - fit.bottom) / fit.texel).toBeCloseTo(
            fit.mapHeight,
            6,
        );
        expect(fit.left / fit.texel).toBeCloseTo(
            Math.round(fit.left / fit.texel),
            6,
        );
        expect(fit.bottom / fit.texel).toBeCloseTo(
            Math.round(fit.bottom / fit.texel),
            6,
        );
    });

    it("sits outside the venue, along the sun, so stands between the sun and the field cast", () => {
        const offset = lightingValues("dusk").sun.offset;
        const fit = fitSunShadow(region, offset, { eyeDistance: 500 });
        const toSun = new Vector3(...offset).normalize();
        const eye = new Vector3(...fit.position).sub(
            new Vector3(...fit.target),
        );
        expect(eye.length()).toBeCloseTo(500);
        expect(eye.normalize().dot(toSun)).toBeCloseTo(1);
        expect(fit.near).toBeLessThan(10);
    });

    it("lines the map up with the field under a high sun", () => {
        const overhead = fitSunShadow(region, [0.001, 1, 0.001]);
        // Straight down, the rectangle is the region's own footprint.
        const w = overhead.right - overhead.left;
        const h = overhead.top - overhead.bottom;
        expect(Math.max(w, h)).toBeCloseTo(region.maxX - region.minX, 0);
        expect(Math.min(w, h)).toBeCloseTo(region.maxZ - region.minZ, 0);
        expect(Math.min(overhead.mapWidth, overhead.mapHeight)).toBeLessThan(
            1300,
        );
    });

    it("sizes the map for 6 cm texels, from 2048 to 4096", () => {
        const offset = lightingValues("day").sun.offset;
        const small = fitSunShadow(
            { minX: -10, maxX: 10, minY: 0, maxY: 2, minZ: -10, maxZ: 10 },
            offset,
        );
        expect(Math.max(small.mapWidth, small.mapHeight)).toBe(2048);
        const stadium = fitSunShadow(
            includePoints(region, [
                [-160, 40, -150],
                [160, 40, 110],
            ]),
            offset,
        );
        // Capped: past 4096 texels it settles for coarser ones.
        expect(Math.max(stadium.mapWidth, stadium.mapHeight)).toBe(4096);
        expect(stadium.texel).toBeGreaterThan(SHADOW_TARGET_TEXEL);
        expect(stadium.texel).toBeLessThan(OLD_TEXEL);
    });

    it("biases about a few centimeters in depth units", () => {
        const fit = fitSunShadow(region, lightingValues("day").sun.offset);
        const bias = shadowDepthBias(fit, 0.04);
        expect(bias).toBeLessThan(0);
        expect(-bias * (fit.far - fit.near)).toBeCloseTo(0.04);
    });
});
