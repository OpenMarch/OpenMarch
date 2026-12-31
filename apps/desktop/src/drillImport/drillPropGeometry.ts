/**
 * The shapes a drill prop is drawn as beyond the box and the cylinder (`drillPropShapes.ts`
 * `GeneratedPropShape`): each a small pure function writing triangles of our own, then a GLB by
 * hand as the box is (`pictureBoxGlb.ts`). Nothing here comes from the source application but
 * which shape an id is.
 *
 * Every shape is in the stored model's axes: meters, +Y up, the origin on the ground at the middle
 * of its footprint, the front toward the audience (+Z). It fills the box of the prop's width (x),
 * height (y) and depth (z) exactly; a size that is too small or not a number is the least one, so
 * no corner or normal is NaN. Every shape is a solid: what shows through a picture's see-through
 * parts is the prop's own color (`drillPropPictures.ts` fills the picture with it first), and the
 * rest of the body is that color, else gray. Where the picture goes:
 *
 * - `disc` (a standing circle): on its front and back, cut to the circle; the back reads mirrored,
 *   as the box's does. The rim is plain.
 * - `sphere`: wrapped once round as a world map is (latitude and longitude): its middle at the front, its left on the
 *   audience's left, its ends meeting at the back, its top at the top.
 * - `dome` (a half sphere on a flat base): wrapped the same way over the dome, its bottom edge at
 *   the base; the base is plain.
 * - `cone`: wrapped once round its side as the cylinder's, its top at the point.
 * - `pyramid3`, `pyramid4`: on each sloping face, its top at the point. The three-sided one stands
 *   on a triangle with one edge along the front.
 * - `prism` (standing on its triangle, one side along the front): on each of its three sides.
 * - `lyingPrism` (lying on a side, its ridge running across the width): on its front and back
 *   slopes, their tops at the ridge.
 * - `tube` (an upright hollow cylinder): wrapped round its outside; the inside and rims are plain.
 * - `ramp`: on its slope, its top at the high edge.
 * - `stairs`: over the treads and risers as one sheet, its top at the top step. Each riser is about
 *   {@link STAIR_RISE_M} (7 in).
 *
 * The ramp rises toward the back (away from the audience) at angle 0, an inference
 * (`SLOPE_RISES_TOWARD` in `drillPropShapes.ts`). The stairs rise along their longer side (the
 * depth on a tie), the same way when that is the depth and toward `STAIRS_RISE_TOWARD` when it is
 * the width, also an inference.
 */
import { MIN_PROP_HEIGHT } from "@/view3d/core/props/propBlocks";
import {
    MIN_PROP_DEPTH_M,
    SLOPE_RISES_TOWARD,
    STAIRS_RISE_TOWARD,
    type GeneratedPropShape,
} from "./drillPropShapes";
import {
    pictureModelGlb,
    plainModelGlb,
    type PictureBoxInput,
    type RgbColor,
    type TriangleMesh,
    type Vec2,
    type Vec3,
} from "./pictureBoxGlb";
import { atLeast, joined, rim, SEGMENTS } from "./meshParts";

/** Rings from a sphere's top to its bottom */
const RINGS = SEGMENTS / 2;
/** A tube's wall, as a share of its radius: our own choice */
export const TUBE_WALL = 0.15;
/** A stair's rise, in meters: about 7 in */
export const STAIR_RISE_M = 0.1778;
/** The most steps a staircase is drawn with, however tall */
const MAX_STAIRS = 100;

/** A shape's size, in meters: width along x, depth along z, height along y */
export interface ShapeSize {
    width: number;
    depth: number;
    height: number;
}

export interface ShapeMeshes {
    /** Wears the picture */
    pictured: TriangleMesh;
    /** The rest of the body */
    plain: TriangleMesh;
}

/** Builds a mesh, turning each triangle to face the way its corners' normals point */
class Mesh {
    readonly mesh: TriangleMesh = {
        positions: [],
        normals: [],
        uvs: [],
        indices: [],
    };

    /** A corner; returns its index */
    corner(at: Vec3, normal: Vec3, uv: Vec2 = [0, 0]): number {
        const length = Math.hypot(...normal) || 1;
        this.mesh.positions.push(at);
        this.mesh.normals.push(normal.map((n) => n / length) as Vec3);
        this.mesh.uvs.push(uv);
        return this.mesh.positions.length - 1;
    }

