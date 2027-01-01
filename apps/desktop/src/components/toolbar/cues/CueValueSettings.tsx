/**
 * How a Position or Posture value is set (docs/timeline/ui.md, UI-36): the settings the cue
 * library gives it, read from the library, so a value that gains a setting shows it here with no
 * change. Today that is Horns up's angle: Box or +10°.
 *
 * It is part of the picked cue's line (UI-41), under a label that says what it sets, and
 * changing it changes that cue (`CueCommands.revalue`). Where the row is too narrow for it, it
 * steps aside: the line's menu has the same choices (`cues/valueSettings.ts`). A
 * toss's rotations aren't listed here: they have their own field in the line (UI-40).
 */
import type { CueSettingField } from "@openmarch/core";
import { SegmentedTextSwitch } from "@openmarch/ui";
import type { CueKind } from "@/cues/cueChoice";
import { isLibraryKind } from "@/cues/libraryCues";
import { settingName, settingOptionName } from "@/cues/libraryValueName";
import type { CueCommands } from "@/cues/useCueCommands";
import { setValueSetting, valueSettingsOf } from "@/cues/valueSettings";
import { useSay } from "./useCueWords";

export default function CueValueSettings({
    kind,
    commands,
}: {
    kind: CueKind;
    commands: CueCommands;
}) {
    const say = useSay();
    if (!isLibraryKind(kind) || commands.cue?.type !== kind) return null;
    const hand = valueSettingsOf(commands);
    if (!hand) return null;
    const { value, fields, current } = hand;
    const set = (field: CueSettingField, to: unknown) =>
        setValueSetting(commands, field, to);
    return (
        <span
            data-testid="cue-value-settings"
            data-value={value.id}
            // The first to step aside where the row is narrow: the line's menu has it too
            className="flex shrink-0 items-center gap-12 @max-[1100px]:hidden"
        >
            {fields.map((field) => {
                const name = settingName(field.key, say);
                const now = current[field.key];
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
        </span>
    );
}
