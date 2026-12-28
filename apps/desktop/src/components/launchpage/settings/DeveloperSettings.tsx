import { Input, Switch } from "@openmarch/ui";
import { T } from "@tolgee/react";
import React, { useEffect, useRef } from "react";
import tolgee from "@/global/singletons/Tolgee";
import { RemoveInContextTools } from "@/global/singletons/Tolgee";
import SettingRow from "@/settings/SettingRow";
import SettingsPanel from "@/settings/SettingsPanel";

export default function DeveloperSettings() {
    const [tolgeeDevTools, setTolgeeDevTools] = React.useState<boolean>(false);
    const [tolgeeApiKey, setTolgeeApiKey] = React.useState<string>("");
    // The switch as last set, for tools still loading when it's turned off again
    const toolsWanted = useRef(false);

    useEffect(() => {
        void window.electron
            .invoke("settings:get", "tolgeeApiKey")
            .then((tolgeeApiKey) => {
                if (tolgeeApiKey === undefined) {
                    setTolgeeApiKey("");
                } else {
                    setTolgeeApiKey(tolgeeApiKey);
                }
            });
        void window.electron
            .invoke("settings:get", "tolgeeDevTools")
            .then((tolgeeDevTools) => {
                if (tolgeeDevTools === undefined) {
                    setTolgeeDevTools(false);
                } else {
                    setTolgeeDevTools(tolgeeDevTools);
                }
            });
    }, []);

    return (
        <SettingsPanel>
            <SettingRow
                label={<T keyName="settings.tolgeeDevToolsToggle" />}
                htmlFor="tolgee-dev-tools"
            >
                <Switch
                    id="tolgee-dev-tools"
                    checked={tolgeeDevTools}
                    onCheckedChange={(checked) => {
                        setTolgeeDevTools(checked);
                        toolsWanted.current = checked;
                        window.electron.send("settings:set", {
                            tolgeeDevTools: checked,
                        });
                        if (checked) {
                            tolgee.updateOptions({
                                apiKey: tolgeeApiKey,
                            });
                            // 880 KiB, so loaded only once turned on
                            void import("@tolgee/web/tools").then(
                                ({ InContextTools }) => {
                                    if (toolsWanted.current)
                                        tolgee.addPlugin(InContextTools());
                                },
                            );
                        } else {
                            tolgee.updateOptions({
                                apiKey: undefined,
                            });
                            tolgee.addPlugin(RemoveInContextTools());
                        }
                    }}
                />
            </SettingRow>

            {tolgeeDevTools && (
                <SettingRow
                    label={<T keyName="settings.tolgeeApiKeyPlaceholder" />}
                    htmlFor="tolgee-api-key"
                >
                    <Input
                        id="tolgee-api-key"
                        type="text"
                        value={tolgeeApiKey}
                        className="w-240"
                        onChange={(e) => {
                            setTolgeeApiKey(e.target.value);
                            window.electron.send("settings:set", {
                                tolgeeApiKey: e.target.value,
                            });
                            tolgee.updateOptions({
                                apiKey: e.target.value,
                            });
                        }}
                        required
                        maxLength={64}
                    />
                </SettingRow>
            )}
        </SettingsPanel>
    );
}
