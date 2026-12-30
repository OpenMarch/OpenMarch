/**
 * What each hair style looks like: low-poly, flat-shaded shapes on the om-pose
 * head (`head.ts`), and the strands its hanging part swings on (`strands.ts`).
 *
 * Most styles are a shell over the scalp whose locks run to one point (the
 * crown for short hair, the tie for hair pulled back), stopping at the
 * hairline, with a bun, a puff or braids on it. What hangs (a tail, a braid,
 * loose hair) is drawn along a strand instead of in place. Pure: no three.js.
 */
import type { Vec3 } from "../../instruments/mesh";
import {
    BLOCK_HEAD,
    HEAD_MIDDLE,
    ROUND_HEAD,
    headPoint,
    type HeadShape,
} from "./head";
import {
    HairMesh,
    TIE,
    add,
    around,
    cross,
    scalp,
    speck,
    unit,
    type HairVertex,
} from "./mesh";
import { STRAND_SEGMENTS, type StrandSpec } from "./strands";
import type { HairStyle } from "./styles";

/** `high` near the camera, `low` far from it, `block` on the low tier's block head. */
export type HairDetail = "high" | "low" | "block";

export interface HairShape {
    /** `HAIR_FLOATS` a vertex (`mesh.ts`). */
    data: Float32Array;
    strands: readonly StrandSpec[];
}

