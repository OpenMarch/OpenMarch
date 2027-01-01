import { afterEach, describe, expect, it as plainIt } from "vitest";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import {
    getCurrentUndoGroup,
    performUndo,
    transactionWithHistory,
} from "@/db-functions/history";
import {
    listHistorySteps,
    resetHistorySteps,
} from "@/db-functions/historySteps";
import { setSelectedMarchers } from "@/stores/SelectedMarchersStore";
import { useEditorModeStore } from "@/stores/EditorModeStore";
import { useIsPlayingStore } from "@/stores/IsPlayingStore";
import { usePreviewModeStore } from "@/stores/PreviewModeStore";
import { refuse, runCommand, succeed } from "../runCommand";
import { isValidResult } from "../result";
import type { CommandContext, CommandDefinition } from "../types";

afterEach(() => {
    useEditorModeStore.setState({ mode: "expert" });
    useIsPlayingStore.setState({ isPlaying: false });
    usePreviewModeStore.setState({ isPreview: false });
    setSelectedMarchers([]);
    resetHistorySteps();
});

const params = z.object({ name: z.string(), count: z.number() }).strict();
type Params = z.infer<typeof params>;

/** A command that runs `run` with the parameters above */
const commandOf = (
    run: CommandDefinition<Params>["run"],
    more: Partial<CommandDefinition<Params>> = {},
): CommandDefinition<Params> => ({
    id: "testCommand",
    params,
    writes: true,
    run,
    ...more,
});

const ok = commandOf(async () => succeed("Done."));
const good = { name: "a", count: 1 };

/** The field's name, a value under undo history */
const fieldName = async (db: DbConnection) => {
    const row = await db
        .select({ json: schema.field_properties.json_data })
        .from(schema.field_properties)
        .where(eq(schema.field_properties.id, 1))
        .get();
    return (JSON.parse(row!.json) as { name: string }).name;
};

/** Renames the field in one undo step on the command's connection */
const renameField = (ctx: CommandContext, name: string) =>
    transactionWithHistory(ctx.db, "testRename", async (tx) => {
        const row = await tx
            .select({ json: schema.field_properties.json_data })
            .from(schema.field_properties)
            .where(eq(schema.field_properties.id, 1))
            .get();
        const json = JSON.parse(row!.json) as Record<string, unknown>;
        await tx
            .update(schema.field_properties)
            .set({ json_data: JSON.stringify({ ...json, name }) })
            .where(eq(schema.field_properties.id, 1));
    });

