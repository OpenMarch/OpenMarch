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
            styleChanges: 0,
            propPictures: [],
            fieldPictureNotFitted: false,
            musicNotStored: false,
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
            styleChanges: 0,
            propPictures: [],
            fieldPictureNotFitted: false,
            musicNotStored: false,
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

    it("counts a notice about the whole show and names no page for it", () => {
        expect(
            reportOf([
                { kind: "sizeInferred", page: "", label: "props", amount: 3 },
                { kind: "notCarried", page: "", label: "FAB1", amount: 0 },
                { kind: "curve", page: "6", label: "T1", amount: 0.3 },
            ]),
        ).toEqual({
            notices: 3,
            pages: ["6"],
            animations: [],
            equipment: [],
            styleChanges: 0,
            propPictures: [],
            fieldPictureNotFitted: false,
            musicNotStored: false,
        });
        expect(
            reportOf([
                {
                    kind: "pictureUnused",
                    page: "",
                    label: "prop picture 1",
                    amount: 0,
                },
            ]),
        ).toEqual({
            notices: 1,
            pages: [],
            animations: [],
            equipment: [],
            styleChanges: 0,
            propPictures: [],
            fieldPictureNotFitted: false,
            musicNotStored: false,
        });
    });

    it("counts march styles and prop pictures as notices about the whole show, and says what they are", () => {
        const report = reportOf([
            {
                kind: "styleNotApplied",
                page: "",
                label: "march style",
                amount: 14,
            },
            {
                kind: "pictureNotApplied",
                page: "",
                label: "Panel A",
                amount: 2,
            },
            {
                kind: "pictureNotApplied",
                page: "",
                label: "Panel C",
                amount: 1,
            },
            // Another picture whose first wearer has the same label: not merged
            {
                kind: "pictureNotApplied",
                page: "",
                label: "Panel A",
                amount: 3,
            },
        ]);
        expect(report).toEqual({
            notices: 4,
            pages: [],
            animations: [],
            equipment: [],
            styleChanges: 14,
            propPictures: [
                { label: "Panel A", props: 2 },
                { label: "Panel C", props: 1 },
                { label: "Panel A", props: 3 },
            ],
            fieldPictureNotFitted: false,
            musicNotStored: false,
        });
        expect(
            reportExtras(
                report,
                (key, params) => `${key} ${JSON.stringify(params)}`,
            ),
        ).toEqual([
            'drillImport.styleNotApplied {"count":14}',
            'drillImport.pictureNotApplied {"count":3,"props":6,"names":"Panel A, Panel C, Panel A"}',
        ]);
        rememberDrillImportReport([
            {
                kind: "styleNotApplied",
                page: "",
                label: "march style",
                amount: 3,
            },
        ]);
        expect(takeDrillImportReport()).toMatchObject({
            notices: 1,
            styleChanges: 3,
            propPictures: [],
            fieldPictureNotFitted: false,
            musicNotStored: false,
        });
        rememberDrillImportReport([
            {
                kind: "pictureNotApplied",
                page: "",
                label: "Panel A",
                amount: 2,
            },
        ]);
        expect(takeDrillImportReport()).toMatchObject({
            propPictures: [{ label: "Panel A", props: 2 }],
        });
    });

    it("says a field picture may not line up, in the report it keeps for the opened show", () => {
        rememberDrillImportReport([
            {
                kind: "fieldPictureNotFitted",
                page: "",
                label: "field picture",
                amount: 0,
            },
        ]);
        const report = takeDrillImportReport();
        expect(report).toMatchObject({
            notices: 1,
            pages: [],
            fieldPictureNotFitted: true,
        });
        expect(
            reportExtras(
                report!,
                (key, params) => `${key} ${JSON.stringify(params)}`,
            ),
        ).toEqual(["drillImport.fieldPictureNotFitted {}"]);
    });

    it("says the drill's music couldn't be added, in the report it keeps for the opened show", () => {
        rememberDrillImportReport([
            { kind: "musicNotStored", page: "", label: "music", amount: 0 },
        ]);
        const report = takeDrillImportReport();
        expect(report).toMatchObject({
            notices: 1,
            pages: [],
            musicNotStored: true,
            fieldPictureNotFitted: false,
        });
        expect(
            reportExtras(
                report!,
                (key, params) => `${key} ${JSON.stringify(params)}`,
            ),
        ).toEqual(["drillImport.musicNotStored {}"]);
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
            styleChanges: 0,
            propPictures: [],
            fieldPictureNotFitted: false,
            musicNotStored: false,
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
            styleChanges: 0,
            propPictures: [],
            fieldPictureNotFitted: false,
            musicNotStored: false,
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
