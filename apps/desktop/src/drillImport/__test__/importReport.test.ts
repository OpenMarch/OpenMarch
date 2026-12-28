import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Tolgee, FormatSimple } from "@tolgee/react";
import { FormatIcu } from "@tolgee/format-icu";
import tolgee from "@/global/singletons/Tolgee";
import english from "../../../i18n/en.json";
import { joinListIn } from "@/timeline/timelineText";
import {
    EQUIPMENT_NAME_KEYS,
    EQUIPMENT_WITHOUT_CUE,
    newShowReportLines,
    rememberDrillImportReport,
    reportExtras,
    reportOf,
    somethingNotExact,
    takeDrillImportReport,
    takeDrillImportReportOnLoad,
} from "../importReport";

const t = (key: string, params: Record<string, unknown>) =>
    tolgee.t(key, params as Record<string, string | number>);

describe("what the window a new show opens in says", () => {
    beforeAll(async () => {
        await tolgee.run();
    });
    const linesAfter = (notices: Parameters<typeof reportOf>[0]) => {
        rememberDrillImportReport(notices);
        const report = takeDrillImportReport()!;
        return {
            lines: newShowReportLines(report, t),
            notExact: somethingNotExact(report),
        };
    };

    it("says a drill with nothing to report was imported", () => {
        expect(linesAfter([])).toEqual({
            lines: ["Drill imported."],
            notExact: false,
        });
    });

    it("says in the same message that older versions can't open the show", () => {
        const newer = {
            kind: "newerVersionNeeded",
            page: "",
            label: "exact paths",
            amount: 2,
        } as const;
        const older =
            "Versions of OpenMarch before 0.2.0 can't open this show, because it keeps some paths exactly as they were drawn.";
        expect(linesAfter([newer])).toEqual({
            lines: ["Drill imported.", older],
            notExact: false,
        });
        expect(
            linesAfter([
                { kind: "pace", page: "5", label: "T1", amount: 0.1 },
                newer,
            ]),
        ).toEqual({
            lines: [
                "Drill imported. 1 thing wasn't brought in exactly; check pages 5.",
                older,
            ],
            notExact: true,
        });
    });
});

