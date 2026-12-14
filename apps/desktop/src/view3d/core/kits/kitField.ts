import type { FieldProperties } from "@openmarch/core";
import type { Object3D } from "three";
import type { FieldFootprint, VenueKitId } from "../types";
import { fieldLinesFor, type FieldLines } from "../venueSettings";
import { kitFieldStyle } from "./fieldStyle";
import { DIESEL_FIELD } from "./markDiesel/turf";

/**
 * The field a venue with a field of its own (`KITS_WITH_OWN_FIELD`) paints
 * under a floor, or in place of the show's lines (`fieldLines`).
 */
export const KIT_OWN_FIELD: Readonly<
    Partial<Record<VenueKitId, FieldProperties>>
> = { markDiesel: DIESEL_FIELD };

/**
 * The field a kit paints: the show's, or, when the show asks for the
 * stadium's lines (`fieldLines`) and its field is turf, the venue's own
 * field (`KIT_OWN_FIELD`). Marchers keep the show's coordinates either way.
 */
export function kitFieldProperties(
    kitId: VenueKitId,
    fieldProperties: FieldProperties,
    fieldLines: FieldLines | undefined,
): FieldProperties {
    const own = KIT_OWN_FIELD[kitId];
    if (
        !own ||
        fieldLinesFor(kitId, fieldLines) !== "stadium" ||
        kitFieldStyle(kitId, fieldProperties) !== "turf"
    )
        return fieldProperties;
    return own;
}

/**
 * Centers the field surface on the field the kit is built round
 * (`footprint`) when it paints the venue's own field (`painted`, from
 * `kitFieldProperties`) in place of the show's: a show field short of
 * regulation size has its sidelines elsewhere. Otherwise leaves it be.
 */
export function placeKitField(
    mesh: Object3D,
    painted: FieldProperties,
    show: FieldProperties,
    footprint: FieldFootprint,
): void {
    if (painted === show) return;
    mesh.position.x = (footprint.minX + footprint.maxX) / 2;
    mesh.position.z = (footprint.minZ + footprint.maxZ) / 2;
}

/** Crowd density used when a kit doesn't suggest one (`KitResult`). */
export const DEFAULT_CROWD_DENSITY = 0.6;
