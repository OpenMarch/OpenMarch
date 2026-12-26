// cspell:words Vous
/* eslint-disable max-lines-per-function */
import { afterEach, beforeEach, describe, expect, it as plainIt } from "vitest";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import {
    getCurrentUndoGroup,
    performRedo,
    performUndo,
    transactionWithHistory,
} from "@/db-functions/history";
import {
    listHistorySteps,
    resetHistorySteps,
} from "@/db-functions/historySteps";
import { isJsonSafe, REFUSAL_CODES } from "@/commands/result";
import { refuse } from "@/commands/runCommand";
import { useEditorModeStore } from "@/stores/EditorModeStore";
import { useIsPlayingStore } from "@/stores/IsPlayingStore";
import { usePreviewModeStore } from "@/stores/PreviewModeStore";
import { agentDisplayName, runAgentCall } from "../runAgentCall";
import { allAgentTools } from "../agentTools";
import { readResultSchema, type AgentToolSpec } from "../agentTool";
import { openShow, showClosed, showOpened } from "../openShow";
import type { AgentCall } from "../protocol";

/**
 * Agent calls in the editor (ADR 0022 §4.4, §5, §6): the shared checks in order, the show on every
 * result, results checked before they leave, the tool list, and an agent's undo of its own step.
 */

afterEach(() => {
    useEditorModeStore.setState({ mode: "expert" });
    useIsPlayingStore.setState({ isPlaying: false });
    usePreviewModeStore.setState({ isPreview: false });
    showClosed();
});

const signal = () => new AbortController().signal;
let calls = 0;
const call = (
    tool: string,
    args: unknown,
    client: string | null = "Test Agent",
): AgentCall => ({
    callId: `c${++calls}`,
    tool,
    args,
    client,
});

/** A tool whose result is `result`, or that throws `throws` */
const fakeTool = (
    name: string,
    {
        result,
        throws,
        takesShow = true,
    }: {
        result?: Record<string, unknown>;
        throws?: Error;
        takesShow?: boolean;
    },
): AgentToolSpec => {
    const output = readResultSchema({
        step: z.string().optional(),
        extra: z.unknown().optional(),
    });
    return {
        listing: {
            name,
            title: name,
            description: name,
            inputSchema: { type: "object" },
            outputSchema: { type: "object" },
            annotations: {
                readOnlyHint: !takesShow,
                destructiveHint: false,
                idempotentHint: false,
                openWorldHint: false,
            },
        },
        output,
        takesShow,
        run: async () => {
            if (throws) throw throws;
            return { result: result as { ok: boolean } };
        },
    };
};

const table = (...tools: AgentToolSpec[]) =>
    new Map(tools.map((tool) => [tool.listing.name, tool]));