    /** A triangle, counter-clockwise seen from where its normals point, as glTF's front faces are */
    triangle(a: number, b: number, c: number) {
        const { positions: p, normals: n } = this.mesh;
        const [pa, pb, pc] = [p[a]!, p[b]!, p[c]!];
        const u = pb.map((v, i) => v - pa[i]!);
        const v = pc.map((w, i) => w - pa[i]!);
        const cross = [
            u[1]! * v[2]! - u[2]! * v[1]!,
            u[2]! * v[0]! - u[0]! * v[2]!,
            u[0]! * v[1]! - u[1]! * v[0]!,
        ];
        const facing = [0, 1, 2].reduce(
            (sum, i) => sum + cross[i]! * (n[a]![i]! + n[b]![i]! + n[c]![i]!),
            0,
        );
        this.mesh.indices.push(...(facing >= 0 ? [a, b, c] : [a, c, b]));
    }

    /** A flat face of corners going round it, as a fan from the first, all with `normal` */
    face(corners: Vec3[], normal: Vec3, uvs?: Vec2[]) {
        const at = corners.map((c, i) => this.corner(c, normal, uvs?.[i]));
        for (let i = 1; i + 1 < at.length; i++)
            this.triangle(at[0]!, at[i]!, at[i + 1]!);
    }

    /**
     * A strip between two rows of corners, each a list of [position, normal, uv], joined pairwise
     * into quads
     */
    strip(top: [Vec3, Vec3, Vec2][], bottom: [Vec3, Vec3, Vec2][]) {
        const t = top.map(([p, n, uv]) => this.corner(p, n, uv));
        const b = bottom.map(([p, n, uv]) => this.corner(p, n, uv));
        for (let k = 0; k + 1 < t.length; k++) {
            this.triangle(t[k]!, b[k]!, b[k + 1]!);
            this.triangle(t[k]!, b[k + 1]!, t[k + 1]!);
        }
    }
}

/** The normal of the flat face through `a`, `b`, `c`, pointing away from `inside` */
function faceNormal(a: Vec3, b: Vec3, c: Vec3, inside: Vec3): Vec3 {
    const u = b.map((v, i) => v - a[i]!);
    const v = c.map((w, i) => w - a[i]!);
    const n: Vec3 = [
        u[1]! * v[2]! - u[2]! * v[1]!,
        u[2]! * v[0]! - u[0]! * v[2]!,
        u[0]! * v[1]! - u[1]! * v[0]!,
    ];
    const out = n.reduce((sum, x, i) => sum + x * (a[i]! - inside[i]!), 0);
    return out < 0 ? (n.map((x) => -x) as Vec3) : n;
}

/** A flat ellipse at height `y` facing up or down, plain */
function cap(m: Mesh, rx: number, rz: number, y: number, up: boolean) {
    const normal: Vec3 = [0, up ? 1 : -1, 0];
    const center = m.corner([0, y, 0], normal);
    const ring = Array.from({ length: SEGMENTS }, (_, k) => {
        const [x, z] = rim(k / SEGMENTS, rx, rz);
        return m.corner([x, y, z], normal);
    });
    for (let k = 0; k < SEGMENTS; k++)
        m.triangle(center, ring[k]!, ring[(k + 1) % SEGMENTS]!);
}

/** A flat ring at height `y` between two ellipses, facing up or down, plain */
function ring(
    m: Mesh,
    outer: [number, number],
    inner: [number, number],
    y: number,
    up: boolean,
) {
    const normal: Vec3 = [0, up ? 1 : -1, 0];
    const row = ([rx, rz]: [number, number]) =>
        Array.from({ length: SEGMENTS + 1 }, (_, k) => {
            const [x, z] = rim(k / SEGMENTS, rx, rz);
            return [[x, y, z], normal, [0, 0]] as [Vec3, Vec3, Vec2];
        });
    m.strip(row(outer), row(inner));
}

/**
 * The side of an upright elliptic cylinder from the ground to `y`, normals out (or in, for a
 * tube's inside), wearing the picture wrapped once round when `pictured`
 */
function wall(
    m: Mesh,
    rx: number,
    rz: number,
    y: number,
    pictured: boolean,
    inward = false,
) {
    const s = inward ? -1 : 1;
    const row = (height: number, v: number) =>
        Array.from({ length: SEGMENTS + 1 }, (_, k) => {
            const u = k / SEGMENTS;
            const [x, z] = rim(u, rx, rz);
            const normal: Vec3 = [(s * x) / (rx * rx), 0, (s * z) / (rz * rz)];
            return [[x, height, z], normal, pictured ? [u, v] : [0, 0]] as [
                Vec3,
                Vec3,
                Vec2,
            ];
        });
    m.strip(row(y, 0), row(0, 1));
}

