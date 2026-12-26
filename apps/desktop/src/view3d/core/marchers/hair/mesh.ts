/**
 * The triangles hair is made of. A vertex is a place and a paint: either on
 * the head, in the body's frame at bind (class 1.00), or on a hanging strand,
 * as how far across it (x), how far toward the face (y) and how far down it
 * (z, 0 the root to 1 the tip), which the shader lays along the strand as it
 * swings. Faces are flat, so there are no normals: the shader takes them from
 * the faces as drawn. Pure: no three.js.
 */
import type { Vec3 } from "../../instruments/mesh";

/** Floats in a vertex: place (3), strand (−1 on the head), how it moves as the hair gets fuller (3), paint. */
export const HAIR_FLOATS = 8;

export interface HairVertex {
    at: Vec3;
    /** Where one more of the style's own fullness would take it. */
    grow: Vec3;
}

/** A hair tie's paint. Any other paint is a shade of the hair's color, 1 its own, or {@link scalp}. */
export const TIE = -1;
/** Hair the skin shows through, `share` (0 to 1) of it skin: a fade, a part. */
export const scalp = (share: number) => 2 + Math.min(Math.max(share, 0), 1);

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a: Vec3, b: Vec3, by = 1): Vec3 => [
    a[0] + b[0] * by,
    a[1] + b[1] * by,
    a[2] + b[2] * by,
];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
];
export const unit = (a: Vec3): Vec3 => {
    const l = Math.hypot(...a) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
};

/** A vertex `offset` from `middle`, which fuller hair pushes farther from it. */
export const around = (middle: Vec3, offset: Vec3): HairVertex => ({
    at: add(middle, offset),
    grow: offset,
});

export class HairMesh {
    /** {@link HAIR_FLOATS} a vertex, 3 vertices a triangle. */
    readonly data: number[] = [];

    get vertices(): number {
        return this.data.length / HAIR_FLOATS;
    }

    tri(
        a: HairVertex,
        b: HairVertex,
        c: HairVertex,
        paint: number,
        strand = -1,
    ): void {
        const n = cross(sub(b.at, a.at), sub(c.at, a.at));
        if (Math.hypot(...n) < 1e-10) return;
        for (const v of [a, b, c])
            this.data.push(...v.at, strand, ...v.grow, paint);
    }

    /**
     * Joins `rows` rows of `columns` vertices into faces, the last column to
     * the first when `closed`. `paint` colors the face between row `i` and
     * the next, column `k` and the next.
     */
    grid(
        rows: number,
        columns: number,
        vertex: (i: number, k: number) => HairVertex,
        paint: (i: number, k: number) => number,
        strand = -1,
        closed = true,
    ): void {
        const all = Array.from({ length: rows }, (_, i) =>
            Array.from({ length: columns }, (_, k) => vertex(i, k)),
        );
        for (let i = 0; i + 1 < rows; i++)
            for (let k = 0; k < (closed ? columns : columns - 1); k++) {
                const j = (k + 1) % columns;
                const c = paint(i, k);
                this.tri(all[i][k], all[i + 1][k], all[i + 1][j], c, strand);
                this.tri(all[i][k], all[i + 1][j], all[i][j], c, strand);
            }
    }
}

/** An even, repeatable number in −1 to 1 for whole numbers `i`, `k`. */
export function speck(i: number, k = 0): number {
    const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
    return (x - Math.floor(x)) * 2 - 1;
}
