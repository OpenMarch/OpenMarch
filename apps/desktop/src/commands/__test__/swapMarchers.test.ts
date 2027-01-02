import { afterEach, expect } from "vitest";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import { createItems } from "@/db-functions/items";
import { moveMarchersInTarget } from "@/db-functions/timelineMoves";
import {
    readAllShapeRecipes,
    saveShapeRecipeInTransaction,
} from "@/db-functions/shapeRecipes";
import { getCurrentUndoGroup, performUndo } from "@/db-functions/history";
import { useEditorModeStore } from "@/stores/EditorModeStore";
import { setSelectedMarchers } from "@/stores/SelectedMarchersStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import {
    startTimelineResolver,
    stopTimelineResolver,
    timelineResolverSettled,
    useTimelineResolverStore,
} from "@/timeline/timelineStore";
import { readShowTiming } from "@/timeline/showTiming";
import { pageFlags } from "@/timeline/timelinePlayhead";
import { runCommand } from "../runCommand";
import { isValidResult } from "../result";
import { swapMarchersCommand } from "../swapMarchers";
import {
    currentContextSnapshot,
    issueContextToken,
} from "@/agents/contextToken";

/**
 * Swap marchers run headless, as an agent would call it (fork #1503): explicit ids, a result, no
 * React. The show is `marchersAndPages`, converted: page 0 plus pages 1 to 6, 8 counts each.
 */

afterEach(() => {
    stopTimelineResolver();
    useTimelineSelectionStore.getState().reset();
    useEditorModeStore.setState({ mode: "expert" });
    setSelectedMarchers([]);
});

const positionAt = (marcherId: number, beat: number) =>
    useTimelineResolverStore.getState().resolver!.positionAt(marcherId, beat);

/**
 * An agent's swap where the person's timeline selects now: `when` is the `context` token an agent
 * would get from `get_context` (fork #1600), unless the call names its own
 */
const swap = (db: DbConnection, params: unknown, dryRun = false) =>
    runCommand(
        swapMarchersCommand,
        typeof params === "object" &&
            params !== null &&
            Object.keys(params).length > 0 &&
            !("when" in params)
            ? {
                  ...params,
                  when: {
                      context: issueContextToken(currentContextSnapshot()),
                  },
              }
            : params,
        { surface: "agent", db, dryRun },
    );

