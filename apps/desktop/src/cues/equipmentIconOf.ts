/**
 * The drawn icon of an Equipment icon key: the section icons, the marching tuba and the sabre.
 * One table for the 2D field's icons (`iconBatch.ts`) and the cue lanes' short blocks, so an item
 * has the same picture wherever it is drawn small.
 */
import type { Icon } from "@phosphor-icons/react";
import {
    MarchingTubaIcon,
    SabreIcon,
    SECTION_ICONS,
} from "@/components/marcher/sectionIcons/SectionIcon";
import { iconOfValue, type EquipmentIconKey } from "./equipmentIcons";

export const EQUIPMENT_ICONS: ReadonlyMap<EquipmentIconKey, Icon> = new Map([
    ...(Object.entries(SECTION_ICONS) as [EquipmentIconKey, Icon][]),
    ["MarchingTuba", MarchingTubaIcon],
    ["Sabre", SabreIcon],
]);

/**
 * An Equipment value's own icon, for where its name has no room. Undefined for a value without
 * one of its own (Nothing, each their own instrument, a show flag, which has its picture): the
 * "Other" icon says nothing about what it is.
 */
export function ownIconOfValue(valueId: string | null): Icon | undefined {
    if (valueId === null) return undefined;
    const key = iconOfValue(valueId);
    return key === "Other" ? undefined : EQUIPMENT_ICONS.get(key);
}
