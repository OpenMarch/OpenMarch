/**
 * The 2D field's performer figures' one body (fork #1319, ADR 0019). Each figure wears its show's
 * uniform (`field/three/figures/figureLooks.ts`).
 *
 * Pure: no three.js, React or database.
 */
import type { PerformerBody } from "./looks";

/** The one body every figure wears. */
export const FIGURE_BODY: PerformerBody = {
    bodyType: "neutral-average",
    skinTone: 0xc68863,
    heightClass: 1,
};
