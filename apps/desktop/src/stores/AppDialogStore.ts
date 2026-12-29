import { create } from "zustand";
import { useExportOptionsStore } from "@/components/exporting/exportOptionsStore";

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
     * Web only: tabs making files or with some to save (`useWebExport`), so leaving one keeps it
     * and its options
     */
    keptTabs: Partial<Record<ExportTab, boolean>>;
    setTabKept: (tab: ExportTab, kept: boolean) => void;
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
    if (useAppDialogStore.getState().keptTabs[from]) return;
    if (open && from !== to) useExportOptionsStore.getState().resetTab(from);
}

export const useAppDialogStore = create<AppDialogStore>((set, get) => ({
    exportOpen: false,
    exportTab: "mobile",
    keptTabs: {},
    setTabKept: (tab, kept) =>
        set(({ keptTabs }) => ({ keptTabs: { ...keptTabs, [tab]: kept } })),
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
