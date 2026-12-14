import { describe, expect, it } from "vitest";
import { MeshBasicMaterial } from "three";
import {
    coverShade,
    endFalloff,
    footShade,
    GROUND_LAYER,
    loopArea,
    OCCLUSION,
    OcclusionDecals,
    orientCcw,
    overhangShade,
    pathCoverShade,
    shadeVertices,
    skirtWidth,
    skyVisibility,
    stepShade,
} from "..";

describe("skyVisibility", () => {
    it("is all sky in the open, half under the lip, none deep under", () => {
        expect(skyVisibility(-1e6, 5)).toBeCloseTo(1, 5);
        expect(skyVisibility(0, 5)).toBeCloseTo(0.5, 5);
        expect(skyVisibility(1e6, 5)).toBeCloseTo(0, 5);
    });

    it("falls the deeper a point is under the overhang", () => {
        const at = [-10, -5, -1, 0, 1, 5, 10].map((x) => skyVisibility(x, 5));
        for (let i = 1; i < at.length; i++)
            expect(at[i]).toBeLessThan(at[i - 1]);
    });

    it("falls slower under a higher overhang", () => {
        expect(skyVisibility(5, 20)).toBeGreaterThan(skyVisibility(5, 5));
    });
});

describe("overhangShade and coverShade", () => {
    it("never darkens past 1 - strength", () => {
        expect(overhangShade(1e6, 3)).toBeCloseTo(1 - OCCLUSION.cover, 5);
        expect(overhangShade(-1e6, 3)).toBeCloseTo(1, 5);
        expect(overhangShade(0, 3, 0.4)).toBeCloseTo(0.8, 5);
    });

    const deck = { lip: 20, back: 40, bottom: 15 };

    it("darkens rows under a deck and leaves those in front", () => {
        expect(coverShade(0, 2, [deck])).toBeGreaterThan(0.95);
        expect(coverShade(28, 9, [deck])).toBeLessThan(0.7);
    });

    it("ignores a deck that isn't over the point", () => {
        // On the deck itself (higher than its underside), and past its back.
        expect(coverShade(25, 20, [deck])).toBe(1);
        expect(coverShade(41, 2, [deck])).toBe(1);
    });

    it("takes the darkest overhang, not a product", () => {
        const roof = { lip: 25, back: 60, bottom: 30 };
        const one = coverShade(30, 10, [deck]);
        expect(coverShade(30, 10, [deck, roof])).toBe(
            Math.min(one, coverShade(30, 10, [roof])),
        );
    });
});

describe("pathCoverShade", () => {
    const deck = { from: 100, to: 200, lip: 20, back: 40, bottom: 15 };

    it("matches coverShade well inside the deck's stretch", () => {
        expect(pathCoverShade(150, 30, 5, [deck])).toBeCloseTo(
            coverShade(30, 5, [deck]),
            6,
        );
    });

    it("eases out past the deck's ends", () => {
        const inside = pathCoverShade(150, 30, 5, [deck]);
        const atEnd = pathCoverShade(200, 30, 5, [deck]);
        expect(atEnd).toBeGreaterThan(inside);
        expect(atEnd).toBeCloseTo(1 - (1 - inside) / 2, 6);
        expect(pathCoverShade(220, 30, 5, [deck])).toBe(1);
        expect(pathCoverShade(80, 30, 5, [deck])).toBe(1);
    });

    it("endFalloff runs from 0 to 1 over two clearances", () => {
        expect(endFalloff(-10, 10)).toBe(0);
        expect(endFalloff(0, 10)).toBe(0.5);
        expect(endFalloff(10, 10)).toBe(1);
    });
});

describe("stepShade", () => {
    it("darkens the tread's back and the riser's foot (the crevice)", () => {
        const { tread, riser } = stepShade();
        expect(tread).toEqual([1, OCCLUSION.crevice]);
        expect(riser).toEqual([OCCLUSION.crevice, 1]);
    });

    it("carries the cover at the row's front and back", () => {
        const { tread, riser } = stepShade(0.9, 0.7);
        expect(tread[0]).toBeCloseTo(0.9);
        expect(tread[1]).toBeCloseTo(0.7 * OCCLUSION.crevice);
        expect(riser[0]).toBeCloseTo(0.9 * OCCLUSION.crevice);
        expect(riser[1]).toBeCloseTo(0.9);
    });
});

describe("footShade and skirtWidth", () => {
    it("is darkest for a wall about the reach high, easing off taller", () => {
        expect(footShade(0)).toBe(1);
        expect(footShade(OCCLUSION.footReach)).toBeCloseTo(OCCLUSION.foot);
        expect(footShade(0.5)).toBeCloseTo(OCCLUSION.foot);
        const tall = footShade(10 * OCCLUSION.footReach);
        expect(tall).toBeGreaterThan(OCCLUSION.foot);
        expect(tall).toBeLessThan(1);
    });

    it("keeps the darkening's total about the same on tall walls", () => {
        // Linear from the foot to the top: the mean darkening is half the
        // foot's, times the height.
        const total = (h: number) => ((1 - footShade(h)) / 2) * h;
        expect(total(20)).toBeCloseTo(total(OCCLUSION.footReach), 6);
    });

    it("clamps the skirt between its narrowest and widest", () => {
        expect(skirtWidth(0)).toBe(OCCLUSION.skirt.minWidth);
        expect(skirtWidth(1000)).toBe(OCCLUSION.skirt.maxWidth);
        expect(skirtWidth(5)).toBeCloseTo(5 * OCCLUSION.skirt.perHeight);
    });
});