/**
 * Part of an ellipsoid of half-widths `rx`, `ry`, `rz` around (0, `cy`, 0), from its top down to
 * the polar angle `last` (π the whole of it, π/2 the top half), wearing the picture from its top
 * (v 0) to the angle `last` (v 1)
 */
function ellipsoid(
    m: Mesh,
    rx: number,
    ry: number,
    rz: number,
    cy: number,
    last: number,
) {
    const rings = last >= Math.PI ? RINGS : RINGS / 2;
    const point = (u: number, v: number): [Vec3, Vec3, Vec2] => {
        const theta = v * last;
        const [sx, sz] = rim(u, Math.sin(theta), Math.sin(theta));
        const cos = Math.cos(theta);
        const at: Vec3 = [rx * sx, cy + ry * cos, rz * sz];
        // Straight out from the middle, across the ellipsoid; at a pole, straight up or down
        const normal: Vec3 =
            Math.abs(Math.sin(theta)) < 1e-9
                ? [0, Math.sign(cos), 0]
                : [sx / rx, cos / ry, sz / rz];
        return [at, normal, [u, v]];
    };
    for (let j = 0; j < rings; j++) {
        const top = Array.from({ length: SEGMENTS + 1 }, (_, k) =>
            point(k / SEGMENTS, j / rings),
        );
        const bottom = Array.from({ length: SEGMENTS + 1 }, (_, k) =>
            point(k / SEGMENTS, (j + 1) / rings),
        );
        const atPole = j === 0 || (j === rings - 1 && last >= Math.PI);
        if (!atPole) {
            m.strip(top, bottom);
            continue;
        }
        // At a pole a row's corners meet: one triangle per step, its pole corner midway
        const pole = j === 0 ? top : bottom;
        const other = j === 0 ? bottom : top;
        for (let k = 0; k < SEGMENTS; k++) {
            const [at, normal] = pole[k]!;
            const tip = m.corner(at, normal, [
                (k + 0.5) / SEGMENTS,
                pole[k]![2][1],
            ]);
            const a = m.corner(...other[k]!);
            const b = m.corner(...other[k + 1]!);
            m.triangle(tip, a, b);
        }
    }
}

/** The picture over a triangle seen from outside: its top at `apex`, its bottom along the base */
const TRIANGLE_UVS: Vec2[] = [
    [0.5, 0],
    [0, 1],
    [1, 1],
];
/** The picture over a rectangle seen from outside: top left, top right, bottom right, bottom left */
const RECTANGLE_UVS: Vec2[] = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
];

/**
 * A triangle's corners on the ground within ±x, ±z: an edge along the front, its third corner at
 * the back
 */
const groundTriangle = (x: number, z: number): Vec3[] => [
    [-x, 0, z],
    [x, 0, z],
    [0, 0, -z],
];

function disc({ width, depth, height }: ShapeSize): ShapeMeshes {
    const rx = width / 2;
    const ry = height / 2;
    const z = depth / 2;
    const pictured = new Mesh();
    const plain = new Mesh();
    for (const side of [1, -1]) {
        const normal: Vec3 = [0, 0, side];
        // The picture's top at the top; the back's, by x as the front's, reads mirrored
        const uvOf = (x: number, y: number): Vec2 => [
            (x / rx + 1) / 2,
            (1 - (y - ry) / ry) / 2,
        ];
        const center = pictured.corner([0, ry, side * z], normal, [0.5, 0.5]);
        const around = Array.from({ length: SEGMENTS }, (_, k) => {
            const a = (2 * Math.PI * k) / SEGMENTS;
            const x = rx * Math.cos(a);
            const y = ry + ry * Math.sin(a);
            return pictured.corner([x, y, side * z], normal, uvOf(x, y));
        });
        for (let k = 0; k < SEGMENTS; k++)
            pictured.triangle(center, around[k]!, around[(k + 1) % SEGMENTS]!);
    }
    const row = (side: number) =>
        Array.from({ length: SEGMENTS + 1 }, (_, k) => {
            const a = (2 * Math.PI * k) / SEGMENTS;
            const x = rx * Math.cos(a);
            const y = ry * Math.sin(a);
            return [
                [x, ry + y, side * z],
                [x / (rx * rx), y / (ry * ry), 0],
                [0, 0],
            ] as [Vec3, Vec3, Vec2];
        });
    plain.strip(row(1), row(-1));
    return { pictured: pictured.mesh, plain: plain.mesh };
}

