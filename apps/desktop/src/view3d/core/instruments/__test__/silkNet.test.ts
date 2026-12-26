// @vitest-environment node
/** The surface laid over a silk's springs (`silkNet.ts`), on poles held still or carried at a steady pace. How it moves is `silkMotion.test.ts`'s. */
import { describe, expect, it } from "vitest";
import { SILK_NET, SILK_SPRINGS } from "../silkSprings";
import { SILK_CUT_SAMPLES, silkCutProfile, silkPhase } from "../silkSheet";
import { silkNetPoint, silkNetTexels, writeSilkNet } from "../silkNet";
import { silkShape } from "../../sizes/silkShapes";
import { heldSilkAt } from "./heldSilk";

type Vec3 = [number, number, number];

const SIX_FT = { fly: 1.37, header: 0.9, mirror: 1 as 1 | -1, bare: 0.9 };
const SWING = {
    fly: 66 * 0.0254,
    header: 44 * 0.0254,
    mirror: 1 as 1 | -1,
    bare: 0.2,
    cut: "swing" as const,
};

/** A pole leaning `lean` radians to their left from upright, 2.4 m up and well in front of its performer, its silk to the side. */
const leaning =
    (lean: number) =>
    ([x, y, z]: Vec3): Vec3 => {
        const c = Math.cos(lean);
        const s = Math.sin(lean);
        return [c * x + s * y - 0.2, -s * x + c * y + 2.4, z + 0.9];
    };

type Held = ReturnType<typeof heldSilkAt>;
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** The finite-difference normal: (P(u+e) − P(u−e)) × (P(v+e) − P(v−e)). */
function fdNormal(at: Held, u: number, v: number): Vec3 {
    const e = 1e-3;
    const n = cross(
        sub(at(u + e, v).p, at(u - e, v).p),
        sub(at(u, v + e).p, at(u, v - e).p),
    );
    const l = Math.hypot(...n);
    return [n[0] / l, n[1] / l, n[2] / l];
}
/** The cosine a normal keeps with the finite-difference one: 20 degrees. */
const NORMAL_AGREES = 0.94;

const POSES: [string, number, [number, number]][] = [
    ["in a still carry", 0, [0, 0]],
    ["marching", 0, [0.3, 1.1]],
    ["on a leaning pole", 0.7, [0, 0]],
    ["on a level pole", Math.PI / 2, [0, 0]],
];

describe("a silk's surface", () => {
    it("hangs at rest as the owner left it", () => {
        // approved 2026-12-15: 55 degrees below level in a still carry
        expect(SILK_SPRINGS.limp).toBe(0.11);
    });

    it.each(
        POSES.flatMap(([name, ...pose]) =>
            [SIX_FT, { ...SIX_FT, mirror: -1 as const }, SWING].map(
                (silk) =>
                    [
                        `${name}, ${"cut" in silk ? "the swing cut" : silk.mirror > 0 ? "6 ft" : "6 ft mirrored"}`,
                        silk,
                        ...pose,
                    ] as const,
            ),
        ),
    )(
        "keeps its normal near finite differences %s",
        (_, silk, lean, travel) => {
            const at = heldSilkAt(silk, leaning(lean), travel);
            // away from the cut's sample points, where it bends
            for (const u of [0.02, 0.2, 0.33, 0.47, 0.77, 0.9])
                for (const v of [0.03, 0.4, 0.66, 0.97]) {
                    const { n } = at(u, v);
                    expect(Math.hypot(...n)).toBeCloseTo(1, 6);
                    expect(
                        dot(n, fdNormal(at, u, v)),
                        `u ${u}, v ${v}`,
                    ).toBeGreaterThan(NORMAL_AGREES);
                }
        },
    );

    it("holds the hoist edge on the pole", () => {
        for (const [, lean, travel] of POSES) {
            const at = heldSilkAt(SIX_FT, leaning(lean), travel);
            for (const v of [0, 0.3, 0.5, 0.8, 1]) {
                const { p } = at(0, v);
                expect(p[0]).toBeCloseTo(0, 5);
                expect(p[1]).toBeCloseTo(-(1 - v) * SIX_FT.header, 5);
                expect(p[2]).toBeCloseTo(0, 5);
            }
        }
    });

    it("spans the cut's outline when flat", () => {
        const swing = silkCutProfile(silkShape("swing").path);
        const { fly, header } = SWING;
        const { rows, segments } = SILK_NET;
        const ends = new Float64Array(rows * segments * 3);
        for (let r = 0, o = 0; r < rows; r++)
            for (let s = 1; s <= segments; s++, o += 3) {
                ends[o] = (fly * s) / segments;
                ends[o + 1] = (-header * r) / (rows - 1);
            }
        const data = new Float32Array(silkNetTexels(SILK_NET) * 4);
        writeSilkNet(data, 0, SILK_NET, ends, {
            body: [0, 0, 0, 0],
            side: [1, 0, 0],
            down: [0, -1, 0],
            air: 0,
            wavePhase: silkPhase(0, 0, 0),
            arms: new Float64Array(24),
            free: [-1, -1],
            sides: new Float64Array(6),
        });
        const height = (u: number, v: number) => {
            const p = [0, 0, 0];
            silkNetPoint(
                u,
                v,
                { fly, header, mirror: 1, cut: swing },
                data,
                0,
                SILK_NET,
                p,
                [0, 0, 0],
            );
            expect(p[0]).toBeCloseTo(u * fly, 5);
            return p[1];
        };
        for (const i of [0, 4, 8, 12, 15]) {
            const u = i / SILK_CUT_SAMPLES;
            expect(height(u, 1)).toBeCloseTo(-swing.top[i] * header, 5);
            expect(height(u, 0)).toBeCloseTo(-swing.bottom[i] * header, 5);
        }
        // the top meets the bottom at the fly's tip
        expect(height(1, 1)).toBeCloseTo(height(1, 0), 5);
    });

    it("is the mirror image's mirror image, in mirrored travel", () => {
        const flip =
            (place: (p: Vec3) => Vec3) =>
            ([x, y, z]: Vec3): Vec3 => {
                // the silk's own frame stays a rotation: its face turns over
                const [a, b, c] = place([x, y, -z]);
                return [-a, b, c];
            };
        for (const [x, z] of [
            [0, 0],
            [0, 1.14],
            [0.6, 1.4],
        ]) {
            const place = leaning(0.4);
            const right = heldSilkAt(SIX_FT, place, [x, z]);
            const left = heldSilkAt({ ...SIX_FT, mirror: -1 }, flip(place), [
                -x,
                z,
            ]);
            for (const u of [0.2, 0.6, 1])
                for (const v of [0, 0.4, 1]) {
                    const a = right(u, v).p;
                    const b = left(u, v).p;
                    expect(b[0]).toBeCloseTo(a[0], 5);
                    expect(b[1]).toBeCloseTo(a[1], 5);
                    expect(b[2]).toBeCloseTo(-a[2], 5);
                }
        }
    });
});
