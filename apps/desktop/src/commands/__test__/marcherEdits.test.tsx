import { afterEach, beforeAll, beforeEach, expect, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TolgeeProvider } from "@tolgee/react";
import { eq, inArray } from "drizzle-orm";
import tolgee from "@/global/singletons/Tolgee";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import {
    getCurrentUndoGroup,
    performRedo,
    performUndo,
    transactionWithHistory,
} from "@/db-functions/history";
import { readStepReport } from "@/db-functions/historyReport";
import {
    listHistorySteps,
    resetHistorySteps,
} from "@/db-functions/historySteps";
import { createItems } from "@/db-functions/items";
import {
    createMarcherTags,
    createNewTagFromMarcherIds,
    createTagAppearances,
    deleteMarcherTags,
    deleteTagsInTransaction,
    marcherTagIdsOf,
    updateTagsInTransaction,
} from "@/db-functions/tag";
import { useIsPlayingStore } from "@/stores/IsPlayingStore";
import { usePreviewModeStore } from "@/stores/PreviewModeStore";
import MarcherForm from "@/components/marcher/MarcherForm";
import { allAgentTools } from "@/agents/agentTools";
import { showClosed, showOpened } from "@/agents/openShow";
import { runAgentCall } from "@/agents/runAgentCall";
import { editMarchersCommand } from "../editMarchers";
import { editTagsCommand, tagMarchersCommand } from "../tags";
import { isValidResult } from "../result";
import { runCommand } from "../runCommand";
import type { AnyCommand } from "../types";

/**
 * `edit_marchers`, `tag_marchers` and `edit_tags` (fork #357): each makes the person's edit, as
 * one quiet undo step, refused where the person couldn't make it.
 */

// The Locked switch measures itself
vi.stubGlobal(
    "ResizeObserver",
    class {
        observe() {}
        unobserve() {}
        disconnect() {}
    },
);

beforeAll(async () => {
    await tolgee.run();
});

beforeEach(() => resetHistorySteps());

afterEach(() => {
    cleanup();
    showClosed();
    useIsPlayingStore.setState({ isPlaying: false });
    usePreviewModeStore.setState({ isPreview: false });
});

const tools = () =>
    new Map(allAgentTools().map((tool) => [tool.listing.name, tool]));

let seq = 0;
/** What an agent gets back from `tool`, in the open show */
async function call(tool: string, args: Record<string, unknown>) {
    const show = showOpened("Show");
    const all = tools();
    const { result } = await runAgentCall(
        {
            callId: `e_${++seq}`,
            tool,
            args: all.get(tool)!.takesShow ? { show: show.id, ...args } : args,
            client: "Claude Desktop",
            requester: "socket:Claude Desktop",
        },
        all,
        new AbortController().signal,
    );
    return result as Record<string, unknown>;
}

/** The rows `ids` names, without timestamps */
async function marcherRows(db: DbConnection, ids: number[]) {
    const rows = await db
        .select()
        .from(schema.marchers)
        .where(inArray(schema.marchers.id, ids))
        .all();
    return rows.map(({ created_at: _c, updated_at: _u, ...row }) => row);
}

async function tagTables(db: DbConnection) {
    const strip = <T extends { created_at: unknown; updated_at: unknown }>({
        created_at: _c,
        updated_at: _u,
        ...row
    }: T) => row;
    return {
        tags: (await db.select().from(schema.tags).all()).map(strip),
        links: (await db.select().from(schema.marcher_tags).all()).map(strip),
        looks: (await db.select().from(schema.tag_appearances).all()).map(
            strip,
        ),
    };
}

/** Undoes, redoes and undoes the newest step, checking it gives `before` and `after` each time */
async function undoRedoUndo<T>(
    db: DbConnection,
    read: () => Promise<T>,
    before: T,
    after: T,
) {
    await performUndo(db);
    expect(await read()).toEqual(before);
    await performRedo(db);
    expect(await read()).toEqual(after);
    await performUndo(db);
    expect(await read()).toEqual(before);
}

/** `command` run as an agent's dry run: it says what it would do and writes nothing */
async function dryRun<T>(
    db: DbConnection,
    command: AnyCommand,
    params: unknown,
    read: () => Promise<T>,
) {
    const before = await read();
    const group = await getCurrentUndoGroup(db);
    const { result, committed } = await runCommand(command, params, {
        surface: "agent",
        db,
        dryRun: true,
    });
    expect(result).toMatchObject({ ok: true, dryRun: true });
    expect(committed).toBe(false);
    expect(await read()).toEqual(before);
    expect(await getCurrentUndoGroup(db)).toBe(group);
    return result;
}