describe("runCommand's checks before anything runs", () => {
    plainIt(
        "an Expert-only command is refused in Basic, naming it",
        async () => {
            useEditorModeStore.setState({ mode: "basic" });
            const { result } = await runCommand(
                commandOf(async () => succeed("Done."), {
                    expertOnly: true,
                    forAgents: {
                        name: "test_command",
                        titleKey: "commands.configureField.title",
                        descriptionKey: "commands.configureField.description",
                        destructive: false,
                        idempotent: false,
                    },
                }),
                good,
                { surface: "agent" },
            );
            expect(result).toMatchObject({ ok: false, code: "expert_only" });
            expect(!result.ok && result.reason).toContain(
                "Configure the field",
            );
            expect(isValidResult(result)).toBe(true);
            // In Expert it runs
            useEditorModeStore.setState({ mode: "expert" });
            expect(
                (
                    await runCommand(
                        commandOf(async () => succeed("Done."), {
                            expertOnly: true,
                        }),
                        good,
                        { surface: "agent" },
                    )
                ).result.ok,
            ).toBe(true);
        },
    );

    plainIt(
        "an action's Expert-only flag counts as the command's",
        async () => {
            useEditorModeStore.setState({ mode: "basic" });
            // `playOn` is one of the registry's Expert-only actions
            const { result } = await runCommand(
                commandOf(async () => succeed("Done."), {
                    actionId: "playOn",
                }),
                good,
                { surface: "person" },
            );
            expect(result).toMatchObject({ ok: false, code: "expert_only" });
        },
    );

    plainIt(
        "an agent's write is refused while playing and in Preview; the person's isn't",
        async () => {
            useIsPlayingStore.setState({ isPlaying: true });
            expect(
                (await runCommand(ok, good, { surface: "agent" })).result,
            ).toMatchObject({ ok: false, code: "playing" });
            expect(
                (await runCommand(ok, good, { surface: "person" })).result.ok,
            ).toBe(true);
            // A read-only command isn't
            expect(
                (
                    await runCommand(
                        commandOf(async () => succeed("Read."), {
                            writes: false,
                        }),
                        good,
                        { surface: "agent" },
                    )
                ).result.ok,
            ).toBe(true);
            useIsPlayingStore.setState({ isPlaying: false });
            usePreviewModeStore.setState({ isPreview: true });
            expect(
                (await runCommand(ok, good, { surface: "agent" })).result,
            ).toMatchObject({ ok: false, code: "read_only_view" });
        },
    );

    plainIt.each([
        ["an unknown parameter", { ...good, extra: 1 }, "extra"],
        ["a wrong type", { ...good, count: "1" }, "count"],
        ["a missing parameter", { name: "a" }, "count"],
    ])(
        "%s is refused with invalid_params, naming the parameter",
        async (_case, given, param) => {
            let ran = false;
            const { result } = await runCommand(
                commandOf(async () => {
                    ran = true;
                    return succeed("Done.");
                }),
                given,
                { surface: "agent" },
            );
            expect(result).toMatchObject({
                ok: false,
                code: "invalid_params",
                param,
            });
            expect(!result.ok && result.reason).toContain(param);
            expect(isValidResult(result)).toBe(true);
            expect(ran).toBe(false);
        },
    );

    plainIt("parameters that aren't an object are invalid_params", async () => {
        for (const given of [undefined, null, 3, "x", []])
            expect(
                (await runCommand(ok, given, { surface: "agent" })).result,
            ).toMatchObject({ ok: false, code: "invalid_params" });
    });

    plainIt(
        "the selection fills a missing parameter for the person, never for an agent",
        async () => {
            const seen: Params[] = [];
            const command = commandOf(
                async (p) => {
                    seen.push(p);
                    return succeed("Done.");
                },
                { fromSelection: () => ({ count: 7 }) },
            );
            expect(
                (
                    await runCommand(
                        command,
                        { name: "a" },
                        { surface: "person" },
                    )
                ).result.ok,
            ).toBe(true);
            // The caller's own value wins over the selection's
            await runCommand(command, good, { surface: "person" });
            expect(seen).toEqual([
                { name: "a", count: 7 },
                { name: "a", count: 1 },
            ]);
            expect(
                (await runCommand(command, { name: "a" }, { surface: "agent" }))
                    .result,
            ).toMatchObject({
                ok: false,
                code: "invalid_params",
                param: "count",
            });
        },
    );

    plainIt("a dry run reaches the command as a flag", async () => {
        let dryRun: boolean | undefined;
        await runCommand(
            commandOf(async (_p, ctx) => {
                dryRun = ctx.dryRun;
                return succeed("Would do.", { dryRun: true });
            }),
            good,
            { surface: "agent", dryRun: true },
        );
        expect(dryRun).toBe(true);
    });

    plainIt("an aborted call is cancelled before it runs", async () => {
        const controller = new AbortController();
        controller.abort();
        expect(
            (
                await runCommand(ok, good, {
                    surface: "agent",
                    signal: controller.signal,
                })
            ).result,
        ).toMatchObject({ ok: false, code: "cancelled" });
    });
});

describe("runCommand's results before a commit", () => {
    plainIt(
        "a thrown error is internal_error, its message (SQL and all) kept out of the result",
        async () => {
            const error = new Error(
                'SQLITE_CONSTRAINT: UPDATE marchers SET name = "Secret" WHERE id = 3',
            );
            const outcome = await runCommand(
                commandOf(async () => {
                    throw error;
                }),
                good,
                { surface: "agent" },
            );
            expect(outcome.result).toMatchObject({
                ok: false,
                code: "internal_error",
            });
            expect(JSON.stringify(outcome.result)).not.toMatch(
                /SQLITE|UPDATE|Secret/,
            );
            // The person's surface still has it, to say as before
            expect(outcome.detail).toBe(error);
            expect(outcome.committed).toBe(false);
        },
    );

    plainIt(
        "a result that isn't JSON-safe, with nothing written, is internal_error",
        async () => {
            const { result } = await runCommand(
                commandOf(
                    async () =>
                        ({
                            ok: true,
                            summary: "Done.",
                            changed: { marchers: new Set([1]) },
                        }) as never,
                ),
                good,
                { surface: "agent" },
            );
            expect(result).toMatchObject({ ok: false, code: "internal_error" });
        },
    );

    plainIt("a command's refusal comes back as it made it", async () => {
        const outcome = await runCommand(
            commandOf(async () =>
                refuse(
                    "not_found",
                    "Not there.",
                    { param: "name", ids: [4] },
                    "why",
                ),
            ),
            good,
            { surface: "agent" },
        );
        expect(outcome.result).toEqual({
            ok: false,
            code: "not_found",
            reason: "Not there.",
            param: "name",
            ids: [4],
        });
        expect(outcome.detail).toBe("why");
    });
});

