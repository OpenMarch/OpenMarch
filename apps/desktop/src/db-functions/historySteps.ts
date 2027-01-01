/**
 * Who made each undo step, and what it is called (fork #1502, ADR 0022 §5).
 *
 * One entry per history group, kept in memory in the renderer and never in the show file. The
 * history renumbers a group as it moves (an undo moves it to the redo stack under a new number, a
 * redo moves it back on top, a new edit after an undo reuses the number), so `history.ts` tells this
 * module about every move, inside the history lock and only once it has committed. A group with no
 * entry (made before the show was opened, or by a write outside `transactionWithHistory`) counts as
 * the person's.
 *
 * An agent's step has a step id: random and unguessable, given only to the caller that made the
 * step, which is how `undo_my_last_change` names it.
 */

/** Who made a step. An agent is named by the name its client reports, for showing only. */
export type HistoryActor =
    | { readonly kind: "person" }
    | { readonly kind: "agent"; readonly name: string };

export const PERSON: HistoryActor = Object.freeze({ kind: "person" });

/** One undo step: plain JSON-safe values only (ADR 0022 §6). */
export interface HistoryStep {
    readonly actor: HistoryActor;
    /** What the step is called ("Add 12 Trumpets"); null when the edit gave none */
    readonly label: string | null;
    /** The page the step changed, if it named one */
    readonly pageId: number | null;
    /** An agent step's id; null for the person's steps, which an agent can't name */
    readonly stepId: string | null;
    /** The `transactionWithHistory` name of the edit, for logs */
    readonly operation: string;
    /** When the step was made, in ms since the epoch */
    readonly madeAt: number;
    /** The marchers the person had selected as they made it, for undo and redo to select again */
    readonly selection?: readonly number[];
}

export type StepStack = "undo" | "redo";

interface Slot {
    readonly step: HistoryStep;
    stack: StepStack | "gone";
    group: number;
}

const slots: Record<StepStack, Map<number, Slot>> = {
    undo: new Map(),
    redo: new Map(),
};
const slotsByStepId = new Map<string, Slot>();

/** Who hears of every change to the record (`subscribeHistorySteps`), and how many there were */
const listeners = new Set<() => void>();
let version = 0;
let snapshot: { version: number; steps: ReturnType<typeof listSteps> } | null =
    null;

function changed(): void {
    version++;
    for (const listener of [...listeners]) {
        try {
            listener();
        } catch (error) {
            console.error("A history steps listener failed", error);
        }
    }
}

/**
 * Calls `listener` after every change to the record: a new step, an undo or redo, a step dropped,
 * the record reset. Returns the unsubscribe. For the history list and the named Undo and Redo.
 */