describe("the shared checks", () => {
    const write = fakeTool("write", {
        result: { ok: true, summary: "Done.", step: "st_1" },
    });

    plainIt("refuses with no show open", async () => {
        const answer = await runAgentCall(
            call("write", {}),
            table(write),
            signal(),
        );
        expect(answer.result).toMatchObject({
            ok: false,
            code: "no_show_open",
        });
    });

    plainIt(
        "refuses a missing show id with invalid_params, and another show's with show_changed",
        async () => {
            const show = showOpened("Fall 2027");
            const missing = await runAgentCall(
                call("write", {}),
                table(write),
                signal(),
            );
            expect(missing.result).toMatchObject({
                ok: false,
                code: "invalid_params",
                param: "show",
            });
            const other = await runAgentCall(
                call("write", { show: "sh_old" }),
                table(write),
                signal(),
            );
            // The refusal names the open show but never carries its id
            expect(other.result).toMatchObject({
                ok: false,
                code: "show_changed",
                show: { name: "Fall 2027" },
            });
            expect(JSON.stringify(other.result)).not.toContain(show.id);
            const ok = await runAgentCall(
                call("write", { show: show.id }),
                table(write),
                signal(),
            );
            expect(ok.result).toEqual({
                ok: true,
                summary: "Done.",
                step: "st_1",
                show: {
                    id: show.id,
                    name: "Fall 2027",
                    revision: expect.any(Number),
                },
            });
        },
    );

    plainIt(
        "a new open gives the show a new id, so the old one is refused",
        async () => {
            const first = showOpened("A");
            showOpened("A");
            const answer = await runAgentCall(
                call("write", { show: first.id }),
                table(write),
                signal(),
            );
            expect(answer.result).toMatchObject({
                ok: false,
                code: "show_changed",
            });
        },
    );

    plainIt("a read takes no show id", async () => {
        showOpened("A");
        const read = fakeTool("read", {
            result: { ok: true, summary: "Read." },
            takesShow: false,
        });
        const answer = await runAgentCall(
            call("read", {}),
            table(read),
            signal(),
        );
        expect(answer.result).toMatchObject({
            ok: true,
            show: { id: openShow()!.id },
        });
    });

    plainIt(
        "a thrown error reaches the agent as internal_error without its message",
        async () => {
            const show = showOpened("A");
            const thrower = fakeTool("write", {
                throws: new Error(
                    'SQLITE_ERROR near "DROP TABLE marchers" in /home/someone/show.dots',
                ),
            });
            const answer = await runAgentCall(
                call("write", { show: show.id }),
                table(thrower),
                signal(),
            );
            expect(answer.result).toMatchObject({
                ok: false,
                code: "internal_error",
            });
            expect(JSON.stringify(answer)).not.toMatch(/SQLITE|DROP|someone/);
        },
    );

    plainIt(
        "a result that isn't JSON-safe is internal_error before a write, ok with check_failed after one",
        async () => {
            const show = showOpened("A");
            const unsafe = fakeTool("write", {
                result: { ok: true, summary: "Done.", extra: new Set([1]) },
            });
            const before = await runAgentCall(
                call("write", { show: show.id }),
                table(unsafe),
                signal(),
            );
            expect(before.result).toMatchObject({
                ok: false,
                code: "internal_error",
            });
            const committed = fakeTool("write", {
                result: {
                    ok: true,
                    summary: "Done.",
                    step: "st_9",
                    extra: new Map(),
                },
            });
            const after = await runAgentCall(
                call("write", { show: show.id }),
                table(committed),
                signal(),
            );
            expect(after.result).toMatchObject({
                ok: true,
                step: "st_9",
                warnings: [{ code: "check_failed" }],
            });
            expect(isJsonSafe(after.result)).toBe(true);
        },
    );

    plainIt(
        'shows a client named like the person or the app as "An agent"',
        () => {
            expect(agentDisplayName("Claude Desktop")).toBe("Claude Desktop");
            for (const name of [
                "You",
                " you ",
                "YOU",
                "OpenMarch",
                "Open March",
                "Vous",
                "あなた",
                "",
                null,
            ])
                expect(agentDisplayName(name)).toBe("An agent");
            expect(agentDisplayName("Cla‮ude​ Desktop\n")).toBe(
                "Claude Desktop",
            );
            expect(agentDisplayName("x".repeat(60))).toHaveLength(40);
        },
    );
});

describe("the tool list", () => {
    plainIt(
        "every tool has a title, both schemas with an object root, and its hints",
        () => {
            const tools = allAgentTools();
            const names = tools.map((t) => t.listing.name);
            expect(new Set(names).size).toBe(names.length);
            expect(names).toEqual(
                expect.arrayContaining([
                    "get_show_summary",
                    "list_marchers",
                    "get_page_positions",
                    "list_props",
                    "list_section_appearances",
                    "get_context",
                    "get_recent_changes",
                    "describe_step",
                    "list_settings",
                    "set_settings",
                    "configure_show_settings",
                    "control_playback",
                    "go_to",
                    "show_on_field",
                    "wait_for_request",
                    "cancel_request",
                    "request_editor_mode",
                    "request_working_copy_saves",
                    "remove_unused_assets",
                    "remove_marchers",
                    "remove_props",
                    "apply_pit_preset",
                    "check_for_updates",
                    "install_update",
                    "upload_to_mobile",
                    "export_coordinate_sheets",
                    "export_drill_charts",
                    "export_video",
                    "render_page_preview",
                    "configure_field",
                    "undo_my_last_change",
                ]),
            );
            for (const { listing, takesShow, worksWithoutShow } of tools) {
                expect(listing.name).toMatch(/^[a-z][a-z0-9_]*$/);
                expect(listing.title).toBeTruthy();
                expect(listing.title).not.toContain(".");
                expect(listing.description).toBeTruthy();
                expect(listing.inputSchema.type).toBe("object");
                expect(listing.outputSchema.type).toBe("object");
                expect(listing.annotations.openWorldHint).toBe(false);
                // A tool that changes the show takes its id; read tools and app-level tools don't
                expect(takesShow).toBe(
                    !listing.annotations.readOnlyHint && !worksWithoutShow,
                );
                if (takesShow)
                    expect(listing.inputSchema.required).toContain("show");
            }
            const readOnly = tools.filter(
                (t) => t.listing.annotations.readOnlyHint,
            );
            expect(readOnly.map((t) => t.listing.name)).toEqual([
                "get_show_summary",
                "list_marchers",
                "get_page_positions",
                "list_props",
                "list_section_appearances",
                "get_music",
                "get_motion",
                "list_cues",
                "list_shapes",
                "list_moves",
                "run_checks",
                "get_3d_setup",
                "get_context",
                "get_recent_changes",
                "describe_step",
                "list_settings",
                "wait_for_request",
                "check_for_updates",
                "render_page_preview",
            ]);
        },
    );
});

