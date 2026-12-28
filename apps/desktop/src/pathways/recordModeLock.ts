import tolgee from "@/global/singletons/Tolgee";
import { useRecordPathStore } from "./recordPathStore";

/**
 * Why a command of the toolbar, the sidebar or the Inspector is off while Record mode is on
 * (armed, counting in or recording), or undefined while it's off. App makes those three inert
 * then (`recordMode`), so their buttons can't be pressed; their commands say so in the palette.
 */
export function useRecordModeLock(): string | undefined {
    const on = useRecordPathStore((s) => s.phase !== "idle");
    return on ? tolgee.t("commandPalette.offInRecordMode") : undefined;
}