function sphere({ width, depth, height }: ShapeSize): ShapeMeshes {
    const pictured = new Mesh();
    ellipsoid(pictured, width / 2, height / 2, depth / 2, height / 2, Math.PI);
    return { pictured: pictured.mesh, plain: new Mesh().mesh };
}

function dome({ width, depth, height }: ShapeSize): ShapeMeshes {
    const pictured = new Mesh();
    const plain = new Mesh();
    ellipsoid(pictured, width / 2, height, depth / 2, 0, Math.PI / 2);
    cap(plain, width / 2, depth / 2, 0, false);
    return { pictured: pictured.mesh, plain: plain.mesh };
}

function cone({ width, depth, height }: ShapeSize): ShapeMeshes {
    const rx = width / 2;
    const rz = depth / 2;
    const pictured = new Mesh();
    const plain = new Mesh();
    /** Out from the side at share `u` round: across the ellipse, tipped up by the slope */
    const normal = (u: number): Vec3 => {
        const [x, z] = rim(u, rx, rz);
        return [x / (rx * rx), 1 / height, z / (rz * rz)];
    };
    for (let k = 0; k < SEGMENTS; k++) {
        const [u0, u1] = [k / SEGMENTS, (k + 1) / SEGMENTS];
        const [x0, z0] = rim(u0, rx, rz);
        const [x1, z1] = rim(u1, rx, rz);
        const mid = (u0 + u1) / 2;
        const tip = pictured.corner([0, height, 0], normal(mid), [mid, 0]);
        const a = pictured.corner([x0, 0, z0], normal(u0), [u0, 1]);
        const b = pictured.corner([x1, 0, z1], normal(u1), [u1, 1]);
        pictured.triangle(tip, a, b);
    }
    cap(plain, rx, rz, 0, false);
    return { pictured: pictured.mesh, plain: plain.mesh };
}

/** A pyramid on `base` (corners going round it, on the ground) with its point at `apex` */
function pyramidOn(base: Vec3[], apex: Vec3): ShapeMeshes {
    const pictured = new Mesh();
    const plain = new Mesh();
    const inside: Vec3 = [apex[0], apex[1] / 4, apex[2]];
    base.forEach((a, i) => {
        const b = base[(i + 1) % base.length]!;
        // Seen from outside: the left base corner, then the right
        const n = faceNormal(apex, a, b, inside);
        const leftFirst = (b[0] - a[0]) * n[2] - (b[2] - a[2]) * n[0] > 0;
        const [left, right] = leftFirst ? [a, b] : [b, a];
        pictured.face([apex, left, right], n, TRIANGLE_UVS);
    });
    plain.face(base, [0, -1, 0]);
    return { pictured: pictured.mesh, plain: plain.mesh };
}

function pyramid3({ width, depth, height }: ShapeSize): ShapeMeshes {
    const z = depth / 2;
    // The point above the base triangle's middle
    return pyramidOn(groundTriangle(width / 2, z), [0, height, z / 3]);
}

function pyramid4({ width, depth, height }: ShapeSize): ShapeMeshes {
    const [x, z] = [width / 2, depth / 2];
    return pyramidOn(
        [
            [-x, 0, z],
            [x, 0, z],
            [x, 0, -z],
            [-x, 0, -z],
        ],
        [0, height, 0],
    );
}

/** `corners` lifted to height `y` */
const lifted = (corners: Vec3[], y: number): Vec3[] =>
    corners.map(([x, , z]) => [x, y, z]);

/** A wall from `a` to `b` on the ground up to `y`, its picture the right way up from outside */
function upright(m: Mesh, a: Vec3, b: Vec3, y: number, inside: Vec3) {
    const n = faceNormal(a, b, [a[0], y, a[2]], inside);
    const leftFirst = (b[0] - a[0]) * n[2] - (b[2] - a[2]) * n[0] > 0;
    const [left, right] = leftFirst ? [a, b] : [b, a];
    m.face(
        [[left[0], y, left[2]], [right[0], y, right[2]], right, left],
        n,
        RECTANGLE_UVS,
    );
}

function prism({ width, depth, height }: ShapeSize): ShapeMeshes {
    const base = groundTriangle(width / 2, depth / 2);
    const pictured = new Mesh();
    const plain = new Mesh();
    const inside: Vec3 = [0, height / 2, depth / 6];
    base.forEach((a, i) =>
        upright(pictured, a, base[(i + 1) % 3]!, height, inside),
    );
    plain.face(lifted(base, height), [0, 1, 0]);
    plain.face(base, [0, -1, 0]);
    return { pictured: pictured.mesh, plain: plain.mesh };
}

