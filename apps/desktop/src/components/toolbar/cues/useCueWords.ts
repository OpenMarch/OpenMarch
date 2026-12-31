import { useCallback, useMemo } from "react";
import { useTranslate } from "@tolgee/react";
import { equipmentCatalog } from "@openmarch/core";
import {
    isOffered,
    isTossValue,
    libraryGroups,
    valueKey,
    type LibraryGroupKey,
    type LibraryKind,
} from "@/cues/libraryCues";
import {
    libraryGroupName,
    libraryValueName,
    libraryValueWords,
    tossName,
    type Say,
} from "@/cues/libraryValueName";
import { itemKeyOf } from "@/cues/equipmentItems";
import type { CueWord } from "@/cues/cueText";
import type { AddCandidate } from "@/cues/cueAdd";
import type { CueChoice, CueKind } from "@/cues/cueChoice";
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

/** Choices folded into one chip with a menu: a family of instruments, or a Position group */
export interface EquipmentFamilyOptions {
    /** An Equipment family, or a Position group (what is held) */
    readonly family: string;
    readonly label: string;
    readonly options: readonly CueOption[];
}

/** A Position or Posture group's choices (`libraryGroups`), with what each can be typed as */
export interface LibraryGroupOptions extends EquipmentFamilyOptions {
    readonly family: LibraryGroupKey;
    readonly words: readonly CueWord[];
}

/**
 * The app's translator as one that falls back (`Say`): a Position or Posture value the
 * translations don't know yet is called what the cue library calls it
 */
export function useSay(): Say {
    const { t } = useTranslate();
    return useCallback(
        (key, fallback, params) =>
            t(key as never, fallback as never, params as never),
        [t],
    );
}

const equipment = (key: string, label: string, choice: string): CueOption => ({
    key,
    label,
    choice: { kind: "equipment", choice },
});

/** Everything the cue tabs offer, by kind, and the names the add menu's box knows them by */
export function useCueWords(flags: readonly ShowFlag[] | undefined) {
    const { t } = useTranslate();
    const say = useSay();
    const side1 = useSideNamesStore((s) => s.side1);
    const side2 = useSideNamesStore((s) => s.side2);
    return useMemo(() => {
        // Position and Posture: every group the library holds (UI-36). A tab shows the groups
        // that fit who it is about, and the add menu knows only those groups' names. Each
        // thing held has one toss (UI-40), called "Toss": its group says whose it is
        const poseOf = (kind: LibraryKind): LibraryGroupOptions[] =>
            libraryGroups(kind).map((source) => {
                const group = {
                    ...source,
                    values: source.values.filter(isOffered),
                };
                const options = group.values.map(
                    (value): CueOption => ({
                        key: valueKey(value.id),
                        label: isTossValue(value)
                            ? tossName(1, say)
                            : libraryValueName(value.id, say),
                        choice: { kind, value: value.id },
                    }),
                );
                return {
                    family: group.key,
                    label: libraryGroupName(group.key, say),
                    options,
                    words: group.values.flatMap((value, i) =>
                        libraryValueWords(value, say).map((text) => ({
                            text,
                            choice: options[i]!.choice,
                            // A short form is said back as the value it stands for
                            name: options[i]!.label,
                        })),
                    ),
                };
            });
        const pose: Record<LibraryKind, readonly LibraryGroupOptions[]> = {
            position: poseOf("position"),
            posture: poseOf("posture"),
        };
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
        return {
            families,
            usual,
            nothing,
            showFlags,
            facing,
            visible,
            pose,
            words,
        };
    }, [t, say, flags, side1, side2]);
}

export type CueWords = ReturnType<typeof useCueWords>;

/**
 * Everything a cue tab offers, as the add menu's candidates (`addEntries`), with each one's
 * option by key: its name, its flag's picture
 */
export function cueCandidates(
    kind: CueKind,
    words: CueWords,
): { candidates: AddCandidate[]; options: Map<string, CueOption> } {
    const options = new Map<string, CueOption>();
    const candidates: AddCandidate[] = [];
    const add = (option: CueOption, group: string | null) => {
        options.set(option.key, option);
        candidates.push({ key: option.key, group, choice: option.choice });
    };
    switch (kind) {
        case "position":
            for (const group of words.pose.position)
                for (const option of group.options) add(option, group.label);
            break;
        case "posture":
            for (const group of words.pose.posture)
                for (const option of group.options) add(option, null);
            break;
        case "equipment":
            for (const option of [
                words.usual,
                words.nothing,
                ...words.showFlags,
            ])
                add(option, null);
            for (const family of words.families)
                for (const option of family.options) add(option, family.label);
            break;
        case "facing":
            for (const option of words.facing) add(option, null);
            break;
        case "visible":
            for (const option of words.visible) add(option, null);
            break;
    }
    return { candidates, options };
}

/** The picked-cue entries the toolbar shows only while they can run */
export const CUE_WHO_ACTIONS = [
    "cueAddSelected",
    "cueRemoveSelected",
] as const satisfies readonly ActionId[];
