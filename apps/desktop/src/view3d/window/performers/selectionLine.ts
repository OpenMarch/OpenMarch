/**
 * The line round what is selected in the 3D View: light with a dark edge, so
 * one of the two stands out whatever colors the uniform, the ground and the
 * stands are. The performers' outline (`marchers/selectionOutline.ts`) and
 * the diamonds over them (`selectionDiamonds.ts`) share it.
 */

/** The whole line's width (m on the performer), kept between these on screen (CSS px). */
const LINE_M = 0.075;
const LINE_MIN_PX = 2.5;
export const LINE_MAX_PX = 6;
/** The dark edge's share of the line. */
export const DARK_SHARE = 0.36;
/** Linear RGB. */
export const LINE_LIGHT = [1, 1, 1] as const;
export const LINE_DARK = [0.004, 0.004, 0.008] as const;

/** The line's width in drawn pixels, where a meter spans `pxPerM` of them. */
export const LINE_WIDTH_GLSL = /* glsl */ `
float selectionLineWidth(float pxPerM, float pixelRatio) {
  return clamp(${LINE_M.toFixed(3)} * pxPerM, ${LINE_MIN_PX.toFixed(1)} * pixelRatio, ${LINE_MAX_PX.toFixed(1)} * pixelRatio);
}
`;
