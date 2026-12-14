import { afterEach, describe, expect, it, vi } from "vitest";
import {
    LinearMipmapLinearFilter,
    MeshStandardMaterial,
    NoColorSpace,
    RepeatWrapping,
    SRGBColorSpace,
} from "three";
import {
    applyDetailMaps,
    DETAIL_SIZE,
    detailMaps,
    heightToNormal,
    paintCanvasTexture,
    resetDetailMaps,
    setTexturePainting,
    turfHeight,
} from "..";

/** Decodes texel `i` of a normal map to a unit vector. */
const normalAt = (rgba: Uint8ClampedArray, i: number) =>
    [rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]].map(
        (c) => (c - 127.5) / 127.5,
    );

/**
 * A 2D context that draws nothing (jsdom has none): every method is a no-op,
 * gradients take color stops, and pixel reads return a blank image.
 */
function fakeContext(): CanvasRenderingContext2D {
    const image = (w: number, h: number) => ({
        width: w,
        height: h,
        data: new Uint8ClampedArray(w * h * 4),
    });
    const methods: Record<string, unknown> = {
        createRadialGradient: () => ({ addColorStop() {} }),
        createLinearGradient: () => ({ addColorStop() {} }),
        getImageData: (_x: number, _y: number, w: number, h: number) =>
            image(w, h),
        createImageData: (w: number, h: number) => image(w, h),
    };
    return new Proxy({} as CanvasRenderingContext2D, {
        get: (_t, key: string) => methods[key] ?? (() => undefined),
        set: () => true,
    });
}

afterEach(() => {
    vi.restoreAllMocks();
    resetDetailMaps();
    setTexturePainting(true);
});

describe("heightToNormal", () => {
    it("points a flat height straight up", () => {
        const n = heightToNormal(new Float32Array(16).fill(0.4), 4, 4, 5);
        for (let i = 0; i < 16; i++) {
            const [x, y, z] = normalAt(n, i);
            expect(Math.abs(x)).toBeLessThan(0.01);
            expect(Math.abs(y)).toBeLessThan(0.01);
            expect(z).toBeGreaterThan(0.99);
            expect(n[i * 4 + 3]).toBe(255);
        }
    });

    it("tilts away from a slope, with green up the texture", () => {
        const w = 8;
        // Rising to the right: the normal leans left (-x).
        const right = new Float32Array(w * w);
        // Rising down the canvas, which is down the texture (flipY): the
        // normal leans up the texture (+y, three's green).
        const down = new Float32Array(w * w);
        for (let y = 0; y < w; y++)
            for (let x = 0; x < w; x++) {
                right[y * w + x] = x * 0.01;
                down[y * w + x] = y * 0.01;
            }
        const mid = 3 * w + 3;
        const [rx, ry] = normalAt(heightToNormal(right, w, w, 10), mid);
        expect(rx).toBeLessThan(-0.05);
        expect(Math.abs(ry)).toBeLessThan(0.01);
        const [dx, dy] = normalAt(heightToNormal(down, w, w, 10), mid);
        expect(Math.abs(dx)).toBeLessThan(0.01);
        expect(dy).toBeGreaterThan(0.05);
        // The slope is 0.01 height a texel at 10 texels a unit: 0.1.
        expect(rx).toBeCloseTo(-0.1 / Math.hypot(0.1, 1), 1);
    });

    it("wraps at the edges, so the map tiles", () => {
        const w = 6;
        // One raised column at x = 0: its neighbors across the seam (x = 5)
        // and inside (x = 1) lean away from it, mirror images.
        const h = new Float32Array(w * w);
        for (let y = 0; y < w; y++) h[y * w] = 1;
        const n = heightToNormal(h, w, w, 1);
        const [left] = normalAt(n, 2 * w + 5);
        const [right] = normalAt(n, 2 * w + 1);
        expect(left).toBeLessThan(-0.1);
        expect(right).toBeCloseTo(-left, 2);
    });

    it("packs a roughness in blue when given one", () => {
        const n = heightToNormal(
            new Float32Array(4),
            2,
            2,
            1,
            new Float32Array([0, 0.5, 1, 0.25]),
        );
        expect([n[2], n[6], n[10], n[14]]).toEqual([0, 128, 255, 64]);
    });
});

