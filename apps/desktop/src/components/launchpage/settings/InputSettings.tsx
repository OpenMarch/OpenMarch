import {
    CursorIcon,
    HandPointingIcon,
    MagicWandIcon,
    type Icon,
} from "@phosphor-icons/react";
import { T, useTranslate } from "@tolgee/react";
import {
    useInputModeStore,
    type InputModePreference,
} from "@/stores/InputModeStore";
import SettingRow from "@/settings/SettingRow";
import SettingsPanel from "@/settings/SettingsPanel";
import SettingChoices from "@/settings/SettingChoices";

const OPTIONS: readonly InputModePreference[] = ["auto", "touch", "mouse"];
const ICONS: Record<InputModePreference, Icon> = {
    auto: MagicWandIcon,
    touch: HandPointingIcon,
    mouse: CursorIcon,
};

/** Whether the interface is laid out for fingers or for a mouse. */
export default function InputSettings() {
    const { t } = useTranslate();
    const preference = useInputModeStore((state) => state.preference);
    const setPreference = useInputModeStore((state) => state.setPreference);

    return (
        <SettingsPanel>
            <SettingRow
                label={<T keyName="settings.input.interface" />}
                htmlFor="input-interface"
                description={
                    <T keyName="settings.input.interface.description" />
                }
            >
                <SettingChoices
                    id="input-interface"
                    value={preference}
                    options={OPTIONS}
                    keyPrefix="settings.input.interface"
                    ariaLabel={t("settings.input.interface")}
                    icons={ICONS}
                    onChange={setPreference}
                />
            </SettingRow>
        </SettingsPanel>
    );
}