const smooth = (e0: number, e1: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const DEG = Math.PI / 180;

/** Where hair stops on the head: heights (m) by how far around from the face (degrees), either side alike. */
type Hairline = readonly (readonly [number, number])[];
const NATURAL: Hairline = [
    [0, 1.743],
    [28, 1.747],
    [46, 1.735],
    [58, 1.7],
    // the sideburn, then up behind it over the ear
    [67, 1.652],
    [78, 1.65],
    [92, 1.672],
    [110, 1.655],
    [130, 1.612],
    [155, 1.594],
    [180, 1.592],
];
/** Loose hair comes down in front of and behind the ears; what hangs at the back is a strand's. */
const LOOSE: Hairline = [
    [0, 1.754],
    [26, 1.752],
    [44, 1.732],
    [60, 1.685],
    [72, 1.6],
    [84, 1.55],
    [118, 1.55],
    [150, 1.578],
    [180, 1.585],
];
/** How high `line` is at azimuth `a` (radians: 0 the face, ±π the back). */
function lineAt(line: Hairline, a: number): number {
    const d = Math.abs(a) / DEG;
    for (let i = 1; i < line.length; i++)
        if (d <= line[i][0]) {
            const [d0, y0] = line[i - 1];
            const [d1, y1] = line[i];
            return mix(y0, y1, smooth(d0, d1, d));
        }
    return line[line.length - 1][1];
}
/** The hairline's height at azimuth `a` (radians), for the tests. */
export const hairlineAt = (a: number) => lineAt(NATURAL, a);

/** The round head with the hair falling straight from its widest, not in to the neck. */
const DRAPED: HeadShape = {
    ...ROUND_HEAD,
    y: [1.5, 1.669, ...ROUND_HEAD.y.slice(3)],
    side: [0.086, 0.0945, ...ROUND_HEAD.side.slice(3)],
    front: [0.095, 0.0955, ...ROUND_HEAD.front.slice(3)],
    back: [0.082, 0.083, ...ROUND_HEAD.back.slice(3)],
};

interface Shell {
    /** Where the locks run to: degrees from straight up toward the back. */
    pole: number;
    /** How far it stands off the scalp (m). */
    thick: number;
    line?: Hairline;
    /** Fuller somewhere: more thickness (m) at `p`, `inward` 0 at the hairline to 1 at the pole. */
    more?: (p: Vec3, inward: number) => number;
    /** What the skin shows through at `p`, 0 to 1. */
    bare?: (p: Vec3) => number;
    /** A part along the lock this many degrees around the pole from the one to the face; to the nape with `through`. */
    part?: number;
    through?: boolean;
    /** Falls straight from the head's widest. */
    drapes?: boolean;
    /** How much the locks' shades differ. */
    streaks?: number;
}

/** The ways out of the head for a shell's lock `phi` around its pole, `t` along it (radians). */
function lockWay(pole: number, phi: number, t: number): Vec3 {
    const c = Math.cos(pole * DEG);
    const s = Math.sin(pole * DEG);
    const p: Vec3 = [0, c, -s];
    const u: Vec3 = [0, s, c];
    return [
        Math.sin(t) * Math.sin(phi),
        Math.cos(t) * p[1] + Math.sin(t) * Math.cos(phi) * u[1],
        Math.cos(t) * p[2] + Math.sin(t) * Math.cos(phi) * u[2],
    ];
}

/** A box from `lo` to `hi`, painted `paint`. */
function box(m: HairMesh, lo: Vec3, hi: Vec3, paint: number): void {
    const c = lo.map((v, a) => (v + hi[a]) / 2) as Vec3;
    const h = lo.map((v, a) => (hi[a] - v) / 2) as Vec3;
    // its four sides, bottom to top, closed at either end
    const corner = [
        [1, 1],
        [-1, 1],
        [-1, -1],
        [1, -1],
    ];
    m.grid(
        4,
        4,
        (i, k) => {
            const open = i === 0 || i === 3 ? 0 : 1;
            const up = i < 2 ? -1 : 1;
            const [x, z] = corner[k];
            const to: Vec3 = [x * open, up, z * open];
            return {
                at: c.map((v, a) => v + to[a] * h[a]) as Vec3,
                grow: to.map((v) => v * 0.02) as Vec3,
            };
        },
        () => paint,
    );
}

/** The block head's hair: a box over the top and one down the back, to the ears. */
function blockShell(m: HairMesh, o: Shell): void {
    const mid: Vec3 = [0, 1.79, 0];
    const off = Math.min(
        Math.max(o.thick + (o.more?.(mid, 0.8) ?? 0), 0.008),
        0.045,
    );
    const [side] = BLOCK_HEAD.side;
    const [front] = BLOCK_HEAD.front;
    const [back] = BLOCK_HEAD.back;
    const top = BLOCK_HEAD.y[1] + off;
    const shade = (y: number) => {
        const bare = o.bare?.([side, y, 0]) ?? 0;
        return bare > 0.02 ? scalp(bare) : 1;
    };
    box(
        m,
        [-side - off, 1.715, -back - off],
        [side + off, top, front + Math.min(off, 0.02)],
        shade(1.76),
    );
    const low = o.drapes ? 1.55 : 1.6;
    box(
        m,
        [-side - off * 0.96, low, -back - off * 0.96],
        [side + off * 0.96, 1.72, o.drapes ? 0.03 : -0.02],
        shade(1.68) === 1 ? 0.94 : shade(1.68),
    );
}

/** The scalp's hair: a shell from the pole to the hairline. */
function shell(m: HairMesh, detail: HairDetail, o: Shell): void {
    if (detail === "block") return blockShell(m, o);
    const near = detail === "high";
    const head = o.drapes ? DRAPED : ROUND_HEAD;
    const line = o.line ?? NATURAL;
    const columns = near ? 26 : 12;
    // hair drawn low goes a long way over the crown
    const rings = (near ? 7 : 4) + (o.pole > 90 ? (near ? 4 : 2) : 0);
    const phis = Array.from(
        { length: columns },
        (_, k) => (k / columns) * Math.PI * 2,
    );
    // a part is a thin lock of its own
    const parts: number[] = [];
    if (near && o.part !== undefined) {
        const cut = (at: number) => {
            const w = 1.2 * DEG;
            for (let i = phis.length - 1; i >= 0; i--) {
                const d = Math.atan2(
                    Math.sin(phis[i] - at),
                    Math.cos(phis[i] - at),
                );
                if (Math.abs(d) < 5 * DEG) phis.splice(i, 1);
            }
            const wrap = (x: number) => (x + Math.PI * 2 * 4) % (Math.PI * 2);
            phis.push(wrap(at - w), wrap(at + w));
            phis.sort((a, b) => a - b);
            parts.push(wrap(at - w));
        };
        cut(o.part * DEG);
        if (o.through) cut((o.part + 180) * DEG);
    }
    // along each lock, how far the hairline is
    const surface = (phi: number, t: number) =>
        headPoint(head, lockWay(o.pole, phi, t));
    const outside = (p: Vec3) => p[1] < lineAt(line, Math.atan2(p[0], p[2]));
    const edges = phis.map((phi) => {
        let t = 0.05;
        while (t < Math.PI && !outside(surface(phi, t))) t += 0.04;
        let lo = t - 0.04;
        for (let i = 0; i < 8; i++) {
            const half = (lo + t) / 2;
            if (outside(surface(phi, half))) t = half;
            else lo = half;
        }
        return lo;
    });
    const isPart = (k: number) => parts.includes(phis[k]);
    const streaks = o.streaks ?? 0.09;
    m.grid(
        rings + 2,
        phis.length,
        (i, k) => {
            const inward = 1 - Math.min(i / rings, 1);
            const t = edges[k] * (1 - inward);
            const p = surface(phis[k], t);
            const way = lockWay(o.pole, phis[k], t);
            // the last ring turns in under the edge
            if (i > rings)
                return {
                    at: add(p, way, o.drapes ? -0.006 : -0.003),
                    grow: [0, 0, 0],
                };
            const thick =
                o.thick * (0.45 + 0.55 * smooth(0, 0.22, inward)) +
                // the top of the head is flatter than the faces over it
                0.0075 * smooth(1.755, 1.785, p[1]) +
                (o.more?.(p, inward) ?? 0);
            const off: Vec3 = [way[0] * thick, way[1] * thick, way[2] * thick];
            return around(p, off);
        },
        (i, k) => {
            const t = edges[k] * Math.min((i + 0.5) / rings, 1);
            const p = surface(phis[k], t);
            // a part stops short of the tie
            if (isPart(k) && (o.through || p[2] > -0.015) && i > 1)
                return scalp(0.42);
            const bare = o.bare?.(p) ?? 0;
            if (bare > 0.02) return scalp(bare);
            return (
                1 + streaks * (k % 2 ? 0.7 : -0.7) + streaks * 0.6 * speck(k, i)
            );
        },
    );
}

/** Rough: −1 to 1, unlike its neighbors, the same at the same place. */
const rough = (p: Vec3) =>
    speck(
        Math.round(p[0] * 150),
        Math.round(p[1] * 150) * 7 + Math.round(p[2] * 150),
    );
/** Lumps: 0 to 1, the same at the same place. */
const lumps = (p: Vec3, size: number) =>
    0.5 +
    0.5 *
        Math.sin((p[0] / size) * 5 + 1.3) *
        Math.sin((p[1] / size) * 5 + 0.4) *
        Math.sin((p[2] / size) * 5 + 2.1);

/** A ball of hair at `at`, `radii` across, deep (along `out`) and up; `swirl` winds its locks, `lumpy` roughens it. */
function ball(
    m: HairMesh,
    detail: HairDetail,
    at: Vec3,
    out: Vec3,
    [across, deep, up]: Vec3,
    { swirl = 0, lumpy = 0 }: { swirl?: number; lumpy?: number },
): void {
    const near = detail === "high";
    const rows = near ? 8 : 5;
    const columns = near ? 12 : 7;
    const o = unit(out);
    const x: Vec3 = [1, 0, 0];
    const y = unit(cross(o, x));
    m.grid(
        rows + 1,
        columns,
        (i, k) => {
            const lat = (i / rows) * Math.PI;
            const lon = (k / columns) * Math.PI * 2 + swirl * lat;
            const ridge = swirl ? (k % 2 ? 1 : 0.92) : 1;
            const r = ridge * (1 + lumpy * speck(k + 3, i));
            const s = Math.sin(lat) * r;
            const off = add(
                add([0, 0, 0], x, s * Math.cos(lon) * across),
                y,
                s * Math.sin(lon) * up,
            );
            return around(at, add(off, o, Math.cos(lat) * deep * r));
        },
        (i, k) => (swirl ? (k % 2 ? 1.1 : 0.84) : 1 + 0.16 * speck(k, i + 9)),
    );
}

/** A section around a tube at `turn` (radians; 0 across, π/2 toward the face), `t` along it: how far out and what paint. */
type Section = (t: number, turn: number) => [number, number];

/** Three strands plaited, about 1 thick: lobes leaning in from either side, `lobes` of them each. */
const plait =
    (lobes: number): Section =>
    (t, turn) => {
        const left = Math.cos(turn) > 0;
        const at = t * lobes + (left ? 0.5 : 0);
        const lobe = Math.sin(Math.PI * (at - Math.floor(at)));
        return [0.78 + 0.34 * lobe, 0.72 + 0.42 * lobe];
    };
/** A tail of locks, `n` around. */
const locks =
    (n: number): Section =>
    (t, turn) => {
        const k = Math.round((turn / (Math.PI * 2)) * n);
        return [1, 1 + (k % 2 ? 0.09 : -0.09) + 0.05 * speck(k, 3)];
    };

/** A tube of hair fixed along `path` on the head, lying on `out` of it. */
function fixedTube(
    m: HairMesh,
    path: readonly Vec3[],
    out: (p: Vec3) => Vec3,
    radius: (t: number) => number,
    section: Section,
    rings: number,
    sides: number,
): void {
    const point = (t: number): Vec3 => {
        const n = path.length - 1;
        const x = Math.min(Math.max(t, 0), 1) * n;
        const i = Math.min(Math.floor(x), n - 1);
        const at = (j: number) => path[Math.min(Math.max(j, 0), n)];
        const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
        const u = x - i;
        return [0, 1, 2].map(
            (a) =>
                0.5 *
                (2 * p1[a] +
                    (p2[a] - p0[a]) * u +
                    (2 * p0[a] - 5 * p1[a] + 4 * p2[a] - p3[a]) * u * u +
                    (3 * p1[a] - p0[a] - 3 * p2[a] + p3[a]) * u * u * u),
        ) as Vec3;
    };
    m.grid(
        rings + 1,
        sides,
        (i, k) => {
            const t = i / rings;
            const p = point(t);
            const step = 0.01;
            const along = unit(
                add(
                    point(Math.min(t + step, 1)),
                    point(Math.max(t - step, 0)),
                    -1,
                ),
            );
            const o0 = out(p);
            const side = unit(cross(along, o0));
            const o = cross(side, along);
            const turn = ((k + 0.5) / sides) * Math.PI * 2;
            const r = radius(t) * section(t, turn)[0];
            const off = add(
                add([0, 0, 0], side, Math.cos(turn) * r),
                o,
                Math.sin(turn) * r * 0.8,
            );
            return around(p, off);
        },
        (i, k) =>
            section((i + 0.5) / rings, ((k + 1) / sides) * Math.PI * 2)[1],
    );
}

/** The way out of the head at `p`. */
const outOfHead = (p: Vec3): Vec3 => unit(add(p, HEAD_MIDDLE, -1));

interface Tail {
    /** Which of the style's strands. */
    strand?: number;
    /** Half its width at each fifth of its length, root to tip (m). */
    radius: readonly number[];
    /** How deep it is of its width. */
    flat?: number;
    section: Section;
    rings: number;
    sides: number;
}

/** `list` at `t` (0 to 1), smooth between. */
function along(list: readonly number[], t: number): number {
    const x = Math.min(Math.max(t, 0), 1) * (list.length - 1);
    const i = Math.min(Math.floor(x), list.length - 2);
    return mix(list[i], list[i + 1], smooth(0, 1, x - i));
}

/** Hair hanging along a strand, as one tube. */
function tail(m: HairMesh, o: Tail): void {
    const { rings, sides, section, flat = 0.85 } = o;
    m.grid(
        rings + 1,
        sides,
        (i, k) => {
            const t = i / rings;
            const turn = ((k + 0.5) / sides) * Math.PI * 2;
            const r = along(o.radius, t) * section(t, turn)[0];
            return onStrand(Math.cos(turn) * r, Math.sin(turn) * r * flat, t);
        },
        (i, k) =>
            section((i + 0.5) / rings, ((k + 1) / sides) * Math.PI * 2)[1],
        o.strand ?? 0,
    );
}

const onStrand = (x: number, y: number, t: number): HairVertex => ({
    at: [x, y, t],
    grow: [x, y, 0],
});

/** A bundle of `n` thin locks hanging along a strand, spread `wide` (m) at each fifth of its length. */
function bundle(
    m: HairMesh,
    detail: HairDetail,
    n: number,
    thin: number,
    wide: readonly number[],
): void {
    const near = detail === "high";
    const count = near ? n : 4;
    const rings = near ? 6 : 3;
    const sides = near ? 4 : 3;
    const r0 = near ? thin : thin * 1.9;
    for (let j = 0; j < count; j++) {
        // spread evenly over the bundle's section
        const a = j * 2.4;
        const out = Math.sqrt((j + 0.5) / count);
        const reach = 0.86 + 0.14 * speck(j, 5);
        m.grid(
            rings + 1,
            sides,
            (i, k) => {
                const t = (i / rings) * reach;
                const w = along(wide, t) * out;
                const turn = ((k + 0.5) / sides) * Math.PI * 2;
                const r = r0 * (i === rings ? 0.45 : 1);
                return onStrand(
                    Math.cos(a) * w + Math.cos(turn) * r,
                    Math.sin(a) * w * 0.7 + Math.sin(turn) * r,
                    t,
                );
            },
            (i, k) => 1 + 0.14 * speck(j, i) + 0.06 * (k % 2 ? 1 : -1),
            0,
        );
    }
}

/** A tie around a strand at `t`, or around what stands at `at` on the head. */
function tieOn(m: HairMesh, t: number, r: number, strand = 0): void {
    m.grid(
        2,
        6,
        (i, k) => {
            const turn = (k / 6) * Math.PI * 2;
            return onStrand(
                Math.cos(turn) * r,
                Math.sin(turn) * r * 0.9,
                t + i * 0.045,
            );
        },
        () => TIE,
        strand,
    );
}

/** Hair down the back: how wide it hangs, how far its edges come forward around the neck, and how deep it is, at each fifth of its length (m). */
interface Fall {
    wide: readonly number[];
    wrap: readonly number[];
    deep: readonly number[];
}
/** Fuller low at the back, so what hangs there comes out from under it without a ledge. */
const overNape = (p: Vec3, by: number) =>
    by * smooth(1.71, 1.61, p[1]) * smooth(0.03, -0.04, p[2]);
const STRAIGHT: Fall = {
    wide: [0.08, 0.09, 0.088, 0.078, 0.063, 0.04],
    wrap: [0.05, 0.044, 0.02, 0.008, 0.004, 0.002],
    deep: [0.012, 0.016, 0.016, 0.014, 0.011, 0.004],
};

/** Loose hair hanging down the back: a sheet, its edges forward around the neck. */
function sheet(
    m: HairMesh,
    detail: HairDetail,
    { wide, wrap, deep }: Fall,
    o: {
        /** How uneven the ends are, of its length. */
        ends?: number;
        /** Waves down it, and how far they go either way (m). */
        waves?: number;
        wavy?: number;
        /** How rough it is, of its width and depth. */
        curly?: number;
    } = {},
): void {
    const { ends = 0.05, waves = 0, wavy = 0, curly = 0 } = o;
    const near = detail === "high";
    const rings = near ? (waves ? 12 : curly ? 11 : 8) : 4;
    const sides = near ? 18 : 10;
    m.grid(
        rings + 1,
        sides,
        (i, k) => {
            const turn = (k / sides) * Math.PI * 2;
            const u = Math.cos(turn);
            const t =
                i / rings -
                (i === rings ? ends + ends * speck(Math.round(u * 7), 2) : 0);
            const lump = 1 + curly * speck(k + 5, i);
            // each lock a little behind the next
            const wave = near
                ? wavy *
                  smooth(0, 0.25, t) *
                  Math.sin((t * waves + u * 0.4) * Math.PI * 2)
                : 0;
            const x = along(wide, t) * u * lump + wave * 0.6;
            const z = along(deep, t) * Math.sin(turn) * lump;
            return {
                at: [x, along(wrap, t) * u * u + z + wave * 0.5, t],
                grow: [x * 0.4, z * 2, 0],
            };
        },
        (i, k) =>
            1 +
            (k % 2 ? 0.08 : -0.08) +
            (0.05 + curly * 0.6) * speck(k, i) +
            (waves && near
                ? 0.05 *
                  Math.sin(
                      (((i + 0.5) / rings) * waves +
                          Math.cos((k / sides) * Math.PI * 2) * 0.4) *
                          Math.PI *
                          2,
                  )
                : 0),
        0,
    );
}

/** Braids or locs hanging down the back side by side in two layers, `n` of them `thin` (m) half across. */
function ropes(
    m: HairMesh,
    detail: HairDetail,
    { wide, wrap, deep }: Fall,
    n: number,
    thin: number,
    lobes = 0,
): void {
    const near = detail === "high";
    const count = near ? n : 6;
    const rings = near ? 7 : 3;
    const sides = near ? 4 : 3;
    const r0 = near ? thin : (thin * n) / 6;
    for (let j = 0; j < count; j++) {
        const u = count > 1 ? (j / (count - 1)) * 2 - 1 : 0;
        const layer = j % 2 ? 0.6 : -0.6;
        const reach = 0.93 + 0.07 * speck(j, 5);
        m.grid(
            rings + 1,
            sides,
            (i, k) => {
                const t = (i / rings) * reach;
                const turn = ((k + 0.5) / sides) * Math.PI * 2;
                const r =
                    r0 *
                    (i === rings ? 0.5 : 1) *
                    (lobes && near ? 1 + (i % 2 ? 0.14 : -0.1) : 1);
                const x =
                    along(wide, t) * u + 0.004 * speck(j, 8) * smooth(0, 1, t);
                return onStrand(
                    x + Math.cos(turn) * r,
                    along(wrap, t) * u * u +
                        along(deep, t) * layer +
                        Math.sin(turn) * r,
                    t,
                );
            },
            (i, k) =>
                1 +
                0.16 * speck(j, 3) +
                (lobes ? (i % 2 ? 0.09 : -0.09) : 0.07 * speck(j, i)) +
                0.05 * (k % 2 ? 1 : -1),
            0,
        );
    }
}

/** The strand from `root` along `ways` (each a direction for part of its length), `length` m long. */
function strand(
    root: Vec3,
    way: Vec3,
    length: number,
    radius: readonly number[],
    stiff: readonly number[],
): StrandSpec {
    const n = STRAND_SEGMENTS;
    // out of the tie the way it was tied, then down
    const rest: Vec3[] = [root];
    for (let i = 1; i <= n; i++) {
        const t = (i - 0.5) / n;
        const d = unit(
            add(
                add([0, 0, 0], unit(way), 1 - smooth(0.05, 0.5, t)),
                [0, -1, 0],
                0.15 + t,
            ),
        );
        rest.push(add(rest[i - 1], d, length / n));
    }
    return { rest, length, radius, stiff };
}

/** How firmly each fifth of a strand keeps to how it was tied: a ponytail's root, all of a braid a little. */
const TAIL_STIFF = [1, 0.4, 0.1, 0.02, 0, 0];
const BRAID_STIFF = [1, 0.42, 0.14, 0.05, 0.02, 0.01];
const LOOSE_STIFF = [1, 0.62, 0.22, 0.06, 0.01, 0];

/** Low on the back of the head, where a low bun, tail or braid is tied. */
const NAPE_TIE: Vec3 = [0, 1.632, -0.078];
/** High on the back of the crown. */
const CROWN_TIE: Vec3 = [0, 1.762, -0.074];

type Build = (m: HairMesh, d: HairDetail) => StrandSpec[] | void;

/** A cornrowed or Dutch braid's path over the scalp: `points` as (azimuth from the face, height above the horizon through the head's middle), degrees. */
const overScalp = (
    points: readonly (readonly [number, number])[],
    off: number,
): Vec3[] =>
    points.map(([a, e]) => {
        const d: Vec3 = [
            Math.cos(e * DEG) * Math.sin(a * DEG),
            Math.sin(e * DEG),
            Math.cos(e * DEG) * Math.cos(a * DEG),
        ];
        return add(headPoint(ROUND_HEAD, d), d, off);
    });

const BRAID_R = [0.021, 0.022, 0.021, 0.018, 0.014, 0.005];
const braidTail = (
    m: HairMesh,
    d: HairDetail,
    strand = 0,
    radius: readonly number[] = BRAID_R,
    lobes = 7,
) => {
    const near = d === "high";
    tail(m, {
        strand,
        radius,
        flat: 0.72,
        section: near ? plait(lobes) : locks(4),
        rings: near ? lobes * 3 : 4,
        sides: near ? 6 : 4,
    });
    if (near) tieOn(m, 0.87, 0.0105, strand);
};

const BUILD: Record<HairStyle, Build> = {
    crop: (m, d) =>
        shell(m, d, {
            pole: 18,
            thick: 0.008,
            more: (p, inward) =>
                0.007 * smooth(0.25, 0.8, inward) +
                0.0035 * rough(p) * smooth(0.1, 0.4, inward),
            bare: (p) => 0.35 * smooth(1.66, 1.6, p[1]),
            streaks: 0.12,
        }),
    swept: (m, d) =>
        shell(m, d, {
            pole: 30,
            thick: 0.008,
            part: -48,
            // over from the part, up and back off the brow
            more: (p, inward) =>
                smooth(-0.05, 0.03, p[0]) *
                    smooth(1.72, 1.78, p[1]) *
                    (0.012 + 0.016 * smooth(-0.02, 0.07, p[2])) +
                0.005 * inward,
            bare: (p) => 0.3 * smooth(1.655, 1.6, p[1]),
            streaks: 0.14,
        }),
    curls: (m, d) =>
        shell(m, d, {
            pole: 12,
            thick: 0.009,
            more: (p, inward) =>
                smooth(1.7, 1.76, p[1]) *
                (0.024 + (d === "high" ? 0.013 : 0.006) * rough(p)) *
                smooth(0, 0.12, inward + 0.05),
            bare: (p) => 0.3 * smooth(1.66, 1.6, p[1]),
            streaks: 0.2,
        }),
    fade: (m, d) =>
        shell(m, d, {
            pole: 12,
            thick: 0.0035,
            more: (p) =>
                smooth(1.735, 1.755, p[1]) * (0.016 + 0.005 * rough(p)),
            bare: (p) => 0.86 * smooth(1.748, 1.64, p[1]),
            streaks: 0.1,
        }),
    afro: (m, d) =>
        shell(m, d, {
            pole: 10,
            thick: 0.018,
            more: (p, inward) =>
                smooth(0, 0.3, inward) *
                (0.038 + 0.005 * rough(p) + 0.01 * smooth(1.7, 1.78, p[1])),
            streaks: 0.13,
        }),
    twists: (m, d) => {
        shell(m, d, {
            pole: 10,
            thick: d === "high" ? 0.007 : 0.012,
            more: (p, inward) =>
                d === "high"
                    ? 0
                    : 0.016 * lumps(p, 0.05) * smooth(0, 0.2, inward),
            streaks: 0.16,
        });
        if (d !== "high") return;
        // short twists all over, falling the way they grow
        const n = 120;
        for (let j = 0; j < n; j++) {
            const y = 1 - (2 * (j + 0.5)) / n;
            const a = j * 2.39996;
            const s = Math.sqrt(1 - y * y);
            const way: Vec3 = [s * Math.sin(a), y, s * Math.cos(a)];
            const root = headPoint(ROUND_HEAD, way);
            if (root[1] < lineAt(NATURAL, Math.atan2(root[0], root[2])) + 0.012)
                continue;
            const long = 0.043 + 0.01 * speck(j, 1);
            // along the head, away from the crown, and a little off it
            const down: Vec3 = [
                way[0] * y + 0.18 * speck(j, 2),
                y * y - 1,
                way[2] * y + 0.18 * speck(j, 4),
            ];
            const fall = unit(add(unit(down), way, 0.34));
            const path = [
                root,
                add(add(root, way, 0.017), fall, 0.008),
                add(add(root, way, 0.015), fall, long),
            ];
            fixedTube(
                m,
                path,
                () => cross(way, [0.3, 0.2, 1]),
                (t) => 0.0098 - 0.0035 * t,
                () => [1, 1 + 0.22 * speck(j, 7)],
                2,
                4,
            );
        }
    },
    lowBun: (m, d) => {
        shell(m, d, { pole: 116, thick: 0.007, part: 0 });
        const back = d === "block" ? -0.128 : -0.106;
        ball(m, d, [0, 1.632, back], [0, -0.15, -1], [0.05, 0.034, 0.045], {
            swirl: 0.9,
        });
    },
    highBun: (m, d) => {
        shell(m, d, { pole: 28, thick: 0.007 });
        const y = d === "block" ? 1.79 : 1.822;
        ball(m, d, [0, y, -0.052], [0, 1, -0.5], [0.052, 0.037, 0.052], {
            swirl: 0.9,
        });
    },
    puff: (m, d) => {
        shell(m, d, { pole: 34, thick: 0.007 });
        ball(
            m,
            d,
            [0, d === "block" ? 1.815 : 1.85, -0.07],
            [0, 1, -0.55],
            [0.094, 0.07, 0.088],
            {
                lumpy: 0.1,
            },
        );
    },
    lowPony: (m, d) => {
        shell(m, d, { pole: 114, thick: 0.007 });
        const r = [0.015, 0.032, 0.038, 0.034, 0.025, 0.006];
        tail(m, {
            radius: r,
            section: locks(8),
            rings: d === "high" ? 9 : 4,
            sides: d === "high" ? 8 : 5,
        });
        tieOn(m, 0.03, 0.0185);
        return [strand(NAPE_TIE, [0, -0.35, -1], 0.33, r, TAIL_STIFF)];
    },
    highPony: (m, d) => {
        shell(m, d, { pole: 48, thick: 0.007 });
        const r = [0.017, 0.037, 0.045, 0.041, 0.029, 0.006];
        tail(m, {
            radius: r,
            section: locks(8),
            rings: d === "high" ? 10 : 5,
            sides: d === "high" ? 8 : 5,
        });
        tieOn(m, 0.03, 0.021);
        return [strand(CROWN_TIE, [0, 0.35, -1], 0.4, r, TAIL_STIFF)];
    },
    curlyPony: (m, d) => {
        shell(m, d, { pole: 48, thick: 0.008, streaks: 0.13 });
        const r = [0.018, 0.052, 0.062, 0.058, 0.046, 0.016];
        tail(m, {
            radius: r,
            section: (t, turn) => {
                const s = speck(Math.round(t * 11), Math.round(turn * 3));
                return [1 + 0.16 * s, 1 + 0.17 * s];
            },
            rings: d === "high" ? 9 : 4,
            sides: d === "high" ? 9 : 5,
        });
        tieOn(m, 0.02, 0.022);
        return [
            strand(
                CROWN_TIE,
                [0, 0.25, -1],
                0.27,
                r,
                [1, 0.5, 0.2, 0.08, 0.03, 0],
            ),
        ];
    },
    bubblePony: (m, d) => {
        shell(m, d, { pole: 48, thick: 0.007 });
        const n = 5;
        const size = (t: number) => {
            const x = Math.min(t * n, n - 1e-6);
            const f = x - Math.floor(x);
            const last = t > (n - 1) / n;
            return (
                mix(0.036, 0.024, t) *
                (last
                    ? Math.sqrt(1 - f) * 0.8 + 0.1
                    : 0.3 +
                      0.7 * Math.sin(Math.PI * Math.min(Math.max(f, 0), 1)))
            );
        };
        const near = d === "high";
        tail(m, {
            radius: [1, 1],
            section: (t, turn) => [size(t), locks(8)(t, turn)[1]],
            rings: near ? n * 5 : n * 2,
            sides: near ? 8 : 5,
        });
        if (near)
            for (let i = 0; i < n; i++)
                tieOn(m, i / n - (i ? 0.02 : 0), 0.0165 - 0.0012 * i);
        return [
            strand(
                CROWN_TIE,
                [0, 0.3, -1],
                0.38,
                [0.02, 0.03, 0.03, 0.028, 0.026, 0.01],
                BRAID_STIFF,
            ),
        ];
    },
    braid: (m, d) => {
        shell(m, d, { pole: 122, thick: 0.007 });
        // plaited from the crown down the back of the head
        const path = overScalp(
            [
                [180, 84],
                [180, 55],
                [180, 25],
                [180, -4],
                [180, -28],
                [180, -44],
            ],
            0.012,
        );
        if (d !== "block")
            fixedTube(
                m,
                path,
                outOfHead,
                (t) => 0.012 + 0.012 * smooth(0, 0.4, t),
                d === "high" ? plait(8) : locks(4),
                d === "high" ? 24 : 5,
                d === "high" ? 6 : 4,
            );
        braidTail(m, d);
        return [
            strand(
                [0, 1.628, -0.084],
                [0, -1, -0.3],
                0.31,
                BRAID_R,
                BRAID_STIFF,
            ),
        ];
    },
    twinBraids: (m, d) => {
        shell(m, d, { pole: 0, thick: 0.007, part: 0, through: true });
        const r = BRAID_R.map((x) => x * 0.85);
        const near = d === "high";
        [1, -1].forEach((s, i) => {
            const path = overScalp(
                [
                    [20 * s, 44],
                    [58 * s, 50],
                    [105 * s, 40],
                    [138 * s, 12],
                    [147 * s, -22],
                    [150 * s, -42],
                ],
                0.01,
            );
            if (d !== "block")
                fixedTube(
                    m,
                    path,
                    outOfHead,
                    (t) => 0.011 + 0.008 * smooth(0, 0.35, t),
                    near ? plait(9) : locks(4),
                    near ? 27 : 5,
                    near ? 6 : 4,
                );
            braidTail(m, d, i, r);
        });
        return [1, -1].map((s) =>
            strand(
                [0.037 * s, 1.628, -0.07],
                [0.1 * s, -1, -0.35],
                0.28,
                r,
                BRAID_STIFF,
            ),
        );
    },
    boxBraids: (m, d) => {
        shell(m, d, { pole: 50, thick: 0.007, streaks: 0.2 });
        bundle(m, d, 13, 0.0066, [0.015, 0.03, 0.038, 0.042, 0.042, 0.038]);
        tieOn(m, 0.02, 0.023);
        return [
            strand(
                CROWN_TIE,
                [0, 0.3, -1],
                0.43,
                [0.02, 0.034, 0.042, 0.046, 0.046, 0.042],
                TAIL_STIFF,
            ),
        ];
    },
    locs: (m, d) => {
        shell(m, d, {
            pole: 112,
            thick: 0.009,
            streaks: 0.2,
            more: () => 0.002,
        });
        bundle(m, d, 11, 0.0085, [0.015, 0.032, 0.04, 0.043, 0.042, 0.038]);
        tieOn(m, 0.03, 0.025);
        return [
            strand(
                [0, 1.64, -0.08],
                [0, -0.35, -1],
                0.33,
                [0.02, 0.036, 0.044, 0.047, 0.046, 0.042],
                TAIL_STIFF,
            ),
        ];
    },
    halfUp: (m, d) => {
        shell(m, d, { pole: 44, thick: 0.01, line: LOOSE, drapes: true });
        ball(
            m,
            d,
            [0, d === "block" ? 1.78 : 1.785, -0.092],
            [0, 0.5, -1],
            [0.038, 0.028, 0.038],
            { swirl: 0.8 },
        );
        sheet(m, d, STRAIGHT);
        return [looseStrand(0.25)];
    },
    loose: (m, d) => {
        shell(m, d, {
            pole: 14,
            thick: 0.012,
            line: LOOSE,
            drapes: true,
            part: 0,
            more: (_, inward) => 0.004 * smooth(0.1, 0.5, inward),
        });
        sheet(m, d, STRAIGHT);
        return [looseStrand(0.29)];
    },
    wavy: (m, d) => {
        shell(m, d, {
            pole: 14,
            thick: 0.014,
            line: LOOSE,
            drapes: true,
            part: -22,
            more: (p, inward) =>
                0.005 * smooth(0.1, 0.5, inward) +
                overNape(p, 0.009) +
                // the waves start below the eyes
                0.006 *
                    smooth(1.7, 1.64, p[1]) *
                    (1 + Math.sin((1.7 - p[1]) * 75)),
            streaks: 0.12,
        });
        sheet(
            m,
            d,
            {
                wide: [0.08, 0.09, 0.097, 0.094, 0.08, 0.05],
                wrap: [0.05, 0.044, 0.022, 0.01, 0.005, 0.002],
                deep: [0.008, 0.014, 0.021, 0.02, 0.016, 0.006],
            },
            { waves: 2.5, wavy: 0.012, ends: 0.06 },
        );
        return [looseStrand(0.3, [0.006, 0.012, 0.022, 0.024, 0.021, 0.015])];
    },
    curlyDown: (m, d) => {
        shell(m, d, {
            pole: 12,
            thick: 0.018,
            line: LOOSE,
            drapes: true,
            more: (p, inward) =>
                smooth(0, 0.15, inward) *
                (0.012 +
                    0.016 * smooth(1.76, 1.66, p[1]) +
                    overNape(p, 0.01) +
                    (d === "high" ? 0.011 : 0.004) * rough(p)),
            streaks: 0.2,
        });
        sheet(
            m,
            d,
            {
                wide: [0.09, 0.106, 0.12, 0.116, 0.1, 0.066],
                wrap: [0.05, 0.044, 0.026, 0.014, 0.008, 0.004],
                deep: [0.012, 0.024, 0.036, 0.036, 0.03, 0.014],
            },
            { curly: 0.2, ends: 0.05 },
        );
        return [
            looseStrand(
                0.24,
                [0.008, 0.02, 0.034, 0.036, 0.03, 0.02],
                [1, 0.66, 0.32, 0.14, 0.05, 0.02],
            ),
        ];
    },
    braidsDown: (m, d) => {
        shell(m, d, {
            pole: 14,
            thick: 0.011,
            line: LOOSE,
            drapes: true,
            part: 0,
            more: ridges(d),
            streaks: 0.22,
        });
        ropes(m, d, ROPES, 17, 0.0088, 1);
        return [looseStrand(0.4, [0.014, 0.018, 0.018, 0.018, 0.017, 0.015])];
    },
    locsDown: (m, d) => {
        shell(m, d, {
            pole: 14,
            thick: 0.014,
            line: LOOSE,
            drapes: true,
            more: ridges(d),
            streaks: 0.24,
        });
        ropes(m, d, ROPES, 13, 0.0122);
        return [looseStrand(0.3, [0.016, 0.021, 0.021, 0.021, 0.02, 0.018])];
    },
    shoulderCut: (m, d) => {
        shell(m, d, {
            pole: 14,
            thick: 0.014,
            line: LOOSE,
            drapes: true,
            part: 30,
            more: (p, inward) =>
                0.005 * smooth(0.1, 0.5, inward) + overNape(p, 0.01),
        });
        // cut straight, so it stays wide to the ends
        sheet(
            m,
            d,
            {
                wide: [0.08, 0.088, 0.094, 0.097, 0.096, 0.09],
                wrap: [0.05, 0.05, 0.046, 0.04, 0.034, 0.03],
                deep: [0.006, 0.01, 0.016, 0.018, 0.018, 0.01],
            },
            { ends: 0.015 },
        );
        return [
            looseStrand(
                0.165,
                [0.004, 0.008, 0.014, 0.018, 0.018, 0.014],
                [1, 0.6, 0.26, 0.09, 0.02, 0],
            ),
        ];
    },
};

/** How braids and locs hang down the back. */
const ROPES: Fall = {
    wide: [0.08, 0.09, 0.091, 0.087, 0.082, 0.076],
    wrap: [0.05, 0.044, 0.022, 0.01, 0.006, 0.004],
    deep: [0.01, 0.012, 0.012, 0.011, 0.01, 0.009],
};
/** Side by side braids or locs over the scalp: ridges running to the crown. */
const ridges = (d: HairDetail) => (p: Vec3, inward: number) =>
    d === "high"
        ? 0.0035 *
          smooth(0.9, 0.6, inward) *
          (1 + Math.cos(Math.atan2(p[0], p[2]) * 13))
        : 0;

function looseStrand(
    length: number,
    radius: readonly number[] = [0.012, 0.018, 0.02, 0.02, 0.018, 0.014],
    stiff: readonly number[] = LOOSE_STIFF,
): StrandSpec {
    return strand([0, 1.65, -0.084], [0, -1, -0.12], length, radius, stiff);
}

/** On the block head what hangs starts farther out, behind the box. */
const BLOCK_OUT: Vec3 = [0, -0.012, -0.03];

const built = new Map<string, HairShape>();

/** `style` at `detail`: built once, the same for everyone who wears it. */
export function hairShape(style: HairStyle, detail: HairDetail): HairShape {
    const key = `${style}|${detail}`;
    let shape = built.get(key);
    if (!shape) {
        const m = new HairMesh();
        let strands = BUILD[style](m, detail) || [];
        if (detail === "block")
            strands = strands.map((s) => ({
                ...s,
                rest: s.rest.map((p) => add(p, BLOCK_OUT)),
            }));
        shape = { data: new Float32Array(m.data), strands };
        built.set(key, shape);
    }
    return shape;
}
