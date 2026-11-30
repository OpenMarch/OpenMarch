/**
 * Which way each performer's figure turns on the 2D field (fork #1371): the way the field's facing
 * carets point (`useFieldFacing`), so the two never disagree, partway through a turn too. Seen
 * from straight above, turning the body is turning the picture, around the performer's spot.
 *
 * A figure is baked facing the front (`bakeFigures.ts`: the 3D View's heading 0, toward +Z, with
 * +X to screen right and +Z down the picture), so its picture's +y is the way it faces, as the
 * caret's direction at 0° is (0, 1). Turning it to a facing is a rotation, never a mirror: the
 * performer's left stays their left.
 *
 * Pure: no React, three.js or database.
 */

/**
 * Writes each figure's turn into `out` (x, y per performer, a unit facing direction in field
 * units) from the carets' `directions` (`FieldFacing.directions`). One that doesn't face (0, 0: a
 * prop or equipment), and everyone while there's no facing (`directions` null), faces the front,
 * as baked.
 */
export function writeFigureTurns(
    directions: Float32Array | null,
    out: Float32Array,
): void {
    for (let i = 0; i < out.length; i += 2) {
        const x = directions?.[i] ?? 0;
        const y = directions?.[i + 1] ?? 0;
        const faces = x !== 0 || y !== 0;
        out[i] = faces ? x : 0;
        out[i + 1] = faces ? y : 1;
    }
}

/**
 * Where a point of a figure's picture lands, turned to face `turn`: `x`, `y` in field units from
 * the performer's spot, as baked (x toward side 2, y toward the front). The figures layer's vertex
 * shader does the same sum (`FiguresLayer.tsx`).
 */
export function turnedPoint(
    x: number,
    y: number,
    turnX: number,
    turnY: number,
): [x: number, y: number] {
    return [x * turnY + y * turnX, -x * turnX + y * turnY];
}
