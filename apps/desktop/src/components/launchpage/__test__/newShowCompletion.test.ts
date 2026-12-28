import { describe, expect, vi, beforeEach } from "vitest";
import { describeDbTests, type DbConnection } from "@/test/base";
import { QueryClient } from "@tanstack/react-query";
import { FieldProperties } from "@openmarch/core";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import {
    completeNewShow,
    ensureHistoryTriggers,
    folderOfPath,
    resolveNewShowFilePath,
    sanitizeFilename,
    withFloorArtCropped,
} from "../newShowCompletion";
import { wizardStateToFormState } from "../newShowTypes";
import type { NewShowFormState, NewShowWizardState } from "../newShowTypes";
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
import { NEW_SHOW_SAVE_STATUS } from "@om-electron/main/newShowSaveStatus";
import { OPEN_STOPPED_STATUS } from "@om-electron/database/convertOnOpenGate";
import type { DrillShow } from "@openmarch/drill-interop";
import { TEN_FOOT_GRID } from "@/drillImport/__test__/fixtures";
import { takeDrillImportReport } from "@/drillImport/importReport";
import { drillFloorImage } from "@/drillImport/drillShowAssets";
import { pngHeaderOnly } from "@/showAssets/modelImport/__test__/fixtures";
import { setFieldImage } from "@/db-functions/fieldImage";
import { makePropPictureModels } from "@/drillImport/drillPropPictures";
import { schema } from "@/global/database/db";
import { dropAllUndoTriggers } from "@/db-functions";
import {
    _importMusicXmlFile,
    parseMusicXmlFile,
} from "@/components/music/MusicXmlImport";
import type Page from "@/global/classes/Page";
import type Measure from "@/global/classes/Measure";
import type Beat from "@/global/classes/Beat";
import { getBeats, getMeasures, getPages } from "@/db-functions";

// The real setFieldImage, which one test makes throw to show the show is still created
vi.mock("@/db-functions/fieldImage", async (importOriginal) => {
    const real =
        await importOriginal<typeof import("@/db-functions/fieldImage")>();
    return { ...real, setFieldImage: vi.fn(real.setFieldImage) };
});

