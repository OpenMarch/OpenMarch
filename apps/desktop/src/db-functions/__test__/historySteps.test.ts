/* eslint-disable max-lines-per-function */
import { beforeEach, describe, expect } from "vitest";
import { eq } from "drizzle-orm";
import { DbConnection, describeDbTests, schema } from "@/test/base";
import {
    afterHistoryCommit,
    createUndoTriggers,
    dropUndoTriggers,
    flattenUndoGroupsAbove,
    getCurrentUndoGroup,
    getRedoStackLength,
    getUndoStackLength,
    performRedo,
    performUndo,
    runAgentStep,
    transactionWithHistory,
    undoAgentStep,
} from "../history";
import {
    listHistorySteps,
    newStepId,
    resetHistorySteps,
} from "../historySteps";
import { createTriggers } from "../historyTriggers";

/**
 * Who made each undo step, and agent steps as atomic, cancellable undo steps (fork #1502, ADR 0022
 * §4, §5, and its History and Cancellation verification items).
 */

beforeEach(() => resetHistorySteps());

const firstMarcherId = async (db: DbConnection) =>
    (await db.select({ id: schema.marchers.id }).from(schema.marchers).all())
        .map((m) => m.id)
        .sort((a, b) => a - b)[0];

const nameOf = async (db: DbConnection, id: number) =>
    (
        await db
            .select({ name: schema.marchers.name })
            .from(schema.marchers)
            .where(eq(schema.marchers.id, id))
            .get()
    )?.name;

/** The person renames a marcher: one undo step. */
const personRename = (db: DbConnection, id: number, name: string) =>
    transactionWithHistory(db, "personRename", async (tx) => {
        await tx
            .update(schema.marchers)
            .set({ name })
            .where(eq(schema.marchers.id, id))
            .run();
    });

/** An agent renames a marcher: one agent step. */
const agentRename = (
    db: DbConnection,
    id: number,
    name: string,
    options: { signal?: AbortSignal; before?: () => Promise<void> } = {},
) =>
    runAgentStep(
        db,
        "agentRename",
        async (tx) => {
            await options.before?.();
            await tx
                .update(schema.marchers)
                .set({ name })
                .where(eq(schema.marchers.id, id))
                .run();
            return { pageId: 7 };
        },
        {
            agent: "Claude Desktop",
            label: `Rename to ${name}`,
            signal: options.signal,
            pageId: (result) => result.pageId,
        },
    );

/** A promise and the function that settles it. */
const gate = () => {
    let open!: () => void;
    const opened = new Promise<void>((resolve) => (open = resolve));
    return { opened, open };
};

