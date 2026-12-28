import { create } from "zustand";
import { useExportOptionsStore } from "@/components/exporting/exportOptionsStore";
import { isWebBuild } from "@/utilities/webBuild";

export type ExportTab =
    | "mobile"
    | "coordinate-sheets"
    | "drill-charts"
    | "video";

/** Open state for app-level dialogs, so actions (shortcuts, the command palette) can open them from anywhere. */
interface AppDialogStore {
    exportOpen: boolean;
    exportTab: ExportTab;
    /**
     * Web only: the Drill Charts tab is making charts or has some to save, so leaving it keeps it
     * and its options
     */
    keepDrillCharts: boolean;
    setKeepDrillCharts: (keep: boolean) => void;
    setExportOpen: (open: boolean) => void;
    setExportTab: (tab: ExportTab) => void;
    openExport: (tab?: ExportTab) => void;
}

/**
 * Leaving an Export tab while Export is open resets that tab's options, as when each tab held its
 * own state and lost it on leaving (fork #1654). Never the tab being opened: an agent's approved
 * export fills its tab's options just before opening it.
 */
function resetLeftTab(from: ExportTab, to: ExportTab, open: boolean): void {
    // The web build has no coordinate sheets: that tab shows as Video there
    const shown = (tab: ExportTab) =>
        isWebBuild && tab === "coordinate-sheets" ? "video" : tab;
    if (from === "drill-charts" && useAppDialogStore.getState().keepDrillCharts)
        return;
    if (open && shown(from) !== shown(to))
        useExportOptionsStore.getState().resetTab(shown(from));
}

export const useAppDialogStore = create<AppDialogStore>((set, get) => ({
    exportOpen: false,
    exportTab: "mobile",
    keepDrillCharts: false,
    setKeepDrillCharts: (keepDrillCharts) => set({ keepDrillCharts }),
    setExportOpen: (exportOpen) => {
        set({ exportOpen });
        if (!exportOpen) useExportOptionsStore.getState().reset();
    },
    setExportTab: (exportTab) => {
        const { exportTab: from, exportOpen } = get();
        resetLeftTab(from, exportTab, exportOpen);
        set({ exportTab });
    },
    openExport: (tab = "mobile") => {
        const { exportTab: from, exportOpen } = get();
        resetLeftTab(from, tab, exportOpen);
        set({ exportOpen: true, exportTab: tab });
    },
}));
