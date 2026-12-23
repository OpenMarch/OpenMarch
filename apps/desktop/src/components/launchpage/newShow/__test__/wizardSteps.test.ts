import { describe, expect, it } from "vitest";
import {
    DEFAULT_NEW_SHOW_WIZARD_STATE,
    getWizardSteps,
} from "../../newShowTypes";

describe("getWizardSteps for a drill", () => {
    it("asks for a field (and its activity) but not performers or tempo when a drill brings its own", () => {
        expect(
            getWizardSteps({
                ...DEFAULT_NEW_SHOW_WIZARD_STATE,
                start: { mode: "importDrill" },
                ensemble: { activity: "Marching Band" },
            }),
        ).toEqual([
            "start",
            "project",
            "sections",
            "field",
            "frontEnsemble",
            "audio",
        ]);
    });

    it("skips the Front ensemble step for a Winter Guard drill", () => {
        expect(
            getWizardSteps({
                ...DEFAULT_NEW_SHOW_WIZARD_STATE,
                start: { mode: "importDrill" },
                ensemble: { activity: "Winter Guard" },
            }),
        ).toEqual(["start", "project", "sections", "field", "audio"]);
    });
});