describeDbTests("runCommand's commit boundary", (it) => {
    it("what a toast writes later through its connection is a step of the person's own", async ({
        db,
    }) => {
        let left: CommandContext | undefined;
        setSelectedMarchers([{ id: 1 }, { id: 2 }] as never);
        await runCommand(
            commandOf(
                async (_, ctx) => {
                    left = ctx;
                    await renameField(ctx, "By the command");
                    return succeed("Done.");
                },
                { stepLabel: () => "The command" },
            ),
            good,
            { surface: "person", db },
        );
        setSelectedMarchers([{ id: 3 }] as never);
        await renameField(left!, "By the toast");
        expect(
            listHistorySteps().undo.map((s) => [s.label, s.selection]),
        ).toEqual(
            expect.arrayContaining([
                ["The command", [1, 2]],
                [null, [3]],
            ]),
        );
    });

    it("a write is one undo step, and the outcome says it committed", async ({
        db,
    }) => {
        const groupBefore = await getCurrentUndoGroup(db);
        const outcome = await runCommand(
            commandOf(async (p, ctx) => {
                await renameField(ctx, p.name);
                expect(ctx.committed()).toBe(true);
                return succeed("Renamed.");
            }),
            { name: "Renamed field", count: 1 },
            { surface: "agent", db },
        );
        expect(outcome.result.ok).toBe(true);
        expect(outcome.committed).toBe(true);
        expect(await fieldName(db)).toBe("Renamed field");
        expect(await getCurrentUndoGroup(db)).toBe(groupBefore + 1);
    });

    it("a rolled-back write isn't a commit", async ({ db }) => {
        const before = await fieldName(db);
        const outcome = await runCommand(
            commandOf(async (_p, ctx) => {
                await transactionWithHistory(ctx.db, "testFail", async (tx) => {
                    await tx
                        .update(schema.field_properties)
                        .set({ json_data: "{}" })
                        .where(eq(schema.field_properties.id, 1));
                    throw new Error("no");
                });
                return succeed("Never.");
            }),
            good,
            { surface: "agent", db },
        );
        expect(outcome.result).toMatchObject({
            ok: false,
            code: "internal_error",
        });
        expect(outcome.committed).toBe(false);
        expect(await fieldName(db)).toBe(before);
    });

    it("a validator that throws after the commit gives ok with check_failed, and the step stays", async ({
        db,
    }) => {
        const before = await fieldName(db);
        const groupBefore = await getCurrentUndoGroup(db);
        const outcome = await runCommand(
            commandOf(
                async (p, ctx) => {
                    await renameField(ctx, p.name);
                    return succeed("Renamed.");
                },
                {
                    validate: async () => {
                        throw new Error("validator broke");
                    },
                },
            ),
            { name: "Checked field", count: 1 },
            { surface: "agent", db },
        );
        expect(outcome.result).toMatchObject({
            ok: true,
            summary: "Renamed.",
            warnings: [{ code: "check_failed" }],
        });
        expect(isValidResult(outcome.result)).toBe(true);
        expect(await getCurrentUndoGroup(db)).toBe(groupBefore + 1);
        await performUndo(db);
        expect(await fieldName(db)).toBe(before);
    });

    it("a validator's warnings join the result", async ({ db }) => {
        const outcome = await runCommand(
            commandOf(
                async (p, ctx) => {
                    await renameField(ctx, p.name);
                    return succeed("Renamed.");
                },
                {
                    validate: async () => [
                        {
                            code: "overlapping_marchers",
                            message: "Two share a spot.",
                            ids: [1, 2],
                        },
                    ],
                },
            ),
            { name: "Warned field", count: 1 },
            { surface: "agent", db },
        );
        expect(outcome.result).toMatchObject({
            ok: true,
            warnings: [{ code: "overlapping_marchers", ids: [1, 2] }],
        });
    });

    it("a result that fails its check after the commit gives ok with check_failed", async ({
        db,
    }) => {
        const outcome = await runCommand(
            commandOf(async (p, ctx) => {
                await renameField(ctx, p.name);
                return {
                    ok: true,
                    summary: "Renamed.",
                    changed: { marchers: new Set([1]) },
                } as never;
            }),
            { name: "Bad result field", count: 1 },
            { surface: "agent", db },
        );
        expect(outcome.result).toMatchObject({
            ok: true,
            warnings: [{ code: "check_failed" }],
        });
        expect(isValidResult(outcome.result)).toBe(true);
        expect(await fieldName(db)).toBe("Bad result field");
    });

    it("a throw or a refusal after the commit still gives ok with check_failed", async ({
        db,
    }) => {
        for (const after of [
            () => {
                throw new Error("after the commit");
            },
            () => refuse("internal_error", "Too late."),
        ]) {
            const outcome = await runCommand(
                commandOf(async (p, ctx) => {
                    await renameField(ctx, p.name);
                    return after();
                }),
                { name: "Written anyway", count: 1 },
                { surface: "agent", db },
            );
            expect(outcome.result).toMatchObject({
                ok: true,
                warnings: [{ code: "check_failed" }],
            });
            expect(outcome.committed).toBe(true);
        }
    });

    it("a dry run can't write: the attempt is refused and nothing changes", async ({
        db,
    }) => {
        const before = await fieldName(db);
        const group = await getCurrentUndoGroup(db);
        const outcome = await runCommand(
            commandOf(async (p, ctx) => {
                await renameField(ctx, p.name);
                return succeed("Renamed.", { dryRun: true });
            }),
            { name: "Not on a dry run", count: 1 },
            { surface: "agent", db, dryRun: true },
        );
        expect(outcome.result).toMatchObject({
            ok: false,
            code: "internal_error",
        });
        expect(outcome.committed).toBe(false);
        expect(await fieldName(db)).toBe(before);
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });

    it("a write through the command's connection after it returned isn't the command's", async ({
        db,
    }) => {
        let kept: CommandContext | undefined;
        const outcome = await runCommand(
            commandOf(async (_p, ctx) => {
                kept = ctx;
                return succeed("Read only.");
            }),
            good,
            { surface: "agent", db },
        );
        expect(outcome.committed).toBe(false);
        // A toast's follow-up (Only Page N) writing later, as the person's own edit
        await renameField(kept!, "Later");
        expect(await fieldName(db)).toBe("Later");
        expect(kept!.committed()).toBe(false);
    });
});