describeDbTests("history steps (#1502)", (it) => {
    describe("recording", () => {
        it("records the actor, label and page of each step, newest first", async ({
            db,
            marchers,
        }) => {
            expect(marchers.expectedMarchers.length).toBeGreaterThan(0);
            const id = await firstMarcherId(db);
            const { step } = await agentRename(db, id, "Agent name");
            await personRename(db, id, "Person name");

            const { undo, redo } = listHistorySteps();
            expect(redo).toEqual([]);
            expect(undo).toHaveLength(2);
            expect(undo[0]).toMatchObject({
                actor: { kind: "person" },
                label: null,
                pageId: null,
                stepId: null,
                operation: "personRename",
            });
            expect(undo[1]).toMatchObject({
                actor: { kind: "agent", name: "Claude Desktop" },
                label: "Rename to Agent name",
                pageId: 7,
                stepId: step,
                operation: "agentRename",
            });
            // JSON-safe (ADR 0022 §6)
            expect(JSON.parse(JSON.stringify(undo))).toEqual(undo);
        });

        it("gives each agent step a distinct, unguessable id", async ({
            db,
            marchers,
        }) => {
            expect(marchers.expectedMarchers.length).toBeGreaterThan(0);
            const id = await firstMarcherId(db);
            const a = await agentRename(db, id, "One");
            const b = await agentRename(db, id, "Two");
            expect(a.step).not.toBe(b.step);
            // 128 random bits, base64url
            expect(a.step).toMatch(/^st_[A-Za-z0-9_-]{22}$/);
        });

        it("moves the steps between the stacks as the person undoes and redoes", async ({
            db,
            marchers,
        }) => {
            expect(marchers.expectedMarchers.length).toBeGreaterThan(0);
            const id = await firstMarcherId(db);
            await agentRename(db, id, "Agent");
            await personRename(db, id, "Person");

            await performUndo(db);
            await performUndo(db);
            let steps = listHistorySteps();
            expect(steps.undo).toEqual([]);
            // Redo puts the agent's step back first
            expect(steps.redo.map((s) => s.operation)).toEqual([
                "agentRename",
                "personRename",
            ]);

            await performRedo(db);
            steps = listHistorySteps();
            expect(steps.undo.map((s) => s.operation)).toEqual(["agentRename"]);
            expect(steps.redo.map((s) => s.operation)).toEqual([
                "personRename",
            ]);

            // A new edit after an undo drops the redo stack's steps
            await personRename(db, id, "New");
            steps = listHistorySteps();
            expect(steps.redo).toEqual([]);
            expect(steps.undo.map((s) => s.operation)).toEqual([
                "personRename",
                "agentRename",
            ]);
        });
    });

    describe("atomic agent steps", () => {
        it("doesn't fold a person's edit made while an agent step waits into it", async ({
            db,
            marchers,
        }) => {
            expect(marchers.expectedMarchers.length).toBeGreaterThan(0);
            const id = await firstMarcherId(db);
            const original = await nameOf(db, id);
            const undoBefore = await getUndoStackLength(db);
            const { opened, open } = gate();
            const started = gate();

            const agent = agentRename(db, id, "Agent", {
                before: async () => {
                    started.open();
                    await opened;
                },
            });
            await started.opened;
            // The person edits while the agent's step is running
            const person = personRename(db, id, "Person");
            open();
            const { step } = await agent;
            await person;

            expect(await nameOf(db, id)).toBe("Person");
            expect(listHistorySteps().undo.map((s) => s.operation)).toEqual([
                "personRename",
                "agentRename",
            ]);
            // The agent can't undo: the person edited last
            expect(await undoAgentStep(db, step)).toEqual({
                ok: false,
                code: "not_newest_step",
            });
            // The person's undo takes back only the person's edit
            await performUndo(db);
            expect(await nameOf(db, id)).toBe("Agent");
            // Now the agent's step is the newest again
            const undone = await undoAgentStep(db, step);
            expect(undone.ok).toBe(true);
            expect(await nameOf(db, id)).toBe(original);
            expect(await getUndoStackLength(db)).toBe(undoBefore);
        });

        it("leaves nothing applied and no step when a step fails partway", async ({
            db,
            marchers,
        }) => {
            expect(marchers.expectedMarchers.length).toBeGreaterThan(0);
            const id = await firstMarcherId(db);
            const original = await nameOf(db, id);
            const undoBefore = await getUndoStackLength(db);

            await expect(
                runAgentStep(
                    db,
                    "failingAgentStep",
                    async (tx) => {
                        await tx
                            .update(schema.marchers)
                            .set({ name: "Half done" })
                            .where(eq(schema.marchers.id, id))
                            .run();
                        throw new Error("The second part failed");
                    },
                    { agent: "Claude Desktop", label: "Two parts" },
                ),
            ).rejects.toThrow("The second part failed");

            expect(await nameOf(db, id)).toBe(original);
            expect(await getUndoStackLength(db)).toBe(undoBefore);
            expect(listHistorySteps().undo).toEqual([]);
        });
    });

    describe("after the commit", () => {
        it("returns the step even when a callback after the commit throws", async ({
            db,
            marchers,
        }) => {
            expect(marchers.expectedMarchers.length).toBeGreaterThan(0);
            const id = await firstMarcherId(db);
            const { step } = await runAgentStep(
                db,
                "agentWithCallback",
                async (tx) => {
                    afterHistoryCommit(() => {
                        throw new Error("A listener failed");
                    });
                    await tx
                        .update(schema.marchers)
                        .set({ name: "Committed" })
                        .where(eq(schema.marchers.id, id))
                        .run();
                },
                { agent: "Claude Desktop", label: "Rename" },
            );
            expect(await nameOf(db, id)).toBe("Committed");
            expect(listHistorySteps().undo[0]?.stepId).toBe(step);
            expect((await undoAgentStep(db, step)).ok).toBe(true);
        });
    });

    describe("cancellation", () => {
        it("rolls back a step aborted before its commit", async ({
            db,
            marchers,
        }) => {
            expect(marchers.expectedMarchers.length).toBeGreaterThan(0);
            const id = await firstMarcherId(db);
            const original = await nameOf(db, id);
            const undoBefore = await getUndoStackLength(db);
            const controller = new AbortController();

            await expect(
                agentRename(db, id, "Cancelled", {
                    signal: controller.signal,
                    // The client hangs up while the step runs
                    before: async () => controller.abort(),
                }),
            ).rejects.toThrow();

            expect(await nameOf(db, id)).toBe(original);
            expect(await getUndoStackLength(db)).toBe(undoBefore);
            expect(listHistorySteps().undo).toEqual([]);
        });

        it("doesn't run a step cancelled while it waited for the lock", async ({
            db,
            marchers,
        }) => {
            expect(marchers.expectedMarchers.length).toBeGreaterThan(0);
            const id = await firstMarcherId(db);
            const { opened, open } = gate();
            const started = gate();
            const controller = new AbortController();
            let ran = false;

            const holder = transactionWithHistory(db, "holder", async (tx) => {
                started.open();
                await opened;
                await tx
                    .update(schema.marchers)
                    .set({ name: "Holder" })
                    .where(eq(schema.marchers.id, id))
                    .run();
            });
            await started.opened;
            const queued = runAgentStep(
                db,
                "queuedAgentStep",
                async () => {
                    ran = true;
                },
                {
                    agent: "Claude Desktop",
                    label: "Queued",
                    signal: controller.signal,
                },
            );
            controller.abort();
            open();
            await holder;
            await expect(queued).rejects.toThrow();
            expect(ran).toBe(false);
            expect(listHistorySteps().undo.map((s) => s.operation)).toEqual([
                "holder",
            ]);
        });
    });

    describe("undoAgentStep", () => {
        it("undoes the agent's step when it is the newest", async ({
            db,
            marchers,
        }) => {
            expect(marchers.expectedMarchers.length).toBeGreaterThan(0);
            const id = await firstMarcherId(db);
            const original = await nameOf(db, id);
            const { step } = await agentRename(db, id, "Agent");

            const result = await undoAgentStep(db, step);
            expect(result.ok).toBe(true);
            if (result.ok) expect(result.response.failure).toBeUndefined();
            expect(await nameOf(db, id)).toBe(original);
            // There's no agent redo; the step is on the redo stack for the person
            expect(await getRedoStackLength(db)).toBeGreaterThan(0);
            expect(await undoAgentStep(db, step)).toEqual({
                ok: false,
                code: "already_undone",
            });
        });

        it("is refused when the person edited last", async ({
            db,
            marchers,
        }) => {
            expect(marchers.expectedMarchers.length).toBeGreaterThan(0);
            const id = await firstMarcherId(db);
            const { step } = await agentRename(db, id, "Agent");
            await personRename(db, id, "Person");

            expect(await undoAgentStep(db, step)).toEqual({
                ok: false,
                code: "not_newest_step",
            });
            // Nothing was undone
            expect(await nameOf(db, id)).toBe("Person");
        });

        it("is refused when the person undid the step, and works again after they redo it", async ({
            db,
            marchers,
        }) => {
            expect(marchers.expectedMarchers.length).toBeGreaterThan(0);
            const id = await firstMarcherId(db);
            const original = await nameOf(db, id);
            const { step } = await agentRename(db, id, "Agent");

            await performUndo(db);
            expect(await undoAgentStep(db, step)).toEqual({
                ok: false,
                code: "already_undone",
            });

            await performRedo(db);
            expect(await nameOf(db, id)).toBe("Agent");
            expect((await undoAgentStep(db, step)).ok).toBe(true);
            expect(await nameOf(db, id)).toBe(original);
        });

        it("follows the step through the other steps' undo and redo", async ({
            db,
            marchers,
        }) => {
            expect(marchers.expectedMarchers.length).toBeGreaterThan(0);
            const id = await firstMarcherId(db);
            await personRename(db, id, "First");
            const { step } = await agentRename(db, id, "Agent");
            await personRename(db, id, "Last");

            // Undo all three, redo two: the agent's step is the newest again, under the same
            // group numbers it was given after its own undo and redo
            await performUndo(db);
            await performUndo(db);
            await performUndo(db);
            expect(await undoAgentStep(db, step)).toEqual({
                ok: false,
                code: "already_undone",
            });
            await performRedo(db);
            await performRedo(db);
            expect(await nameOf(db, id)).toBe("Agent");
            expect((await undoAgentStep(db, step)).ok).toBe(true);
            expect(await nameOf(db, id)).toBe("First");
        });

        it("is refused for an id never issued", async ({ db, marchers }) => {
            expect(marchers.expectedMarchers.length).toBeGreaterThan(0);
            const id = await firstMarcherId(db);
            await agentRename(db, id, "Agent");
            expect(await undoAgentStep(db, newStepId())).toEqual({
                ok: false,
                code: "unknown_step",
            });
            expect(await nameOf(db, id)).toBe("Agent");
        });

        it("is refused once a new edit after an undo retired the step", async ({
            db,
            marchers,
        }) => {
            expect(marchers.expectedMarchers.length).toBeGreaterThan(0);
            const id = await firstMarcherId(db);
            const { step } = await agentRename(db, id, "Agent");
            await performUndo(db);
            // Reuses the undone step's group number
            await personRename(db, id, "Person");

            expect(await undoAgentStep(db, step)).toEqual({
                ok: false,
                code: "unknown_step",
            });
            expect(await nameOf(db, id)).toBe("Person");
        });

        it("is refused once the step dropped off the end of the history", async ({
            db,
            marchers,
        }) => {
            expect(marchers.expectedMarchers.length).toBeGreaterThan(0);
            const id = await firstMarcherId(db);
            await db.update(schema.history_stats).set({ group_limit: 3 }).run();
            const { step } = await agentRename(db, id, "Agent");
            for (let i = 0; i < 5; i++) await personRename(db, id, `P${i}`);

            // Dropped from the record as the history pruned it, before any undo looks
            const { undo } = listHistorySteps();
            expect(undo.some((s) => s.stepId === step)).toBe(false);
            expect(undo.length).toBeLessThanOrEqual(4);
            expect(await undoAgentStep(db, step)).toEqual({
                ok: false,
                code: "unknown_step",
            });
        });

        it("drops a step pruned off the redo stack", async ({
            db,
            marchers,
        }) => {
            expect(marchers.expectedMarchers.length).toBeGreaterThan(0);
            const id = await firstMarcherId(db);
            await db.update(schema.history_stats).set({ group_limit: 2 }).run();
            const { step } = await agentRename(db, id, "Agent");
            await personRename(db, id, "P1");
            await personRename(db, id, "P2");
            // The agent's step goes to the redo stack first, then two more push it off
            for (let i = 0; i < 3; i++) await performUndo(db);

            const { redo } = listHistorySteps();
            expect(redo.some((s) => s.stepId === step)).toBe(false);
            expect(redo.map((s) => s.operation)).toEqual([
                "personRename",
                "personRename",
            ]);
            expect(await undoAgentStep(db, step)).toEqual({
                ok: false,
                code: "unknown_step",
            });
        });

        it("is refused once a write outside the wrapper cleared the undone step", async ({
            db,
            marchers,
        }) => {
            expect(marchers.expectedMarchers.length).toBeGreaterThan(0);
            const id = await firstMarcherId(db);
            const { step } = await agentRename(db, id, "Agent");
            await performUndo(db);
            // A tracked write not made through transactionWithHistory clears the redo stack
            await db
                .update(schema.marchers)
                .set({ name: "Outside" })
                .where(eq(schema.marchers.id, id))
                .run();
            expect(await getRedoStackLength(db)).toBe(0);

            expect(await undoAgentStep(db, step)).toEqual({
                ok: false,
                code: "unknown_step",
            });
        });

        it("isn't the agent's alone once a redo merges it with a write outside the wrapper", async ({
            db,
            marchers,
        }) => {
            expect(marchers.expectedMarchers.length).toBeGreaterThan(0);
            const [id, other] = (
                await db
                    .select({ id: schema.marchers.id })
                    .from(schema.marchers)
                    .all()
            )
                .map((m) => m.id)
                .sort((a, b) => a - b);
            const { step } = await agentRename(db, id!, "Agent");
            await performUndo(db);
            // Writes outside the wrapper while the triggers don't clear the redo stack land in
            // the undo stack's current group, which the redo then joins
            await dropUndoTriggers(db, "marchers");
            await createTriggers(db, "marchers", "undo", false);
            await db
                .update(schema.marchers)
                .set({ name: "Outside" })
                .where(eq(schema.marchers.id, other!))
                .run();
            await dropUndoTriggers(db, "marchers");
            await createUndoTriggers(db, "marchers");
            expect(await getRedoStackLength(db)).toBeGreaterThan(0);
            await performRedo(db);

            expect(await undoAgentStep(db, step)).toEqual({
                ok: false,
                code: "unknown_step",
            });
            expect(await nameOf(db, other!)).toBe("Outside");
        });

        it("isn't the agent's alone once its group is merged with the person's", async ({
            db,
            marchers,
        }) => {
            expect(marchers.expectedMarchers.length).toBeGreaterThan(0);
            const id = await firstMarcherId(db);
            const second = await agentRename(db, id, "Agent 2");
            const top = await getCurrentUndoGroup(db);
            await personRename(db, id, "Person 2");
            await flattenUndoGroupsAbove(db, top - 1);
            expect(await undoAgentStep(db, second.step)).toEqual({
                ok: false,
                code: "unknown_step",
            });
            expect(await nameOf(db, id)).toBe("Person 2");
        });

        it("is refused for a step from a show since closed", async ({
            db,
            marchers,
        }) => {
            expect(marchers.expectedMarchers.length).toBeGreaterThan(0);
            const id = await firstMarcherId(db);
            const { step } = await agentRename(db, id, "Agent");
            // The show closes or another opens
            resetHistorySteps();
            expect(await undoAgentStep(db, step)).toEqual({
                ok: false,
                code: "unknown_step",
            });
            // Its group is still there and counts as the person's
            expect(listHistorySteps().undo).toEqual([]);
            expect(await nameOf(db, id)).toBe("Agent");
        });
    });
});
