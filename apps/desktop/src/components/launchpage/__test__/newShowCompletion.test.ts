import { describe, expect, vi, beforeEach } from "vitest";
import { describeDbTests } from "@/test/base";
import { QueryClient } from "@tanstack/react-query";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import {
    completeNewShow,
    resolveNewShowFilePath,
    sanitizeFilename,
} from "../newShowCompletion";
import { wizardStateToFormState } from "../newShowTypes";
import type { NewShowWizardState } from "../newShowTypes";
import { getWorkspaceSettingsParsed } from "@/db-functions/workspaceSettings";
import {
    getFieldProperties,
    getFieldPropertiesImage,
} from "@/global/classes/FieldProperties";
import { allDatabaseBeatsQueryOptions } from "@/hooks/queries/useBeats";
import { allDatabasePagesQueryOptions } from "@/hooks/queries/usePages";
import { allDatabaseMeasuresQueryOptions } from "@/hooks/queries/useMeasures";
import { getUtility } from "@/db-functions/utility";
import { getMarchers } from "@/db-functions/marcher";
import { getPagesInOrder } from "@/db-functions/page";
import { getSectionAppearances } from "@/db-functions/sectionAppearance";
import { getMarcherTags, getTags } from "@/db-functions/tag";
import { OPEN_STOPPED_STATUS } from "@om-electron/database/convertOnOpenGate";
import type { DrillShow } from "@openmarch/drill-interop";
import { takeDrillImportReport } from "@/drillImport/importReport";

describe("newShowCompletion helpers", () => {
    it("sanitizeFilename removes invalid characters", () => {
        expect(sanitizeFilename('My Show: "Test"')).toBe("My Show_ _Test_");
    });

    it("resolveNewShowFilePath ensures .dots extension", () => {
        expect(
            resolveNewShowFilePath("My Show", "/Users/me/Documents/My Show"),
        ).toBe("/Users/me/Documents/My Show.dots");
    });

    it("maps split audio and tempo wizard state to completion form state", () => {
        const wizardState: NewShowWizardState = {
            start: { mode: "blank" },
            project: {
                projectName: "Test Show",
                fileLocation: "/tmp/test-show.dots",
            },
            ensemble: {
                activity: "Marching Band",
            },
            field: {
                template:
                    FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES,
                isCustom: false,
            },
            performers: { method: "skip", marchers: [] },
            audio: { method: "skip" },
            tempo: {
                method: "tempo_only",
                tempo: 96,
                timeSignature: "4/4",
            },
            draftFilePath: "/tmp/draft.dots",
        };

        const form = wizardStateToFormState(wizardState);

        expect(form.audio).toEqual({ method: "skip" });
        expect(form.tempo).toEqual({
            method: "tempo_only",
            tempo: 96,
            timeSignature: "4/4",
        });
        expect(form.defaultTempo).toBe(96);
    });
});

