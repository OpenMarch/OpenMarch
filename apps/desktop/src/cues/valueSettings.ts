/**
 * How the picked cue's value is set (docs/timeline/ui.md, UI-36, UI-41): the settings the cue
 * library gives a Position or Posture value other than a toss's rotations (today Horns up's
 * angle), as the picked cue's line shows them and as its menu lists them.
 *
 * Pure.
 */
import {
    cueSettings,
    type CueSettingField,
    type CueValue,
} from "@openmarch/core";
import { isLibraryKind, libraryValueOf, ROTATIONS } from "./libraryCues";
import type { CueCommands } from "./useCueCommands";

/** A value's settings that are set here: every one but a toss's rotations */
export const settingFieldsOf = (value: CueValue): readonly CueSettingField[] =>
    (value.settings ?? []).filter((field) => field.key !== ROTATIONS);

/** The picked cue's value, when it has settings to show, and how they are set now */
export function valueSettingsOf(commands: Pick<CueCommands, "cue">): {
    value: CueValue;
    fields: readonly CueSettingField[];
    current: Record<string, unknown>;
} | null {
    const { cue } = commands;
    if (!cue || !isLibraryKind(cue.type)) return null;
    const value = libraryValueOf(cue.type, cue.value);
    if (!value) return null;
    const fields = settingFieldsOf(value);
    return fields.length === 0
        ? null
        : { value, fields, current: cueSettings(value, cue.settings) };
}

/** Sets one of the picked cue's value's settings, keeping the others as they are */
export function setValueSetting(
    commands: Pick<CueCommands, "cue" | "revalue">,
    field: CueSettingField,
    to: unknown,
) {
    const hand = valueSettingsOf(commands);
    const { cue } = commands;
    if (!hand || !cue || !isLibraryKind(cue.type)) return;
    const defaults = cueSettings(hand.value);
    const next = { ...hand.current, [field.key]: to };
    commands.revalue({
        kind: cue.type,
        value: hand.value.id,
        // A cue stores only what isn't the value's own
        settings: Object.fromEntries(
            Object.entries(next).filter(([key, own]) => own !== defaults[key]),
        ),
    });
}
