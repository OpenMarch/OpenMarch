/**
 * What each kind of cue's values are called and colored, for the consolidated rows and the
 * exact-moves list (docs/timeline/ui.md, UI-39): the names the cue tabs use and the colors of
 * `laneTones.ts`, so a value reads the same on a row, in the list and in the toolbar.
 */
import { useMemo, useRef } from "react";
import { useTranslate } from "@tolgee/react";
import { cueLibraryValue, VISIBLE_OFF } from "@openmarch/core";
import type { CueKind } from "@/cues/cueChoice";
import { FAMILIES } from "@/global/classes/Sections";
import { useSay } from "@/components/toolbar/cues/useCueWords";
import type { What } from "@/cues/consolidate";
import { equipmentValueName } from "@/cues/equipmentValueName";
import { equipmentToneOf, type LaneTone } from "@/cues/kindRows";
import { isTossValue, poseToneOf, tossRotations } from "@/cues/libraryCues";
import { libraryCueName } from "@/cues/libraryValueName";
import type { RowWords, Translate } from "@/cues/rows/words";
import type { EditorCues } from "@/cues/useShowCues";
import { useFieldProperties } from "@/field/editMode/useApplyFieldEdits";
import { formatAndList, formatList } from "@/utilities/formatList";

const LANE_NAME = {
    position: "cues.lane.position",
    posture: "cues.lane.posture",
    facing: "cues.lane.facing",
    equipment: "cues.lane.equipment",
    visible: "cues.lane.visible",
} as const satisfies Record<CueKind, string>;

const FACING = /^builtin:facing\.(front|back|side1|side2)$/;

export interface KindWords {
    /** The words for one kind's rows. The same object while the language and the show's flags are */
    readonly words: (kind: CueKind) => RowWords;
    /** A value's color; undefined for Facing, whose values have none */
    readonly tone: (
        kind: CueKind,
        what: What,
        person: number | undefined,
    ) => LaneTone | undefined;
    readonly laneName: (kind: CueKind) => string;
    readonly t: Translate;
}

export function useKindWords(show: EditorCues | null): KindWords {
    const { t: translate } = useTranslate();
    const say = useSay();
    const sides = useFieldProperties()?.sideDescriptions;
    const left = sides?.verboseLeft;
    const right = sides?.verboseRight;
    // The flags by what they are called: the same while their names are
    const flagNames = (show?.flags ?? [])
        .map((flag) => `${flag.value}\u0000${flag.name}`)
        .join("\u0001");
    const latest = useRef(show);
    latest.current = show;
    return useMemo(() => {
        const t: Translate = (key, params) =>
            translate(key as never, params as never) as unknown as string;
        const flags = flagNames
            .split("\u0001")
            .filter((entry) => entry !== "")
            .map((entry) => {
                const [value, name] = entry.split("\u0000");
                return { value: value!, name: name! };
            });
        const value = (kind: CueKind, what: What): string => {
            if (kind === "visible")
                return t(
                    what.value === VISIBLE_OFF
                        ? "cues.value.visibleOff"
                        : "cues.value.visibleOn",
                );
            if (kind === "equipment")
                // People whose own instruments differ, each on their own
                return what.isDefault && what.value === null
                    ? t("cues.value.usual")
                    : equipmentValueName(what.value, flags, (key) => t(key));
            if (kind === "facing") {
                const direction = FACING.exec(what.value ?? "")?.[1];
                if (direction === "side1" && left) return left;
                if (direction === "side2" && right) return right;
                if (direction === "front") return t("cues.facing.front");
                if (direction === "back") return t("cues.facing.back");
                if (direction === "side1") return t("cues.facing.side1");
                if (direction === "side2") return t("cues.facing.side2");
                const degrees = what.settings?.degrees;
                return typeof degrees === "number"
                    ? `${Math.round(degrees)}°`
                    : t("cues.rows.usual");
            }
            return what.value === null
                ? t("cues.rows.usual")
                : // A toss by its rotations ("Toss 10×", UI-40)
                  libraryCueName(what.value, what.settings, say);
        };
        const made = new Map<CueKind, RowWords>();
        return {
            t,
            laneName: (kind) => t(LANE_NAME[kind]),
            words: (kind) => {
                let words = made.get(kind);
                if (!words) {
                    words = {
                        t,
                        value: (what) => value(kind, what),
                        family: (name) =>
                            FAMILIES[name] ? t(FAMILIES[name].tName) : name,
                        list: formatAndList,
                        series: formatList,
                        // A toss or a spin is over when it ends; anything else done for
                        // counts is held, and its people go back to what they had (UI-41)
                        back: (what) =>
                            what.value === null ||
                            cueLibraryValue(what.value)?.natural !==
                                "momentary",
                        // Tosses are counted as tosses, with what each is (UI-43)
                        several: (what, times) => {
                            const toss =
                                what.value === null
                                    ? undefined
                                    : cueLibraryValue(what.value);
                            if (!isTossValue(toss)) return null;
                            return [
                                t("cues.rows.label.tosses", {
                                    times,
                                    count:
                                        tossRotations(toss, what.settings) ?? 1,
                                }),
                                t("cues.rows.label.tossesShort", { times }),
                            ];
                        },
                    };
                    made.set(kind, words);
                }
                return words;
            },
            tone: (kind, what, person) => {
                if (kind === "facing") return undefined;
                if (kind === "visible")
                    return what.value === VISIBLE_OFF ? "off" : "on";
                if (kind === "equipment")
                    return equipmentToneOf(
                        what.value,
                        (person === undefined
                            ? undefined
                            : latest.current?.usual.get(person)) ?? "none",
                    );
                return poseToneOf(what.value);
            },
        };
    }, [translate, say, flagNames, left, right]);
}
