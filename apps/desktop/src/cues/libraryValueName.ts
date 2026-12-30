/**
 * What a Position or Posture value is called on screen (docs/timeline/ui.md, UI-36): its name in
 * the translations by its key (`valueKey`: "hornUp"), or the cue library's own name for a value
 * the translations don't know yet, so a value added to the library has a name at once.
 *
 * Pure, with the translator passed in.
 */
import { cueLibraryValue, type CueValue } from "@openmarch/core";
import { valueKey, type LibraryGroupKey } from "./libraryCues";

/** A translator that gives `fallback` where the translations have no `key` */
export type Say = (key: string, fallback: string) => string;

/** Translated text, or null where there is none: a missing key comes back as itself */
const said = (say: Say, key: string, fallback: string): string | null => {
    const text = say(key, fallback);
    return text === "" || text === key ? null : text;
};

/** A value's name: "Horns up", "Kneel" */
export function libraryValueName(id: string | null, say: Say): string {
    if (id === null) return "";
    const name = cueLibraryValue(id)?.name ?? id;
    return said(say, `cues.pose.${valueKey(id)}`, name) ?? name;
}

/**
 * What a value can be typed as: its name, then its short forms ("up", "hu"), which the
 * translations list separated by commas. A value they don't know is typed by its name or the
 * library's short label.
 */
export function libraryValueWords(value: CueValue, say: Say): string[] {
    const label = value.label === "—" ? "" : value.label;
    const short = said(say, `cues.poseWords.${valueKey(value.id)}`, label);
    const words = [
        libraryValueName(value.id, say),
        ...(short ?? "").split(",").map((word) => word.trim()),
    ];
    return [...new Set(words.filter((word) => word !== ""))];
}

/** A group's name, for its chip: "Horns", "Flag" */
export const libraryGroupName = (key: LibraryGroupKey, say: Say): string =>
    said(say, `cues.poseGroup.${key}`, key) ?? key;

/** A setting's name ("Angle") and one of its options' ("+10°") */
export const settingName = (field: string, say: Say): string =>
    said(say, `cues.poseSetting.${field}`, field) ?? field;
export const settingOptionName = (
    field: string,
    option: string,
    say: Say,
): string => said(say, `cues.poseOption.${field}.${option}`, option) ?? option;