describeDbTests("swapMarchers command", (it) => {
    it("swaps two marchers at the selected move's end, as one undo step", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        useTimelineSelectionStore.getState().selectRange(9, 17);
        const a = positionAt(8, 17);
        const b = positionAt(9, 17);
        const group = await getCurrentUndoGroup(db);

        const outcome = await swap(db, { marchers: [8, 9] });
        // An agent's write carries its step's id, which only it gets (ADR 0022 §5), and what the
        // step changed: the two marchers' positions (fork #1600)
        expect(outcome.result).toEqual({
            ok: true,
            summary: "Swapped the two marchers' positions.",
            // Where it acted, echoed (council plan 2026-12-11)
            target: { page: expect.any(Number), start_beat: 9, end_beat: 17 },
            changed: { marchers: [8, 9] },
            step: expect.stringMatching(/^st_/),
            report: {
                timeline_slot_destinations: {
                    added: 0,
                    changed: 2,
                    removed: 0,
                },
            },
        });
        expect(isValidResult(outcome.result)).toBe(true);
        expect(outcome.committed).toBe(true);
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);
        await timelineResolverSettled();
        expect(positionAt(8, 17)).toEqual(b);
        expect(positionAt(9, 17)).toEqual(a);

        // One undo takes it all back
        await performUndo(db);
        await timelineResolverSettled();
        expect(positionAt(8, 17)).toEqual(a);
        expect(positionAt(9, 17)).toEqual(b);
    });

    it("swaps the homes when the homes are selected", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        useTimelineSelectionStore.getState().selectHome();
        const a = positionAt(2, 0);
        const b = positionAt(4, 0);
        expect((await swap(db, { marchers: [2, 4] })).result.ok).toBe(true);
        await timelineResolverSettled();
        expect(positionAt(2, 0)).toEqual(b);
        expect(positionAt(4, 0)).toEqual(a);
    });

    it("on the person's surfaces the two selected are the default; the result says it at once", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        useTimelineSelectionStore.getState().selectRange(9, 17);
        const a = positionAt(8, 17);
        const b = positionAt(9, 17);
        setSelectedMarchers([{ id: 8 }, { id: 9 }] as never);
        const outcome = await runCommand(
            swapMarchersCommand,
            {},
            { surface: "person", db },
        );
        expect(outcome.result).toMatchObject({
            ok: true,
            changed: { marchers: [8, 9] },
        });
        // No wait needed: the command awaited the resolver (ADR 0022 §4.6)
        expect(positionAt(8, 17)).toEqual(b);
        expect(positionAt(9, 17)).toEqual(a);
        // An agent gets no default from the selection
        expect(
            (
                await runCommand(
                    swapMarchersCommand,
                    {},
                    { surface: "agent", db },
                )
            ).result,
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "marchers",
        });
    });

    it("a dry run says what it would do and writes nothing", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        useTimelineSelectionStore.getState().selectRange(9, 17);
        const before = await db
            .select()
            .from(schema.timeline_assignments)
            .all();
        const group = await getCurrentUndoGroup(db);

        const outcome = await swap(db, { marchers: [8, 9] }, true);
        expect(outcome.result).toMatchObject({
            ok: true,
            dryRun: true,
            changed: { marchers: [8, 9] },
        });
        expect(outcome.committed).toBe(false);
        expect(await getCurrentUndoGroup(db)).toBe(group);
        expect(
            await db.select().from(schema.timeline_assignments).all(),
        ).toEqual(before);
    });

    it("refuses bad parameters, unknown ids and locked items, writing nothing", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        useTimelineSelectionStore.getState().selectRange(9, 17);
        const group = await getCurrentUndoGroup(db);

        for (const params of [
            { marchers: [8] },
            { marchers: [8, 8] },
            { marchers: [8, 9, 10] },
            { marchers: ["8", "9"] },
            { marchers: [8, 9], page: 2 },
            {},
        ])
            expect((await swap(db, params)).result).toMatchObject({
                ok: false,
                code: "invalid_params",
            });

        expect((await swap(db, { marchers: [8, 9999] })).result).toEqual({
            ok: false,
            code: "not_found",
            reason: "Some ids in “marchers” aren't in the open show. Read the show again for the current ids.",
            param: "marchers",
            ids: [9999],
        });

        const firstBeat = await db
            .select({ id: schema.beats.id })
            .from(schema.beats)
            .orderBy(schema.beats.position)
            .get();
        const [item] = await createItems({
            db,
            newItems: [
                {
                    kind: "equipment",
                    home: [100, 100],
                    beatId: firstBeat!.id,
                    geometry: { outlineType: "rectangle", width: 2, depth: 1 },
                },
            ],
        });
        await timelineResolverSettled();
        const afterItem = await getCurrentUndoGroup(db);
        expect(
            (await swap(db, { marchers: [8, item!.marcher_id] })).result,
        ).toMatchObject({
            ok: false,
            code: "locked",
            ids: [item!.marcher_id],
        });
        expect(afterItem).toBe(group + 1);
        expect(await getCurrentUndoGroup(db)).toBe(afterItem);
    });

    it("refuses when the timeline won't take an edit where it is selected", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        // Nothing selected and the playhead off beat 0
        useTimelineSelectionStore.getState().seek(12);
        useTimelineSelectionStore.getState().selectNothing();
        const outcome = await swap(db, { marchers: [8, 9] });
        expect(outcome.result).toMatchObject({
            ok: false,
            code: "edit_refused",
        });
        expect(isValidResult(outcome.result)).toBe(true);
        // The person's surface gets the error to toast, as before
        expect((outcome.detail as Error).name).toBe("TimelineEditRefusedError");
    });

    it("an agent names the page with `when`, whatever the person's timeline selects", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        // The person is on Home; the agent swaps at the end of page 2 (beats 9 to 17)
        useTimelineSelectionStore.getState().selectHome();
        const page2 = pageFlags((await readShowTiming(db)).pages).find(
            (f) => f.range?.start === 9 && f.range.end === 17,
        )!.page;
        const a = positionAt(8, 17);
        const b = positionAt(9, 17);
        const outcome = await swap(db, {
            marchers: [8, 9],
            when: { page: page2.id },
        });
        expect(outcome.result).toMatchObject({ ok: true });
        await timelineResolverSettled();
        expect(positionAt(8, 17)).toEqual(b);
        expect(positionAt(9, 17)).toEqual(a);
        expect(useTimelineSelectionStore.getState().selection).toEqual({
            kind: "home",
        });
        // A page that isn't in the show
        expect(
            (await swap(db, { marchers: [8, 9], when: { page: 9999 } })).result,
        ).toMatchObject({ ok: false, code: "not_found", param: "when.page" });
        // An agent must say where
        expect(
            (
                await runCommand(
                    swapMarchersCommand,
                    { marchers: [8, 9] },
                    { surface: "agent", db },
                )
            ).result,
        ).toMatchObject({ ok: false, code: "invalid_params", param: "when" });
    });

    it("a context token whose time selection the person changed is refused", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        useTimelineSelectionStore.getState().selectRange(9, 17);
        const token = issueContextToken(currentContextSnapshot());
        useTimelineSelectionStore.getState().selectHome();
        const group = await getCurrentUndoGroup(db);
        expect(
            (await swap(db, { marchers: [8, 9], when: { context: token } }))
                .result,
        ).toMatchObject({
            ok: false,
            code: "context_changed",
            param: "when",
            // What the person has now, so the agent needn't read again to decide
            current: { time: { kind: "home" } },
        });
        expect(
            (
                await swap(db, {
                    marchers: [8, 9],
                    when: { context: "cx_never" },
                })
            ).result,
        ).toMatchObject({ ok: false, code: "unknown_context" });
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });

    it("an agent's edit waits while the person has a move isolated", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = pageFlags((await readShowTiming(db)).pages).find(
            (f) => f.range?.start === 9,
        )!.page;
        useTimelineSelectionStore.setState({
            isolation: {
                timelineId: 1,
                start: 9,
                end: 17,
                restore: { startBeat: 0, playheadBeat: 0 },
            },
        });
        const group = await getCurrentUndoGroup(db);
        expect(
            (await swap(db, { marchers: [8, 9], when: { page: page2.id } }))
                .result,
        ).toMatchObject({ ok: false, code: "edit_refused", param: "when" });
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });

    it("refuses while the timeline is still loading", async ({
        db,
        marchersAndPages: _,
    }) => {
        useTimelineSelectionStore.getState().selectRange(9, 17);
        expect((await swap(db, { marchers: [8, 9] })).result).toMatchObject({
            ok: false,
            code: "not_ready",
        });
    });

    it("a swap inside a placed box trades their spots and the box stays whole, as one undo step (#1699)", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const ids = useTimelineResolverStore
            .getState()
            .resolver!.marcherIds()
            .slice(0, 4);
        const spots = [
            { x: 100, y: 40 },
            { x: 120, y: 40 },
            { x: 100, y: 60 },
            { x: 120, y: 60 },
        ];
        // A 2 × 2 box placed on page 2 (beats 9 to 17), as the Shape tool's Place saves it
        await moveMarchersInTarget({
            db,
            target: { kind: "range", start: 9, end: 17 },
            moves: ids.map((marcherId, i) => ({ marcherId, ...spots[i]! })),
            afterWrite: async (tx, timelineId) => {
                await saveShapeRecipeInTransaction({
                    tx,
                    timelineId,
                    recipe: {
                        kind: "block",
                        kindVersion: 1,
                        params: {
                            center: { x: 110, y: 50 },
                            rotation: 0,
                            files: 2,
                            across: 20,
                            deep: 20,
                            pattern: "grid",
                            shortRank: "center",
                            shortRankAt: "back",
                            spots: 4,
                        },
                        orderMode: "nearest",
                        reverse: false,
                    },
                    members: ids.map((marcherId, i) => ({
                        marcherId,
                        slot: i,
                        ...spots[i]!,
                    })),
                });
            },
        });
        await timelineResolverSettled();
        const [placed] = await readAllShapeRecipes(db);
        useTimelineSelectionStore.getState().selectRange(9, 17);
        setSelectedMarchers([{ id: ids[0] }, { id: ids[3] }] as never);

        const outcome = await runCommand(
            swapMarchersCommand,
            {},
            { surface: "person", db },
        );
        expect(outcome.result.ok).toBe(true);
        expect(positionAt(ids[0]!, 17)).toEqual([120, 60]);
        expect(positionAt(ids[3]!, 17)).toEqual([100, 40]);
        const after = await readAllShapeRecipes(db);
        expect(after).toHaveLength(1);
        expect(after[0]!.id).toBe(placed!.id);
        expect(
            Object.fromEntries(
                after[0]!.members.map((m) => [m.slot, m.marcherId]),
            ),
        ).toEqual({ 0: ids[3], 1: ids[1], 2: ids[2], 3: ids[0] });

        // One undo takes back the positions and the box's members together
        await performUndo(db);
        await timelineResolverSettled();
        expect(positionAt(ids[0]!, 17)).toEqual([100, 40]);
        expect(await readAllShapeRecipes(db)).toEqual([placed]);
    });
});
