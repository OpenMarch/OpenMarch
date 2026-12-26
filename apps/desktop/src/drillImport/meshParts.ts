/**
 * Small pieces the round generated prop models share: the cylinder (`pictureCylinderGlb.ts`) and
 * the shapes (`drillPropGeometry.ts`). Changing one changes both models' bytes, and so their
 * stored hashes.
 */
import type { TriangleMesh } from "./pictureBoxGlb";

/** `v`, or `min` when `v` is smaller or not a finite number, so no corner or normal is NaN */
export const atLeast = (v: number, min: number) =>
    Number.isFinite(v) ? Math.max(v, min) : min;

/** Steps round a round shape: enough to look round at a prop's size, divisible by four */
export const SEGMENTS = 40;

/**
 * The point at share `u` of the way round an ellipse of half-widths `rx`, `rz` (0 and 1 at the
 * back, ¼ on the audience's left, ½ at the front)
 */
export const rim = (u: number, rx: number, rz: number): [number, number] => {
    const a = 2 * Math.PI * u;
    return [-rx * Math.sin(a), -rz * Math.cos(a)];
};

/** `b` appended to `a`, its indices moved past `a`'s corners */
export function joined(a: TriangleMesh, b: TriangleMesh): TriangleMesh {
    const offset = a.positions.length;
    return {
        positions: [...a.positions, ...b.positions],
        normals: [...a.normals, ...b.normals],
        uvs: [...a.uvs, ...b.uvs],
        indices: [...a.indices, ...b.indices.map((i) => i + offset)],
    };
}
