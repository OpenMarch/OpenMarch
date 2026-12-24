// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { FieldProperties } from "@openmarch/core";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import { baseTemplateOf } from "@/field/editMode/fieldEditPlans";
import {
    applyTemplate,
    FIELD_TEMPLATE_IDS,
    setFieldSettings,
    updateCheckpoints,
    type FieldEditResult,
} from "..";

const college = FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES;
const codes = (r: FieldEditResult) => r.diff.errors.map((e) => e.code);

function dryRun(
    fp: FieldProperties,
    edit: (fp: FieldProperties, args: never) => FieldEditResult,
    args: unknown,
) {
    const before = JSON.stringify(fp);
    const result = edit(fp, args as never);
    expect(JSON.stringify(fp)).toBe(before);
    if (!result.diff.ok) expect(result.next).toBe(fp);
    return result;
}

/** College with a look of its own: a theme color, a hidden edge label, a side name */
const customized = dryRun(college, setFieldSettings, {
    patch: {
        theme: { background: { r: 10, g: 20, b: 30, a: 1 } },
        topLabelsVisible: false,
        sideDescriptions: { terseLeft: "AL" },
        isCustom: true,
    },
}).next;

describe("setFieldSettings", () => {
    it("merges nested settings and lists each change by dotted key", () => {
        const { diff } = dryRun(college, setFieldSettings, {
            patch: {
                theme: { background: { r: 10, g: 20, b: 30, a: 1 } },
                topLabelsVisible: false,
                sideDescriptions: { terseLeft: "AL" },
            },
        });
        expect(diff.ok).toBe(true);
        expect(diff.settings.map((s) => s.key).sort()).toEqual(
            [
                "sideDescriptions.terseLeft",
                "theme.background",
                "topLabelsVisible",
            ].sort(),
        );
        expect(customized.sideDescriptions.terseRight).toBe("S2");
        expect(customized.theme.primaryStroke).toEqual(
            college.theme.primaryStroke,
        );
        expect(diff.geometry.sizeChanged).toBe(false);
    });

    it("says a step size change changes the geometry", () => {
        const { diff } = dryRun(college, setFieldSettings, {
            patch: { stepSizeInches: 30 },
        });
        expect(diff.geometry).toMatchObject({
            stepSizeChanged: true,
            // Same steps, more pixels: marchers stored in pixels shift
            sizeChanged: false,
            centerChanged: true,
        });
    });

    it("removes a yard-number value with null", () => {
        const { next } = dryRun(college, setFieldSettings, {
            patch: {
                yardNumberCoordinates: { homeStepsFromFrontToInside: null },
            },
        });
        expect("homeStepsFromFrontToInside" in next.yardNumberCoordinates).toBe(
            false,
        );
    });

    it("refuses bad values, unknown keys and checkpoints", () => {
        const refused = (patch: unknown) =>
            codes(dryRun(college, setFieldSettings, { patch }));
        expect(refused({ stepSizeInches: 0 })).toEqual(["invalid-args"]);
        expect(refused({ backgroundImageOpacity: 2 })).toEqual([
            "invalid-args",
        ]);
        expect(refused({ measurementSystem: "cubits" })).toEqual([
            "invalid-args",
        ]);
        expect(refused({ theme: { background: "red" } })).toEqual([
            "invalid-args",
        ]);
        expect(refused({ sideDescriptions: { terseLeft: "" } })).toEqual([
            "invalid-args",
        ]);
        expect(refused({ xCheckpoints: [] })).toEqual(["unknown-setting"]);
        expect(refused(null)).toEqual(["invalid-args"]);
    });
});

describe("applyTemplate", () => {
    it("keep none: everything comes from the template, and the diff says what was replaced", () => {
        const { next, diff } = dryRun(customized, applyTemplate, {
            template: "HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES",
            keep: "none",
        });
        expect(diff.ok).toBe(true);
        expect(diff.kept).toEqual([]);
        expect(next.theme).toEqual(
            FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES
                .theme,
        );
        expect(diff.settings.map((s) => s.key)).toEqual(
            expect.arrayContaining([
                "name",
                "theme.background",
                "topLabelsVisible",
                "isCustom",
            ]),
        );
        // Paired by position: the yard lines are the same, only the hashes differ
        expect(diff.checkpoints.moved).toEqual([]);
        expect(
            diff.checkpoints.added.every((c) => c.axis === "y") &&
                diff.checkpoints.removed.every((c) => c.axis === "y"),
        ).toBe(true);
        expect(diff.checkpoints.added.length).toBeGreaterThan(0);
    });

    it("keep look (default): template lines, the user's look kept and listed (B11)", () => {
        const { next, diff } = dryRun(customized, applyTemplate, {
            template: "INDOOR_50x80_8to5",
        });
        expect(diff.kept!.sort()).toEqual(
            [
                "sideDescriptions",
                "theme",
                "topLabelsVisible",
                // Football templates and grid templates differ here too
                ...["imageFillOrFit", "showFieldImage"].filter(
                    (k) =>
                        JSON.stringify(
                            customized[k as keyof FieldProperties],
                        ) !==
                        JSON.stringify(
                            FieldPropertiesTemplates.INDOOR_50x80_8to5[
                                k as keyof FieldProperties
                            ],
                        ),
                ),
            ].sort(),
        );
        expect(next.theme.background).toEqual({ r: 10, g: 20, b: 30, a: 1 });
        expect(next.topLabelsVisible).toBe(false);
        expect(next.xCheckpoints).toEqual(
            FieldPropertiesTemplates.INDOOR_50x80_8to5.xCheckpoints,
        );
        expect(next.name).toBe(FieldPropertiesTemplates.INDOOR_50x80_8to5.name);
        expect(next.isCustom).toBe(false);
        expect(diff.geometry.sizeChanged).toBe(true);
        expect(diff.geometry.centerChanged).toBe(true);
    });

    it("keep lines: the user's lines with the template's look", () => {
        const renamed = updateCheckpoints(customized, {
            ids: [{ axis: "x", id: 0 }],
            patch: { name: "Goal" },
        }).next;
        const { next, diff } = dryRun(renamed, applyTemplate, {
            template: "COLLEGE_FOOTBALL_FIELD_NO_END_ZONES",
            keep: "lines",
        });
        expect(diff.kept).toEqual(["xCheckpoints"]);
        expect(next.xCheckpoints).toEqual(renamed.xCheckpoints);
        expect(next.theme).toEqual(college.theme);
        expect(next.isCustom).toBe(true);
        expect(diff.geometry.sizeChanged).toBe(false);
    });

    it("never changes the template it copies", () => {
        const before = JSON.stringify(FieldPropertiesTemplates);
        const { next } = applyTemplate(customized, {
            template: "PRO_FOOTBALL_FIELD_WITH_END_ZONES",
            keep: "none",
        });
        (next.xCheckpoints[0] as { name: string }).name = "mutated";
        expect(JSON.stringify(FieldPropertiesTemplates)).toBe(before);
    });

    it("refuses unknown templates and keeps, listing the valid ones", () => {
        const unknown = dryRun(college, applyTemplate, { template: "MOON" });
        expect(codes(unknown)).toEqual(["unknown-template"]);
        expect(unknown.diff.errors[0]!.message).toContain(
            FIELD_TEMPLATE_IDS[0],
        );
        expect(
            codes(
                dryRun(college, applyTemplate, {
                    template: "INDOOR_50x80_8to5",
                    keep: "everything",
                }),
            ),
        ).toEqual(["invalid-args"]);
    });
});