const newestStepLabel = () => listHistorySteps().undo[0]?.label;

/** The newest step's report and `read()`, then the step taken back */
async function personStep<T>(db: DbConnection, read: () => Promise<T>) {
    const report = await readStepReport(
        db,
        "undo",
        await getCurrentUndoGroup(db),
    );
    const after = await read();
    await performUndo(db);
    return { report, after };
}

/** The agent's run of `command`, its report and `read()` after it */
async function agentStep<T>(
    db: DbConnection,
    command: AnyCommand,
    params: unknown,
    read: () => Promise<T>,
) {
    const outcome = await runCommand(command, params, {
        surface: "agent",
        db,
    });
    expect(outcome.result).toMatchObject({ ok: true });
    expect(isValidResult(outcome.result)).toBe(true);
    const report = await readStepReport(
        db,
        "undo",
        await getCurrentUndoGroup(db),
    );
    return { report, after: await read(), result: outcome.result };
}

const Providers = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider
        client={
            new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
    >
        <TolgeeProvider tolgee={tolgee} fallback="Loading...">
            {children}
        </TolgeeProvider>
    </QueryClientProvider>
);

describeDbTests("edit_marchers", (it) => {
    it("makes the Edit marcher form's change", async ({
        db,
        marchersAndPages: _,
    }) => {
        const user = userEvent.setup();
        render(<MarcherForm marcherIdToEdit={1} skipSidebarContent />, {
            wrapper: Providers,
        });
        const name = await screen.findByLabelText(/marcher name input/i);
        await user.type(name, "Ada");
        await user.type(screen.getByLabelText(/marcher year input/i), "12");
        await user.type(screen.getByLabelText(/marcher notes input/i), "lead");
        // The prefix resets the number, so the number goes after it
        const prefix = screen.getByLabelText(/drill prefix/i);
        await user.clear(prefix);
        await user.type(prefix, "TX");
        const number = screen.getByLabelText(/drill number/i);
        await user.clear(number);
        await user.type(number, "50");
        await user.click(screen.getByTestId("create-marcher-button"));
        await vi.waitFor(async () =>
            expect((await marcherRows(db, [1]))[0]!.name).toBe("Ada"),
        );
        const person = await personStep(db, () => marcherRows(db, [1]));

        const agent = await agentStep(
            db,
            editMarchersCommand,
            {
                marchers: [
                    {
                        id: 1,
                        name: "Ada",
                        year: "12",
                        notes: "lead",
                        drill_prefix: "TX",
                        drill_number: 50,
                    },
                ],
            },
            () => marcherRows(db, [1]),
        );
        expect(agent.after).toEqual(person.after);
        expect(agent.report).toEqual(person.report);
    });

    it("edits many in one undo step: swaps numbers, a new section takes its prefix and next number", async ({
        db,
        marchersAndPages: _,
    }) => {
        // A file can hold a negative number already: the swap parks below it
        await db
            .update(schema.marchers)
            .set({ drill_order: -1 })
            .where(eq(schema.marchers.id, 4));
        const read = () => marcherRows(db, [1, 2, 3, 4]);
        const before = await read();
        const mellophones = await db
            .select()
            .from(schema.marchers)
            .where(inArray(schema.marchers.section, ["Mellophone"]))
            .all();
        const nextM =
            Math.max(
                ...mellophones
                    .filter((m) => m.drill_prefix === "M")
                    .map((m) => m.drill_order),
            ) + 1;
        const steps = listHistorySteps().undo.length;

        const swap = {
            marchers: [
                { id: "m_1", drill_number: 2 },
                { id: "m_2", drill_number: 1 },
                { id: "m_3", section: "Mellophone", name: "Bo" },
            ],
        };
        expect(
            await dryRun(
                db,
                editMarchersCommand,
                {
                    marchers: [
                        { id: 1, drill_number: 2 },
                        { id: 2, drill_number: 1 },
                    ],
                },
                read,
            ),
        ).toMatchObject({ summary: "Would edit 2 marchers." });
        const result = await call("edit_marchers", swap);
        expect(result).toMatchObject({
            ok: true,
            changed: { marchers: ["m_1", "m_2", "m_3"] },
            edited_marchers: [
                { id: "m_1", drill_number: "T2", section: "Trumpet" },
                { id: "m_2", drill_number: "T1", section: "Trumpet" },
                {
                    id: "m_3",
                    drill_number: `M${nextM}`,
                    section: "Mellophone",
                },
            ],
        });
        expect(listHistorySteps().undo.length).toBe(steps + 1);
        expect(newestStepLabel()).toBe("Edit 3 marchers");
        const after = await read();

        // Again: nothing to change, no step
        expect(
            await call("edit_marchers", {
                marchers: [{ id: "m_3", section: "Mellophone" }],
            }),
        ).toMatchObject({ ok: true });
        expect(listHistorySteps().undo.length).toBe(steps + 1);

        // Redo parks and swaps again; nothing is left on a parking number
        await undoRedoUndo(db, read, before, after);
    });

    it("locks and unlocks, as list_marchers reports it", async ({
        db,
        marchersAndPages: _,
    }) => {
        const read = () => marcherRows(db, [1]);
        const before = await read();
        const listed = async () =>
            (
                (await call("list_marchers", {})).marchers as {
                    id: string;
                    locked: boolean;
                }[]
            ).find((m) => m.id === "m_1")!.locked;
        expect(await listed()).toBe(false);
        await call("edit_marchers", {
            marchers: [{ id: "m_1", locked: true }],
        });
        expect(await listed()).toBe(true);
        await undoRedoUndo(db, read, before, [{ ...before[0]!, locked: true }]);
    });

    it('clears with "", and names the step by the marchers that change', async ({
        db,
        marchersAndPages: _,
    }) => {
        const read = () => marcherRows(db, [1, 2]);
        await call("edit_marchers", {
            marchers: [{ id: "m_1", name: "Ada", year: "12", notes: "lead" }],
        });
        const before = await read();
        const cleared = { id: "m_1", name: "", year: "", notes: "" };
        expect(
            await dryRun(
                db,
                editMarchersCommand,
                { marchers: [{ ...cleared, id: 1 }] },
                read,
            ),
        ).toMatchObject({ summary: "Would edit 1 marcher." });
        expect(
            await call("edit_marchers", {
                // m_2 is a Trumpet already: no change
                marchers: [cleared, { id: "m_2", section: "Trumpet" }],
            }),
        ).toMatchObject({ ok: true, changed: { marchers: ["m_1"] } });
        const after = await read();
        expect(after[0]).toMatchObject({ name: "", year: "", notes: "" });
        expect(after[1]).toEqual(before[1]);
        expect(newestStepLabel()).toBe("Edit a marcher");
        await undoRedoUndo(db, read, before, after);
    });

    it("refuses a taken number, props, playing, Preview and a show changed since the call", async ({
        db,
        marchersAndPages: _,
    }) => {
        const [beat] = await db.select().from(schema.beats).all();
        const [item] = await createItems({
            db,
            newItems: [
                {
                    kind: "prop",
                    name: "Stage",
                    home: [100, 100],
                    beatId: beat!.id,
                    geometry: { outlineType: "rectangle", width: 2, depth: 2 },
                },
            ],
        });
        const group = await getCurrentUndoGroup(db);
        const prop = item!.marcher_id;
        const [propRow] = await marcherRows(db, [prop]);

        expect(
            await call("edit_marchers", {
                marchers: [{ id: "m_1", drill_number: 3 }],
            }),
        ).toMatchObject({
            ok: false,
            code: "edit_refused",
            param: "marchers.0.drill_number",
            ids: ["m_1"],
        });
        // A prop's number counts as taken
        expect(
            await call("edit_marchers", {
                marchers: [
                    {
                        id: "m_1",
                        drill_prefix: propRow!.drill_prefix,
                        drill_number: propRow!.drill_order,
                    },
                ],
            }),
        ).toMatchObject({ ok: false, code: "edit_refused" });
        expect(
            await call("edit_marchers", {
                marchers: [{ id: `m_${prop}`, name: "x" }],
            }),
        ).toMatchObject({
            ok: false,
            code: "not_found",
            ids: [`m_${prop}`],
        });
        useIsPlayingStore.setState({ isPlaying: true });
        expect(
            await call("edit_marchers", {
                marchers: [{ id: "m_1", name: "x" }],
            }),
        ).toMatchObject({ ok: false, code: "playing" });
        useIsPlayingStore.setState({ isPlaying: false });
        usePreviewModeStore.setState({ isPreview: true });
        expect(
            await call("edit_marchers", {
                marchers: [{ id: "m_1", name: "x" }],
            }),
        ).toMatchObject({ ok: false, code: "read_only_view" });
        usePreviewModeStore.setState({ isPreview: false });

        // Checked inside the write
        const { showRevision } = await import("@/agents/showRevision");
        expect(
            await editMarchersCommand.run(
                { marchers: [{ id: 1, name: "x" }] },
                {
                    db,
                    surface: "agent",
                    dryRun: false,
                    committed: () => false,
                    revisionAtStart: showRevision() - 1,
                },
            ),
        ).toMatchObject({ ok: false, code: "stale_revision" });
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });
});

