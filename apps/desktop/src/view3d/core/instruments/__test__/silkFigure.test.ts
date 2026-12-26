// @vitest-environment node
/**
 * A silk as a 2D figure shows it (`silkFigure.ts`). The pictures themselves
 * were baked with these numbers (`FIGURE_VERSION`), so the points pinned
 * here aren't to change without it.
 */
import { describe, expect, it } from "vitest";
import {
    SILK_FIGURE,
    silkFigurePoint,
    silkFigureWay,
    type SilkFigurePose,
} from "../silkFigure";
import { SILK_WAVE, silkCutProfile, type SilkSize } from "../silkSheet";
import { FIGURE_VERSION } from "@/field/three/figures/figureLooks";

const H = 0.9;
const SIX_FT: SilkSize = { fly: 1.37, header: H, mirror: 1 };
const SWING: SilkSize = {
    fly: 66 * 0.0254,
    header: 44 * 0.0254,
    mirror: -1,
    cut: silkCutProfile("silk-swing-44x66"),
};

const dot = (a: ArrayLike<number>, b: ArrayLike<number>) =>
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v: number[]) => v.map((x) => x / Math.hypot(...v));

/** A pole whose ground is toward `down`, its performer standing at `feet`, in the silk's frame. */
function poseOf(
    down: number[],
    feet: number[],
    { height = 1.6, header = H } = {},
): SilkFigurePose {
    const d = unit(down);
    // across the shoulders: anything square to the ground's way
    const a = Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const across = unit(a.map((x, k) => x - dot(a, d) * d[k]));
    return {
        way: silkFigureWay(d, feet, header),
        height,
        down: d,
        feet,
        tall: 1.75,
        across,
    };
}
const at = (
    u: number,
    v: number,
    pose: SilkFigurePose,
    size = SIX_FT,
    phase = 2.1,
) => {
    const p = [0, 0, 0];
    const n = [0, 0, 0];
    silkFigurePoint(u, v, size, pose, phase, p, n);
    return { p, n };
};

/** Poles at every lean, their performers on either side. */
const POSES: [string, SilkFigurePose][] = [
    ["upright", poseOf([0, -1, 0], [-0.4, -1.6, 0.1])],
    ["leaning", poseOf([0.3, -0.9, 0.316], [0.25, -1.3, 0.2])],
    ["leaning away", poseOf([-0.6, -0.75, 0.2], [-0.5, -1.2, -0.3])],
    ["level", poseOf([1, 0, 0], [1.3, -0.5, 0.2])],
];

