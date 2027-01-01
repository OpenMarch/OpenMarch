import { beforeEach, describe, expect, it } from "vitest";
import {
    DEFAULT_COORDINATE_SHEET_OPTIONS,
    DEFAULT_DRILL_CHART_OPTIONS,
    useExportOptionsStore,
} from "@/components/exporting/exportOptionsStore";
import { useAppDialogStore } from "../AppDialogStore";

const dialog = () => useAppDialogStore.getState();
const options = () => useExportOptionsStore.getState();

describe("leaving an Export tab", () => {
    beforeEach(() => {
        dialog().setTabKept("drill-charts", false);
        dialog().setExportOpen(false);
        dialog().openExport("drill-charts");
        options().setDrillChartOptions({ individualCharts: true });
        options().setCoordinateSheetOptions({ useXY: true });
        options().setVideoOptions({ frameRate: 60 });
    });

    it.each(["coordinate-sheets", "video", "mobile"] as const)(
        "resets its options and no other tab's, for %s",
        (tab) => {
            dialog().setExportTab(tab);
            expect(options().drillCharts).toEqual(DEFAULT_DRILL_CHART_OPTIONS);
            expect(options().coordinateSheets.useXY).toBe(true);
            expect(options().video.frameRate).toBe(60);
        },
    );

    it("keeps its options while it has files to make or save", () => {
        dialog().setTabKept("drill-charts", true);
        dialog().setExportTab("coordinate-sheets");
        expect(options().drillCharts.individualCharts).toBe(true);
        // The other tab isn't kept
        dialog().setExportTab("video");
        expect(options().coordinateSheets).toEqual(
            DEFAULT_COORDINATE_SHEET_OPTIONS,
        );
    });

    it("resets them when Export closes, even so", () => {
        dialog().setTabKept("drill-charts", true);
        dialog().setExportOpen(false);
        expect(options().drillCharts).toEqual(DEFAULT_DRILL_CHART_OPTIONS);
    });
});
