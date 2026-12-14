import { afterEach, expect } from "vitest";
import { describeDbTests, type DbConnection } from "@/test/base";
import { getCurrentUndoGroup, performUndo } from "@/db-functions/history";
import { useEditorModeStore } from "@/stores/EditorModeStore";
import { readShowTiming } from "@/timeline/showTiming";
import { pageFlags } from "@/timeline/timelinePlayhead";
import { runCommand } from "../runCommand";
import { agentCommandResultSchema, isValidResult } from "../result";
import { agentResult } from "@/agents/agentResults";
import { addPagesCommand, splitPageCommand } from "../pages";
import type { AnyCommand } from "../types";

/**
 * Add pages and Split a page, as an agent calls them (fork #1600). The show is `marchersAndPages`:
 * Home (page 0) and pages 1 to 6 of 8 counts each.
 */

afterEach(() => {
    useEditorModeStore.setState({ mode: "expert" });
});

const run = (db: DbConnection, command: AnyCommand, params: unknown) =>
    runCommand(command, params, { surface: "agent", db });

const pagesOf = async (db: DbConnection) =>
    pageFlags((await readShowTiming(db)).pages).map((f) => ({
        id: f.page.id,
        name: f.page.name,
        counts: f.page.counts,
        range: f.range,
    }));

describeDbTests("page commands for agents", (it) => {
    it("add_pages adds pages after the last one as one undo step", async ({
        db,
        marchersAndPages: _,
    }) => {
        const before = await pagesOf(db);
        const group = await getCurrentUndoGroup(db);
        const outcome = await run(db, addPagesCommand, { counts: [16, 4] });
        expect(isValidResult(outcome.result)).toBe(true);
        const after = await pagesOf(db);
        expect(after).toHaveLength(before.length + 2);
        const added = after.slice(before.length);
        expect(added.map((p) => p.counts)).toEqual([16, 4]);
        expect(outcome.result).toMatchObject({
            ok: true,
            summary: `Added pages ${added[0]!.name} to ${added[1]!.name}.`,
            changed: { pages: added.map((p) => p.id) },
            step: expect.stringMatching(/^st_/),
        });
        // The new pages by id and name: an id is not a page number (#1659's eval)
        const forAgent = agentResult(outcome.result, addPagesCommand.params);
        expect(forAgent).toMatchObject({
            changed: { pages: added.map((p) => `pg_${p.id}`) },
            new_pages: added.map((p) => ({
                id: `pg_${p.id}`,
                name: p.name,
                counts: p.counts,
            })),
        });
        expect(agentCommandResultSchema.safeParse(forAgent).success).toBe(true);
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);
        // One undo takes both away
        await performUndo(db);
        expect(await pagesOf(db)).toHaveLength(before.length);
    });

    it("split_page splits a page at a count; the page keeps its id and later pages renumber", async ({
        db,
        marchersAndPages: _,
    }) => {
        const before = await pagesOf(db);
        const target = before.find((p) => p.range?.start === 9)!;
        const outcome = await run(db, splitPageCommand, {
            page: target.id,
            at_count: 3,
        });
        expect(outcome.result).toMatchObject({ ok: true });
        const after = await pagesOf(db);
        expect(after).toHaveLength(before.length + 1);
        const kept = after.find((p) => p.id === target.id)!;
        const index = after.indexOf(kept);
        const made = after[index - 1]!;
        expect(made.range).toEqual({ start: 9, end: 12 });
        expect(kept.range).toEqual({ start: 12, end: 17 });
        expect((outcome.result as { changed: unknown }).changed).toEqual({
            pages: [made.id, target.id],
        });
        // The new page by id and name, and both pages' names now in the summary
        const forAgent = agentResult(outcome.result, splitPageCommand.params);
        expect(forAgent).toMatchObject({
            summary: `Split the page in two: new page ${made.name}, then page ${kept.name}.`,
            new_pages: [
                { id: `pg_${made.id}`, name: made.name, counts: made.counts },
            ],
        });
        expect(agentCommandResultSchema.safeParse(forAgent).success).toBe(true);
        // The last page is numbered one higher
        expect(after[after.length - 1]!.name).not.toBe(
            before[before.length - 1]!.name,
        );
    });

    it("refuses counts outside the page, the first page and unknown pages, writing nothing", async ({
        db,
        marchersAndPages: _,
    }) => {
        const pages = await pagesOf(db);
        const page = pages.find((p) => p.range?.start === 9)!;
        const group = await getCurrentUndoGroup(db);
        for (const at_count of [8, 20])
            expect(
                (await run(db, splitPageCommand, { page: page.id, at_count }))
                    .result,
            ).toMatchObject({
                ok: false,
                code: "invalid_params",
                param: "at_count",
            });
        expect(
            (
                await run(db, splitPageCommand, {
                    page: pages[0]!.id,
                    at_count: 1,
                })
            ).result,
        ).toMatchObject({ ok: false, code: "invalid_params" });
        expect(
            (await run(db, splitPageCommand, { page: 9999, at_count: 1 }))
                .result,
        ).toMatchObject({ ok: false, code: "not_found", param: "page" });
        for (const params of [{ counts: [] }, { counts: [0] }, { counts: 4 }])
            expect(
                (await run(db, addPagesCommand, params)).result,
            ).toMatchObject({ ok: false, code: "invalid_params" });
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });
});