describe("shadeVertices", () => {
    it("multiplies only the vertices in range", () => {
        const c = [1, 1, 1, 0.5, 0.5, 0.5, 1, 1, 1];
        shadeVertices(c, 1, 3, (k) => (k === 0 ? 0.5 : 0.8));
        expect(c).toEqual([1, 1, 1, 0.25, 0.25, 0.25, 0.8, 0.8, 0.8]);
    });
});

/** The decals' triangles: positions and opacities. */
function triangles(d: OcclusionDecals) {
    const out: { p: number[][]; a: number[] }[] = [];
    for (let v = 0; v < d.pos.length / 3; v += 3) {
        out.push({
            p: [0, 1, 2].map((k) => d.pos.slice((v + k) * 3, (v + k) * 3 + 3)),
            a: [0, 1, 2].map((k) => d.rgba[(v + k) * 4 + 3]),
        });
    }
    return out;
}

/** The y of a triangle's face normal (positive faces up). */
function normalY([a, b, c]: number[][]): number {
    const u = [b[0] - a[0], b[2] - a[2]];
    const w = [c[0] - a[0], c[2] - a[2]];
    // (b - a) × (c - a), y component, with y = 0 for both.
    return u[1] * w[0] - u[0] * w[1];
}

describe("OcclusionDecals", () => {
    it("orients loops so their right-hand side is outside", () => {
        const cw: [number, number][] = [
            [0, 0],
            [0, 1],
            [1, 1],
            [1, 0],
        ];
        expect(loopArea(cw)).toBeLessThan(0);
        expect(loopArea(orientCcw(cw))).toBeGreaterThan(0);
    });

    it("builds a skirt that fades from the wall outward, facing up", () => {
        const d = new OcclusionDecals().rect(0, 0, 10, 4, 0, 0.02, {
            width: 2,
            alpha: 0.3,
        });
        const faces = triangles(d);
        expect(faces.length).toBe(8);
        for (const t of faces) {
            expect(normalY(t.p)).toBeGreaterThan(0);
            t.p.forEach((p, k) => {
                const out = Math.max(Math.abs(p[0]) - 5, Math.abs(p[2]) - 2);
                // At the wall: full; out at the band's edge: none.
                if (Math.abs(out) < 1e-6) expect(t.a[k]).toBeCloseTo(0.3);
                else {
                    expect(out).toBeCloseTo(2);
                    expect(t.a[k]).toBe(0);
                }
                expect(p[1]).toBeCloseTo(0.02);
            });
        }
    });

    it("keeps a band's width at the corners (mitered)", () => {
        const d = new OcclusionDecals().rect(0, 0, 10, 4, 0, 0, {
            width: 2,
            alpha: 0.3,
        });
        const xs = d.pos.filter((_, i) => i % 3 === 0);
        const zs = d.pos.filter((_, i) => i % 3 === 2);
        expect(Math.max(...xs)).toBeCloseTo(7);
        expect(Math.max(...zs)).toBeCloseTo(4);
    });

    it("turns a rectangle with its yaw", () => {
        const d = new OcclusionDecals().rect(0, 0, 10, 4, Math.PI / 2, 0, {
            width: 1,
            alpha: 0.3,
        });
        const xs = d.pos.filter((_, i) => i % 3 === 0);
        const zs = d.pos.filter((_, i) => i % 3 === 2);
        expect(Math.max(...xs)).toBeCloseTo(3);
        expect(Math.max(...zs)).toBeCloseTo(6);
    });

    it("fills under an open stand, darker inside than at its edge", () => {
        const d = new OcclusionDecals().rect(0, 0, 10, 4, 0, 0, {
            width: 2,
            alpha: 0.3,
            under: 0.4,
        });
        const faces = triangles(d);
        // Inset fill (2), its four soft edges (8), the skirt (8).
        expect(faces.length).toBe(18);
        const centre = faces.find((t) =>
            t.p.every((p) => Math.abs(p[0]) < 5 && Math.abs(p[2]) < 2),
        )!;
        expect(centre.a).toEqual([0.4, 0.4, 0.4]);
        for (const t of faces) expect(normalY(t.p)).toBeGreaterThan(0);
    });

    it("puts an open band on the side asked for", () => {
        const right = new OcclusionDecals().band(
            [
                [0, 0],
                [10, 0],
            ],
            0,
            { width: 1, alpha: 0.2, closed: false },
        );
        const left = new OcclusionDecals().band(
            [
                [0, 0],
                [10, 0],
            ],
            0,
            { width: 1, alpha: 0.2, closed: false, flip: true },
        );
        const z = (d: OcclusionDecals) => d.pos.filter((_, i) => i % 3 === 2);
        expect(Math.min(...z(right))).toBeCloseTo(-1);
        expect(Math.max(...z(left))).toBeCloseTo(1);
        for (const d of [right, left])
            for (const t of triangles(d))
                expect(normalY(t.p)).toBeGreaterThan(0);
    });

    it("builds one transparent mesh on the occlusion layer, or none", () => {
        expect(new OcclusionDecals().build("none")).toBeNull();
        const mesh = new OcclusionDecals()
            .disc(0, 0, 0.4, 0, { width: 1, alpha: 0.3 })
            .build("skirt")!;
        const mat = mesh.material as MeshBasicMaterial;
        expect(mat.transparent).toBe(true);
        expect(mat.depthWrite).toBe(false);
        expect(mat.vertexColors).toBe(true);
        expect(mesh.geometry.getAttribute("color").itemSize).toBe(4);
        expect(mesh.castShadow).toBe(false);
        expect(mat.polygonOffsetFactor).toBe(
            -(GROUND_LAYER.occlusion - GROUND_LAYER.field),
        );
        mesh.geometry.dispose();
        mat.dispose();
    });
});
