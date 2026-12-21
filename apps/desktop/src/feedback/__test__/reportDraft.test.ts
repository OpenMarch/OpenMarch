import { describe, expect, it } from "vitest";
import {
    buildPayload,
    draftProblems,
    EMPTY_DRAFT,
    type ReportContext,
    type ReportDraft,
} from "../reportDraft";

const context: ReportContext = {
    appVersion: "0.2.0",
    platform: "darwin-arm64",
    channel: "desktop",
};

const broken: ReportDraft = {
    ...EMPTY_DRAFT,
    type: "broken",
    title: "  Undo skips a step  ",
    answers: {
        whatWentWrong: "Undo jumped back two moves",
        expected: "One move",
        steps: "   ",
        feedback: "left over from another type",
    },
};

describe("draftProblems", () => {
    it("asks for a type first", () => {
        expect(draftProblems(EMPTY_DRAFT)).toEqual(["type"]);
    });

    it("lists the title and the type's required answers", () => {
        expect(draftProblems({ ...EMPTY_DRAFT, type: "broken" })).toEqual([
            "title",
            "whatWentWrong",
            "expected",
        ]);
        expect(draftProblems(broken)).toEqual([]);
    });
});

describe("buildPayload", () => {
    it("sends only the chosen type's answers, trimmed, without blanks", () => {
        const payload = buildPayload(broken, context, {
            hasVideo: false,
            hasShowFile: true,
        });
        expect(payload.kind).toBe("broken");
        expect(payload.channel).toBe("desktop");
        expect(payload.title).toBe("Undo skips a step");
        expect(payload.answers).toEqual({
            what_went_wrong: "Undo jumped back two moves",
            expected: "One move",
        });
        expect(payload.context).toEqual({
            app_version: "0.2.0",
            platform: "darwin-arm64",
        });
    });

    it("only grants public posting for files that are actually sent", () => {
        const draft: ReportDraft = {
            ...broken,
            consent: {
                videoPublic: true,
                showFilePublic: true,
                creditByName: true,
                drillTestPublic: true,
                scoreTestPublic: true,
            },
        };
        const payload = buildPayload(draft, context, {
            hasVideo: false,
            hasShowFile: true,
        });
        expect(payload.consent).toEqual({
            video_public: false,
            show_file_public: true,
            credit_name: true,
        });
    });

    it("sends a drill import report's boxes in checkbox order, and its test consent only with the drill", () => {
        const drill: ReportDraft = {
            ...EMPTY_DRAFT,
            type: "drill_import",
            title: "Fall Show.3dz didn't import right",
            answers: { drillNotes: "  Page 9 tubas  ", whatWentWrong: "stale" },
            drillProblems: ["paths_straight", "spots_off"],
            consent: { ...EMPTY_DRAFT.consent, drillTestPublic: true },
        };
        expect(draftProblems(drill)).toEqual([]);
        const payload = buildPayload(drill, context, {
            hasVideo: false,
            hasShowFile: false,
            hasDrillFile: true,
        });
        expect(payload.kind).toBe("drill_import");
        expect(payload.answers).toEqual({ what_went_wrong: "Page 9 tubas" });
        expect(payload.drill_problems).toEqual(["spots_off", "paths_straight"]);
        expect(payload.consent.drill_test_public).toBe(true);

        const noFile = buildPayload(drill, context, {
            hasVideo: false,
            hasShowFile: false,
        });
        expect(noFile.consent.drill_test_public).toBe(false);
    });

    it("sends no drill fields on other kinds of report", () => {
        const payload = buildPayload(
            { ...broken, drillProblems: ["spots_off"] },
            context,
            { hasVideo: false, hasShowFile: false, hasDrillFile: true },
        );
        expect(payload).not.toHaveProperty("drill_problems");
        expect(payload.consent).not.toHaveProperty("drill_test_public");
    });

    it("sends a music import report's boxes in checkbox order, its notes, and its test consent only with the score", () => {
        const score: ReportDraft = {
            ...EMPTY_DRAFT,
            type: "music_import",
            title: "Fall Show.mxl didn't import right",
            answers: {
                scoreNotes: "  Bar 37 tempo change missing  ",
                drillNotes: "stale",
                whatWentWrong: "stale",
            },
            musicProblems: ["would_not_import", "tempo_wrong", "counts_off"],
            drillProblems: ["spots_off"],
            consent: {
                ...EMPTY_DRAFT.consent,
                scoreTestPublic: true,
                drillTestPublic: true,
            },
        };
        expect(draftProblems(score)).toEqual([]);
        const payload = buildPayload(score, context, {
            hasVideo: false,
            hasShowFile: false,
            hasScoreFile: true,
        });
        expect(payload.kind).toBe("music_import");
        expect(payload.answers).toEqual({
            what_went_wrong: "Bar 37 tempo change missing",
        });
        expect(payload.music_problems).toEqual([
            "counts_off",
            "tempo_wrong",
            "would_not_import",
        ]);
        expect(payload).not.toHaveProperty("drill_problems");
        expect(payload.consent.score_test_public).toBe(true);
        expect(payload.consent).not.toHaveProperty("drill_test_public");

        const noFile = buildPayload(score, context, {
            hasVideo: false,
            hasShowFile: false,
        });
        expect(noFile.consent.score_test_public).toBe(false);
    });

    it("asks only for a title on a music import report; the notes are optional", () => {
        expect(draftProblems({ ...EMPTY_DRAFT, type: "music_import" })).toEqual(
            ["title"],
        );
    });

    it("sends no music fields on other kinds of report", () => {
        for (const type of ["broken", "drill_import"] as const) {
            const payload = buildPayload(
                {
                    ...broken,
                    type,
                    musicProblems: ["tempo_wrong"],
                    consent: { ...broken.consent, scoreTestPublic: true },
                },
                context,
                { hasVideo: false, hasShowFile: false, hasScoreFile: true },
            );
            expect(payload).not.toHaveProperty("music_problems");
            expect(payload.consent).not.toHaveProperty("score_test_public");
        }
    });

    it("refuses a draft that isn't ready", () => {
        expect(() =>
            buildPayload(EMPTY_DRAFT, context, {
                hasVideo: false,
                hasShowFile: false,
            }),
        ).toThrow();
    });
});
