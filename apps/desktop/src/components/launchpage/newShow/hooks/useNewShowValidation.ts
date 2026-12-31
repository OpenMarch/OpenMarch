import { useMemo } from "react";
import { castGroups, castIsSettled } from "@/drillImport/castMapping";
import {
    isTempoOnlyTimeSignature,
    type NewShowStepId,
    type NewShowWizardState,
} from "../../newShowTypes";

const OPTIONAL_STEPS: Set<NewShowStepId> = new Set([
    "performers",
    "frontEnsemble",
    "audio",
]);

function isValidTempoOnlyTempo(tempo: number | undefined): boolean {
    return tempo !== undefined && tempo >= 1 && tempo <= 300;
}

/**
 * What keeps a step from going on, as the translation key of the reason Next shows when it's
 * greyed out (on hover, on a press, and on a refused Enter); null when the step can go on.
 */
export function newShowStepBlocker(
    state: NewShowWizardState,
    currentStep: NewShowStepId,
): string | null {
    if (OPTIONAL_STEPS.has(currentStep)) return null;

    switch (currentStep) {
        case "start":
            return state.start !== null
                ? null
                : "launchpage.newShow.blocked.start";
        case "project": {
            const project = state.project;
            if (!project || project.projectName.trim().length === 0)
                return "launchpage.newShow.blocked.showName";
            if (project.fileLocation.trim().length === 0)
                return "launchpage.newShow.blocked.fileLocation";
            return null;
        }
        case "sections": {
            const drill = state.drillImport;
            return drill &&
                castIsSettled(castGroups(drill.show), drill.castPicks ?? {})
                ? null
                : "launchpage.newShow.blocked.sections";
        }
        case "ensemble":
            return state.ensemble !== null
                ? null
                : "launchpage.newShow.blocked.activity";
        case "field":
            // A blank show's activity is picked on this step too
            if (state.ensemble === null)
                return "launchpage.newShow.blocked.activity";
            if (state.field === null) return "launchpage.newShow.blocked.field";
            if (state.field.incomplete)
                return "launchpage.newShow.blocked.floorSize";
            return null;
        case "tempo": {
            const tempo = state.tempo;
            if (!tempo || tempo.method !== "tempo_only") return null;
            if (!isValidTempoOnlyTempo(tempo.tempo))
                return "launchpage.newShow.blocked.tempo";
            if (!isTempoOnlyTimeSignature(tempo.timeSignature))
                return "launchpage.newShow.blocked.timeSignature";
            return null;
        }
        default:
            return "launchpage.newShow.blocked.start";
    }
}

/** Why the step can't go on yet (a translation key), or null when it can */
export function useNewShowStepBlocker(
    state: NewShowWizardState,
    currentStep: NewShowStepId,
): string | null {
    return useMemo(
        () => newShowStepBlocker(state, currentStep),
        [state, currentStep],
    );
}

export function useNewShowValidation(
    state: NewShowWizardState,
    currentStep: NewShowStepId,
): boolean {
    return useNewShowStepBlocker(state, currentStep) === null;
}