const tools = () => table(...allAgentTools());

const firstMarcherId = async (db: DbConnection) =>
    (await db.select({ id: schema.marchers.id }).from(schema.marchers).all())
        .map((m) => m.id)
        .sort((a, b) => a - b)[0]!;

/** The person renames a marcher: their own undo step */
const personRename = (db: DbConnection, id: number, name: string) =>
    transactionWithHistory(db, "personRename", async (tx) => {
        await tx
            .update(schema.marchers)
            .set({ name })
            .where(eq(schema.marchers.id, id))
            .run();
    });

describeDbTests("agent tools on a show", (it) => {
    beforeEach(() => resetHistorySteps());

    it("read tools answer with valid results and make no history step", async ({
        db,
        marchersAndPages,
    }) => {
        void marchersAndPages;
        const show = showOpened("Show");
        const group = await getCurrentUndoGroup(db);
        const summary = await runAgentCall(
            call("get_show_summary", {}),
            tools(),
            signal(),
        );
        expect(summary.result).toMatchObject({
            ok: true,
            show: { id: show.id },
        });
        const pages = (summary.result as { pages: { id: number }[] }).pages;
        expect(pages.length).toBeGreaterThan(0);
        const marchers = await runAgentCall(
            call("list_marchers", {}),
            tools(),
            signal(),
        );
        expect(
            (marchers.result as { marchers: unknown[] }).marchers.length,
        ).toBeGreaterThan(0);
        const positions = await runAgentCall(
            call("get_page_positions", { page: pages[0]!.id }),
            tools(),
            signal(),
        );
        expect(positions.result).toMatchObject({
            ok: true,
            page_id: pages[0]!.id,
        });
        for (const read of [
            "list_props",
            "list_section_appearances",
            "get_context",
            "get_recent_changes",
        ]) {
            const answer = await runAgentCall(
                call(read, {}),
                tools(),
                signal(),
            );
            expect(answer.result).toMatchObject({ ok: true });
        }
        for (const answer of [summary, marchers, positions])
            expect(isJsonSafe(answer.result)).toBe(true);
        expect(await getCurrentUndoGroup(db)).toBe(group);
        expect(listHistorySteps().undo).toEqual([]);
    });

    it("bad parameters and unknown pages are coded refusals", async ({
        db,
    }) => {
        void db;
        showOpened("Show");
        const extra = await runAgentCall(
            call("get_show_summary", { x: 1 }),
            tools(),
            signal(),
        );
        expect(extra.result).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "x",
        });
        const wrongType = await runAgentCall(
            call("get_page_positions", { page: "one" }),
            tools(),
            signal(),
        );
        expect(wrongType.result).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "page",
        });
        const missing = await runAgentCall(
            call("render_page_preview", { page: "pg_987654" }),
            tools(),
            signal(),
        );
        expect(missing.result).toMatchObject({
            ok: false,
            code: "not_found",
            param: "page",
            ids: ["pg_987654"],
        });
        // A bare number where a page id belongs is the mix-up typed ids prevent (a page number?)
        const bare = await runAgentCall(
            call("render_page_preview", { page: 5 }),
            tools(),
            signal(),
        );
        expect(bare.result).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "page",
            expected: "a page id like pg_31",
        });
        for (const answer of [extra, wrongType, missing]) {
            expect(REFUSAL_CODES).toContain(
                (answer.result as { code: string }).code,
            );
            expect(
                (answer.result as { reason: string }).reason.length,
            ).toBeGreaterThan(0);
        }
    });

    it("an agent's write is a named step with its id; it may undo it only while it is the newest", async ({
        db,
        marchersAndPages,
    }) => {
        void marchersAndPages;
        const show = showOpened("Show");
        const write = await runAgentCall(
            call("configure_field", {
                show: show.id,
                template: "COLLEGE_FOOTBALL_FIELD_WITH_END_ZONES",
                keep: "none",
            }),
            tools(),
            signal(),
        );
        expect(write.result).toMatchObject({ ok: true, show: { id: show.id } });
        const step = (write.result as { step?: string }).step;
        expect(step).toMatch(/^st_/);
        // Undo names the step and who made it
        expect(listHistorySteps().undo[0]).toMatchObject({
            actor: { kind: "agent", name: "Test Agent" },
            label: "Configure the field",
            stepId: step,
        });

        // The person edits after it: the agent's undo is refused
        const id = await firstMarcherId(db);
        await personRename(db, id, "Person's");
        const refused = await runAgentCall(
            call("undo_my_last_change", { show: show.id, step }),
            tools(),
            signal(),
        );
        expect(refused.result).toMatchObject({
            ok: false,
            code: "not_newest_step",
        });

        // The person undoes their edit: the agent's step is the newest again
        await performUndo(db);
        const undone = await runAgentCall(
            call("undo_my_last_change", { show: show.id, step }),
            tools(),
            signal(),
        );
        expect(undone.result).toMatchObject({
            ok: true,
            undone: "Configure the field",
            show: { id: show.id },
        });
        const again = await runAgentCall(
            call("undo_my_last_change", { show: show.id, step }),
            tools(),
            signal(),
        );
        expect(again.result).toMatchObject({
            ok: false,
            code: "already_undone",
        });
        // The person redoes it: the agent may undo it again
        await performRedo(db);
        const afterRedo = await runAgentCall(
            call("undo_my_last_change", { show: show.id, step }),
            tools(),
            signal(),
        );
        expect(afterRedo.result).toMatchObject({ ok: true });
        const unknown = await runAgentCall(
            call("undo_my_last_change", { show: show.id, step: "st_never" }),
            tools(),
            signal(),
        );
        expect(unknown.result).toMatchObject({
            ok: false,
            code: "unknown_step",
        });
    });

    it("a write naming a stale revision is refused and changes nothing", async ({
        db,
        marchersAndPages,
    }) => {
        void marchersAndPages;
        const show = showOpened("Show");
        const revisionOf = (result: unknown) =>
            (result as { show: { revision: number } }).show.revision;
        const read = await runAgentCall(
            call("get_show_summary", {}),
            tools(),
            signal(),
        );
        const r0 = revisionOf(read.result);
        expect(Number.isInteger(r0)).toBe(true);

        // Nothing changed since the read: the write runs, and its result has the new revision
        const write = await runAgentCall(
            call("configure_field", {
                show: show.id,
                expect_revision: r0,
                template: "COLLEGE_FOOTBALL_FIELD_WITH_END_ZONES",
                keep: "none",
            }),
            tools(),
            signal(),
        );
        expect(write.result).toMatchObject({ ok: true });
        // Its own write and nothing else: one more than what it read
        const r1 = revisionOf(write.result);
        expect(r1).toBe(r0 + 1);

        // The person edits: a write naming the old revision is refused, and nothing is written
        await personRename(db, await firstMarcherId(db), "Person's");
        const group = await getCurrentUndoGroup(db);
        const stale = await runAgentCall(
            call("configure_field", {
                show: show.id,
                expect_revision: r1,
                template: "HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES",
                keep: "none",
            }),
            tools(),
            signal(),
        );
        expect(stale.result).toMatchObject({
            ok: false,
            code: "stale_revision",
        });
        // The refusal has no revision to copy: the agent has to read again
        expect((stale.result as { show: unknown }).show).toEqual({
            name: "Show",
        });
        expect(await getCurrentUndoGroup(db)).toBe(group);

        // Reading again gives the current revision, which works
        const reread = await runAgentCall(
            call("get_show_summary", {}),
            tools(),
            signal(),
        );
        expect(revisionOf(reread.result)).toBeGreaterThan(r1);
        const again = await runAgentCall(
            call("configure_field", {
                show: show.id,
                expect_revision: revisionOf(reread.result),
                template: "HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES",
                keep: "none",
            }),
            tools(),
            signal(),
        );
        expect(again.result).toMatchObject({ ok: true });
        // Left out, there is no check; a wrong type is refused
        const bad = await runAgentCall(
            call("undo_my_last_change", {
                show: show.id,
                expect_revision: "latest",
                step: "st_x",
            }),
            tools(),
            signal(),
        );
        expect(bad.result).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "expect_revision",
        });
    });

    it("an agent's write says what it changed, and the history tools describe every step", async ({
        db,
        marchersAndPages,
    }) => {
        void marchersAndPages;
        const show = showOpened("Show");
        const write = await runAgentCall(
            call("configure_field", {
                show: show.id,
                template: "COLLEGE_FOOTBALL_FIELD_WITH_END_ZONES",
                keep: "none",
            }),
            tools(),
            signal(),
        );
        const { step, report } = write.result as {
            step: string;
            report: Record<string, { changed: number }>;
        };
        expect(Object.keys(report).length).toBeGreaterThan(0);

        const described = await runAgentCall(
            call("describe_step", { step }),
            tools(),
            signal(),
        );
        expect(described.result).toMatchObject({
            ok: true,
            label: "Configure the field",
            actor: { kind: "agent", name: "Test Agent" },
            applied: true,
            can_undo: true,
            changes: report,
        });

        // The person renames a marcher after it: the newest step is theirs, one marcher changed
        await personRename(db, await firstMarcherId(db), "Person's");
        const recent = await runAgentCall(
            call("get_recent_changes", {}),
            tools(),
            signal(),
        );
        const steps = (
            recent.result as {
                steps: {
                    actor: { kind: string };
                    applied: boolean;
                    changes: Record<string, unknown>;
                    label: string | null;
                }[];
            }
        ).steps;
        expect(steps[0]).toMatchObject({
            actor: { kind: "person" },
            applied: true,
            changes: { marchers: { added: 0, changed: 1, removed: 0 } },
        });
        expect(steps[1]).toMatchObject({
            actor: { kind: "agent" },
            label: "Configure the field",
        });
        // A person's step never carries an id an agent could undo
        expect(JSON.stringify(steps)).not.toContain("st_");
        const notNewest = await runAgentCall(
            call("describe_step", { step }),
            tools(),
            signal(),
        );
        expect(notNewest.result).toMatchObject({ ok: true, can_undo: false });

        // Both undone: the agent's step is listed as undone, with the same changes
        await performUndo(db);
        await performUndo(db);
        const afterUndo = await runAgentCall(
            call("describe_step", { step }),
            tools(),
            signal(),
        );
        expect(afterUndo.result).toMatchObject({
            ok: true,
            applied: false,
            can_undo: false,
            changes: report,
        });
        const unknown = await runAgentCall(
            call("describe_step", { step: "st_never" }),
            tools(),
            signal(),
        );
        expect(unknown.result).toMatchObject({
            ok: false,
            code: "unknown_step",
        });
    });

    it("an Expert-only refusal, playing and Preview are refused before anything runs", async ({
        db,
    }) => {
        const show = showOpened("Show");
        const group = await getCurrentUndoGroup(db);
        const args = {
            show: show.id,
            template: "COLLEGE_FOOTBALL_FIELD_WITH_END_ZONES",
        };
        useIsPlayingStore.setState({ isPlaying: true });
        expect(
            (
                await runAgentCall(
                    call("configure_field", args),
                    tools(),
                    signal(),
                )
            ).result,
        ).toMatchObject({ ok: false, code: "playing" });
        expect(
            (
                await runAgentCall(
                    call("undo_my_last_change", {
                        show: show.id,
                        step: "st_x",
                    }),
                    tools(),
                    signal(),
                )
            ).result,
        ).toMatchObject({ ok: false, code: "playing" });
        useIsPlayingStore.setState({ isPlaying: false });
        usePreviewModeStore.setState({ isPreview: true });
        expect(
            (
                await runAgentCall(
                    call("configure_field", args),
                    tools(),
                    signal(),
                )
            ).result,
        ).toMatchObject({ ok: false, code: "read_only_view" });
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });

    it("a call cancelled before it runs leaves nothing applied and no step", async ({
        db,
    }) => {
        const show = showOpened("Show");
        const group = await getCurrentUndoGroup(db);
        const abort = new AbortController();
        abort.abort();
        const answer = await runAgentCall(
            call("configure_field", {
                show: show.id,
                template: "COLLEGE_FOOTBALL_FIELD_WITH_END_ZONES",
            }),
            tools(),
            abort.signal,
        );
        expect(answer.result).toMatchObject({ ok: false, code: "cancelled" });
        expect(await getCurrentUndoGroup(db)).toBe(group);
        expect(listHistorySteps().undo).toEqual([]);
    });

    it("a person's command step is theirs, named, with no step id", async ({
        db,
    }) => {
        const { configureFieldCommand } =
            await import("@/commands/configureField");
        const { runCommand } = await import("@/commands/runCommand");
        const outcome = await runCommand(
            configureFieldCommand,
            { template: "COLLEGE_FOOTBALL_FIELD_WITH_END_ZONES" },
            { surface: "person", db },
        );
        expect(outcome.result).toMatchObject({ ok: true });
        expect(outcome.result).not.toHaveProperty("step");
        expect(listHistorySteps().undo[0]).toMatchObject({
            actor: { kind: "person" },
            label: "Configure the field",
            stepId: null,
        });
    });
});

void refuse;