// The real prop picture models, but for one test that stands in for them to see they're asked for
vi.mock("@/drillImport/drillPropPictures", async (importOriginal) => {
    const real =
        await importOriginal<
            typeof import("@/drillImport/drillPropPictures")
        >();
    return {
        ...real,
        makePropPictureModels: vi.fn(real.makePropPictureModels),
    };
});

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

    const completeWithField = async (
        taskId: string,
        field: NewShowWizardState["field"],
    ) => {
        await completeNewShow(
            wizardStateToFormState({
                start: { mode: "blank" },
                project: {
                    projectName: "Ids",
                    fileLocation: `/tmp/ids-${taskId}.dots`,
                },
                ensemble: { activity: "Marching Band" },
                field,
                performers: { method: "skip", marchers: [] },
                audio: { method: "skip" },
                tempo: { method: "skip" },
                draftFilePath: "/tmp/draft.dots",
            } as NewShowWizardState),
            queryClient,
        );
        return getFieldProperties();
    };
    // A previous file saved before template ids: the stored JSON, named like a template
    const previousFile = () =>
        new FieldProperties(
            JSON.parse(
                JSON.stringify(
                    FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES,
                ),
            ),
        );

    it("stores the template id of the template the picker gave", async ({
        task,
        db: _db,
    }) => {
        const field = await completeWithField(task.id, {
            template:
                FieldPropertiesTemplates.PRO_FOOTBALL_FIELD_WITH_END_ZONES,
            isCustom: false,
        });
        expect(field.templateId).toBe("PRO_FOOTBALL_FIELD_WITH_END_ZONES");
    });

    it("finds the template of a previous file without an id by its name, and stores it", async ({
        task,
        db: _db,
    }) => {
        const field = await completeWithField(task.id, {
            template: previousFile(),
            isCustom: false,
        });
        expect(field.templateId).toBe(
            "HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES",
        );
    });

    it("gives a previous file's own field no template id", async ({
        task,
        db: _db,
    }) => {
        const field = await completeWithField(task.id, {
            template: new FieldProperties({
                ...previousFile(),
                name: "My gym",
            }),
            isCustom: true,
        });
        expect(field.templateId).toBeUndefined();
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

    for (const [problem, message] of [
        [
            "blockedByWindows",
            /Windows blocked OpenMarch.*Controlled folder.*restart/,
        ],
        ["folderNotWritable", /permission to save in/],
        ["targetInUse", /Another program may be using it/],
    ] as const)
        it(`says why the show couldn't be saved: ${problem}`, async ({
            task,
            db,
        }) => {
            expect(db).toBeDefined(); // the fixture sets up the database
            window.electron.finalizeNewShowDraft = vi
                .fn()
                .mockResolvedValue(NEW_SHOW_SAVE_STATUS[problem]);

            await expect(
                completeNewShow(
                    wizardStateToFormState(importedTrumpets(task.id)),
                    queryClient,
                ),
            ).rejects.toMatchObject({
                message: expect.stringMatching(message),
                aboutFolder: problem !== "targetInUse",
            });
        });

    it.each([
        ["C:/Users/Sam/Documents/Fall Show.dots", "C:/Users/Sam/Documents"],
        ["C:\\Shows\\Fall Show.dots", "C:\\Shows"],
        ["C:/Fall Show.dots", "C:/"],
        ["/Fall Show.dots", "/"],
        ["Fall Show.dots", ""],
    ])("the folder of %s is %s", (path, folder) => {
        expect(folderOfPath(path)).toBe(folder);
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
            field: TEN_FOOT_GRID.border,
            grid: TEN_FOOT_GRID,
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

    it("a drill from another app's props wear the models their pictures were made into", async ({
        task,
        db,
    }) => {
        const tree = `library:tree@${"a".repeat(64)}`;
        vi.mocked(makePropPictureModels).mockImplementationOnce(
            async (show) => ({
                models: new Map(show.props.map((p) => [p.id, tree])),
                withoutPicture: new Set(),
            }),
        );
        const grid = TEN_FOOT_GRID;
        const show: DrillShow = {
            performers: [
                { id: "1", label: "T1", drill_prefix: "T", drill_order: 1 },
            ],
            props: [
                {
                    id: "p",
                    label: "Panel A",
                    drill_prefix: "",
                    drill_order: 0,
                    propSize: { width: 1, depth: 0, height: 1 },
                    propSizeSource: "file",
                    propImage: "tree.png",
                },
            ],
            supplemental: [],
            sets: [
                {
                    name: "1",
                    startCount: 0,
                    counts: 0,
                    isSubset: false,
                    coordinates: { "1": { x: 0, y: 0 }, p: { x: 2, y: 0 } },
                },
                {
                    name: "2",
                    startCount: 4,
                    counts: 4,
                    isSubset: false,
                    coordinates: { "1": { x: 0, y: 1 }, p: { x: 2, y: 0 } },
                },
            ],
            field: grid.border,
            grid,
            totalCounts: 4,
            images: [
                { name: "tree.png", data: new Uint8Array(1), role: "prop" },
            ],
        };
        await completeNewShow(
            wizardStateToFormState({
                start: { mode: "importDrill" },
                project: {
                    projectName: "Drill Import",
                    fileLocation: `/tmp/drill-import-${task.id}.dots`,
                },
                ensemble: { activity: "Marching Band" },
                field: {
                    template:
                        FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES,
                    isCustom: false,
                },
                performers: { method: "skip", marchers: [] },
                audio: { method: "skip" },
                tempo: { method: "skip" },
                draftFilePath: "/tmp/draft.dots",
                drillImport: { sourcePath: "/tmp/show.3dz", show },
            }),
            queryClient,
        );
        expect(makePropPictureModels).toHaveBeenCalledWith(
            show,
            expect.anything(),
        );
        expect(
            (await db.select().from(schema.items).all()).map((i) => i.model),
        ).toEqual([tree]);
        // The import's report doesn't call the picture unapplied
        expect(takeDrillImportReport()?.propPictures ?? []).toEqual([]);
    });

    /** A one-marcher drill carrying a field picture and music */
    const drillWithAssets = (
        taskId: string,
        audio: NewShowWizardState["audio"],
    ): NewShowWizardState => {
        const field = {
            template:
                FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES,
            isCustom: false,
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
            ],
            field: TEN_FOOT_GRID.border,
            grid: TEN_FOOT_GRID,
            totalCounts: 0,
            surface: { name: "surface.png", data: new Uint8Array([7, 8, 9]) },
            audio: { name: "music.mp3", data: new Uint8Array([1, 2, 3]) },
        };
        return {
            start: { mode: "importDrill" },
            project: {
                projectName: "Drill Assets",
                fileLocation: `/tmp/drill-assets-${taskId}.dots`,
            },
            ensemble: { activity: "Marching Band" },
            field,
            performers: { method: "skip", marchers: [] },
            audio,
            tempo: { method: "skip" },
            draftFilePath: "/tmp/draft.dots",
            drillImport: {
                sourcePath: "/tmp/show.3dz",
                show,
                fromPackage: true,
            },
        };
    };

    it("a drill's field picture is on the field and shown, and its music is stored", async ({
        task,
        db,
    }) => {
        expect(db).toBeDefined(); // the fixture sets up the database
        window.electron.insertAudioBytes = vi
            .fn()
            .mockResolvedValue({ success: true, result: [] });
        takeDrillImportReport(); // nothing left from another test

        await completeNewShow(
            wizardStateToFormState(
                drillWithAssets(task.id, { method: "skip" }),
            ),
            queryClient,
        );

        expect(await getFieldPropertiesImage()).toEqual(
            new Uint8Array([7, 8, 9]),
        );
        expect((await getFieldProperties()).showFieldImage).toBe(true);
        expect(window.electron.insertAudioBytes).toHaveBeenCalledTimes(1);
        expect(window.electron.insertAudioBytes).toHaveBeenCalledWith({
            name: "music.mp3",
            data: new Uint8Array([1, 2, 3]),
        });
        expect(takeDrillImportReport()?.musicNotStored ?? false).toBe(false);
    });

    it("a floor picture picked on the Field step wins over the drill's field picture", async ({
        task,
        db,
    }) => {
        expect(db).toBeDefined(); // the fixture sets up the database
        window.electron.insertAudioBytes = vi
            .fn()
            .mockResolvedValue({ success: true, result: [] });
        const state = drillWithAssets(task.id, { method: "skip" });
        const picked = new Uint8Array([4, 5, 6]);

        await completeNewShow(
            wizardStateToFormState({
                ...state,
                field: { ...state.field!, image: picked },
            }),
            queryClient,
        );

        expect(await getFieldPropertiesImage()).toEqual(picked);
    });

    it("on an indoor floor the art the floor picker holds stands, and none means none", async ({
        task,
        db,
    }) => {
        expect(db).toBeDefined(); // the fixture sets up the database
        window.electron.insertAudioBytes = vi
            .fn()
            .mockResolvedValue({ success: true, result: [] });
        const state = drillWithAssets(task.id, { method: "skip" });
        const floor = {
            template: FieldPropertiesTemplates.INDOOR_60x90_6to5,
            isCustom: false,
        };

        // The picker's art was removed: the drill's picture isn't put back
        await completeNewShow(
            wizardStateToFormState({
                ...state,
                ensemble: { activity: "Winter Guard" },
                field: { ...floor, image: null },
                drillImport: {
                    ...state.drillImport!,
                    floorArt: state.drillImport!.show.surface!.data,
                },
            }),
            queryClient,
        );

        expect(await getFieldPropertiesImage()).toBeNull();
    });

    it("leaves an indoor drill's picture out when it's too large to draw, and says so", async ({
        task,
        db,
    }) => {
        expect(db).toBeDefined(); // the fixture sets up the database
        window.electron.insertAudioBytes = vi
            .fn()
            .mockResolvedValue({ success: true, result: [] });
        const state = drillWithAssets(task.id, { method: "skip" });
        const show = {
            ...state.drillImport!.show,
            surface: {
                name: "floor.png",
                data: pngHeaderOnly(20000, 20000),
            },
        };
        const field = {
            template: FieldPropertiesTemplates.INDOOR_60x90_6to5,
            isCustom: false,
        };
        const floorArt = drillFloorImage(show, field);

        await completeNewShow(
            wizardStateToFormState({
                ...state,
                ensemble: { activity: "Winter Guard" },
                field: { ...field, image: floorArt },
                drillImport: { ...state.drillImport!, show, floorArt },
            }),
            queryClient,
        );

        expect(await getFieldPropertiesImage()).toBeNull();
        expect(takeDrillImportReport()?.fieldPictureTooLarge).toBe(true);
    });

    /** The picture on the field of a show made on `template`, its picker holding no art */
    const pictureOn = async (
        id: string,
        template: "INDOOR_60x90_6to5" | "COLLEGE_FOOTBALL_FIELD_NO_END_ZONES",
        offered: boolean,
    ) => {
        window.electron.insertAudioBytes = vi
            .fn()
            .mockResolvedValue({ success: true, result: [] });
        const state = drillWithAssets(id, { method: "skip" });
        const drill = state.drillImport!;
        await completeNewShow(
            wizardStateToFormState({
                ...state,
                field: {
                    template: FieldPropertiesTemplates[template],
                    isCustom: false,
                    image: null,
                },
                drillImport: {
                    ...drill,
                    floorArt: offered ? drill.show.surface!.data : null,
                },
            }),
            queryClient,
        );
        return await getFieldPropertiesImage();
    };

    it("a drill's picture the floor picker never offered still comes in", async ({
        task,
        db,
    }) => {
        expect(db).toBeDefined(); // the fixture sets up the database
        // Nobody saw it in the picker, so nobody turned it down
        expect(await pictureOn(task.id, "INDOOR_60x90_6to5", false)).toEqual(
            new Uint8Array([7, 8, 9]),
        );
    });

    it("a drill's floor art still comes in when another field is picked instead", async ({
        task,
        db,
    }) => {
        expect(db).toBeDefined(); // the fixture sets up the database
        expect(
            await pictureOn(
                task.id,
                "COLLEGE_FOOTBALL_FIELD_NO_END_ZONES",
                true,
            ),
        ).toEqual(new Uint8Array([7, 8, 9]));
    });

    it("an indoor floor's art set to fill that can't be read for cropping is stored filling the floor", async ({
        task,
        db,
    }) => {
        expect(db).toBeDefined(); // the fixture sets up the database
        window.electron.insertAudioBytes = vi
            .fn()
            .mockResolvedValue({ success: true, result: [] });
        const state = drillWithAssets(task.id, { method: "skip" });
        const art = new Uint8Array([4, 5, 6]);

        await completeNewShow(
            wizardStateToFormState({
                ...state,
                ensemble: { activity: "Winter Guard" },
                field: {
                    template: new FieldProperties({
                        ...FieldPropertiesTemplates.INDOOR_60x90_6to5,
                        imageFillOrFit: "fill",
                    }),
                    isCustom: false,
                    image: art,
                },
            }),
            queryClient,
        );

        expect(await getFieldPropertiesImage()).toEqual(art);
        expect((await getFieldProperties()).imageFillOrFit).toBe("fill");
    });

    it("a .3dz field picture it can't fit to the field is kept whole, and the report says so", async ({
        task,
        db,
    }) => {
        expect(db).toBeDefined(); // the fixture sets up the database
        window.electron.insertAudioBytes = vi
            .fn()
            .mockResolvedValue({ success: true, result: [] });
        takeDrillImportReport(); // nothing left from another test

        // Its bytes aren't a picture whose size can be read
        await completeNewShow(
            wizardStateToFormState(
                drillWithAssets(task.id, { method: "skip" }),
            ),
            queryClient,
        );

        expect(await getFieldPropertiesImage()).toEqual(
            new Uint8Array([7, 8, 9]),
        );
        expect(takeDrillImportReport()?.fieldPictureNotFitted).toBe(true);
    });

    it("a .drl's field picture is put on the field as it is, with nothing to report about it", async ({
        task,
        db,
    }) => {
        expect(db).toBeDefined(); // the fixture sets up the database
        window.electron.insertAudioBytes = vi
            .fn()
            .mockResolvedValue({ success: true, result: [] });
        const state = drillWithAssets(task.id, { method: "skip" });
        takeDrillImportReport(); // nothing left from another test

        await completeNewShow(
            wizardStateToFormState({
                ...state,
                drillImport: {
                    // Told by its bytes: a renamed file is still what it is
                    sourcePath: "/tmp/show.3dz",
                    fromPackage: false,
                    show: state.drillImport!.show,
                },
            }),
            queryClient,
        );

        expect(await getFieldPropertiesImage()).toEqual(
            new Uint8Array([7, 8, 9]),
        );
        expect(takeDrillImportReport()?.fieldPictureNotFitted ?? false).toBe(
            false,
        );
    });

    it("a drill whose music the show refuses still makes the show, and the report says so", async ({
        task,
        db,
    }) => {
        expect(db).toBeDefined(); // the fixture sets up the database
        window.electron.insertAudioBytes = vi.fn().mockResolvedValue({
            success: false,
            error: { message: "The music is larger than 200 MB" },
        });
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        takeDrillImportReport(); // nothing left from another test

        await completeNewShow(
            wizardStateToFormState(
                drillWithAssets(task.id, { method: "skip" }),
            ),
            queryClient,
        );

        // Left for the window the saved show reloads into
        expect(takeDrillImportReport()?.musicNotStored).toBe(true);
        log.mockRestore();
    });

    it("a drill whose music can't be stored still makes the show, and says so in the log and the report", async ({
        task,
        db,
    }) => {
        window.electron.insertAudioBytes = vi
            .fn()
            .mockRejectedValue(new Error("no handler"));
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        takeDrillImportReport(); // nothing left from another test

        await completeNewShow(
            wizardStateToFormState(
                drillWithAssets(task.id, { method: "skip" }),
            ),
            queryClient,
        );

        const marchers = await getMarchers({ db });
        expect(
            marchers.map((m) => `${m.drill_prefix}${m.drill_order}`),
        ).toEqual(["T1"]);
        expect(log).toHaveBeenCalledWith(
            "The drill's music was not stored",
            expect.any(Error),
        );
        expect(takeDrillImportReport()?.musicNotStored).toBe(true);
        log.mockRestore();
    });

    it("a drill whose field picture can't be set still makes the show, and says so in the log", async ({
        task,
        db,
    }) => {
        window.electron.insertAudioBytes = vi
            .fn()
            .mockResolvedValue({ success: true, result: [] });
        vi.mocked(setFieldImage).mockRejectedValueOnce(new Error("disk full"));
        const log = vi.spyOn(console, "error").mockImplementation(() => {});

        await completeNewShow(
            wizardStateToFormState(
                drillWithAssets(task.id, { method: "skip" }),
            ),
            queryClient,
        );

        const marchers = await getMarchers({ db });
        expect(
            marchers.map((m) => `${m.drill_prefix}${m.drill_order}`),
        ).toEqual(["T1"]);
        expect(window.electron.insertAudioBytes).toHaveBeenCalledTimes(1);
        expect(log).toHaveBeenCalledWith(
            "The drill's field picture was not set",
            expect.any(Error),
        );
        log.mockRestore();
    });

    it("a drill whose grid has no size is placed on the field the wizard chose", async ({
        task,
        db,
    }) => {
        expect(db).toBeDefined(); // the fixture sets up the database
        window.electron.insertAudioBytes = vi
            .fn()
            .mockResolvedValue({ success: true, result: [] });
        const state = drillWithAssets(task.id, { method: "skip" });
        const show = state.drillImport!.show;
        const noSize = {
            ...show,
            grid: {
                ...show.grid,
                border: { minX: 0, maxX: 0, minY: 0, maxY: 0 },
                sidelinesY: [],
            },
        };

        await completeNewShow(
            wizardStateToFormState({
                ...state,
                drillImport: { sourcePath: "/tmp/show.3dz", show: noSize },
            }),
            queryClient,
        );

        expect((await getFieldProperties()).name).toBe(
            FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES.name,
        );
    });

    it("music added in the wizard's own step keeps the drill's music out", async ({
        task,
        db,
    }) => {
        expect(db).toBeDefined(); // the fixture sets up the database
        window.electron.insertAudioBytes = vi.fn();
        // applyMusicSettings checks the wizard's music was stored
        window.electron.getAudioFilesDetails = vi.fn().mockResolvedValue([
            {
                id: 1,
                path: "mine.mp3",
                nickname: "mine.mp3",
                selected: true,
            },
        ]);

        await completeNewShow(
            wizardStateToFormState(
                drillWithAssets(task.id, { method: "audio" }),
            ),
            queryClient,
        );

        expect(window.electron.insertAudioBytes).not.toHaveBeenCalled();
    });

    /**
     * A new show from a drill with one move that holds partway, which it keeps exactly, and
     * `notCarried` things about the whole show it can't bring in
     */
    const completeDrillImport = async (
        taskId: string,
        notCarried: string[] = ["test"],
    ) => {
        const field = {
            template:
                FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES,
            isCustom: false,
        };
        const grid = TEN_FOOT_GRID;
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
            notCarried,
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
        // The hold is kept exactly, so no page needs checking
        expect(takeDrillImportReport()).toEqual({
            notices: 1,
            pages: [],
            animations: [],
            equipment: [],
            styleChanges: 0,
            propPictures: [],
            performerPictures: 0,
            fieldPictureNotFitted: false,
            fieldPictureTooLarge: false,
            modeledProps: 0,
            standInProps: 0,
            standInKinds: [],
            turningProps: 0,
            shapesNotMade: 0,
            musicNotStored: false,
            newerVersionNeeded: true,
        });
        expect(takeDrillImportReport()).toBeNull();
    });

    it("still leaves a report when the drill's walks, holds included, are all kept exactly", async ({
        task,
        db,
    }) => {
        expect(db).toBeDefined(); // the fixture sets up the database
        await completeDrillImport(task.id, []);
        // The hold is an exact path, which versions before 0.2.0 can't open
        expect(takeDrillImportReport()).toMatchObject({
            notices: 0,
            pages: [],
            newerVersionNeeded: true,
        });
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

/**
 * A new show's draft has no undo history triggers until the wizard adds them, and the Tempo step's
 * MusicXML import keeps history, so it failed in every new show until the draft got them.
 */
describeDbTests("A new show's draft", (it) => {
    const score = () => {
        const bytes = new TextEncoder().encode(
            `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Music</part-name></score-part></part-list>
  <part id="P1"><measure number="1">
    <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
    <note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration></note>
  </measure></part>
</score-partwise>`,
        );
        return { arrayBuffer: async () => bytes.buffer as ArrayBuffer };
    };
    const importScore = async (db: DbConnection) =>
        _importMusicXmlFile({
            data: {
                fileName: "score.musicxml",
                parsed: await parseMusicXmlFile(score()),
                allPages: (await getPages({ db })) as unknown as Page[],
                measures: (await getMeasures({ db })) as unknown as Measure[],
                allBeats: (await getBeats({ db })) as unknown as Beat[],
            },
        });

    it("takes a MusicXML import once it has its history triggers", async ({
        db,
    }) => {
        await dropAllUndoTriggers(db as never);

        await ensureHistoryTriggers();
        const result = await importScore(db);

        expect(result.success).toBe(true);
        expect(await getMeasures({ db })).toHaveLength(1);
    });

    it("gets them again without complaint", async ({ db }) => {
        await ensureHistoryTriggers();
        await ensureHistoryTriggers();

        expect((await importScore(db)).success).toBe(true);
    });
});

describe("withFloorArtCropped", () => {
    const art = new Uint8Array([9]);
    const floor = (imageFillOrFit: "fill" | "fit") =>
        new FieldProperties({
            ...FieldPropertiesTemplates.INDOOR_60x90_6to5,
            imageFillOrFit,
        });
    const form = (
        fieldTemplate: FieldProperties,
        fieldImage: Uint8Array,
    ): NewShowFormState => ({
        projectName: "Floor",
        filePath: "/tmp/floor.dots",
        defaultTempo: 120,
        fieldTemplate,
        fieldImage,
    });

    it("cuts art set to fill down to the floor's shape, then fits it", async () => {
        const cropped = new Uint8Array([1]);
        const cropToFrame = vi.fn().mockResolvedValue(cropped);
        const result = await withFloorArtCropped(
            form(floor("fill"), art),
            cropToFrame,
        );
        const [bytes, frame] = cropToFrame.mock.calls[0]!;
        expect(bytes).toBe(art);
        expect(frame.width / frame.height).toBeCloseTo(90 / 60, 9);
        expect(result.fieldImage).toBe(cropped);
        expect(result.fieldTemplate.imageFillOrFit).toBe("fit");
    });

    it("leaves art set to fit, or on a football field, uncropped", async () => {
        const cropToFrame = vi.fn();
        for (const unchanged of [
            form(floor("fit"), art),
            form(
                new FieldProperties({
                    ...FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES,
                    imageFillOrFit: "fill",
                }),
                art,
            ),
        ])
            expect(await withFloorArtCropped(unchanged, cropToFrame)).toBe(
                unchanged,
            );
        expect(cropToFrame).not.toHaveBeenCalled();
    });

    it("leaves art already the floor's shape alone", async () => {
        const original = form(floor("fill"), art);
        expect(
            await withFloorArtCropped(
                original,
                vi.fn().mockResolvedValue(null),
            ),
        ).toBe(original);
    });

    it("keeps the art whole, still filling, when cropping fails", async () => {
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        const original = form(floor("fill"), art);
        expect(
            await withFloorArtCropped(
                original,
                vi.fn().mockRejectedValue(new Error("no canvas")),
            ),
        ).toBe(original);
        log.mockRestore();
    });
});