describeDbTests("completeNewShow", (it) => {
    let queryClient: QueryClient;

    beforeEach(() => {
        queryClient = new QueryClient({
            defaultOptions: { queries: { retry: false } },
        });
        window.electron ??= {} as typeof window.electron;
        window.electron.log = vi.fn();
        window.electron.databaseIsReady = vi.fn().mockResolvedValue(true);
        window.electron.finalizeNewShowDraft = vi.fn().mockResolvedValue(200);
        window.electron.getDefaultDocumentsPath = vi
            .fn()
            .mockResolvedValue("/tmp");
    });

    it("applies workspace settings, field template, beats, and pages", async ({
        task,
        db,
    }) => {
        const wizardState: NewShowWizardState = {
            start: { mode: "blank" },
            project: {
                projectName: "Test Show",
                fileLocation: `/tmp/test-show-${task.id}.dots`,
                designer: "Designer Name",
                client: "Client Name",
            },
            ensemble: {
                activity: "Marching Band",
            },
            field: {
                template:
                    FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES,
                isCustom: false,
            },
            performers: { method: "skip", marchers: [] },
            audio: { method: "skip" },
            tempo: {
                method: "tempo_only",
                tempo: 100,
                timeSignature: "4/4",
            },
            draftFilePath: "/tmp/draft.dots",
        };

        const form = wizardStateToFormState(wizardState);
        await completeNewShow(form, queryClient);

        const settings = await getWorkspaceSettingsParsed({ db });
        expect(settings.projectName).toBe("Test Show");
        expect(settings.designer).toBe("Designer Name");
        expect(settings.client).toBe("Client Name");
        expect(settings.defaultTempo).toBe(100);
        expect(settings.defaultBeatsPerMeasure).toBe(4);
        expect(settings.defaultNewPageCounts).toBe(16);
        expect(settings.activity).toBe("Marching Band");

        const field = await getFieldProperties();
        expect(field.name).toBe(
            FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES.name,
        );

        const beats = await queryClient.fetchQuery(
            allDatabaseBeatsQueryOptions(),
        );
        expect(beats.length).toBe(1 + 20 * 4);

        const measures = await queryClient.fetchQuery(
            allDatabaseMeasuresQueryOptions(),
        );
        expect(measures.length).toBe(20);

        const pages = await queryClient.fetchQuery(
            allDatabasePagesQueryOptions(),
        );
        expect(pages.length).toBe(6);

        const utility = await getUtility({ db });
        expect(utility?.last_page_counts).toBe(8);

        expect(window.electron.finalizeNewShowDraft).toHaveBeenCalledWith(
            "/tmp/Test Show.dots",
            "Test Show",
        );

        // Analytics keep only the wizard's choices, never the show's name or path
        const remembered = sessionStorage.getItem(
            "openmarch:analytics:newShow",
        );
        expect(Object.keys(JSON.parse(remembered ?? "{}")).sort()).toEqual([
            "audio",
            "fromPreviousShow",
            "marchers",
            "tempo",
        ]);
        expect(remembered).not.toMatch(/Test Show|tmp|Designer/);

        expect(await getFieldPropertiesImage()).toBeNull();
        expect(await getSectionAppearances({ db })).toEqual([]);
        expect(await getTags({ db })).toEqual([]);
        expect(await getMarcherTags({ db })).toEqual([]);
    });

    it("creates tempo-only show with 3/4 time signature", async ({
        task,
        db,
    }) => {
        const wizardState: NewShowWizardState = {
            start: { mode: "blank" },
            project: {
                projectName: "Triple Meter Show",
                fileLocation: `/tmp/triple-meter-${task.id}.dots`,
            },
            ensemble: {
                activity: "Marching Band",
            },
            field: {
                template:
                    FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES,
                isCustom: false,
            },
            performers: { method: "skip", marchers: [] },
            audio: { method: "skip" },
            tempo: {
                method: "tempo_only",
                tempo: 120,
                timeSignature: "3/4",
            },
            draftFilePath: "/tmp/draft.dots",
        };

        const form = wizardStateToFormState(wizardState);
        await completeNewShow(form, queryClient);

        const settings = await getWorkspaceSettingsParsed({ db });
        expect(settings.defaultBeatsPerMeasure).toBe(3);
        expect(settings.defaultNewPageCounts).toBe(12);

        const beats = await queryClient.fetchQuery(
            allDatabaseBeatsQueryOptions(),
        );
        expect(beats.length).toBe(1 + 20 * 3);

        const utility = await getUtility({ db });
        expect(utility?.last_page_counts).toBe(6);
    });

    it("starts the second page on the second beat when tempo is skipped", async ({
        task,
        db,
    }) => {
        const wizardState: NewShowWizardState = {
            start: { mode: "blank" },
            project: {
                projectName: "No Tempo Show",
                fileLocation: `/tmp/no-tempo-${task.id}.dots`,
            },
            ensemble: {
                activity: "Marching Band",
            },
            field: {
                template:
                    FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES,
                isCustom: false,
            },
            performers: { method: "skip", marchers: [] },
            audio: { method: "skip" },
            tempo: { method: "skip" },
            draftFilePath: "/tmp/draft.dots",
        };

        await completeNewShow(wizardStateToFormState(wizardState), queryClient);

        const pages = await getPagesInOrder({ tx: db });
        expect(pages.map((page) => page.beatObject.position)).toEqual([
            0, 1, 17, 33, 49, 65, 81, 97,
        ]);
    });

    it("aborts when audio method is audio but no audio files exist", async ({
        task,
        db: _db,
    }) => {
        window.electron.getAudioFilesDetails = vi.fn().mockResolvedValue([]);

        const wizardState: NewShowWizardState = {
            start: { mode: "blank" },
            project: {
                projectName: "Audio Show",
                fileLocation: `/tmp/audio-show-${task.id}.dots`,
            },
            ensemble: {
                activity: "Marching Band",
            },
            field: {
                template:
                    FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES,
                isCustom: false,
            },
            performers: { method: "skip", marchers: [] },
            audio: { method: "audio" },
            tempo: { method: "skip" },
            draftFilePath: "/tmp/draft.dots",
        };

        const form = wizardStateToFormState(wizardState);
        await expect(completeNewShow(form, queryClient)).rejects.toThrow(
            /audio/i,
        );
        expect(window.electron.finalizeNewShowDraft).not.toHaveBeenCalled();
    });

    it("aborts when tempo method is xml but no measures exist", async ({
        task,
        db: _db,
    }) => {
        const wizardState: NewShowWizardState = {
            start: { mode: "blank" },
            project: {
                projectName: "XML Show",
                fileLocation: `/tmp/xml-show-${task.id}.dots`,
            },
            ensemble: {
                activity: "Marching Band",
            },
            field: {
                template:
                    FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES,
                isCustom: false,
            },
            performers: { method: "skip", marchers: [] },
            audio: { method: "skip" },
            tempo: { method: "xml" },
            draftFilePath: "/tmp/draft.dots",
        };

        const form = wizardStateToFormState(wizardState);
        await expect(completeNewShow(form, queryClient)).rejects.toThrow(
            /musicxml|imported/i,
        );
        expect(window.electron.finalizeNewShowDraft).not.toHaveBeenCalled();
    });

    it("aborts when tempo_only is missing time signature", async ({
        task,
        db,
    }) => {
        const wizardState: NewShowWizardState = {
            start: { mode: "blank" },
            project: {
                projectName: "Invalid Tempo Show",
                fileLocation: `/tmp/invalid-tempo-${task.id}.dots`,
            },
            ensemble: {
                activity: "Marching Band",
            },
            field: {
                template:
                    FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES,
                isCustom: false,
            },
            performers: { method: "skip", marchers: [] },
            audio: { method: "skip" },
            tempo: { method: "tempo_only", tempo: 120 },
            draftFilePath: "/tmp/draft.dots",
        };

        const form = wizardStateToFormState(wizardState);
        const settingsBefore = await getWorkspaceSettingsParsed({ db });

        await expect(completeNewShow(form, queryClient)).rejects.toThrow(
            /tempo and time signature/i,
        );

        const settingsAfter = await getWorkspaceSettingsParsed({ db });
        expect(settingsAfter.projectName).toBe(settingsBefore.projectName);
        expect(window.electron.finalizeNewShowDraft).not.toHaveBeenCalled();
    });

    it("does not duplicate tempo-only timing data when completion is retried", async ({
        task,
        db: _db,
    }) => {
        window.electron.finalizeNewShowDraft = vi
            .fn()
            .mockResolvedValueOnce(-1)
            .mockResolvedValueOnce(200);

        const wizardState: NewShowWizardState = {
            start: { mode: "blank" },
            project: {
                projectName: "Retry Show",
                fileLocation: `/tmp/retry-show-${task.id}.dots`,
            },
            ensemble: {
                activity: "Marching Band",
            },
            field: {
                template:
                    FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES,
                isCustom: false,
            },
            performers: { method: "skip", marchers: [] },
            audio: { method: "skip" },
            tempo: {
                method: "tempo_only",
                tempo: 100,
                timeSignature: "4/4",
            },
            draftFilePath: "/tmp/draft.dots",
        };

        const form = wizardStateToFormState(wizardState);

        await expect(completeNewShow(form, queryClient)).rejects.toThrow(
            /failed to save show/i,
        );
        // A show that wasn't saved isn't reported as created
        expect(
            sessionStorage.getItem("openmarch:analytics:newShow"),
        ).toBeNull();
        await completeNewShow(form, queryClient);

        const beats = await queryClient.fetchQuery(
            allDatabaseBeatsQueryOptions(),
        );
        expect(beats.length).toBe(1 + 20 * 4);

        const measures = await queryClient.fetchQuery(
            allDatabaseMeasuresQueryOptions(),
        );
        expect(measures.length).toBe(20);

        const pages = await queryClient.fetchQuery(
            allDatabasePagesQueryOptions(),
        );
        expect(pages.length).toBe(6);
    });

    it("does not duplicate marchers when completion is retried", async ({
        task,
        db,
    }) => {
        window.electron.finalizeNewShowDraft = vi
            .fn()
            .mockResolvedValueOnce(-1)
            .mockResolvedValueOnce(200);

        const wizardState: NewShowWizardState = {
            start: { mode: "blank" },
            project: {
                projectName: "Performer Retry Show",
                fileLocation: `/tmp/performer-retry-${task.id}.dots`,
            },
            ensemble: {
                activity: "Marching Band",
            },
            field: {
                template:
                    FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES,
                isCustom: false,
            },
            performers: {
                method: "add",
                marchers: [
                    {
                        section: "Trumpet",
                        drill_prefix: "T",
                        drill_order: 1,
                    },
                    {
                        section: "Trumpet",
                        drill_prefix: "T",
                        drill_order: 2,
                    },
                ],
            },
            audio: { method: "skip" },
            tempo: {
                method: "tempo_only",
                tempo: 100,
                timeSignature: "4/4",
            },
            draftFilePath: "/tmp/draft.dots",
        };

        const form = wizardStateToFormState(wizardState);

        await expect(completeNewShow(form, queryClient)).rejects.toThrow(
            /failed to save show/i,
        );
        await completeNewShow(form, queryClient);

        const marchers = await getMarchers({ db });
        expect(marchers).toHaveLength(2);
    });

    it("applies imported previous dots performers and first-page coordinates", async ({
        task,
        db,
    }) => {
        const importedField =
            FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES;
        const fieldImage = new Uint8Array([1, 2, 3, 4, 5]);
        const wizardState: NewShowWizardState = {
            start: { mode: "importPrevious" },
            project: {
                projectName: "Imported Previous Show",
                fileLocation: `/tmp/imported-previous-${task.id}.dots`,
            },
            ensemble: {
                activity: "Marching Band",
            },
            field: {
                template: importedField,
                isCustom: false,
            },
            performers: {
                method: "add",
                marchers: [
                    {
                        section: "Trumpet",
                        drill_prefix: "T",
                        drill_order: 1,
                    },
                    {
                        section: "Trumpet",
                        drill_prefix: "T",
                        drill_order: 2,
                    },
                ],
            },
            audio: { method: "skip" },
            tempo: { method: "skip" },
            draftFilePath: "/tmp/draft.dots",
            previousDotsImport: {
                sourcePath: "/tmp/source.dots",
                field: {
                    template: importedField,
                    isCustom: false,
                },
                fieldImage,
                performers: {
                    method: "add",
                    marchers: [
                        {
                            section: "Trumpet",
                            drill_prefix: "T",
                            drill_order: 1,
                        },
                        {
                            section: "Trumpet",
                            drill_prefix: "T",
                            drill_order: 2,
                        },
                    ],
                },
                coordinates: [
                    {
                        drill_prefix: "T",
                        drill_order: 1,
                        x: 321,
                        y: 654,
                    },
                    {
                        drill_prefix: "T",
                        drill_order: 2,
                        x: 987,
                        y: 123,
                    },
                ],
                sectionAppearances: [
                    {
                        section: "Trumpet",
                        fill_color: { r: 255, g: 0, b: 0, a: 1 },
                        outline_color: { r: 0, g: 0, b: 0, a: 1 },
                        shape_type: "circle",
                        visible: true,
                        label_visible: true,
                    },
                ],
                tags: [
                    {
                        key: 10,
                        name: "Soloists",
                        description: "Featured performers",
                        icon: "star",
                        color_hex: "#ff0000",
                    },
                    {
                        key: 20,
                        name: "Front",
                        description: null,
                        icon: null,
                        color_hex: "#00ff00",
                    },
                ],
                marcherTags: [
                    {
                        drill_prefix: "T",
                        drill_order: 1,
                        tagKey: 10,
                    },
                    {
                        drill_prefix: "T",
                        drill_order: 2,
                        tagKey: 20,
                    },
                    {
                        drill_prefix: "T",
                        drill_order: 1,
                        tagKey: 20,
                    },
                ],
                pageNumberOffset: 18,
            },
        };

        await completeNewShow(wizardStateToFormState(wizardState), queryClient);

        const marchers = await getMarchers({ db });
        const marcherByDrillNumber = new Map(
            marchers.map((marcher) => [
                `${marcher.drill_prefix}${marcher.drill_order}`,
                marcher,
            ]),
        );

        const t1 = marcherByDrillNumber.get("T1");
        const t2 = marcherByDrillNumber.get("T2");
        expect(t1).toBeDefined();
        expect(t2).toBeDefined();
        // The first-page coordinates are the homes (P9.3)
        const firstPagePosition = (marcher: (typeof marchers)[number]) => ({
            x: marcher.home_x,
            y: marcher.home_y,
        });
        expect(firstPagePosition(t1!)).toMatchObject({
            x: 321,
            y: 654,
        });
        expect(firstPagePosition(t2!)).toMatchObject({
            x: 987,
            y: 123,
        });

        const importedImage = await getFieldPropertiesImage();
        expect(importedImage).toEqual(fieldImage);

        const sectionAppearances = await getSectionAppearances({ db });
        expect(sectionAppearances).toHaveLength(1);
        expect(sectionAppearances[0]).toMatchObject({
            section: "Trumpet",
            fill_color: { r: 255, g: 0, b: 0, a: 1 },
            outline_color: { r: 0, g: 0, b: 0, a: 1 },
            shape_type: "circle",
            visible: true,
            label_visible: true,
        });

        const tags = await getTags({ db });
        expect(tags).toHaveLength(2);
        const tagByName = new Map(tags.map((tag) => [tag.name, tag]));
        expect(tagByName.get("Soloists")).toMatchObject({
            description: "Featured performers",
            icon: "star",
            color_hex: "#ff0000",
        });
        expect(tagByName.get("Front")).toMatchObject({
            description: null,
            icon: null,
            color_hex: "#00ff00",
        });

        const marcherTags = await getMarcherTags({ db });
        expect(marcherTags).toHaveLength(3);
        const soloistsId = tagByName.get("Soloists")!.id;
        const frontId = tagByName.get("Front")!.id;
        const marcherTagKeys = new Set(
            marcherTags.map(
                (marcherTag) => `${marcherTag.marcher_id}:${marcherTag.tag_id}`,
            ),
        );
        expect(marcherTagKeys).toEqual(
            new Set([
                `${t1!.id}:${soloistsId}`,
                `${t2!.id}:${frontId}`,
                `${t1!.id}:${frontId}`,
            ]),
        );

        const settings = await getWorkspaceSettingsParsed({ db });
        expect(settings.pageNumberOffset).toBe(18);
    });

    /** A minimal imported show: two trumpets with first-page coordinates. */
    const importedTrumpets = (taskId: string): NewShowWizardState => {
        const field = {
            template:
                FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES,
            isCustom: false,
        };
        const marchers = [1, 2].map((n) => ({
            section: "Trumpet",
            drill_prefix: "T",
            drill_order: n,
        }));
        return {
            start: { mode: "importPrevious" },
            project: {
                projectName: "Timeline Import",
                fileLocation: `/tmp/timeline-import-${taskId}.dots`,
            },
            ensemble: { activity: "Marching Band" },
            field,
            performers: { method: "add", marchers },
            audio: { method: "skip" },
            tempo: { method: "skip" },
            draftFilePath: "/tmp/draft.dots",
            previousDotsImport: {
                sourcePath: "/tmp/source.dots",
                field,
                fieldImage: null,
                performers: { method: "add", marchers },
                coordinates: [
                    { drill_prefix: "T", drill_order: 1, x: 321, y: 654 },
                    { drill_prefix: "T", drill_order: 2, x: 987, y: 123 },
                ],
                sectionAppearances: [],
                tags: [],
                marcherTags: [],
                pageNumberOffset: 0,
            },
        };
    };

    it("imported first-page coordinates are the homes (P9.3)", async ({
        task,
        db,
    }) => {
        await completeNewShow(
            wizardStateToFormState(importedTrumpets(task.id)),
            queryClient,
        );

        const marchers = await getMarchers({ db });
        const byDrill = new Map(
            marchers.map((m) => [`${m.drill_prefix}${m.drill_order}`, m]),
        );
        expect(byDrill.get("T1")).toMatchObject({ home_x: 321, home_y: 654 });
        expect(byDrill.get("T2")).toMatchObject({ home_x: 987, home_y: 123 });
    });

    it("finishes quietly when the main process stopped the open and already said why", async ({
        task,
        db,
    }) => {
        expect(db).toBeDefined(); // the fixture sets up the database
        window.electron.finalizeNewShowDraft = vi
            .fn()
            .mockResolvedValue(OPEN_STOPPED_STATUS);

        await expect(
            completeNewShow(
                wizardStateToFormState(importedTrumpets(task.id)),
                queryClient,
            ),
        ).resolves.toBeUndefined();
    });

    it("still fails on any other finalize status", async ({ task, db }) => {
        expect(db).toBeDefined(); // the fixture sets up the database
        window.electron.finalizeNewShowDraft = vi.fn().mockResolvedValue(-1);

        await expect(
            completeNewShow(
                wizardStateToFormState(importedTrumpets(task.id)),
                queryClient,
            ),
        ).rejects.toThrow(/Failed to save show/);
    });

    it("a drill from another app brings its cast, pages, page numbering and music lead-in", async ({
        task,
        db,
    }) => {
        const field = {
            template:
                FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES,
            isCustom: false,
        };
        const show: DrillShow = {
            title: "Drill",
            performers: [
                {
                    id: "1",
                    label: "T1",
                    drill_prefix: "T",
                    drill_order: 1,
                    section: "Trumpet",
                },
                {
                    id: "2",
                    label: "T2",
                    drill_prefix: "T",
                    drill_order: 2,
                    section: "Trumpet",
                },
            ],
            props: [],
            supplemental: [],
            sets: [
                {
                    name: "50",
                    startCount: 0,
                    counts: 0,
                    isSubset: false,
                    coordinates: { "1": { x: 0, y: 0 }, "2": { x: 1, y: 0 } },
                },
                {
                    name: "51",
                    startCount: 4,
                    counts: 4,
                    isSubset: false,
                    coordinates: { "1": { x: 0, y: 1 }, "2": { x: 1, y: 1 } },
                },
            ],
            field: { minX: -15, maxX: 15, minY: -8, maxY: 8 },
            grid: {
                border: { minX: -15, maxX: 15, minY: -8, maxY: 8 },
                stepsPerUnitX: 120 / 22.5,
                stepsPerUnitY: 120 / 22.5,
                sidelinesY: [-8, 8],
                hashesY: [],
                yardLinesX: [],
                measurementSystem: "imperial",
            },
            totalCounts: 4,
            // count 0 is 1.5 s into the music, then 0.5 s a count
            audioSync: { path: "music.mp3", timestamps: [1.5, 2, 2.5, 3, 3.5] },
        };
        await completeNewShow(
            wizardStateToFormState({
                start: { mode: "importDrill" },
                project: {
                    projectName: "Drill Import",
                    fileLocation: `/tmp/drill-import-${task.id}.dots`,
                },
                ensemble: { activity: "Marching Band" },
                field,
                performers: { method: "skip", marchers: [] },
                audio: { method: "skip" },
                tempo: { method: "skip" },
                draftFilePath: "/tmp/draft.dots",
                drillImport: { sourcePath: "/tmp/show.drl", show },
            }),
            queryClient,
        );

        const marchers = await getMarchers({ db });
        expect(
            marchers.map((m) => `${m.drill_prefix}${m.drill_order}`).sort(),
        ).toEqual(["T1", "T2"]);
        expect(await getPagesInOrder({ tx: db })).toHaveLength(2);
        const settings = await getWorkspaceSettingsParsed({ db });
        // Page 0 is named by the offset itself: set 50 stays page 50
        expect(settings.pageNumberOffset).toBe(50);
        // The music starts 1.5 s before count 0, so it is trimmed by that much
        expect(settings.audioOffsetSeconds).toBeCloseTo(-1.5, 9);
    });

    /** A new show from a drill with one move it can't keep exactly */
    const completeDrillImport = async (taskId: string) => {
        const field = {
            template:
                FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES,
            isCustom: false,
        };
        const grid = {
            border: { minX: -15, maxX: 15, minY: -8, maxY: 8 },
            stepsPerUnitX: 120 / 22.5,
            stepsPerUnitY: 120 / 22.5,
            sidelinesY: [-8, 8],
            hashesY: [],
            yardLinesX: [],
            measurementSystem: "imperial" as const,
        };
        const show: DrillShow = {
            performers: [
                {
                    id: "1",
                    label: "T1",
                    drill_prefix: "T",
                    drill_order: 1,
                    section: "Trumpet",
                },
            ],
            props: [],
            supplemental: [],
            sets: [
                {
                    name: "1",
                    startCount: 0,
                    counts: 0,
                    isSubset: false,
                    coordinates: { "1": { x: 0, y: 0 } },
                },
                {
                    name: "2",
                    startCount: 8,
                    counts: 8,
                    isSubset: false,
                    coordinates: { "1": { x: 2, y: 0 } },
                    // walks, stands for 4 counts, walks again
                    paths: {
                        "1": {
                            from: { x: 0, y: 0 },
                            segments: [
                                { kind: "line", to: { x: 1, y: 0 }, at: 0.25 },
                                { kind: "line", to: { x: 1, y: 0 }, at: 0.75 },
                                { kind: "line", to: { x: 2, y: 0 }, at: 1 },
                            ],
                        },
                    },
                },
            ],
            field: grid.border,
            grid,
            totalCounts: 8,
        };
        takeDrillImportReport(); // nothing left from another test
        await completeNewShow(
            wizardStateToFormState({
                start: { mode: "importDrill" },
                project: {
                    projectName: "Drill",
                    fileLocation: `/tmp/drill-report-${taskId}.dots`,
                },
                ensemble: { activity: "Marching Band" },
                field,
                performers: { method: "skip", marchers: [] },
                audio: { method: "skip" },
                tempo: { method: "skip" },
                draftFilePath: "/tmp/draft.dots",
                drillImport: { sourcePath: "/tmp/show.drl", show },
            }),
            queryClient,
        );
    };

    it("a drill import leaves the reopened show a report of what it couldn't keep exactly", async ({
        task,
        db,
    }) => {
        expect(db).toBeDefined(); // the fixture sets up the database
        await completeDrillImport(task.id);
        expect(takeDrillImportReport()).toEqual({
            notices: 1,
            pages: ["2"],
            animations: [],
            equipment: [],
        });
        expect(takeDrillImportReport()).toBeNull();
    });

    it("leaves no drill import report when the show was saved but didn't open", async ({
        task,
        db,
    }) => {
        expect(db).toBeDefined(); // the fixture sets up the database
        window.electron.finalizeNewShowDraft = vi
            .fn()
            .mockResolvedValue(OPEN_STOPPED_STATUS);
        await completeDrillImport(task.id);
        // Otherwise the next show opened in this window would say it
        expect(takeDrillImportReport()).toBeNull();
    });
});
