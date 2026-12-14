import type { KitBuilder, VenueKitId } from "../types";
import { buildArena } from "./arena";
import { buildBighs } from "./bighs";
import { buildBlank } from "./blank";
import { buildCollege } from "./college";
import { buildGym } from "./gym";
import { buildHs } from "./hs";
import { buildMarkDiesel } from "./markDiesel";
import { buildNightpound } from "./nightpound";
import { buildProKit } from "./pro";

/**
 * The venue kit registry (P3.1, design.md section 6). Tests and scripts that
 * want synchronous access to every kit import this; the 3D View window loads
 * one kit at a time through `loadKit.ts` so unused kits stay out of its
 * initial bundle.
 *
 * When adding a new venue kit, also register it in `loadKit.ts` (and
 * `ASYNC_KIT_LOADERS` if it has a time-sliced builder), `previewCamera.ts`
 * (opening Frame-0 camera, enclosure flag, lighting venue), and
 * `__test__/previewCamera.test.ts`.
 */
export const KIT_BUILDERS: Readonly<Record<VenueKitId, KitBuilder>> = {
    hs: buildHs,
    bighs: buildBighs,
    college: buildCollege,
    pro: buildProKit,
    markDiesel: buildMarkDiesel,
    nightpound: buildNightpound,
    gym: buildGym,
    arena: buildArena,
    blank: buildBlank,
};

export { KIT_FIELD_STYLE, kitFieldStyle } from "./fieldStyle";
export { KIT_FIELD_ART, KIT_FIELD_TURF } from "./fieldLook";
export {
    DEFAULT_CROWD_DENSITY,
    KIT_OWN_FIELD,
    kitFieldProperties,
    placeKitField,
} from "./kitField";
export { loadKitBuilder, peekKitBuilder } from "./loadKit";
