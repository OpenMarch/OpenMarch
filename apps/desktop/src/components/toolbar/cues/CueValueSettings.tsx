/**
 * How a Position or Posture value is set (docs/timeline/ui.md, UI-36): the settings the cue
 * library gives it, read from the library, so a value that gains a setting shows it here with no
 * change. Today that is Horns up's angle: Box or +10°.
 *
 * It shows for the value of the picked cue, and changing it changes that cue
 * (`CueCommands.revalue`). With no cue of the tab's kind picked it shows for the value everyone
 * it fits already has (the pressed chip), and changing it sets the value that way at the
 * playhead, as choosing a chip does. A toss's rotations aren't listed here: they have their own
 * field in the cue's settings line (UI-40).
 */
import { useTranslate } from "@tolgee/react";
import {
    cueSettings,
    type CueSettingField,
    type CueValue,
} from "@openmarch/core";
import { SegmentedTextSwitch } from "@openmarch/ui";
import type { CueChoice, CueKind } from "@/cues/cueChoice";
import {
    isLibraryKind,
    libraryValueOf,
    libraryValues,
    ROTATIONS,
    sharedSettingsAt,
    type LibraryKind,
} from "@/cues/libraryCues";
import { settingName, settingOptionName } from "@/cues/libraryValueName";
import type { CueCommands } from "@/cues/useCueCommands";
import ToolbarSection from "../ToolbarSection";
import { useSay } from "./useCueWords";

/** A value's settings that are set here: every one but a toss's rotations */
const fieldsOf = (value: CueValue): readonly CueSettingField[] =>
    (value.settings ?? []).filter((field) => field.key !== ROTATIONS);

/**
 * The value the tab's settings are about, how it is set now (null: not all the same way), and
 * whether it is the picked cue's
 */
function valueInHand(
    kind: LibraryKind,
    commands: CueCommands,
): {
    value: CueValue;
    current: Record<string, unknown> | null;
    picked: boolean;
} | null {
    const { show, count, cue } = commands;
    if (!show || count === null) return null;
    if (cue?.type === kind) {
        const value = libraryValueOf(kind, cue.value);
        return value && fieldsOf(value).length > 0
            ? {
                  value,
                  current: cueSettings(value, cue.settings),
                  picked: true,
              }
            : null;
    }
    for (const value of libraryValues(kind)) {
        if (fieldsOf(value).length === 0) continue;
        const choice: CueChoice = { kind, value: value.id };
        if (!commands.chosen(choice)) continue;
        return {
            value,
            current: sharedSettingsAt({
                compiled: show.compiled,
                value,
                marcherIds: commands.reaches(choice),
                count,
            }),
            picked: false,
        };
    }
    return null;
}

export default function CueValueSettings({
    kind,
    commands,
    disabledReason,
}: {
    kind: CueKind;
    commands: CueCommands;
    /** Why nothing can be chosen now (the show plays): the settings are greyed out with it */
    disabledReason?: string;
}) {
    const { t } = useTranslate();
    const say = useSay();
    if (!isLibraryKind(kind)) return null;
    const hand = valueInHand(kind, commands);
    if (!hand) return null;
    const { value, current, picked } = hand;
    const defaults = cueSettings(value);
    const set = (field: CueSettingField, to: unknown) => {
        const next = { ...(current ?? defaults), [field.key]: to };
        (picked ? commands.revalue : commands.choose)({
            kind,
            value: value.id,
            // A cue stores only what isn't the value's own
            settings: Object.fromEntries(
                Object.entries(next).filter(
                    ([key, own]) => own !== defaults[key],
                ),
            ),
        });
    };
    return (
        <ToolbarSection
            aria-label={t("toolbar.cues.valueSettingsLabel")}
            data-testid="cue-value-settings"
            data-value={value.id}
            className="shrink-0 gap-12 px-12"
        >
            {fieldsOf(value).map((field) => {
                const name = settingName(field.key, say);
                const now = current?.[field.key];
                return (
                    <span
                        key={field.key}
                        className="text-body flex items-center gap-6 whitespace-nowrap"
                    >
                        {name}
                        {field.kind === "choice" ? (
                            <SegmentedTextSwitch
                                ariaLabel={name}
                                testId={`cue-setting-${field.key}`}
                                className="shrink-0 flex-nowrap"
                                selected={typeof now === "string" ? now : ""}
                                setSelected={(option) => set(field, option)}
                                options={field.options.map((option) => ({
                                    value: option,
                                    testId: `cue-setting-${field.key}-${option}`,
                                    disabled: disabledReason !== undefined,
                                    label: settingOptionName(
                                        field.key,
                                        option,
                                        say,
                                    ),
                                }))}
                            />
                        ) : (
                            <input
                                data-testid={`cue-setting-${field.key}`}
                                aria-label={name}
                                inputMode="decimal"
                                disabled={disabledReason !== undefined}
                                // Typed again when its value changes under it
                                key={String(now)}
                                defaultValue={
                                    typeof now === "number" ? String(now) : ""
                                }
                                onBlur={(e) => {
                                    const typed = Number(e.target.value);
                                    if (
                                        e.target.value.trim() !== "" &&
                                        Number.isFinite(typed) &&
                                        typed !== now
                                    )
                                        set(field, typed);
                                }}
                                onKeyDown={(e) => {
                                    e.stopPropagation();
                                    if (e.key === "Enter")
                                        e.currentTarget.blur();
                                }}
                                className="rounded-6 border-stroke bg-fg-2 text-body focus:border-accent touch:h-44 touch:w-56 h-26 w-44 border text-center outline-hidden disabled:opacity-50"
                            />
                        )}
                    </span>
                );
            })}
        </ToolbarSection>
    );
}