describeDbTests("tag_marchers and edit_tags", (it) => {
    it("make the Inspector's tag edits", async ({
        db,
        marchersAndPages: _,
    }) => {
        const read = () => tagTables(db);

        // New tag with selected
        await createNewTagFromMarcherIds({
            db,
            marcherIds: new Set([1, 2]),
            tagName: "Rifles",
        });
        const personNew = await personStep(db, read);
        const agentNew = await agentStep(
            db,
            tagMarchersCommand,
            { new_tag: "Rifles", add: [1, 2] },
            read,
        );
        expect(agentNew.after).toEqual(personNew.after);
        expect(agentNew.report).toEqual(personNew.report);
        const tag = agentNew.after.tags[0]!.id;

        // Add selected to tag, then remove selected from it: two person steps, one agent step
        const start = await read();
        await createMarcherTags({
            db,
            newMarcherTags: [{ marcher_id: 3, tag_id: tag }],
        });
        await deleteMarcherTags({
            db,
            marcherTagIds: new Set(
                marcherTagIdsOf((await read()).links, tag, new Set([1])),
            ),
        });
        const personTagged = await read();
        await performUndo(db);
        await performUndo(db);
        expect(await read()).toEqual(start);
        const agentTagged = await agentStep(
            db,
            tagMarchersCommand,
            // 2 has it already: left as it is
            { tag, add: [2, 3], remove: [1] },
            read,
        );
        expect(agentTagged.after).toEqual(personTagged);
        expect(agentTagged.result).toMatchObject({
            changed: { tags: [tag], marchers: [3, 1] },
        });

        // Rename, then delete, with a look on a page
        const [page] = await db.select().from(schema.pages).all();
        await createTagAppearances({
            db,
            newItems: [{ tag_id: tag, start_page_id: page!.id }],
        });
        await transactionWithHistory(db, "updateTags", (tx) =>
            updateTagsInTransaction({
                tx,
                modifiedTags: [{ id: tag, name: "Sabres" }],
            }),
        );
        await transactionWithHistory(db, "deleteTags", (tx) =>
            deleteTagsInTransaction({ tx, tagIds: new Set([tag]) }),
        );
        const personDeleted = await read();
        await performUndo(db);
        const personRenamed = await personStep(db, read);
        const agentRenamed = await agentStep(
            db,
            editTagsCommand,
            { rename: [{ tag, name: "Sabres" }] },
            read,
        );
        expect(agentRenamed.after).toEqual(personRenamed.after);
        expect(agentRenamed.report).toEqual(personRenamed.report);
        const agentDeleted = await agentStep(
            db,
            editTagsCommand,
            { delete: [tag] },
            read,
        );
        expect(agentDeleted.after).toEqual(personDeleted);
        expect(personDeleted.looks).toEqual([]);
        // Undo gives back the tag, its members and its looks; redo deletes them again
        expect(agentRenamed.after.tags).toMatchObject([{ name: "Sabres" }]);
        expect(agentRenamed.after.looks).toHaveLength(1);
        await undoRedoUndo(db, read, agentRenamed.after, personDeleted);
    });

    it("tag props, count a tag's looks before a delete, and name a rename-and-delete step", async ({
        db,
        marchersAndPages: _,
    }) => {
        const read = () => tagTables(db);
        const [beat] = await db.select().from(schema.beats).all();
        const [item] = await createItems({
            db,
            newItems: [
                {
                    kind: "prop",
                    name: "Stage",
                    home: [100, 100],
                    beatId: beat!.id,
                    geometry: { outlineType: "rectangle", width: 2, depth: 2 },
                },
            ],
        });
        const prop = `m_${item!.marcher_id}`;
        expect(
            await call("tag_marchers", {
                new_tag: "Rifles",
                add: ["m_1", prop],
            }),
        ).toMatchObject({ ok: true, changed: { marchers: ["m_1", prop] } });
        await call("tag_marchers", { new_tag: "Flags", add: ["m_2"] });
        expect(
            await dryRun(
                db,
                tagMarchersCommand,
                { tag: 1, remove: [item!.marcher_id] },
                read,
            ),
        ).toMatchObject({
            summary:
                "Would give the tag to 0 marchers and take it off 1 marcher.",
        });
        const [page] = await db.select().from(schema.pages).all();
        await createTagAppearances({
            db,
            newItems: [{ tag_id: 1, start_page_id: page!.id }],
        });
        expect(await call("list_marchers", {})).toMatchObject({
            tags: [
                { id: "tg_1", members: ["m_1", prop], looks: 1 },
                { id: "tg_2", members: ["m_2"], looks: 0 },
            ],
        });

        const edit = { rename: [{ tag: 2, name: "Sabres" }], delete: [1] };
        expect(await dryRun(db, editTagsCommand, edit, read)).toMatchObject({
            summary: "Would rename 1 tag and delete 1 tag, with 1 look.",
        });
        // A name the tag has already isn't a rename
        expect(
            await call("edit_tags", {
                rename: [
                    { tag: "tg_1", name: "Rifles" },
                    { tag: "tg_2", name: "Flags" },
                ],
            }),
        ).toMatchObject({
            ok: true,
            summary: expect.stringMatching(/^Nothing/),
        });
        expect(
            await call("edit_tags", {
                rename: [
                    { tag: "tg_1", name: "Rifles" },
                    { tag: "tg_2", name: "Sabres" },
                ],
            }),
        ).toMatchObject({ ok: true });
        expect(newestStepLabel()).toBe("Rename a tag");
        expect(
            await call("edit_tags", {
                rename: [{ tag: "tg_2", name: "Swords" }],
                delete: ["tg_1"],
            }),
        ).toMatchObject({ ok: true });
        expect(newestStepLabel()).toBe("Rename and delete tags");
    });

    it("list and refuse with tg_ ids", async ({ db, marchersAndPages: _ }) => {
        const made = await call("tag_marchers", {
            new_tag: "Rifles",
            add: ["m_1", "m_2"],
        });
        expect(made).toMatchObject({
            ok: true,
            changed: { tags: ["tg_1"], marchers: ["m_1", "m_2"] },
        });
        const listed = await call("list_marchers", {});
        expect(listed).toMatchObject({
            ok: true,
            tags: [{ id: "tg_1", name: "Rifles", members: ["m_1", "m_2"] }],
        });
        expect(
            (listed.marchers as { id: string; tags: string[] }[])
                .slice(0, 3)
                .map((m) => m.tags),
        ).toEqual([["tg_1"], ["tg_1"], []]);

        const group = await getCurrentUndoGroup(db);
        expect(
            await call("tag_marchers", { tag: "tg_9", add: ["m_1"] }),
        ).toMatchObject({
            ok: false,
            code: "not_found",
            param: "tag",
            ids: ["tg_9"],
        });
        expect(
            await call("tag_marchers", { tag: "tg_1", add: ["m_999"] }),
        ).toMatchObject({
            ok: false,
            code: "not_found",
            param: "add",
            ids: ["m_999"],
        });
        expect(
            await call("edit_tags", { rename: [{ tag: "tg_9", name: "x" }] }),
        ).toMatchObject({
            ok: false,
            code: "not_found",
            param: "rename",
            ids: ["tg_9"],
        });
        for (const args of [
            { tag: "tg_1", new_tag: "x", add: ["m_1"] },
            { new_tag: "x" },
            { new_tag: "x", add: ["m_1"], remove: ["m_2"] },
            { tag: 1, add: ["m_1"] },
        ])
            expect(await call("tag_marchers", args)).toMatchObject({
                ok: false,
                code: "invalid_params",
            });
        expect(
            await call("edit_tags", {
                rename: [{ tag: "tg_1", name: "x" }],
                delete: ["tg_1"],
            }),
        ).toMatchObject({ ok: false, code: "invalid_params" });
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });
});