describe("a figure's silk", () => {
    it("goes out level across its pole, away from the performer", () => {
        for (const [down, feet] of [
            [
                [0.3, -0.9, 0.1],
                [0.4, -1.5, 0.1],
            ],
            [
                [-0.5, -0.8, 0.2],
                [-0.3, -1.4, 0.2],
            ],
            [
                [1, 0.1, 0.1],
                [1.2, -0.4, -0.3],
            ],
        ]) {
            const d = unit(down);
            const way = silkFigureWay(d, feet, H);
            expect(Math.hypot(...way)).toBeCloseTo(1, 9);
            expect(dot(way, d)).toBeCloseTo(0, 9);
            expect(way[1]).toBeCloseTo(0, 9);
            // away: from the feet toward the hoist's middle
            const out = [-feet[0], -H / 2 - feet[1], -feet[2]];
            expect(dot(way, out)).toBeGreaterThan(0);
        }
    });

    it("goes out along its own fly from an upright pole", () => {
        const way = silkFigureWay([0, -1, 0], [-0.4, -1.6, 0], H);
        [1, 0, 0].forEach((x, k) => expect(way[k]).toBeCloseTo(x, 12));
    });

    it("is a symbol: a short fly, near its performer", () => {
        const F = SILK_FIGURE;
        for (const [name, pose] of POSES)
            for (const v of [0, 0.5, 1])
                for (const u of [0.25, 0.5, 1]) {
                    const { p } = at(u, v, pose);
                    const off = (x: number[]) => {
                        const q = x.map((c, k) => c - pose.feet[k]);
                        const t = dot(q, pose.down);
                        return Math.hypot(
                            ...q.map((c, k) => c - t * pose.down[k]),
                        );
                    };
                    // or its fly out from a pole held farther off
                    const hoist = off([0, -(1 - v) * H, 0]);
                    expect(off(p), name).toBeLessThan(
                        Math.max(F.reach, Math.hypot(hoist, F.fly)) + 1e-9,
                    );
                }
        // nor is it farther from its place on the hoist than the short fly
        // (its performer near enough not to draw the hoist in)
        const pose = poseOf([0, -1, 0], [-0.2, -1.6, 0]);
        for (const v of [0, 0.5, 1]) {
            const { p } = at(1, v, pose, SIX_FT, 0);
            const h = at(0, v, pose, SIX_FT, 0).p;
            expect(
                Math.hypot(p[0] - h[0], p[1] - h[1], p[2] - h[2]),
            ).toBeLessThan(
                // its ripple stands off the strip
                Math.hypot(F.fly, SILK_WAVE.amplitude * F.ripple),
            );
        }
    });

    it("stays on a pole held out past where it is drawn: a swing flag's", () => {
        // level, straight out from the shoulder: its silk starts about 27 in. out and ends 71 in. out
        const pose = poseOf([1, 0, 0], [1.2, -1.81, 0], {
            height: 1.2,
            header: SWING.header,
        });
        for (const v of [0.1, 0.5, 0.9]) {
            const hoist = at(0, v, pose, SWING, 0).p;
            const fly = at(1, v, pose, SWING, 0).p;
            // its hoist is on the pole, not drawn in along it
            expect(Math.hypot(hoist[0], hoist[2])).toBeLessThan(1e-9);
            expect(hoist[1]).toBeCloseTo(-(1 - v) * SWING.header, 2);
            // and it shows from above beside the pole, at least a foot of it
            expect(Math.abs(fly[2] - hoist[2])).toBeGreaterThan(0.3);
        }
    });

    it("draws a pair of swing flags as each other's mirror image", () => {
        const half = (side: 1 | -1) =>
            poseOf([side, 0, 0], [side * 1.2, -1.4, 0.2], {
                height: 1.2,
                header: SWING.header,
            });
        for (const u of [0.3, 1])
            for (const v of [0, 0.5, 1]) {
                const one = at(u, v, half(1), { ...SWING, mirror: 1 }, 0).p;
                const two = at(u, v, half(-1), { ...SWING, mirror: -1 }, 0).p;
                // the ripple stands off either the same way: compare the rest
                expect(two[0]).toBeCloseTo(-one[0], 1);
                expect(two[1]).toBeCloseTo(one[1], 1);
                expect(two[2]).toBeCloseTo(one[2], 1);
            }
    });

    it("fans its strips about the pole: a wedge 80 degrees wide", () => {
        const pose = poseOf([0, -1, 0], [0, -1.6, 0]);
        const way = (v: number) => {
            const { p } = at(1, v, pose);
            return Math.atan2(p[2], p[0]);
        };
        expect(way(0) - way(1)).toBeCloseTo(SILK_FIGURE.fan, 1);
    });

    it("has none out under the ground", () => {
        const pose = poseOf([0, -1, 0], [-0.3, -0.4, 0], { height: 0.4 });
        // the hoist's bottom is half a meter under it
        const { p } = at(1, 0, pose);
        expect(Math.hypot(p[0], p[2])).toBeLessThan(1e-9);
        expect(Math.hypot(at(1, 1, pose).p[0])).toBeGreaterThan(0.2);
    });

    it.each(POSES)("keeps its normal a unit vector, %s", (_, pose) => {
        for (const size of [SIX_FT, SWING])
            for (const u of [0, 0.2, 0.6, 1])
                for (const v of [0, 0.4, 1])
                    expect(Math.hypot(...at(u, v, pose, size).n)).toBeCloseTo(
                        1,
                        6,
                    );
    });

    it("lies where the baked figures have it", () => {
        expect(FIGURE_VERSION).toBe(10);
        const seen = [
            ...POSES.map(([, pose]) => at(0.77, 0.26, pose)),
            at(0.52, 0.81, POSES[1][1], SWING),
            at(1, 0.5, poseOf([0.7, -0.7, 0], [0.2, -0.9, 0.1])),
        ].map(({ p, n }) => [...p, ...n].map((x) => +x.toFixed(5) + 0));
        expect(seen).toMatchInlineSnapshot(`
          [
            [
              0.30581,
              -0.666,
              0.10523,
              -0.19536,
              0.85213,
              0.48551,
            ],
            [
              -0.29423,
              -0.666,
              0.13424,
              -0.1926,
              0.85213,
              -0.48661,
            ],
            [
              -0.01236,
              -0.67176,
              0.27405,
              -0.52237,
              0.85213,
              -0.0318,
            ],
            [
              0.10523,
              -0.666,
              -0.30581,
              0.48551,
              0.85213,
              0.19536,
            ],
            [
              -0.09239,
              -0.25311,
              0.1979,
              -0.62055,
              0.73885,
              -0.26271,
            ],
            [
              0.00237,
              -0.45,
              -0.42,
              0.4241,
              0.90557,
              -0.00861,
            ],
          ]
        `);
    });
});
