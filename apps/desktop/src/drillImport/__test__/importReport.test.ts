import { beforeEach, describe, expect, it } from "vitest";
import {
    rememberDrillImportReport,
    reportExtras,
    reportOf,
    takeDrillImportReport,
    takeDrillImportReportOnLoad,
} from "../importReport";

describe("drill import report", () => {
    beforeEach(() => sessionStorage.clear());

    it("counts moves, not notices: one move off in both pace and curve is one", () => {
        expect(
            reportOf([
                { kind: "pace", page: "5", label: "T1", amount: 0.1 },
                { kind: "curve", page: "5", label: "T1", amount: 0.3 },
                { kind: "curve", page: "6", label: "T1", amount: 0.3 },
                { kind: "merged", page: "6", label: "", amount: 0 },
            ]),
        ).toEqual({
            notices: 2,
            pages: ["5", "6"],
            animations: [],
            equipment: [],
        });
    });

    it("lists animations and equipment no cue carries apart from the moves to check", () => {
        const report = reportOf([
            { kind: "animation", page: "3", label: "Squat Right", amount: 12 },
            { kind: "animation", page: "4", label: "Squat Right", amount: 12 },
            { kind: "equipment", page: "9", label: "2060", amount: 27 },
            { kind: "pace", page: "5", label: "T1", amount: 0.1 },
        ]);
        expect(report).toEqual({
            notices: 1,
            pages: ["5"],
            animations: ["Squat Right"],
            equipment: ["2060"],
        });
        expect(
            reportExtras(
                report,
                (key, params) => `${key} ${JSON.stringify(params)}`,
            ),
        ).toEqual([
            'drillImport.skippedAnimations {"count":1,"names":"Squat Right"}',
            'drillImport.skippedEquipment {"count":1,"ids":"2060"}',
        ]);
    });

    it("ignores a stored report it can't read", () => {
        sessionStorage.setItem("openmarch:drillImportReport", "{}");
        expect(takeDrillImportReport()).toBeNull();
        rememberDrillImportReport([
            { kind: "pause", page: "2", label: "T1", amount: 0 },
        ]);
        expect(takeDrillImportReport()).toEqual({
            notices: 1,
            pages: ["2"],
            animations: [],
            equipment: [],
        });
        // one stored before reports listed animations and equipment still reads
        sessionStorage.setItem(
            "openmarch:drillImportReport",
            JSON.stringify({ notices: 2, pages: ["3"] }),
        );
        expect(takeDrillImportReport()).toEqual({
            notices: 2,
            pages: ["3"],
            animations: [],
            equipment: [],
        });
    });

    it("leaves the report for the window that loads with the show open, and says it once", () => {
        rememberDrillImportReport([
            { kind: "pause", page: "2", label: "T1", amount: 0 },
        ]);
        // The wizard's window opened the show itself; saving it reloads the window
        expect(takeDrillImportReportOnLoad(false)).toBeNull();
        expect(takeDrillImportReportOnLoad(false)).toBeNull();
        // The reloaded window loads with the show open
        expect(takeDrillImportReportOnLoad(true)).toMatchObject({
            notices: 1,
            pages: ["2"],
        });
        expect(takeDrillImportReportOnLoad(true)).toBeNull();
    });
});
