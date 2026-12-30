/**
 * Hair for performers who wear no hat (owner, 2026-12-13 and 2026-12-22): the
 * om-pose heads are bare under the shako, so the guard and the front ensemble
 * would otherwise show a smooth scalp. Who wears what is drawn per performer
 * (`styles.ts`), what it looks like is `shapes.ts`, and how the hanging part
 * swings is `strands.ts`. `hairSet.ts` in the window draws it. Pure: no
 * three.js.
 */
import type { UniformLook } from "../looks";

export {
    HAIR_COLORS,
    HAIR_STYLES,
    hairColorFor,
    type HairColorName,
    hairFor,
    styleWeights,
    type Hair,
    type HairStyle,
} from "./styles";
export {
    DOWN_STYLES,
    HAIR_GROUPS,
    SHORT_STYLES,
    UP_STYLES,
    chosenHair,
    hairChoiceOf,
    hairGroupOf,
    type HairChoice,
    type HairChoices,
    type HairGroup,
} from "./choice";
export { hairShape, type HairDetail, type HairShape } from "./shapes";

/** Whether a look shows hair: no shako, and no sousaphone beret over it. */
export function wearsHair(look: UniformLook): boolean {
    return !look.options.hat && look.options.carry?.model !== "sousaphone";
}