describe("a field's template id", () => {
    const COLLEGE = "COLLEGE_FOOTBALL_FIELD_NO_END_ZONES";

    it("is written when a template is applied", () => {
        const { next } = applyTemplate(customized, {
            template: "PRO_FOOTBALL_FIELD_WITH_END_ZONES",
            keep: "look",
        });
        expect(next.templateId).toBe("PRO_FOOTBALL_FIELD_WITH_END_ZONES");
    });

    it("survives a rename: the renamed field is still based on its template", () => {
        const based = applyTemplate(customized, {
            template: COLLEGE,
            keep: "none",
        }).next;
        const { next } = dryRun(based, setFieldSettings, {
            patch: { name: "Lincoln High field" },
        });
        expect(next.name).toBe("Lincoln High field");
        expect(next.templateId).toBe(COLLEGE);
        expect(baseTemplateOf(next)?.id).toBe(COLLEGE);
    });

    it("is found by name once on an old file, then stored when it is renamed", () => {
        // A file saved before the id existed: only the name says which template it is
        expect(college.templateId).toBeUndefined();
        const { next } = dryRun(college, setFieldSettings, {
            patch: { name: "Lincoln High field" },
        });
        expect(next.templateId).toBe(COLLEGE);
        expect(baseTemplateOf(next)?.id).toBe(COLLEGE);
    });

    it("is not invented for a field that matches no template", () => {
        const gym = new (college.constructor as new (
            a: object,
        ) => FieldProperties)({ ...college, name: "My gym" });
        const { next } = dryRun(gym, setFieldSettings, {
            patch: { name: "My other gym" },
        });
        expect(next.templateId).toBeUndefined();
    });

    it("is kept when only the look is edited", () => {
        const based = applyTemplate(customized, {
            template: COLLEGE,
            keep: "none",
        }).next;
        const { next } = dryRun(based, setFieldSettings, {
            patch: { topLabelsVisible: false },
        });
        expect(next.templateId).toBe(COLLEGE);
    });

    it("a reset to the field's own template keeps the field's name (#1714)", () => {
        const based = applyTemplate(customized, {
            template: COLLEGE,
            keep: "none",
        }).next;
        const renamed = setFieldSettings(based, {
            patch: { name: "Lincoln High field" },
        }).next;
        const moved = updateCheckpoints(renamed, {
            ids: [{ axis: "x", id: 0 }],
            patch: { name: "Goal" },
        }).next;
        for (const keep of ["none", "look"] as const) {
            const { next } = dryRun(moved, applyTemplate, {
                template: COLLEGE,
                keep,
            });
            expect(next.name).toBe("Lincoln High field");
            expect(next.templateId).toBe(COLLEGE);
            expect(next.xCheckpoints).toEqual(college.xCheckpoints);
        }
    });

    it("a switch to another template still takes that template's name", () => {
        const renamed = setFieldSettings(
            applyTemplate(customized, { template: COLLEGE, keep: "none" }).next,
            { patch: { name: "Lincoln High field" } },
        ).next;
        const { next } = applyTemplate(renamed, {
            template: "PRO_FOOTBALL_FIELD_WITH_END_ZONES",
            keep: "none",
        });
        expect(next.name).toBe(
            FieldPropertiesTemplates.PRO_FOOTBALL_FIELD_WITH_END_ZONES.name,
        );
    });

    it("stays the old template when a switch keeps the user's own lines", () => {
        const based = applyTemplate(customized, {
            template: COLLEGE,
            keep: "none",
        }).next;
        const edited = updateCheckpoints(based, {
            ids: [{ axis: "x", id: 0 }],
            patch: { name: "Goal" },
        }).next;
        const { next } = applyTemplate(edited, {
            template: "PRO_FOOTBALL_FIELD_WITH_END_ZONES",
            keep: "lines",
        });
        expect(next.templateId).toBe(COLLEGE);
    });
});
