import { useTranslate } from "@tolgee/react";
import type { Icon } from "@phosphor-icons/react";
import { SegmentedTextSwitch } from "@openmarch/ui";

/**
 * One choice of a few, as the app's segmented switch (the editor's Editor / Preview switch) at
 * body size. Each option's label is the i18n key `${keyPrefix}.${option}`; `icons` adds a 16 px
 * icon before it (Appearance's Light and Dark).
 */
export default function SettingChoices<V extends string>({
    id,
    value,
    options,
    keyPrefix,
    onChange,
    icons,
    ariaLabel,
}: {
    id: string;
    value: V;
    options: readonly V[];
    keyPrefix: string;
    onChange: (value: V) => void;
    icons?: Partial<Record<V, Icon>>;
    /** The switch's name for screen readers, already translated: the row's label */
    ariaLabel: string;
}) {
    const { t } = useTranslate();
    return (
        <SegmentedTextSwitch
            id={id}
            size="body"
            ariaLabel={ariaLabel}
            selected={value}
            setSelected={(next) => onChange(next as V)}
            options={options.map((option) => {
                const OptionIcon: Icon | undefined = icons?.[option];
                return {
                    value: option,
                    label: (
                        <>
                            {OptionIcon && <OptionIcon size={16} aria-hidden />}
                            {t(`${keyPrefix}.${option}`)}
                        </>
                    ),
                };
            })}
        />
    );
}