export function subscribeHistorySteps(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

const retire = (slot: Slot | undefined): void => {
    if (!slot) return;
    if (slot.stack !== "gone" && slots[slot.stack].get(slot.group) === slot)
        slots[slot.stack].delete(slot.group);
    slot.stack = "gone";
    if (slot.step.stepId) slotsByStepId.delete(slot.step.stepId);
};

const place = (slot: Slot, stack: StepStack, group: number): void => {
    // A slot already there is stale: its group has gone without this module hearing of it
    const there = slots[stack].get(group);
    if (there && there !== slot) retire(there);
    slot.stack = stack;
    slot.group = group;
    slots[stack].set(group, slot);
};

/** A new random step id: 128 bits, URL-safe. */
export const newStepId = (): string => {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return `st_${btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
};

/**
 * What the history tables looked like when a write committed, read in its transaction, so entries
 * whose groups are gone can be dropped.
 */
export interface HistoryBounds {
    /** The oldest undo group left (older ones were pruned at the group limit); null when empty */
    readonly oldestUndoGroup: number | null;
    /** The oldest redo group left; null when the redo stack is empty */
    readonly oldestRedoGroup: number | null;
}

const dropBelow = (stack: StepStack, oldest: number | null): void => {
    for (const [group, slot] of [...slots[stack]])
        if (oldest === null || group < oldest) retire(slot);
};

const applyBounds = (bounds: HistoryBounds): void => {
    dropBelow("undo", bounds.oldestUndoGroup);
    dropBelow("redo", bounds.oldestRedoGroup);
};

/** A new edit committed as undo group `group`. Called by `transactionWithHistory`. */
export function recordNewStep(
    group: number,
    step: HistoryStep,
    bounds: HistoryBounds,
): void {
    applyBounds(bounds);
    const slot: Slot = { step, stack: "undo", group };
    place(slot, "undo", group);
    if (step.stepId) slotsByStepId.set(step.stepId, slot);
    changed();
}

/**
 * An undo or redo committed: the group that was `fromGroup` on the `from` stack is now `toGroup` on
 * the other one. Called by the history's undo and redo.
 */
export function recordStepMoved(
    from: StepStack,
    fromGroup: number,
    toGroup: number,
    bounds: HistoryBounds,
): void {
    const to: StepStack = from === "undo" ? "redo" : "undo";
    const slot = slots[from].get(fromGroup);
    if (slot) slots[from].delete(fromGroup);
    // A group with no entry still takes its new number from any stale entry there
    if (slot) place(slot, to, toGroup);
    else retire(slots[to].get(toGroup));
    applyBounds(bounds);
    changed();
}

/** Groups left after a write that made no new step (an amend, a flatten). */
export function recordBounds(bounds: HistoryBounds): void {
    applyBounds(bounds);
    changed();
}

/** Groups on `stack` merged into others or deleted (`group` alone, or every one above `above`). */
export function recordGroupsGone(
    stack: StepStack,
    which: { group: number } | { above: number },
): void {
    if ("group" in which) retire(slots[stack].get(which.group));
    else
        for (const [group, slot] of [...slots[stack]])
            if (group > which.above) retire(slot);
    changed();
}

/** Forgets every step. Call it when a show opens or closes (ADR 0022 §5). */
export function resetHistorySteps(): void {
    slots.undo.clear();
    slots.redo.clear();
    slotsByStepId.clear();
    changed();
}

/** Where an agent's step is now, by its id. */
export type StepLocation =
    | { readonly where: "unknown" }
    | { readonly where: StepStack; readonly group: number };

export function locateStep(stepId: string): StepLocation {
    const slot = slotsByStepId.get(stepId);
    if (!slot || slot.stack === "gone") return { where: "unknown" };
    return { where: slot.stack, group: slot.group };
}

/** Drops an agent step whose group turned out to be gone. */
export function forgetStep(stepId: string): void {
    retire(slotsByStepId.get(stepId));
    changed();
}

/**
 * The steps this module knows, newest first on each stack: `undo[0]` is the step Undo takes back,
 * `redo[0]` the one Redo puts back. Groups with no entry (the person's, from before the show was
 * opened) aren't listed.
 */
export function listHistorySteps(): {
    undo: HistoryStep[];
    redo: HistoryStep[];
} {
    return listSteps();
}

/**
 * `listHistorySteps()`, the same object until the record changes: for `useSyncExternalStore`.
 * Don't change what it returns.
 */
export function historyStepsSnapshot(): ReturnType<typeof listSteps> {
    if (snapshot?.version !== version)
        snapshot = { version, steps: listSteps() };
    return snapshot.steps;
}

function listSteps(): { undo: HistoryStep[]; redo: HistoryStep[] } {
    const newestFirst = (stack: StepStack) =>
        [...slots[stack].values()]
            .sort((a, b) => b.group - a.group)
            .map((slot) => slot.step);
    return { undo: newestFirst("undo"), redo: newestFirst("redo") };
}

/** A known step and where it sits now: its stack and group, for reading what it changed. */
export interface PlacedStep {
    readonly stack: StepStack;
    readonly group: number;
    readonly step: HistoryStep;
}

/**
 * Every step this module knows with its stack and group, newest first: the undo stack's steps
 * (newest first), then the redo stack's (the most recently undone first).
 */
export function listPlacedSteps(): PlacedStep[] {
    const newestFirst = (stack: StepStack) =>
        [...slots[stack].values()]
            .sort((a, b) => b.group - a.group)
            .map((slot) => ({ stack, group: slot.group, step: slot.step }));
    return [...newestFirst("undo"), ...newestFirst("redo")];
}

/** The step in undo group `group`, if this module knows it. */
export function stepInGroup(
    stack: StepStack,
    group: number,
): HistoryStep | undefined {
    return slots[stack].get(group)?.step;
}
