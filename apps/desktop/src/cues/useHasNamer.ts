import { useMemo } from "react";
import { useTranslate } from "@tolgee/react";
import { useSay } from "@/components/toolbar/cues/useCueWords";
import { useFieldProperties } from "@/field/editMode/useApplyFieldEdits";
import type { CueKind } from "./cueChoice";
import { itemKeyOf } from "./equipmentItems";
import { equipmentValueName } from "./equipmentValueName";
import { directionOf, formatDegrees } from "./facing";
import { isLibraryKind } from "./libraryCues";
import { libraryValueName } from "./libraryValueName";
import type { EditorCues } from "./useShowCues";
import { NO_POSE, OWN, type HasGroup } from "./whoHasWhat";

/** What people have of one kind, in words, for whoever says it */
export interface HasNamer {
    /** An Equipment value: a catalog item, one of the show's flags, or nothing */
    readonly holding: (value: string | null) => string;
    /** Where they face: one of the four directions, or the angle between them */
    readonly facing: (degrees: number) => string;
    /** A Position or Posture value, or having none */
    readonly pose: (value: string) => string;
    /** What one group of `whoHasWhat` has */
    readonly group: (kind: CueKind, group: HasGroup) => string;
}

/**
 * Names what people have on a count (`whoHasWhat`), the same way wherever it is said: the
 * field's selection readout ("Horns up", "Flag 8 · Rifle 4") and the add menu's heading ("then
 * back to Horns down", docs/timeline/ui.md UI-43).
 */
export function useHasNamer(show: Pick<EditorCues, "flags"> | null): HasNamer {
    const { t } = useTranslate();
    const say = useSay();
    const sides = useFieldProperties()?.sideDescriptions;
    const flags = show?.flags;
    return useMemo(() => {
        const holding = (value: string | null): string => {
            // "Nothing" alone doesn't say of what
            if (value === null || itemKeyOf(value) === "none")
                return t("fieldDisplay.readout.noEquipment");
            return equipmentValueName(value, flags ?? [], (key) =>
                t(key as never),
            );
        };
        const facing = (degrees: number): string => {
            const direction = directionOf(degrees);
            if (direction === "front") return t("cues.facing.front");
            if (direction === "back") return t("cues.facing.back");
            if (direction === "side1")
                return sides?.verboseLeft ?? t("cues.facing.side1");
            if (direction === "side2")
                return sides?.verboseRight ?? t("cues.facing.side2");
            // Between the four directions: the angle, without its whole spins
            return formatDegrees(((degrees % 360) + 360) % 360);
        };
        const pose = (value: string): string =>
            value === NO_POSE
                ? t("fieldDisplay.readout.noPosition")
                : libraryValueName(value, say);
        const group = (kind: CueKind, one: HasGroup): string => {
            if (kind === "visible")
                return t(
                    one.key === "off"
                        ? "cues.value.visibleOff"
                        : "cues.value.visibleOn",
                );
            if (kind === "facing") return facing(one.degrees ?? 0);
            if (isLibraryKind(kind)) return pose(one.key);
            return one.key === OWN
                ? t("fieldDisplay.readout.ownInstrument")
                : holding(one.key);
        };
        return { holding, facing, pose, group };
    }, [t, say, sides, flags]);
}
