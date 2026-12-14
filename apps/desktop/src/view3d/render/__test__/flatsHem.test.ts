/**
 * The hem shrink (render/uniform-flats.js `omFlatHemShrink`, ported in flatsSampler.ts): near the jacket hem
 * the lookup's footprint is scaled down so no texel it reads lies past the hem, at any mip level.
 */
import { describe, expect, it } from "vitest";
import { hemInset, hemReach, hemShrink, hemTexels } from "./flatsSampler";

type V2 = [number, number];
const COUNT = 200_000;
const len = (v: V2) => Math.hypot(v[0], v[1]);
const scale = (v: V2, f: number): V2 => [v[0] * f, v[1] * f];

/** A seeded generator, so a failure repeats. */
function random(seed: number) {
    let s = seed >>> 0;
    return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}

/**
 * A footprint near the hem: the atlas at Low (16 dpi) or High (48), its longer axis 0.5 to 32 atlas pixels
 * (log-uniform), 1 to 8 times its shorter one, turned any way, up to 3 in from the hem.
 */
function footprint(rnd: () => number) {
    const dpi = rnd() < 0.5 ? 16 : 48;
    const long = 2 ** (-1 + 6 * rnd()) / dpi;
    const short = long / 2 ** (3 * rnd());
    const a = 2 * Math.PI * rnd();
    const b = a + Math.PI / 2 + (rnd() - 0.5) * 0.6;
    let gx: V2 = [long * Math.cos(a), long * Math.sin(a)];
    let gy: V2 = [short * Math.cos(b), short * Math.sin(b)];
    if (rnd() < 0.5) [gx, gy] = [gy, gx];
    return { dpi, gx, gy, room: hemInset(dpi) + 3 * rnd() };
}

/**
 * How far past the hem (in) the texels of a trilinear, 4x anisotropic lookup extend, worked out as the GPU
 * samples (EXT_texture_filter_anisotropic) and not from the shader's own estimate: N = min(ceil(long / short),
 * 4) probes spread along the longer axis, the level log2(long / N) blended from the two whole levels around
 * it, and at each a bilinear tap on the two rows of texels around the probe. The sample is at y = 0 and the
 * hem at y = room; `phase` is where the hem falls inside a texel.
 */
function pastHem(gx: V2, gy: V2, room: number, dpi: number, phase: number) {
    const px = len(gx) * dpi;
    const py = len(gy) * dpi;
    const major = px >= py ? gx : gy;
    const long = Math.max(px, py);
    const short = Math.max(Math.min(px, py), 1e-9);
    const probes = Math.min(Math.ceil(long / short - 1e-9), 4);
    const lambda = Math.log2(Math.max(long / probes, 1e-12));
    // a level the lookup lands on exactly (to rounding) blends nothing from the next
    const whole = Math.round(lambda);
    const levels =
        lambda <= 1e-7
            ? [0]
            : Math.abs(lambda - whole) < 1e-7
              ? [whole]
              : [Math.floor(lambda), Math.ceil(lambda)];
    let past = 0;
    for (const level of levels) {
        const texel = 2 ** level / dpi;
        const origin = room - phase * texel;
        for (let i = 0; i < probes; i++) {
            const y =
                probes === 1
                    ? 0
                    : (i / (probes - 1) - 0.5) * (1 - 1 / probes) * major[1];
            const row = Math.floor((y - origin) / texel - 0.5);
            past = Math.max(past, origin + (row + 2) * texel - room);
        }
    }
    return past;
}

describe("the hem shrink", () => {
    it("leaves a footprint with room to spare as it is", () => {
        const rnd = random(1);
        let kept = 0;
        for (let n = 0; n < COUNT; n++) {
            const { gx, gy, room, dpi } = footprint(rnd);
            if (hemReach(gx, gy, dpi) > room) continue;
            kept++;
            expect(hemShrink(gx, gy, room, dpi)).toBe(1);
        }
        expect(kept).toBeGreaterThan(COUNT / 2);
    });

    it("reads no texel past the hem, whatever the footprint", () => {
        const rnd = random(2);
        let shrunk = 0;
        let over = 0;
        let past = 0;
        for (let n = 0; n < COUNT; n++) {
            const { gx, gy, room, dpi } = footprint(rnd);
            const f = hemShrink(gx, gy, room, dpi);
            expect(f).toBeGreaterThanOrEqual(0);
            expect(f).toBeLessThanOrEqual(1);
            if (f < 1) shrunk++;
            // a hair under the factor, so a level it lands on exactly isn't rounded up to the next
            const sx = scale(gx, f * (1 - 1e-9));
            const sy = scale(gy, f * (1 - 1e-9));
            if (hemReach(sx, sy, dpi) > room * (1 + 1e-9)) over++;
            for (let k = 0; k < 4; k++)
                if (pastHem(sx, sy, room, dpi, (k + rnd()) / 4) > room * 1e-9) {
                    past++;
                    break;
                }
        }
        expect(shrunk).toBeGreaterThan(COUNT / 20);
        expect(over).toBe(0);
        expect(past).toBe(0);
    });

    it("picks the largest footprint that fits, so the coarsest mip level that does", () => {
        const rnd = random(3);
        let checked = 0;
        for (let n = 0; n < COUNT; n++) {
            const { gx, gy, room, dpi } = footprint(rnd);
            if (hemReach(gx, gy, dpi) <= room) continue;
            checked++;
            const f = hemShrink(gx, gy, room, dpi);
            // reach never falls as the footprint grows, so a factor a little larger not fitting means none
            // larger does, at this mip level or a coarser one
            const g = f * 1.001 + 1e-6;
            if (hemReach(scale(gx, g), scale(gy, g), dpi) <= room)
                expect.fail(
                    `a larger footprint fits: ${JSON.stringify({ gx, gy, room, dpi, f })}`,
                );
        }
        expect(checked).toBeGreaterThan(COUNT / 20);
    });

    it("keeps full resolution's two rows when the sample is on the inset", () => {
        for (const dpi of [16, 48]) {
            const room = hemInset(dpi);
            const gx: V2 = [8 / dpi, 0];
            const gy: V2 = [0, 8 / dpi];
            const f = hemShrink(gx, gy, room, dpi);
            expect(
                hemTexels(scale(gx, f), scale(gy, f), dpi),
            ).toBeLessThanOrEqual(1);
            expect(
                hemReach(scale(gx, f), scale(gy, f), dpi),
            ).toBeLessThanOrEqual(room + 1e-12);
        }
    });
});
