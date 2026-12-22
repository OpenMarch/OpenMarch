import { useSyncExternalStore } from "react";
import {
    historyStepsSnapshot,
    listHistorySteps,
    subscribeHistorySteps,
    type HistoryStep,
} from "@/db-functions/historySteps";

/**
 * Agent history (ADR 0022 §2 "Agent history"): Undo and Redo name the step and who made it, "Undo
 * Configure the field · Claude Desktop". The person's own steps show their label alone, and a step
 * with no label leaves Undo as it was. It reads #1502's in-memory record, so it covers the steps
 * since the show opened.
 */

export type Translate = (
    key: string,
    params?: Record<string, string | number>,
) => string;

/** A step's name: its label, with the agent's name after it for an agent's step; null with none */
export function stepName(
    step: HistoryStep | undefined,
    t: Translate,
): string | null {
    if (!step) return null;
    if (step.actor.kind === "agent")
        return t("agents.history.byAgent", {
            label: step.label ?? t("agents.history.unnamed"),
            agent: step.actor.name,
        });
    return step.label;
}

/** The step Undo (or Redo) would take back (or put back) now, if the record knows it */
export function nextStep(direction: "undo" | "redo"): HistoryStep | undefined {
    const { undo, redo } = listHistorySteps();
    return direction === "undo" ? undo[0] : redo[0];
}

/** "Undo Configure the field · Claude Desktop"; undefined when the next step has no name */
export function historyActionLabel(
    direction: "undo" | "redo",
    t: Translate,
): string | undefined {
    const name = stepName(nextStep(direction), t);
    if (name === null) return undefined;
    return t(
        direction === "undo"
            ? "agents.history.undoNamed"
            : "agents.history.redoNamed",
        { step: name },
    );
}

/**
 * What an undo (or redo) just did, for its toast: "Undone: Configure the field · Claude
 * Desktop". Read right after it: the undone step is now the newest on the redo side.
 */
export function historyDoneMessage(
    direction: "undo" | "redo",
    t: Translate,
): string | undefined {
    const name = stepName(nextStep(direction === "undo" ? "redo" : "undo"), t);
    if (name === null) return undefined;
    return t(
        direction === "undo"
            ? "agents.history.undone"
            : "agents.history.redone",
        { step: name },
    );
}

/** Whether the open show has any agent step, applied or undone */
export function hasAgentSteps(steps: {
    undo: readonly HistoryStep[];
    redo: readonly HistoryStep[];
}): boolean {
    return [...steps.undo, ...steps.redo].some(
        (step) => step.actor.kind === "agent",
    );
}

/** The record's steps, newest first on each side, re-rendering when it changes */
export function useHistorySteps(): {
    undo: HistoryStep[];
    redo: HistoryStep[];
} {
    return useSyncExternalStore(subscribeHistorySteps, historyStepsSnapshot);
}
