/**
 * A floor on how narrow a long thin piece draws (docs/3d/guard/sabre.md,
 * "How the sabre is drawn"). A sabre's blade is 1 in. wide and 4 mm through
 * its flat: about a pixel from the press box and less edge-on, so whole
 * stretches of it fall between pixel centers and it flickers or vanishes.
 * The instruments' shader moves each vertex of such a piece out from the
 * piece's center line (`Piece.spine`) until it stands at least half the
 * floor from it on screen, so the piece draws as a rod no narrower than the
 * floor from any side, end-on included. A vertex already farther out than
 * that stays where it was modeled: a near camera sees no change, and the
 * widening comes in smoothly as the camera backs away.
 *
 * Pure: the math the shader mirrors, for tests and for anything that needs
 * to know how wide a piece draws.
 */

/** The floor, in device pixels of projected width. First take, 2026-12-14. */
export const THIN_FLOOR_PX = 1.5;

/**
 * The size of one pixel, in meters, at `depth` meters in front of a camera.
 * `projectionY` is the projection matrix's Y scale (`elements[5]`:
 * 1 / tan(fov / 2) for a perspective camera, 2 / (top − bottom) for an
 * orthographic one) and `viewportHeight` the viewport's height in device
 * pixels. An orthographic camera's pixel is the same size at any depth.
 */
export function metersPerPixel(
    projectionY: number,
    viewportHeight: number,
    depth: number,
    orthographic = false,
): number {
    return ((orthographic ? 1 : depth) * 2) / (projectionY * viewportHeight);
}

/**
 * What a vertex's offset from its piece's center line is multiplied by: 1
 * when it already stands `floorPx / 2` pixels or more from the line, else
 * what puts it there. `radius` is the offset's length in meters.
 */
export function thinScale(
    radius: number,
    floorPx: number,
    pixel: number,
): number {
    return Math.max(1, (0.5 * floorPx * pixel) / Math.max(radius, 1e-6));
}

/**
 * The shader's lines, mirroring {@link metersPerPixel} and
 * {@link thinScale}: `off` is the vertex's offset from the center line and
 * `at` that line's point, both in view space; `px` is (floor in pixels,
 * viewport height in pixels). Returns what to multiply the offset by.
 */
export const THIN_SCALE_GLSL = /* glsl */ `
float thinScale(vec3 off, vec3 at, vec2 px, float projectionY, bool orthographic) {
  float pixel = (orthographic ? 1.0 : -at.z) * 2.0 / (projectionY * px.y);
  return max(1.0, 0.5 * px.x * pixel / max(length(off), 1e-6));
}
`;
