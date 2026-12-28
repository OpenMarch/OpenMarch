import { T } from "@tolgee/react";
import { Button } from "@openmarch/ui";
import SettingRow from "@/settings/SettingRow";
import { useUpdateState } from "./useUpdateState";

/** Settings › General "Offline use": whether the web editor opens without a connection */
export default function OfflineSettingsRow() {
    const offline = useUpdateState()?.offline;
    if (!offline) return null;
    return (
        <SettingRow
            label={<T keyName="settings.general.offlineUse" />}
            description={
                offline.kind === "downloading" ? (
                    <T
                        keyName="settings.general.offlineUse.downloading"
                        params={{ percent: Math.floor(offline.percent) }}
                    />
                ) : offline.kind === "ready" ? (
                    <T
                        keyName={
                            offline.threeD
                                ? "settings.general.offlineUse.ready"
                                : "settings.general.offlineUse.readyExcept3d"
                        }
                    />
                ) : (
                    <T keyName="offline.failedBody" />
                )
            }
        >
            {offline.kind === "failed" && (
                <Button
                    size="compact"
                    variant="secondary"
                    onClick={() => void window.electron.updates.check()}
                >
                    <T keyName="updates.action.retry" />
                </Button>
            )}
        </SettingRow>
    );
}