function lyingPrism({ width, depth, height }: ShapeSize): ShapeMeshes {
    const [x, z] = [width / 2, depth / 2];
    const pictured = new Mesh();
    const plain = new Mesh();
    const inside: Vec3 = [0, height / 3, 0];
    for (const side of [1, -1]) {
        // A slope from the ridge down to the front (or back) edge, its top at the ridge, read
        // from outside: the front's left at -x, the back's at +x
        const n = faceNormal(
            [-x, height, 0],
            [x, height, 0],
            [x, 0, side * z],
            inside,
        );
        const [l, r] = side > 0 ? [-x, x] : [x, -x];
        pictured.face(
            [
                [l, height, 0],
                [r, height, 0],
                [r, 0, side * z],
                [l, 0, side * z],
            ],
            n,
            RECTANGLE_UVS,
        );
        plain.face(
            [
                [side * x, 0, z],
                [side * x, height, 0],
                [side * x, 0, -z],
            ],
            [side, 0, 0],
        );
    }
    plain.face(
        [
            [-x, 0, z],
            [x, 0, z],
            [x, 0, -z],
            [-x, 0, -z],
        ],
        [0, -1, 0],
    );
    return { pictured: pictured.mesh, plain: plain.mesh };
}

function tube({ width, depth, height }: ShapeSize): ShapeMeshes {
    const outer: [number, number] = [width / 2, depth / 2];
    const inner: [number, number] = [
        outer[0] * (1 - TUBE_WALL),
        outer[1] * (1 - TUBE_WALL),
    ];
    const pictured = new Mesh();
    const plain = new Mesh();
    wall(pictured, ...outer, height, true);
    wall(plain, ...inner, height, false, true);
    ring(plain, outer, inner, height, true);
    ring(plain, outer, inner, 0, false);
    return { pictured: pictured.mesh, plain: plain.mesh };
}

/** `meshes` with z turned round (front for back), as the slope's direction asks */
function mirroredZ({ pictured, plain }: ShapeMeshes): ShapeMeshes {
    const flip = (mesh: TriangleMesh): TriangleMesh => {
        const indices: number[] = [];
        for (let i = 0; i < mesh.indices.length; i += 3)
            indices.push(
                mesh.indices[i]!,
                mesh.indices[i + 2]!,
                mesh.indices[i + 1]!,
            );
        return {
            positions: mesh.positions.map(([x, y, z]) => [x, y, -z]),
            normals: mesh.normals.map(([x, y, z]) => [x, y, -z]),
            uvs: mesh.uvs,
            indices,
        };
    };
    return { pictured: flip(pictured), plain: flip(plain) };
}

/** A shape built rising toward the back, turned round when slopes rise toward the front */
const rising = (meshes: ShapeMeshes): ShapeMeshes =>
    SLOPE_RISES_TOWARD === "back" ? meshes : mirroredZ(meshes);

function ramp({ width, depth, height }: ShapeSize): ShapeMeshes {
    const [x, z, y] = [width / 2, depth / 2, height];
    const pictured = new Mesh();
    const plain = new Mesh();
    // Low at the front, high at the back; the picture's top at the high edge
    pictured.face(
        [
            [-x, y, -z],
            [x, y, -z],
            [x, 0, z],
            [-x, 0, z],
        ],
        [0, 2 * z, y],
        RECTANGLE_UVS,
    );
    plain.face(
        [
            [x, y, -z],
            [-x, y, -z],
            [-x, 0, -z],
            [x, 0, -z],
        ],
        [0, 0, -1],
    );
    for (const side of [1, -1])
        plain.face(
            [
                [side * x, 0, z],
                [side * x, y, -z],
                [side * x, 0, -z],
            ],
            [side, 0, 0],
        );
    plain.face(
        [
            [-x, 0, z],
            [x, 0, z],
            [x, 0, -z],
            [-x, 0, -z],
        ],
        [0, -1, 0],
    );
    return rising({ pictured: pictured.mesh, plain: plain.mesh });
}

/** How many steps a staircase `height` meters tall has: one per {@link STAIR_RISE_M}, at least one */
export const stairCount = (height: number) =>
    Number.isFinite(height)
        ? Math.min(MAX_STAIRS, Math.max(1, Math.round(height / STAIR_RISE_M)))
        : 1;