describe("turfHeight", () => {
    it("is the same every build, within 0 to 1, and not flat", () => {
        const a = turfHeight(64);
        expect(a).toEqual(turfHeight(64));
        let lo = 1;
        let hi = 0;
        for (const v of a) {
            lo = Math.min(lo, v);
            hi = Math.max(hi, v);
        }
        expect(lo).toBeGreaterThanOrEqual(0);
        expect(hi).toBeLessThanOrEqual(1);
        expect(hi - lo).toBeGreaterThan(0.3);
    });
});

describe("paintCanvasTexture encoding", () => {
    it("is sRGB for color, linear for data", () => {
        setTexturePainting(false);
        expect(paintCanvasTexture(4, 4, () => {}).colorSpace).toBe(
            SRGBColorSpace,
        );
        expect(
            paintCanvasTexture(4, 4, () => {}, { encoding: "data" }).colorSpace,
        ).toBe(NoColorSpace);
    });
});

describe("detailMaps", () => {
    it("is null, and leaves materials flat, when nothing can paint", () => {
        setTexturePainting(false);
        expect(detailMaps("concrete")).toBeNull();
        const m = new MeshStandardMaterial();
        applyDetailMaps(m, "concrete", { repeat: [1, 1] });
        expect(m.normalMap).toBeNull();
        expect(m.roughnessMap).toBeNull();
    });

    it("builds each set once and shares its image", () => {
        const getContext = vi
            .spyOn(HTMLCanvasElement.prototype, "getContext")
            .mockImplementation(() => fakeContext() as never);
        const set = detailMaps("aluminum");
        expect(set).not.toBeNull();
        const calls = getContext.mock.calls.length;
        expect(detailMaps("aluminum")).toBe(set);
        expect(getContext.mock.calls.length).toBe(calls);

        const normal = set!.normal;
        expect(normal.colorSpace).toBe(NoColorSpace);
        expect(set!.roughness!.colorSpace).toBe(NoColorSpace);
        expect(normal.wrapS).toBe(RepeatWrapping);
        expect(normal.wrapT).toBe(RepeatWrapping);
        expect(normal.minFilter).toBe(LinearMipmapLinearFilter);
        expect(normal.generateMipmaps).toBe(true);
        expect(normal.anisotropy).toBeGreaterThan(1);
        expect(normal.image.width).toBe(DETAIL_SIZE.aluminum.normal);

        // Two kit builds with the same tiling get the same textures; another
        // tiling gets its own repeat over the same image.
        const a = applyDetailMaps(new MeshStandardMaterial(), "aluminum", {
            repeat: [12, 3.5],
        });
        const b = applyDetailMaps(new MeshStandardMaterial(), "aluminum", {
            repeat: [12, 3.5],
        });
        const c = applyDetailMaps(new MeshStandardMaterial(), "aluminum", {
            repeat: [2, 2],
            normalScale: 0.5,
        });
        expect(b.normalMap).toBe(a.normalMap);
        expect(b.roughnessMap).toBe(a.roughnessMap);
        expect(c.normalMap).not.toBe(a.normalMap);
        expect(c.normalMap!.source).toBe(normal.source);
        expect(c.normalMap!.repeat.toArray()).toEqual([2, 2]);
        expect(c.normalScale.x).toBe(0.5);
        // The roughness repeats on its own scale, so the two maps don't
        // line up tile for tile.
        expect(a.roughnessMap!.repeat.x).not.toBe(a.normalMap!.repeat.x);
        expect(a.roughnessMap!.source).toBe(set!.roughness!.source);
    });

    it("has no separate roughness map for the turf", () => {
        vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
            () => fakeContext() as never,
        );
        const turf = detailMaps("turf");
        expect(turf?.roughness).toBeNull();
        expect(turf?.normal.image.width).toBe(DETAIL_SIZE.turf.normal);
    });
});