describe("drill import report", () => {
    it("says how many props lose a turn and how many shapes weren't made", () => {
        const report = reportOf([
            { kind: "propTurnNotApplied", page: "", label: "props", amount: 2 },
            { kind: "shapeNotMade", page: "", label: "props", amount: 3 },
        ]);
        expect(report).toMatchObject({
            notices: 2,
            turningProps: 2,
            shapesNotMade: 3,
        });
        expect(
            reportExtras(report, (key, params) => `${key} ${params.count}`),
        ).toEqual([
            "drillImport.shapeNotMade 3",
            "drillImport.propTurnNotApplied 2",
        ]);
    });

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
            fieldPictureTooLarge: false,
            performerPictures: 0,
            modeledProps: 0,
            standInProps: 0,
            standInKinds: [],
            turningProps: 0,
            shapesNotMade: 0,
            musicNotStored: false,
            newerVersionNeeded: false,
        });
    });

    it("lists animations and equipment no cue carries apart from the moves to check", () => {
        const report = reportOf([
            { kind: "animation", page: "3", label: "Squat Right", amount: 12 },
            { kind: "animation", page: "4", label: "Squat Right", amount: 12 },
            { kind: "equipment", page: "9", label: "air blade", amount: 27 },
            { kind: "equipment", page: "9", label: "5:5500", amount: 2 },
            { kind: "pace", page: "5", label: "T1", amount: 0.1 },
        ]);
        expect(report).toEqual({
            notices: 1,
            pages: ["5"],
            animations: ["Squat Right"],
            equipment: ["air blade", "5:5500"],
            styleChanges: 0,
            propPictures: [],
            fieldPictureNotFitted: false,
            fieldPictureTooLarge: false,
            performerPictures: 0,
            modeledProps: 0,
            standInProps: 0,
            standInKinds: [],
            turningProps: 0,
            shapesNotMade: 0,
            musicNotStored: false,
            newerVersionNeeded: false,
        });
        expect(
            reportExtras(
                report,
                (key, params) => `${key} ${JSON.stringify(params)}`,
                (items) => items.join(" + "),
            ),
        ).toEqual([
            'drillImport.skippedAnimations {"count":1,"names":"Squat Right"}',
            'drillImport.skippedEquipmentNames {"names":"drillImport.equipmentName.spinningBlade {} + drillImport.equipmentName.unknown {\\"id\\":\\"5500\\"}"}',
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
            fieldPictureTooLarge: false,
            performerPictures: 0,
            modeledProps: 0,
            standInProps: 0,
            standInKinds: [],
            turningProps: 0,
            shapesNotMade: 0,
            musicNotStored: false,
            newerVersionNeeded: false,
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
            fieldPictureTooLarge: false,
            performerPictures: 0,
            modeledProps: 0,
            standInProps: 0,
            standInKinds: [],
            turningProps: 0,
            shapesNotMade: 0,
            musicNotStored: false,
            newerVersionNeeded: false,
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
            fieldPictureTooLarge: false,
            performerPictures: 0,
            modeledProps: 0,
            standInProps: 0,
            standInKinds: [],
            turningProps: 0,
            shapesNotMade: 0,
            musicNotStored: false,
            newerVersionNeeded: false,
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
            fieldPictureTooLarge: false,
            performerPictures: 0,
            modeledProps: 0,
            standInProps: 0,
            standInKinds: [],
            turningProps: 0,
            shapesNotMade: 0,
            musicNotStored: false,
            newerVersionNeeded: false,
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

    it("names a prop with no name of its own by its kind, through the report it keeps", () => {
        rememberDrillImportReport([
            {
                kind: "pictureNotApplied",
                page: "",
                label: "p1",
                kindKey: "podium4ft",
                amount: 1,
            },
        ]);
        const t = (key: string, params: Record<string, unknown>) =>
            key.startsWith("drillImport.propKind.")
                ? `<${key}>`
                : `${key} ${String(params.names)}`;
        expect(reportExtras(takeDrillImportReport()!, t)).toEqual([
            "drillImport.pictureNotApplied <drillImport.propKind.podium4ft>",
        ]);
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

    it("says a field picture was too large to bring in", () => {
        rememberDrillImportReport([
            {
                kind: "fieldPictureTooLarge",
                page: "",
                label: "field picture",
                amount: 0,
            },
        ]);
        const report = takeDrillImportReport();
        expect(report).toMatchObject({
            notices: 1,
            pages: [],
            fieldPictureTooLarge: true,
        });
        expect(
            reportExtras(
                report!,
                (key, params) => `${key} ${JSON.stringify(params)}`,
            ),
        ).toEqual(["drillImport.fieldPictureTooLarge {}"]);
    });

    it("says once how many performers wear a picture that isn't brought in", () => {
        rememberDrillImportReport([
            {
                kind: "performerPictures",
                page: "",
                label: "performers",
                amount: 12,
            },
        ]);
        const report = takeDrillImportReport();
        expect(report).toMatchObject({
            notices: 1,
            pages: [],
            performerPictures: 12,
        });
        expect(
            reportExtras(
                report!,
                (key, params) => `${key} ${JSON.stringify(params)}`,
            ),
        ).toEqual(['drillImport.performerPictures {"count":12}']);
    });

    it("says how many props came in as picture models, without counting it as something not brought in", () => {
        const notices = [
            { kind: "propsModeled", page: "", label: "props", amount: 13 },
        ] as const;
        const report = reportOf(notices);
        expect(report).toMatchObject({
            notices: 0,
            pages: [],
            modeledProps: 13,
        });
        expect(
            reportExtras(
                report,
                (key, params) => `${key} ${JSON.stringify(params)}`,
            ),
        ).toEqual(['drillImport.propsModeled {"count":13}']);
        expect(
            reportOf([
                ...notices,
                { kind: "pace", page: "5", label: "T1", amount: 0.1 },
            ]),
        ).toMatchObject({ notices: 1, pages: ["5"], modeledProps: 13 });
        rememberDrillImportReport(notices);
        expect(takeDrillImportReport()).toMatchObject({
            notices: 0,
            modeledProps: 13,
        });
    });

    it("says once how many props came in as a stand-in, as one thing not brought in exactly, and what they are", () => {
        const standIn = (label: string, amount: number) =>
            ({ kind: "propsStandIn", page: "", label, amount }) as const;
        const notices = [
            standIn("timpaniSet", 1),
            standIn("podium2Tier", 2),
            standIn("percussionRack", 1),
            { kind: "propsModeled", page: "", label: "props", amount: 13 },
        ] as const;
        const report = reportOf(notices);
        expect(report).toMatchObject({
            notices: 1,
            pages: [],
            standInProps: 4,
            standInKinds: [
                { kind: "podium2Tier", props: 2 },
                { kind: "timpaniSet", props: 1 },
                { kind: "percussionRack", props: 1 },
            ],
            modeledProps: 13,
        });
        const t = (key: string, params: Record<string, unknown>) =>
            `${key} ${JSON.stringify(params)}`;
        const join = (items: readonly string[]) => items.join(" + ");
        expect(reportExtras(report, t, join)).toEqual([
            'drillImport.propsModeled {"count":13}',
            `drillImport.propsStandIn ${JSON.stringify({
                count: 4,
                kinds: [
                    'drillImport.propKind.podium2Tier {"count":2}',
                    'drillImport.propKind.timpaniSet {"count":1}',
                    'drillImport.propKind.percussionRack {"count":1}',
                ].join(" + "),
            })}`,
        ]);
        rememberDrillImportReport(notices);
        expect(takeDrillImportReport()).toMatchObject({
            standInProps: 4,
            standInKinds: report.standInKinds,
        });
        // Past four kinds, the first three are named and the rest counted
        const many = reportOf([
            standIn("a", 5),
            standIn("b", 4),
            standIn("c", 3),
            standIn("d", 2),
            standIn("e", 1),
        ]);
        expect(reportExtras(many, t, join)).toEqual([
            `drillImport.propsStandIn ${JSON.stringify({
                count: 15,
                kinds: [
                    'drillImport.propKind.a {"count":5}',
                    'drillImport.propKind.b {"count":4}',
                    'drillImport.propKind.c {"count":3}',
                    'drillImport.propKindsMore {"count":3}',
                ].join(" + "),
            })}`,
        ]);
        expect(
            reportExtras(
                reportOf(notices.slice(0, 3).concat(standIn("d", 1))),
                t,
                join,
            )[0],
        ).not.toContain("propKindsMore");
    });

    it("words the stand-in and equipment sentences in English, singular and plural", async () => {
        const tolgee = Tolgee()
            .use(FormatSimple())
            .use(FormatIcu())
            .init({ language: "en", staticData: { en: english } });
        await tolgee.run();
        const t = (key: string, params: Record<string, unknown>) =>
            tolgee.t(key, { ...params } as never);
        const join = (items: readonly string[]) => joinListIn(items, "en");
        const sentences = (notices: Parameters<typeof reportOf>[0]) =>
            reportExtras(reportOf(notices), t, join);
        const standIn = (label: string, amount: number) =>
            ({ kind: "propsStandIn", page: "", label, amount }) as const;
        expect(
            sentences([
                standIn("timpaniSet", 1),
                standIn("podium2Tier", 2),
                standIn("percussionRack", 1),
            ]),
        ).toEqual([
            "4 props came in as stand-ins, since OpenMarch can't draw their shapes yet: 2 two-tier podiums, a timpani set and a percussion rack.",
        ]);
        expect(sentences([standIn("arch", 1)])).toEqual([
            "One prop came in as a stand-in, since OpenMarch can't draw its shape yet: an arch.",
        ]);
        expect(
            sentences([
                standIn("wagon", 3),
                standIn("tunnel", 2),
                standIn("grandPiano", 1),
                standIn("gong", 1),
                standIn("subwoofer", 1),
            ]).at(0),
        ).toBe(
            "8 props came in as stand-ins, since OpenMarch can't draw their shapes yet: 3 wagons, 2 tunnels, a grand piano and 2 more.",
        );
        expect(
            sentences([
                { kind: "equipment", page: "4", label: "air blade", amount: 3 },
                { kind: "equipment", page: "4", label: "baton", amount: 1 },
                { kind: "equipment", page: "4", label: "5:5500", amount: 1 },
            ]),
        ).toEqual([
            "Switches to equipment OpenMarch has no cue for yet weren't brought in: air blade, baton and unknown equipment 5500.",
        ]);
    });

    it("has a name for every piece of equipment no cue carries", () => {
        expect(EQUIPMENT_WITHOUT_CUE.sort()).toEqual(
            Object.keys(EQUIPMENT_NAME_KEYS).sort(),
        );
    });

    it("says nothing about picture models when no prop got one", () => {
        expect(
            reportExtras(
                reportOf([
                    { kind: "pause", page: "2", label: "T1", amount: 0 },
                ]),
                (key) => key,
            ),
        ).toEqual([]);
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
            fieldPictureTooLarge: false,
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
            fieldPictureTooLarge: false,
            performerPictures: 0,
            modeledProps: 0,
            standInProps: 0,
            standInKinds: [],
            turningProps: 0,
            shapesNotMade: 0,
            musicNotStored: false,
            newerVersionNeeded: false,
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
            fieldPictureTooLarge: false,
            performerPictures: 0,
            modeledProps: 0,
            standInProps: 0,
            standInKinds: [],
            turningProps: 0,
            shapesNotMade: 0,
            musicNotStored: false,
            newerVersionNeeded: false,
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
