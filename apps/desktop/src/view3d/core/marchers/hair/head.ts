/**
 * The bare head the hair grows on, as a surface: measured off the om-pose
 * head (class 1.00, bind pose, the same on every body type), and the block
 * head of the low tier. Pure: no three.js.
 */
import type { Vec3 } from "../../instruments/mesh";

/** The head level by level, bottom to top: how far it reaches to a side, to the front and to the back (m). */
export interface HeadShape {
    y: readonly number[];
    side: readonly number[];
    front: readonly number[];
    back: readonly number[];
    /** How square a level's outline is: 2 an oval, more squarer. */
    square: number;
}

export const ROUND_HEAD: HeadShape = {
    y: [1.555, 1.605, 1.669, 1.734, 1.78, 1.797],
    side: [0.047, 0.083, 0.0945, 0.088, 0.053, 0.001],
    front: [0.083, 0.094, 0.0955, 0.086, 0.052, 0.001],
    back: [0.054, 0.063, 0.083, 0.0845, 0.058, 0.001],
    square: 2,
};
/** `BLOCK_BODY`'s head box (`render/instanced-marchers.js`). */
export const BLOCK_HEAD: HeadShape = {
    y: [1.545, 1.762, 1.767],
    side: [0.095, 0.095, 0.001],
    front: [0.1, 0.1, 0.001],
    back: [0.11, 0.11, 0.001],
    square: 9,
};

/** Inside the head, what its surface is measured from. */
export const HEAD_MIDDLE: Vec3 = [0, 1.69, 0];

/** How far out (x, y, z) is of `head`: 1 on its surface, less inside. */
export function headReach(
    head: HeadShape,
    x: number,
    y: number,
    z: number,
): number {
    const n = head.y.length;
    if (y >= head.y[n - 1]) return Infinity;
    let i = 0;
    while (i < n - 2 && y > head.y[i + 1]) i++;
    const t = Math.min(
        Math.max((y - head.y[i]) / (head.y[i + 1] - head.y[i]), 0),
        1,
    );
    const at = (r: readonly number[]) => r[i] + t * (r[i + 1] - r[i]);
    const a = Math.abs(x) / at(head.side);
    const b = Math.abs(z) / at(z > 0 ? head.front : head.back);
    return head.square === 2
        ? Math.sqrt(a * a + b * b)
        : (a ** head.square + b ** head.square) ** (1 / head.square);
}

/** Where the way `d` (a unit vector) out of {@link HEAD_MIDDLE} leaves `head`. */
export function headPoint(head: HeadShape, d: Vec3): Vec3 {
    const [cx, cy, cz] = HEAD_MIDDLE;
    let lo = 0;
    let hi = 0.25;
    for (let i = 0; i < 22; i++) {
        const r = (lo + hi) / 2;
        if (headReach(head, cx + d[0] * r, cy + d[1] * r, cz + d[2] * r) < 1)
            lo = r;
        else hi = r;
    }
    return [cx + d[0] * lo, cy + d[1] * lo, cz + d[2] * lo];
}
