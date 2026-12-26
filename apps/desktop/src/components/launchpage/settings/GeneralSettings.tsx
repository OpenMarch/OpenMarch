import { useTolgee, T } from "@tolgee/react";
import { useState, useEffect } from "react";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTriggerButton,
    Button,
    Switch,
} from "@openmarch/ui";
import { VIEW3D_AUTO_OPEN_SETTING } from "@/view3d/sync/protocol";
import { isWebBuild } from "@/utilities/webBuild";
import SettingRow from "@/settings/SettingRow";
import SettingsPanel from "@/settings/SettingsPanel";
import { APP_LANGUAGES } from "@/utilities/languages";
import TranslationHelpNote from "@/components/i18n/TranslationHelpNote";
import UpdateSettingsRow from "@/updates/UpdateSettingsRow";
import OfflineSettingsRow from "@/updates/OfflineSettingsRow";
import { useUpdateState } from "@/updates/useUpdateState";
import WindowDisplaySettings from "./WindowDisplaySettings";

export default function GeneralSettings() {
    const tolgee = useTolgee(["language"]);
    // A Linux .deb installs updates only with Update now (fork #1731)
    const updateState = useUpdateState();
    const [currentLanguage, setCurrentLanguage] = useState("en");
    const [automaticUpdatesEnabled, setAutomaticUpdatesEnabled] =
        useState(true);
    const [view3dAutoOpen, setView3dAutoOpen] = useState(false);
    const [workingCopySaves, setWorkingCopySaves] = useState(true);

    const [defaultFilesFolder, setDefaultFilesFolder] = useState("");

    useEffect(() => {
        if (isWebBuild) return;
        const loadDefaultFilesFolder = async () => {
            const stored = await window.electron.getDefaultFilesDirectory();
            setDefaultFilesFolder(stored ?? "");
        };
        void loadDefaultFilesFolder();
    }, []);

    const handleEditDefaultFilesFolder = async () => {
        const selected = await window.electron.selectDirectory();
        if (!selected) return;
        const ok = await window.electron.setDefaultFilesDirectory(selected);
        if (ok) setDefaultFilesFolder(selected);
    };

    useEffect(() => {
        // Load saved language from electron store
        const loadLanguage = async () => {
            const savedLanguage = await window.electron.getLanguage();
            if (savedLanguage) {
                setCurrentLanguage(savedLanguage);
                await tolgee.changeLanguage(savedLanguage);
            } else {
                const lang = tolgee.getLanguage();
                setCurrentLanguage(lang || "en");
            }
        };
        void loadLanguage();
    }, [tolgee]);

    useEffect(() => {
        let isMounted = true;
        const loadAutomaticUpdatesSetting = async () => {
            const savedValue = await window.electron.invoke(
                "settings:get",
                "automaticUpdates",
            );
            if (isMounted) setAutomaticUpdatesEnabled(savedValue !== false);
        };
        void loadAutomaticUpdatesSetting();
        void window.electron
            .invoke("settings:get", "workingCopySaves")
            .then((savedValue: unknown) => {
                // On by default (ADR 0018), so only an explicit off reads as off
                if (isMounted) setWorkingCopySaves(savedValue !== false);
            });
        // Never answered opens it too (the 3D View asks), so only an explicit off reads as off
        void window.electron
            .invoke("settings:get", VIEW3D_AUTO_OPEN_SETTING)
            .then((savedValue: unknown) => {
                if (isMounted) setView3dAutoOpen(savedValue !== false);
            });
        // The 3D View's answer, given while this is open
        const unsubscribe = window.electron.onSettingsChanged?.((change) => {
            if (VIEW3D_AUTO_OPEN_SETTING in change)
                setView3dAutoOpen(change[VIEW3D_AUTO_OPEN_SETTING] !== false);
        });
        return () => {
            isMounted = false;
            unsubscribe?.();
        };
    }, []);

    const handleLanguageChange = async (languageCode: string) => {
        try {
            await tolgee.changeLanguage(languageCode);
            setCurrentLanguage(languageCode);
            // Save to electron store
            await window.electron.setLanguage(languageCode);
        } catch (error) {
            console.error("Failed to change language:", error);
        }
    };

    const currentLanguageName =
        APP_LANGUAGES.find((lang) => lang.code === currentLanguage)?.name ||
        "English";

    return (
        <>
            <SettingsPanel>
                <SettingRow
                    label={<T keyName="settings.general.language" />}
                    htmlFor="language"
                    description={
                        <TranslationHelpNote language={currentLanguage} />
                    }
                >
                    <Select
                        value={currentLanguage}
                        onValueChange={handleLanguageChange}
                    >
                        <SelectTriggerButton
                            id="language"
                            label={currentLanguageName}
                            className="min-w-120"
                        />
                        <SelectContent>
                            {APP_LANGUAGES.map((language) => (
                                <SelectItem
                                    key={language.code}
                                    value={language.code}
                                >
                                    {language.name}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </SettingRow>

                {/* The web editor keeps its shows in the browser: there's no folder to choose */}
                {!isWebBuild && (
                    <SettingRow
                        label={
                            <T keyName="settings.general.defaultFilesFolder" />
                        }
                        description={
                            <T keyName="settings.general.defaultFilesFolder.description" />
                        }
                    >
                        <div className="flex items-center gap-8">
                            <span
                                className="text-text-subtitle text-sub max-w-[220px] truncate"
                                title={defaultFilesFolder || undefined}
                            >
                                {defaultFilesFolder || (
                                    <T keyName="settings.general.defaultFilesFolder.notSet" />
                                )}
                            </span>
                            <Button
                                type="button"
                                variant="secondary"
                                size="compact"
                                onClick={() =>
                                    void handleEditDefaultFilesFolder()
                                }
                            >
                                <T keyName="settings.general.defaultFilesFolder.edit" />
                            </Button>
                        </div>
                    </SettingRow>
                )}

                {/* Nothing where there's no updater (a web build that isn't kept offline) */}
                <UpdateSettingsRow />
                <OfflineSettingsRow />
                {!isWebBuild && (
                    <SettingRow
                        label={
                            <T keyName="settings.general.automaticDownload" />
                        }
                        description={
                            updateState?.installsOnQuit === false ? (
                                <T keyName="settings.general.automaticDownload.descriptionUpdateNowOnly" />
                            ) : (
                                <T keyName="settings.general.automaticDownload.description" />
                            )
                        }
                        htmlFor="automatic-updates"
                    >
                        <Switch
                            id="automatic-updates"
                            checked={automaticUpdatesEnabled}
                            onCheckedChange={(checked) => {
                                setAutomaticUpdatesEnabled(checked);
                                window.electron.send("settings:set", {
                                    automaticUpdates: checked,
                                });
                            }}
                        />
                    </SettingRow>
                )}

                {/* Saving through a working copy (ADR 0018); the web editor saves in the browser */}
                {!isWebBuild && (
                    <SettingRow
                        label={
                            <T keyName="settings.general.workingCopySaves" />
                        }
                        description={
                            <T keyName="settings.general.workingCopySaves.description" />
                        }
                        htmlFor="working-copy-saves"
                    >
                        <Switch
                            id="working-copy-saves"
                            checked={workingCopySaves}
                            data-testid="settings-working-copy-saves"
                            onCheckedChange={(checked) => {
                                setWorkingCopySaves(checked);
                                window.electron.send("settings:set", {
                                    workingCopySaves: checked,
                                });
                            }}
                        />
                    </SettingRow>
                )}
            </SettingsPanel>

            {/* Desktop windows only: a browser blocks a window opened without a click, and a
                tab can't choose its display */}
            {!isWebBuild && (
                <SettingsPanel
                    heading={<T keyName="settings.general.windows" />}
                >
                    <SettingRow
                        label={
                            <T keyName="settings.general.openView3dWithShow" />
                        }
                        htmlFor="view3d-auto-open"
                    >
                        <Switch
                            id="view3d-auto-open"
                            checked={view3dAutoOpen}
                            data-testid="settings-view3d-auto-open"
                            onCheckedChange={(checked) => {
                                setView3dAutoOpen(checked);
                                window.electron.send("settings:set", {
                                    [VIEW3D_AUTO_OPEN_SETTING]: checked,
                                });
                            }}
                        />
                    </SettingRow>
                    <WindowDisplaySettings />
                </SettingsPanel>
            )}
        </>
    );
}
