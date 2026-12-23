import { useMemo } from "react";
import { useTranslate } from "@tolgee/react";
import { equipmentCatalog, type EquipmentFamily } from "@openmarch/core";
import { itemKeyOf } from "@/cues/equipmentItems";
import type { CueWord } from "@/cues/cueText";
import type { CueChoice } from "@/cues/cueChoice";
import type { FacingPick } from "@/cues/facing";
import { useSideNamesStore } from "@/cues/turnPopoverStore";
import type { ShowFlag } from "@/showAssets/flags";
import type { ActionId } from "@/shortcuts/definitions";
import { EQUIPMENT_FAMILY_KEYS } from "@/shortcuts/definitions";

/** One choice in a cue tab: what it sets, and its name */
export interface CueOption {
    readonly key: string;
    readonly label: string;
    readonly choice: CueChoice;
    /** A show flag, drawn with its picture */
    readonly flag?: ShowFlag;
}

export interface EquipmentFamilyOptions {
    readonly family: EquipmentFamily;
    readonly label: string;
    readonly options: readonly CueOption[];
}

const equipment = (key: string, label: string, choice: string): CueOption => ({
    key,
    label,
    choice: { kind: "equipment", choice },
});

/** Everything the cue tabs offer, by kind, and the names the typed box knows them by */
export function useCueWords(flags: readonly ShowFlag[] | undefined) {
    const { t } = useTranslate();
    const side1 = useSideNamesStore((s) => s.side1);
    const side2 = useSideNamesStore((s) => s.side2);
    return useMemo(() => {
        const families: EquipmentFamilyOptions[] = EQUIPMENT_FAMILY_KEYS.map(
            (family) => ({
                family,
                label: t(`cues.family.${family}`),
                options: equipmentCatalog(family).map((item) => {
                    const key = itemKeyOf(item.id)!;
                    return equipment(key, t(`cues.item.${key}`), key);
                }),
            }),
        );
        const usual = equipment("usual", t("cues.value.usual"), "usual");
        const nothing = equipment("none", t("cues.value.none"), "none");
        const showFlags = (flags ?? []).map(
            (flag): CueOption => ({
                ...equipment(flag.value, flag.name, flag.value),
                flag,
            }),
        );
        const facing = (
            [
                ["front", t("cues.facing.front")],
                ["back", t("cues.facing.back")],
                ["side1", side1 ?? t("cues.facing.side1")],
                ["side2", side2 ?? t("cues.facing.side2")],
                ["turnLeft", t("cues.facing.turnLeft")],
                ["turnRight", t("cues.facing.turnRight")],
            ] as const satisfies readonly (readonly [FacingPick, string])[]
        ).map(
            ([key, label]): CueOption => ({
                key,
                label,
                choice: { kind: "facing", choice: { kind: key } },
            }),
        );
        const visible: CueOption[] = [
            {
                key: "off",
                label: t("cues.value.visibleOff"),
                choice: { kind: "visible", on: false },
            },
            {
                key: "on",
                label: t("cues.value.visibleOn"),
                choice: { kind: "visible", on: true },
            },
        ];
        const all = [
            usual,
            nothing,
            ...showFlags,
            ...families.flatMap((f) => f.options),
            ...facing,
            ...visible,
        ];
        const words: CueWord[] = [
            ...all.map((o) => ({ text: o.label, choice: o.choice })),
            // Plain "left" and "right", and the sides by number whatever the field calls them
            { text: t("toolbar.cues.typedLeft"), choice: facing[4]!.choice },
            { text: t("toolbar.cues.typedRight"), choice: facing[5]!.choice },
            { text: t("cues.facing.side1"), choice: facing[2]!.choice },
            { text: t("cues.facing.side2"), choice: facing[3]!.choice },
            { text: t("toolbar.cues.typedHide"), choice: visible[0]!.choice },
            { text: t("toolbar.cues.typedShow"), choice: visible[1]!.choice },
        ];
        return { families, usual, nothing, showFlags, facing, visible, words };
    }, [t, flags, side1, side2]);
}

/** The picked-cue entries the toolbar shows only while they can run */
export const CUE_WHO_ACTIONS = [
    "cueAddSelected",
    "cueRemoveSelected",
] as const satisfies readonly ActionId[];