describe("runCommand's refusal reasons", () => {
    plainIt(
        "cap an unknown parameter's name, the caller's own text",
        async () => {
            const long = "x".repeat(500);
            const { result } = await runCommand(
                ok,
                { ...good, [long]: 1 },
                { surface: "agent" },
            );
            expect(result).toMatchObject({ ok: false, code: "invalid_params" });
            expect(!result.ok && result.param!.length).toBeLessThanOrEqual(41);
            expect(!result.ok && result.reason.length).toBeLessThan(200);
        },
    );
});

describe("refusals name the full path and what it takes", () => {
    const nested = z
        .object({
            when: z.object({ page: z.number().int() }).strict(),
            counts: z.array(z.number().int().min(1)),
        })
        .strict();
    const command: CommandDefinition<z.infer<typeof nested>> = {
        id: "nested",
        params: nested,
        writes: false,
        run: async () => succeed("Done."),
    };
    plainIt("names a nested parameter and says what it takes", async () => {
        expect(
            (
                await runCommand(
                    command,
                    { when: { page: 1 }, counts: [4, 0] },
                    { surface: "agent" },
                )
            ).result,
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "counts.1",
            expected: "at least 1",
        });
        expect(
            (
                await runCommand(
                    command,
                    { when: { page: "one" }, counts: [] },
                    { surface: "agent" },
                )
            ).result,
        ).toMatchObject({ param: "when.page", expected: "a number" });
        expect(
            (
                await runCommand(
                    command,
                    { when: { page: 1, extra: true }, counts: [] },
                    { surface: "agent" },
                )
            ).result,
        ).toMatchObject({ param: "when.extra" });
    });

    plainIt(
        "an Expert-only form of a command is refused in Basic",
        async () => {
            const forms: CommandDefinition<Params> = {
                ...ok,
                writes: false,
                expertOnly: ({ count }) => count > 1,
            };
            useEditorModeStore.setState({ mode: "basic" });
            expect(
                (await runCommand(forms, good, { surface: "agent" })).result,
            ).toMatchObject({ ok: true });
            expect(
                (
                    await runCommand(
                        forms,
                        { ...good, count: 2 },
                        { surface: "agent" },
                    )
                ).result,
            ).toMatchObject({ ok: false, code: "expert_only" });
        },
    );
});

describeDbTests("one step per command", (it) => {
    it("a command that opens a second transaction fails its tests", async ({
        db,
    }) => {
        const twoSteps = commandOf(async (_params, ctx) => {
            await renameField(ctx, "One");
            await renameField(ctx, "Two");
            return succeed("Done.");
        });
        await expect(
            runCommand(twoSteps, good, { surface: "agent", db }),
        ).rejects.toThrow(/more than one transaction/);
    });
});