/**
 * A shape built rising toward the back, turned a quarter round about the vertical so it rises
 * along the width instead, toward {@link STAIRS_RISE_TOWARD}
 */
function risingAlongWidth({ pictured, plain }: ShapeMeshes): ShapeMeshes {
    // A pure turn, so the faces keep their winding
    const toward = STAIRS_RISE_TOWARD === "right" ? 1 : -1;
    const at = ([x, y, z]: Vec3): Vec3 => [-toward * z, y, toward * x];
    const turn = (mesh: TriangleMesh): TriangleMesh => ({
        ...mesh,
        positions: mesh.positions.map(at),
        normals: mesh.normals.map(at),
    });
    return { pictured: turn(pictured), plain: turn(plain) };
}

function stairs({ width, depth, height }: ShapeSize): ShapeMeshes {
    // The stairs rise along the longer side (a tie keeps the depth), the treads span the shorter
    const alongWidth = width > depth;
    const [span, run] = alongWidth ? [depth, width] : [width, depth];
    const [x, z, n] = [span / 2, run / 2, stairCount(height)];
    const [rise, tread] = [height / n, run / n];
    const pictured = new Mesh();
    const plain = new Mesh();
    // The picture runs up the risers and treads: v 1 at the front's foot, 0 at the top's back
    const path = height + run;
    const v = (walked: number) => 1 - walked / path;
    for (let i = 0; i < n; i++) {
        const front = z - i * tread;
        const back = front - tread;
        const [low, high] = [i * rise, (i + 1) * rise];
        const walked = i * (rise + tread);
        const [vLow, vHigh, vBack] = [
            v(walked),
            v(walked + rise),
            v(walked + rise + tread),
        ];
        pictured.face(
            [
                [-x, high, front],
                [x, high, front],
                [x, low, front],
                [-x, low, front],
            ],
            [0, 0, 1],
            [
                [0, vHigh],
                [1, vHigh],
                [1, vLow],
                [0, vLow],
            ],
        );
        pictured.face(
            [
                [-x, high, back],
                [x, high, back],
                [x, high, front],
                [-x, high, front],
            ],
            [0, 1, 0],
            [
                [0, vBack],
                [1, vBack],
                [1, vHigh],
                [0, vHigh],
            ],
        );
        for (const side of [1, -1])
            plain.face(
                [
                    [side * x, high, front],
                    [side * x, high, back],
                    [side * x, 0, back],
                    [side * x, 0, front],
                ],
                [side, 0, 0],
            );
    }
    plain.face(
        [
            [x, height, -z],
            [-x, height, -z],
            [-x, 0, -z],
            [x, 0, -z],
        ],
        [0, 0, -1],
    );
    plain.face(
        [
            [-x, 0, z],
            [x, 0, z],
            [x, 0, -z],
            [-x, 0, -z],
        ],
        [0, -1, 0],
    );
    const meshes = { pictured: pictured.mesh, plain: plain.mesh };
    return alongWidth ? risingAlongWidth(meshes) : rising(meshes);
}

const SHAPES: Readonly<
    Record<GeneratedPropShape, (size: ShapeSize) => ShapeMeshes>
> = {
    disc,
    sphere,
    dome,
    cone,
    pyramid3,
    pyramid4,
    prism,
    lyingPrism,
    tube,
    ramp,
    stairs,
};

/** `shape`'s triangles at `size`, never thinner than the least size (see the module comment) */
export function shapeMeshes(
    shape: GeneratedPropShape,
    size: ShapeSize,
): ShapeMeshes {
    return SHAPES[shape]({
        width: atLeast(size.width, MIN_PROP_DEPTH_M),
        depth: atLeast(size.depth, MIN_PROP_DEPTH_M),
        height: atLeast(size.height, MIN_PROP_HEIGHT),
    });
}

export interface ShapeModelInput extends ShapeSize {
    /** The picture it wears, already filled under its see-through parts; null for none */
    picture: PictureBoxInput["picture"] | null;
    /** The body's color, gray when left out */
    body?: RgbColor;
}

/** The GLB of `shape` at the input's size, wearing its picture where the module comment says */
export function shapeModelGlb(
    shape: GeneratedPropShape,
    input: ShapeModelInput,
): Uint8Array {
    const { pictured, plain } = shapeMeshes(shape, input);
    if (!input.picture)
        return plainModelGlb(joined(pictured, plain), input.body);
    return pictureModelGlb(pictured, plain, input.picture, {
        plainColor: input.body,
    });
}
