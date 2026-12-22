import { describe, expect, it } from "vitest";
import {
    newShowStepBlocker,
    useNewShowValidation,
} from "../hooks/useNewShowValidation";
import { renderHook } from "@testing-library/react";
import {
    DEFAULT_NEW_SHOW_WIZARD_STATE,
    type NewShowWizardState,
} from "../../newShowTypes";
import type { DrillShow } from "@openmarch/drill-interop";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";

describe("useNewShowValidation", () => {
    it("requires a setup mode on start step", () => {
        const { result } = renderHook(() =>
            useNewShowValidation(DEFAULT_NEW_SHOW_WIZARD_STATE, "start"),
        );
        expect(result.current).toBe(false);

        const withStart: NewShowWizardState = {
            ...DEFAULT_NEW_SHOW_WIZARD_STATE,
            start: { mode: "importPrevious" },
        };
        const { result: selectedResult } = renderHook(() =>
            useNewShowValidation(withStart, "start"),
        );
        expect(selectedResult.current).toBe(true);
    });

    it("requires project name and file location on project step", () => {
        const { result } = renderHook(() =>
            useNewShowValidation(DEFAULT_NEW_SHOW_WIZARD_STATE, "project"),
        );
        expect(result.current).toBe(false);

        const withProject: NewShowWizardState = {
            ...DEFAULT_NEW_SHOW_WIZARD_STATE,
            project: {
                projectName: "My Show",
                fileLocation: "/tmp/my.dots",
            },
        };
        const { result: result2 } = renderHook(() =>
            useNewShowValidation(withProject, "project"),
        );
        expect(result2.current).toBe(true);
    });

    it("allows skip on performers step", () => {
        const { result } = renderHook(() =>
            useNewShowValidation(DEFAULT_NEW_SHOW_WIZARD_STATE, "performers"),
        );
        expect(result.current).toBe(true);
    });

    it("allows skip on audio step", () => {
        const { result: audioResult } = renderHook(() =>
            useNewShowValidation(DEFAULT_NEW_SHOW_WIZARD_STATE, "audio"),
        );
        expect(audioResult.current).toBe(true);
    });

    it("allows skip and xml on tempo step", () => {
        const skipState: NewShowWizardState = {
            ...DEFAULT_NEW_SHOW_WIZARD_STATE,
            tempo: { method: "skip" },
        };
        const { result: skipResult } = renderHook(() =>
            useNewShowValidation(skipState, "tempo"),
        );
        expect(skipResult.current).toBe(true);

        const xmlState: NewShowWizardState = {
            ...DEFAULT_NEW_SHOW_WIZARD_STATE,
            tempo: { method: "xml" },
        };
        const { result: xmlResult } = renderHook(() =>
            useNewShowValidation(xmlState, "tempo"),
        );
        expect(xmlResult.current).toBe(true);
    });

    it("requires tempo and time signature for tempo_only on tempo step", () => {
        const missingTimeSignature: NewShowWizardState = {
            ...DEFAULT_NEW_SHOW_WIZARD_STATE,
            tempo: { method: "tempo_only", tempo: 120 },
        };
        const { result: missingSigResult } = renderHook(() =>
            useNewShowValidation(missingTimeSignature, "tempo"),
        );
        expect(missingSigResult.current).toBe(false);

        const validState: NewShowWizardState = {
            ...DEFAULT_NEW_SHOW_WIZARD_STATE,
            tempo: {
                method: "tempo_only",
                tempo: 120,
                timeSignature: "4/4",
            },
        };
        const { result: validResult } = renderHook(() =>
            useNewShowValidation(validState, "tempo"),
        );
        expect(validResult.current).toBe(true);
    });

    it("requires field on field step", () => {
        const state: NewShowWizardState = {
            ...DEFAULT_NEW_SHOW_WIZARD_STATE,
            ensemble: {
                activity: "Marching Band",
            },
            field: {
                template:
                    FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES,
                isCustom: false,
            },
        };
        const { result } = renderHook(() =>
            useNewShowValidation(state, "field"),
        );
        expect(result.current).toBe(true);
    });

    it("holds the field step while a custom floor number is out of range", () => {
        const state: NewShowWizardState = {
            ...DEFAULT_NEW_SHOW_WIZARD_STATE,
            ensemble: { activity: "Winter Guard" },
            field: {
                template: FieldPropertiesTemplates.INDOOR_60x90_8to5,
                isCustom: false,
                incomplete: true,
            },
        };
        const { result } = renderHook(() =>
            useNewShowValidation(state, "field"),
        );
        expect(result.current).toBe(false);
    });

    it("requires the activity on the field step, where a blank show picks it", () => {
        const state: NewShowWizardState = {
            ...DEFAULT_NEW_SHOW_WIZARD_STATE,
            ensemble: null,
            field: {
                template:
                    FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES,
                isCustom: false,
            },
        };
        const { result } = renderHook(() =>
            useNewShowValidation(state, "field"),
        );
        expect(result.current).toBe(false);
    });

    it("names what Next waits for, for its greyed-out reason", () => {
        const base = DEFAULT_NEW_SHOW_WIZARD_STATE;
        expect(newShowStepBlocker(base, "start")).toBe(
            "launchpage.newShow.blocked.start",
        );
        expect(
            newShowStepBlocker(
                { ...base, project: { projectName: " ", fileLocation: "/x" } },
                "project",
            ),
        ).toBe("launchpage.newShow.blocked.showName");
        expect(
            newShowStepBlocker(
                { ...base, project: { projectName: "Fall", fileLocation: "" } },
                "project",
            ),
        ).toBe("launchpage.newShow.blocked.fileLocation");
        expect(
            newShowStepBlocker(
                { ...base, tempo: { method: "tempo_only", tempo: 400 } },
                "tempo",
            ),
        ).toBe("launchpage.newShow.blocked.tempo");
        expect(
            newShowStepBlocker(
                { ...base, tempo: { method: "tempo_only", tempo: 120 } },
                "tempo",
            ),
        ).toBe("launchpage.newShow.blocked.timeSignature");
        expect(newShowStepBlocker(base, "audio")).toBeNull();
    });
});

describe("newShowStepBlocker on the sections step", () => {
    const withPicks = (
        castPicks?: NonNullable<NewShowWizardState["drillImport"]>["castPicks"],
    ): NewShowWizardState => ({
        ...DEFAULT_NEW_SHOW_WIZARD_STATE,
        drillImport: {
            sourcePath: "/tmp/made-up.3dz",
            show: {
                performers: [
                    {
                        id: "1",
                        label: "G1",
                        drill_prefix: "G",
                        drill_order: 1,
                    },
                ],
                changes: [],
                props: [],
            } as unknown as DrillShow,
            castPicks,
        },
    });

    it("says what to do while a guard's starting equipment isn't picked", () => {
        expect(newShowStepBlocker(withPicks(), "sections")).toBe(
            "launchpage.newShow.blocked.sections",
        );
    });

    it("lets the step go on once it is", () => {
        expect(
            newShowStepBlocker(withPicks({ G: { start: "flag" } }), "sections"),
        ).toBeNull();
    });
});
