import { SunIcon, MoonIcon } from "@phosphor-icons/react";
import { T, useTranslate } from "@tolgee/react";
import { Switch } from "@openmarch/ui";
import { useTheme } from "@/context/ThemeContext";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import SettingRow from "@/settings/SettingRow";
import SettingsPanel from "@/settings/SettingsPanel";
import SettingChoices from "@/settings/SettingChoices";

const THEMES = ["light", "dark"] as const;

export default function AppearanceSettings() {
    const { t } = useTranslate();
    const { theme, setTheme } = useTheme();
    const { uiSettings, setUiSettings } = useUiSettingsStore();

    return (
        <SettingsPanel>
            <SettingRow
                label={<T keyName="settings.appearance.theme" />}
                htmlFor="theme"
            >
                <SettingChoices
                    id="theme"
                    value={theme === "light" ? "light" : "dark"}
                    options={THEMES}
                    keyPrefix="settings.general.appearance"
                    ariaLabel={t("settings.appearance.theme")}
                    icons={{ light: SunIcon, dark: MoonIcon }}
                    onChange={setTheme}
                />
            </SettingRow>

            <SettingRow
                label={<T keyName="settings.general.showFullDatabasePath" />}
                htmlFor="show-full-file-path"
                description={
                    <T keyName="settings.general.showFullDatabasePath.description" />
                }
            >
                <Switch
                    id="show-full-file-path"
                    checked={uiSettings.showFullDatabasePath}
                    onCheckedChange={(checked) =>
                        setUiSettings({
                            ...uiSettings,
                            showFullDatabasePath: checked,
                        })
                    }
                />
            </SettingRow>

            <SettingRow
                label={<T keyName="settings.general.performanceMode" />}
                htmlFor="field-performance-mode"
                description={
                    <T keyName="settings.general.performanceMode.description" />
                }
            >
                <Switch
                    id="field-performance-mode"
                    checked={uiSettings.fieldPerformanceMode}
                    onCheckedChange={(checked) =>
                        setUiSettings({
                            ...uiSettings,
                            fieldPerformanceMode: checked,
                        })
                    }
                />
            </SettingRow>
        </SettingsPanel>
    );
}
