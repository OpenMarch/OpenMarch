import { beforeEach, describe, expect, it, vi } from "vitest";
import {
    DEFAULT_DRILL_CHART_OPTIONS,
    useExportOptionsStore,
} from "@/components/exporting/exportOptionsStore";
import { useAppDialogStore } from "../AppDialogStore";

vi.mock("@/utilities/webBuild", async (original) => ({
    ...(await original<typeof import("@/utilities/webBuild")>()),
    isWebBuild: true,
}));

const dialog = () => useAppDialogStore.getState();
const options = () => useExportOptionsStore.getState();

describe("leaving the Drill Charts tab in the web editor", () => {
    beforeEach(() => {
        dialog().setKeepDrillCharts(false);
        dialog().setExportOpen(false);
        dialog().openExport("drill-charts");
        options().setDrillChartOptions({ individualCharts: true });
        options().setVideoOptions({ frameRate: 60 });
    });

    it.each(["video", "mobile"] as const)(
        "resets its options, not the video's, for %s",
        (tab) => {
            dialog().setExportTab(tab);
            expect(options().drillCharts).toEqual(DEFAULT_DRILL_CHART_OPTIONS);
            expect(options().video.frameRate).toBe(60);
        },
    );

    it("keeps its options while it has charts to make or save", () => {
        dialog().setKeepDrillCharts(true);
        dialog().setExportTab("video");
        expect(options().drillCharts.individualCharts).toBe(true);
    });

    it("resets them when Export closes, even so", () => {
        dialog().setKeepDrillCharts(true);
        dialog().setExportOpen(false);
        expect(options().drillCharts).toEqual(DEFAULT_DRILL_CHART_OPTIONS);
    });
});
