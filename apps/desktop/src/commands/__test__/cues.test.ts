/* eslint-disable max-lines-per-function */
import { afterEach, beforeEach, expect } from "vitest";
import { inArray } from "drizzle-orm";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import {
    createCuesInTransaction,
    getCues,
    type NewCueArgs,
} from "@/db-functions/cues";
import { transactionWithHistory } from "@/db-functions/history";
import { createItems } from "@/db-functions/items";
import { getCurrentUndoGroup, performUndo } from "@/db-functions/history";
import { resetHistorySteps } from "@/db-functions/historySteps";
import { showRevision } from "@/agents/showRevision";
import { agentResult } from "@/agents/agentResults";
import { runAgentCall } from "@/agents/runAgentCall";
import { allAgentTools } from "@/agents/agentTools";
import { showClosed, showOpened } from "@/agents/openShow";
import type { AgentCall } from "@/agents/protocol";
import { readShowTiming } from "@/timeline/showTiming";
import { pageFlags } from "@/timeline/timelinePlayhead";
import {
    deleteCuesCommand,
    editCueCommand,
    setEquipmentCommand,
    setFacingCommand,
    setVisibleCommand,
} from "../cues";
import { runCommand } from "../runCommand";
import { isValidResult } from "../result";
import type { CommandContext } from "../types";

/**
 * The cue tools as an agent calls them (fork #1600 plan, step "Cues"). The show is
 * `marchersAndPages`: Home and pages 1 to 6 of 8 counts each; page 2's box is beats 9 to 17, so
 * its count 1 is beat 10.
 */

afterEach(() => showClosed());

const agent = (
    db: DbConnection,
    command: Parameters<typeof runCommand>[0],
    params: unknown,
    dryRun = false,
) => runCommand(command, params, { surface: "agent", db, dryRun });

/** The pages by order (0 is Home), and each beat's id by its spec index */
async function showOf(db: DbConnection) {
    const { beats, pages } = await readShowTiming(db);
    const flags = pageFlags(pages);
    return {
        page: (n: number) => flags[n]!.page.id,
        beatAt: (index: number) => beats[index]!.id,
    };
}

/** Each cue as `[type, beat id, value, performers]` */
const cuesNow = async (db: DbConnection) =>
    (await getCues({ db })).map((c) => [
        c.type,
        c.beatId,
        c.value,
        c.marcherIds,
    ]);

async function addProp(db: DbConnection, kind: "prop" | "equipment") {
    const firstBeat = await db
        .select({ id: schema.beats.id })
        .from(schema.beats)
        .orderBy(schema.beats.position)
        .get();
    const [item] = await createItems({
        db,
        newItems: [
            {
                kind,
                home: [100, 100],
                beatId: firstBeat!.id,
                geometry: { outlineType: "rectangle", width: 2, depth: 1 },
            },
        ],
    });
    return item!.marcher_id;
}

/** Calls tools as an agent does: prefixed ids in, prefixed ids out */
function agentCalls() {
    const opened = showOpened("Show");
    const tools = new Map(
        allAgentTools().map((tool) => [tool.listing.name, tool]),
    );
    let calls = 0;
    const signal = new AbortController().signal;
    return async (
        tool: string,
        args: Record<string, unknown>,
    ): Promise<Record<string, unknown>> =>
        (
            await runAgentCall(
                {
                    callId: `c${++calls}`,
                    tool,
                    args:
                        tool === "list_cues"
                            ? args
                            : { show: opened.id, ...args },
                    client: "Test Agent",
                },
                tools,
                signal,
            )
        ).result as Record<string, unknown>;
}

describeDbTests("cue commands", (it) => {
    beforeEach(() => resetHistorySteps());

    it("set_equipment puts a cue on the count of the page an agent names, as one step", async ({
        db,
        marchersAndPages: _,
    }) => {
        const show = await showOf(db);
        const group = await getCurrentUndoGroup(db);
        const outcome = await agent(db, setEquipmentCommand, {
            performers: [8, 9],
            equipment: "rifle",
            at: { page: show.page(2), count: 1 },
        });
        expect(isValidResult(outcome.result)).toBe(true);
        const [cue] = await getCues({ db });
        expect(outcome.result).toMatchObject({
            ok: true,
            target: { page: show.page(2), beat: 10, count: 1 },
            changed: { cues: [cue!.id] },
        });
        expect(cue).toMatchObject({
            type: "equipment",
            beatId: show.beatAt(10),
            value: "builtin:equipment.rifle",
            length: null,
            marcherIds: [8, 9],
        });
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);
        // The agent sees the cue's id with its prefix
        expect(
            agentResult(outcome.result, setEquipmentCommand.params),
        ).toMatchObject({ changed: { cues: [`cu_${cue!.id}`] } });
        await performUndo(db);
        expect(await getCues({ db })).toEqual([]);
    });

    it("setting again replaces what they had on that count; the same again changes nothing", async ({
        db,
        marchersAndPages: _,
    }) => {
        const show = await showOf(db);
        const at = { page: show.page(2), count: 1 };
        await agent(db, setEquipmentCommand, {
            performers: [8, 9],
            equipment: "rifle",
            at,
        });
        const [rifles] = await getCues({ db });
        const swapped = await agent(db, setEquipmentCommand, {
            performers: [8, 9],
            equipment: "sabre",
            at,
        });
        expect(swapped.result).toMatchObject({
            ok: true,
            changed: { removed_cues: [rifles!.id] },
        });
        expect(await cuesNow(db)).toEqual([
            ["equipment", show.beatAt(10), "builtin:equipment.sabre", [8, 9]],
        ]);
        const group = await getCurrentUndoGroup(db);
        const again = await agent(db, setEquipmentCommand, {
            performers: [8, 9],
            equipment: "sabre",
            at,
        });
        expect(again.result).toMatchObject({ ok: true, changed: { cues: [] } });
        expect(again.committed).toBe(false);
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });

    it("a beat and a page's count name the same moment; Home is count 0 of the first page", async ({
        db,
        marchersAndPages: _,
    }) => {
        const show = await showOf(db);
        await agent(db, setVisibleCommand, {
            performers: [8],
            visible: false,
            at: { beat: 10 },
        });
        await agent(db, setVisibleCommand, {
            performers: [9],
            visible: false,
            at: { page: show.page(2), count: 1 },
        });
        // Joined: the same value on the same count is one cue
        expect(await cuesNow(db)).toEqual([
            ["visible", show.beatAt(10), "builtin:visible.off", [8, 9]],
        ]);
        const home = await agent(db, setFacingCommand, {
            performers: [8],
            facing: "back",
            at: { page: show.page(0), count: 0 },
        });
        expect(home.result).toMatchObject({
            ok: true,
            target: { page: show.page(0), beat: 0, count: 0 },
        });
        // Home sits on the first count, as the person's cue at the start does
        expect((await getCues({ db }))[1]).toMatchObject({
            beatId: show.beatAt(1),
        });
    });

    it("refuses a moment that isn't in the show, naming its part", async ({
        db,
        marchersAndPages: _,
    }) => {
        const show = await showOf(db);
        const group = await getCurrentUndoGroup(db);
        const asAgentSees = async (at: unknown) =>
            agentResult(
                (
                    await agent(db, setEquipmentCommand, {
                        performers: [8],
                        equipment: "flag",
                        at,
                    })
                ).result,
                setEquipmentCommand.params,
            );
        expect(
            await asAgentSees({ page: show.page(2), count: 9 }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "at.count",
        });
        expect(
            await asAgentSees({ page: show.page(2), count: 0 }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "at.count",
        });
        expect(
            await asAgentSees({ page: show.page(0), count: 1 }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "at.count",
        });
        expect(await asAgentSees({ page: 9999, count: 1 })).toMatchObject({
            ok: false,
            code: "not_found",
            param: "at.page",
            ids: ["pg_9999"],
        });
        expect(await asAgentSees({ beat: 9999 })).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "at.beat",
        });
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });

    it("Equipment reaches performers only; Facing and Visible reach props, not equipment items", async ({
        db,
        marchersAndPages: _,
    }) => {
        const show = await showOf(db);
        const prop = await addProp(db, "prop");
        const flag = await addProp(db, "equipment");
        const at = { page: show.page(1), count: 4 };
        expect(
            agentResult(
                (
                    await agent(db, setEquipmentCommand, {
                        performers: [8, prop],
                        equipment: "rifle",
                        at,
                    })
                ).result,
                setEquipmentCommand.params,
            ),
        ).toMatchObject({
            ok: false,
            code: "edit_refused",
            param: "performers",
            ids: [`m_${prop}`],
        });
        expect(
            (
                await agent(db, setFacingCommand, {
                    performers: [8, flag],
                    facing: "side2",
                    at,
                })
            ).result,
        ).toMatchObject({ ok: false, code: "edit_refused", ids: [flag] });
        expect(
            (
                await agent(db, setEquipmentCommand, {
                    performers: [8, 99999],
                    equipment: "rifle",
                    at,
                })
            ).result,
        ).toMatchObject({ ok: false, code: "not_found", ids: [99999] });
        // A prop's facing is its turn: an angle, turning over the 2 counts before
        const turned = await agent(db, setFacingCommand, {
            performers: [8, prop],
            facing: 45,
            at,
            turn_counts: 2,
        });
        expect(turned.result).toMatchObject({ ok: true });
        expect(
            (await getCues({ db })).find((c) => c.type === "facing"),
        ).toMatchObject({
            value: "builtin:facing.angle",
            settings: { degrees: 45 },
            transition: 3,
            marcherIds: [8, prop],
        });
    });

    it("edit_cue moves a cue, makes it momentary, and changes who and what", async ({
        db,
        marchersAndPages: _,
    }) => {
        const show = await showOf(db);
        await agent(db, setEquipmentCommand, {
            performers: [8, 9],
            equipment: "rifle",
            at: { page: show.page(2), count: 1 },
        });
        await agent(db, setEquipmentCommand, {
            performers: [10],
            equipment: "sabre",
            at: { page: show.page(3), count: 1 },
        });
        const [rifles, sabre] = await getCues({ db });
        const group = await getCurrentUndoGroup(db);
        const moved = await agent(db, editCueCommand, {
            cue: rifles!.id,
            at: { page: show.page(2), count: 5 },
            length: 8,
            add_performers: [11],
            remove_performers: [9],
        });
        expect(moved.result).toMatchObject({
            ok: true,
            target: { page: show.page(2), count: 5, beat: 14 },
            changed: { cues: [rifles!.id] },
        });
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);
        expect((await getCues({ db }))[0]).toMatchObject({
            beatId: show.beatAt(14),
            length: 8,
            marcherIds: [8, 11],
        });
        // Moved onto the sabre's count as a sabre: the two merge, and the agent is told which went
        const merged = await agent(db, editCueCommand, {
            cue: rifles!.id,
            at: { page: show.page(3), count: 1 },
            length: null,
            equipment: "sabre",
        });
        expect(merged.result).toMatchObject({
            ok: true,
            changed: { cues: [rifles!.id], removed_cues: [sabre!.id] },
        });
        expect(await cuesNow(db)).toEqual([
            [
                "equipment",
                show.beatAt(18),
                "builtin:equipment.sabre",
                [8, 10, 11],
            ],
        ]);
    });

    it("edit_cue refuses fields that don't fit the cue's type, and leaving it empty", async ({
        db,
        marchersAndPages: _,
    }) => {
        const show = await showOf(db);
        await agent(db, setFacingCommand, {
            performers: [8],
            facing: "back",
            at: { page: show.page(2), count: 1 },
        });
        const [cue] = await getCues({ db });
        const group = await getCurrentUndoGroup(db);
        for (const [params, param] of [
            [{ length: 4 }, "length"],
            [{ equipment: "rifle" }, "equipment"],
            [{ visible: true }, "visible"],
            [{ remove_performers: [8] }, "remove_performers"],
        ] as const)
            expect(
                (
                    await agent(db, editCueCommand, {
                        cue: cue!.id,
                        ...params,
                    })
                ).result,
            ).toMatchObject({ ok: false, code: "invalid_params", param });
        expect(
            (await agent(db, editCueCommand, { cue: cue!.id })).result,
        ).toMatchObject({ ok: false, code: "invalid_params" });
        expect(
            agentResult(
                (await agent(db, editCueCommand, { cue: 9999, facing: 90 }))
                    .result,
                editCueCommand.params,
            ),
        ).toMatchObject({
            ok: false,
            code: "not_found",
            param: "cue",
            ids: ["cu_9999"],
        });
        // A Facing cue's own fields work
        expect(
            (
                await agent(db, editCueCommand, {
                    cue: cue!.id,
                    facing: "turn_left",
                    turn_counts: 3,
                })
            ).result,
        ).toMatchObject({ ok: true });
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);
        expect((await getCues({ db }))[0]).toMatchObject({
            value: "builtin:facing.turnLeft",
            transition: 4,
        });
    });

    it("delete_cues deletes, refuses unknown ids, and a dry run writes nothing", async ({
        db,
        marchersAndPages: _,
    }) => {
        const show = await showOf(db);
        await agent(db, setVisibleCommand, {
            performers: [8, 9],
            visible: false,
            at: { page: show.page(4), count: 2 },
        });
        const [cue] = await getCues({ db });
        const group = await getCurrentUndoGroup(db);
        const dry = await agent(
            db,
            deleteCuesCommand,
            { cues: [cue!.id] },
            true,
        );
        expect(dry.result).toMatchObject({
            ok: true,
            dryRun: true,
            changed: { removed_cues: [cue!.id] },
        });
        expect(await getCues({ db })).toHaveLength(1);
        expect(
            agentResult(
                (await agent(db, deleteCuesCommand, { cues: [cue!.id, 9999] }))
                    .result,
                deleteCuesCommand.params,
            ),
        ).toMatchObject({
            ok: false,
            code: "not_found",
            param: "cues",
            ids: ["cu_9999"],
        });
        expect(await getCurrentUndoGroup(db)).toBe(group);
        expect(
            (await agent(db, deleteCuesCommand, { cues: [cue!.id] })).result,
        ).toMatchObject({ ok: true, changed: { removed_cues: [cue!.id] } });
        expect(await getCues({ db })).toEqual([]);
        await performUndo(db);
        expect(await getCues({ db })).toHaveLength(1);
    });

    it("an agent's cue isn't written when the show changed after its call arrived", async ({
        db,
        marchersAndPages: _,
    }) => {
        const show = await showOf(db);
        const ctx: CommandContext = {
            db,
            surface: "agent",
            dryRun: false,
            committed: () => false,
            // As if a step landed between the call and its write
            revisionAtStart: showRevision() - 1,
        };
        const result = await setEquipmentCommand.run(
            {
                performers: [8],
                equipment: "rifle",
                at: { page: show.page(2), count: 1 },
            },
            ctx,
        );
        expect(result).toMatchObject({ ok: false, code: "stale_revision" });
        expect(await getCues({ db })).toEqual([]);
    });

    it("edit_cue: performers added where a moved cue lands keep their cues at its old moment", async ({
        db,
        marchersAndPages: _,
    }) => {
        const show = await showOf(db);
        const at = { page: show.page(2), count: 1 };
        await agent(db, setEquipmentCommand, {
            performers: [8],
            equipment: "rifle",
            at,
        });
        await agent(db, setEquipmentCommand, {
            performers: [9],
            equipment: "sabre",
            at,
        });
        const [rifle, sabre] = await getCues({ db });
        const moved = await agent(db, editCueCommand, {
            cue: rifle!.id,
            at: { page: show.page(3), count: 1 },
            add_performers: [9],
        });
        expect(moved.result).toMatchObject({
            ok: true,
            changed: { cues: [rifle!.id] },
        });
        expect(moved.result).not.toHaveProperty("changed.removed_cues");
        // m_9 keeps the sabre on page 2 and holds the rifle from page 3
        expect(await cuesNow(db)).toEqual([
            ["equipment", show.beatAt(18), "builtin:equipment.rifle", [8, 9]],
            ["equipment", show.beatAt(10), "builtin:equipment.sabre", [9]],
        ]);
        expect((await getCues({ db }))[1]!.id).toBe(sabre!.id);
    });

    it("edit_cue: a cue made momentary takes added performers only from momentary cues of that length", async ({
        db,
        marchersAndPages: _,
    }) => {
        const show = await showOf(db);
        const at = { page: show.page(2), count: 1 };
        await agent(db, setEquipmentCommand, {
            performers: [8],
            equipment: "rifle",
            at,
        });
        await agent(db, setEquipmentCommand, {
            performers: [9],
            equipment: "sabre",
            at,
        });
        const [rifle] = await getCues({ db });
        const edited = await agent(db, editCueCommand, {
            cue: rifle!.id,
            length: 4,
            add_performers: [9],
        });
        expect(edited.result).toMatchObject({ ok: true });
        // A momentary rifle and a lasting sabre live side by side on one count
        expect(
            (await getCues({ db })).map((c) => [
                c.value,
                c.length,
                c.marcherIds,
            ]),
        ).toEqual([
            ["builtin:equipment.rifle", 4, [8, 9]],
            ["builtin:equipment.sabre", null, [9]],
        ]);
    });

    it("edit_cue: a moved Facing cue takes added performers from their turn where it lands, not where it was", async ({
        db,
        marchersAndPages: _,
    }) => {
        const show = await showOf(db);
        const at = { page: show.page(2), count: 1 };
        await agent(db, setFacingCommand, {
            performers: [8],
            facing: "back",
            at,
        });
        await agent(db, setFacingCommand, {
            performers: [9],
            facing: "side2",
            at,
        });
        await agent(db, setFacingCommand, {
            performers: [9],
            facing: "side1",
            at: { page: show.page(5), count: 2 },
        });
        const [back, side2, side1] = await getCues({ db });
        const moved = await agent(db, editCueCommand, {
            cue: back!.id,
            at: { page: show.page(5), count: 1 },
            add_performers: [9],
        });
        // m_9's turn a count away on page 5 is the same turn written apart: it goes; page 2's stays
        expect(moved.result).toMatchObject({
            ok: true,
            changed: { cues: [back!.id], removed_cues: [side1!.id] },
        });
        expect(
            (await getCues({ db })).map((c) => [c.id, c.marcherIds]),
        ).toEqual([
            [back!.id, [8, 9]],
            [side2!.id, [9]],
        ]);
    });

    it("edit_cue swaps who is in a cue: removing everyone is fine when others join", async ({
        db,
        marchersAndPages: _,
    }) => {
        const show = await showOf(db);
        await agent(db, setEquipmentCommand, {
            performers: [8],
            equipment: "rifle",
            at: { page: show.page(2), count: 1 },
        });
        const [rifle] = await getCues({ db });
        const group = await getCurrentUndoGroup(db);
        const swapped = await agent(db, editCueCommand, {
            cue: rifle!.id,
            remove_performers: [8],
            add_performers: [9],
        });
        expect(swapped.result).toMatchObject({
            ok: true,
            changed: { cues: [rifle!.id] },
        });
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);
        expect((await getCues({ db }))[0]).toMatchObject({
            id: rifle!.id,
            marcherIds: [9],
        });
        // Taking everyone out with nobody joining is still refused
        expect(
            (
                await agent(db, editCueCommand, {
                    cue: rifle!.id,
                    remove_performers: [9],
                })
            ).result,
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "remove_performers",
        });
    });

    it("edit_cue says where the cue is when it didn't move", async ({
        db,
        marchersAndPages: _,
    }) => {
        const show = await showOf(db);
        await agent(db, setVisibleCommand, {
            performers: [8],
            visible: false,
            at: { page: show.page(4), count: 3 },
        });
        const [cue] = await getCues({ db });
        for (const dryRun of [true, false])
            expect(
                (
                    await agent(
                        db,
                        editCueCommand,
                        { cue: cue!.id, add_performers: [9] },
                        dryRun,
                    )
                ).result,
            ).toMatchObject({
                ok: true,
                target: { page: show.page(4), count: 3, beat: 28 },
            });
    });

    it("over the agent boundary: set with prefixed ids, then list_cues reads the cue back", async ({
        db,
        marchersAndPages: _,
    }) => {
        const show = await showOf(db);
        const opened = showOpened("Show");
        const tools = new Map(
            allAgentTools().map((tool) => [tool.listing.name, tool]),
        );
        let calls = 0;
        const call = (tool: string, args: unknown): AgentCall => ({
            callId: `c${++calls}`,
            tool,
            args,
            client: "Test Agent",
        });
        const signal = new AbortController().signal;
        const set = await runAgentCall(
            call("set_facing", {
                show: opened.id,
                performers: ["m_8", "m_9"],
                facing: "side2",
                at: { page: `pg_${show.page(3)}`, count: 2 },
                turn_counts: 1,
            }),
            tools,
            signal,
        );
        expect(set.result).toMatchObject({
            ok: true,
            target: { page: `pg_${show.page(3)}`, count: 2 },
        });
        const id = (set.result as { changed: { cues: string[] } }).changed
            .cues[0]!;
        expect(id).toMatch(/^cu_\d+$/);
        const listed = await runAgentCall(
            call("list_cues", { type: "facing", performers: ["m_9"] }),
            tools,
            signal,
        );
        expect(listed.result).toMatchObject({
            ok: true,
            cues: [
                {
                    id,
                    type: "facing",
                    value: "side2",
                    lasting: true,
                    length: null,
                    turn_counts: 1,
                    at: {
                        beat: 19,
                        page_id: `pg_${show.page(3)}`,
                        count: 2,
                    },
                    performers: ["m_8", "m_9"],
                },
            ],
            equipment: { catalog: expect.arrayContaining(["rifle", "usual"]) },
        });
        // A bare number where a cue id belongs is refused
        expect(
            (
                await runAgentCall(
                    call("delete_cues", { show: opened.id, cues: [1] }),
                    tools,
                    signal,
                )
            ).result,
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            expected: "a cue id like cu_41",
        });
        const deleted = await runAgentCall(
            call("delete_cues", { show: opened.id, cues: [id] }),
            tools,
            signal,
        );
        expect(deleted.result).toMatchObject({
            ok: true,
            changed: { removed_cues: [id] },
        });
    });
});

describeDbTests("cue tools over the agent boundary", (it) => {
    beforeEach(() => resetHistorySteps());

    const cueIdOf = (result: Record<string, unknown>) =>
        (result as { changed: { cues: string[] } }).changed.cues[0]!;

    it("set_equipment and set_visible take prefixed ids and a page's count", async ({
        db,
        marchersAndPages: _,
    }) => {
        const show = await showOf(db);
        const call = agentCalls();
        const page = `pg_${show.page(2)}`;
        const rifles = await call("set_equipment", {
            performers: ["m_8", "m_9"],
            equipment: "rifle",
            at: { page, count: 1 },
            length: 4,
        });
        expect(rifles).toMatchObject({
            ok: true,
            target: { page, count: 1, beat: 10 },
            changed: { cues: [expect.stringMatching(/^cu_\d+$/)] },
        });
        const hidden = await call("set_visible", {
            performers: ["m_10"],
            visible: false,
            at: { beat: 12 },
        });
        expect(hidden).toMatchObject({
            ok: true,
            target: { page, count: 3, beat: 12 },
        });
        expect(await call("list_cues", { page })).toMatchObject({
            ok: true,
            cues: [
                {
                    id: cueIdOf(rifles),
                    type: "equipment",
                    value: "rifle",
                    lasting: false,
                    length: 4,
                    performers: ["m_8", "m_9"],
                },
                {
                    id: cueIdOf(hidden),
                    type: "visible",
                    value: false,
                    at: { beat: 12, page_id: page, count: 3 },
                    performers: ["m_10"],
                },
            ],
        });
        // A bare number where a marcher id belongs is refused, naming what it takes
        expect(
            await call("set_visible", {
                performers: [8],
                visible: true,
                at: { beat: 12 },
            }),
        ).toMatchObject({ ok: false, code: "invalid_params" });
        // An unknown marcher comes back with its prefix
        expect(
            await call("set_equipment", {
                performers: ["m_99999"],
                equipment: "rifle",
                at: { page, count: 1 },
            }),
        ).toMatchObject({
            ok: false,
            code: "not_found",
            param: "performers",
            ids: ["m_99999"],
        });
    });

    it("edit_cue: a bare page number in `at` is refused through either form of `at`", async ({
        db,
        marchersAndPages: _,
    }) => {
        const show = await showOf(db);
        const call = agentCalls();
        const set = await call("set_equipment", {
            performers: ["m_8"],
            equipment: "rifle",
            at: { page: `pg_${show.page(2)}`, count: 1 },
        });
        const group = await getCurrentUndoGroup(db);
        const refused = await call("edit_cue", {
            cue: cueIdOf(set),
            at: { page: show.page(3), count: 1 },
        });
        expect(refused).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "at.page",
            expected: "a page id like pg_31",
        });
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });

    it("edit_cue moves a cue and adds performers, and swaps who is in it", async ({
        db,
        marchersAndPages: _,
    }) => {
        const show = await showOf(db);
        const call = agentCalls();
        const at = { page: `pg_${show.page(2)}`, count: 1 };
        const rifle = await call("set_equipment", {
            performers: ["m_8"],
            equipment: "rifle",
            at,
        });
        const sabre = await call("set_equipment", {
            performers: ["m_9"],
            equipment: "sabre",
            at,
        });
        const page3 = `pg_${show.page(3)}`;
        const moved = await call("edit_cue", {
            cue: cueIdOf(rifle),
            at: { page: page3, count: 1 },
            add_performers: ["m_9"],
        });
        expect(moved).toMatchObject({
            ok: true,
            target: { page: page3, count: 1, beat: 18 },
            changed: { cues: [cueIdOf(rifle)] },
        });
        expect(moved).not.toHaveProperty("changed.removed_cues");
        const swapped = await call("edit_cue", {
            cue: cueIdOf(sabre),
            remove_performers: ["m_9"],
            add_performers: ["m_10"],
        });
        expect(swapped).toMatchObject({
            ok: true,
            target: { page: at.page, count: 1, beat: 10 },
            changed: { cues: [cueIdOf(sabre)] },
        });
        expect(await call("list_cues", { type: "equipment" })).toMatchObject({
            cues: [
                { id: cueIdOf(sabre), performers: ["m_10"] },
                { id: cueIdOf(rifle), performers: ["m_8", "m_9"] },
            ],
        });
    });

    it("list_cues names an unknown page or marcher instead of listing no cues", async ({
        db,
        marchersAndPages: _,
    }) => {
        const call = agentCalls();
        expect(await call("list_cues", { page: "pg_9999" })).toMatchObject({
            ok: false,
            code: "not_found",
            param: "page",
            ids: ["pg_9999"],
        });
        expect(
            await call("list_cues", { performers: ["m_8", "m_99999"] }),
        ).toMatchObject({
            ok: false,
            code: "not_found",
            param: "performers",
            ids: ["m_99999"],
        });
        // Known ids with no cues are an empty list
        expect(await call("list_cues", { performers: ["m_8"] })).toMatchObject({
            ok: true,
            cues: [],
        });
    });

    /**
     * Ends the stored counts on the last page's last count, as a last page that used them all does
     * (fork #1545): that count is an endless beat until a write stores it. The last page's id, its
     * counts and that beat.
     */
    async function endOnLastPage(db: DbConnection) {
        const before = await readShowTiming(db);
        const lastEnd = pageFlags(before.pages).at(-1)!.range!.end;
        const past = before.beats.slice(lastEnd).map((b) => b.id);
        await db
            .delete(schema.measures)
            .where(inArray(schema.measures.start_beat, past));
        await db.delete(schema.beats).where(inArray(schema.beats.id, past));
        const { beats, pages } = await readShowTiming(db);
        const last = pageFlags(pages).at(-1)!;
        expect(beats[last.range!.end]).toBeUndefined();
        return {
            page: `pg_${last.page.id}`,
            counts: last.range!.end - last.range!.start,
            beat: last.range!.end,
        };
    }

    it("set_equipment puts a cue on the last count of the last page, past the stored counts", async ({
        db,
        marchersAndPages: _,
    }) => {
        const last = await endOnLastPage(db);
        const call = agentCalls();
        const set = await call("set_equipment", {
            performers: ["m_8"],
            equipment: "flag",
            at: { page: last.page, count: last.counts },
        });
        expect(set).toMatchObject({
            ok: true,
            target: { page: last.page, count: last.counts, beat: last.beat },
        });
        expect(await call("list_cues", { performers: ["m_8"] })).toMatchObject({
            cues: [
                {
                    id: cueIdOf(set),
                    value: "flag",
                    at: {
                        beat: last.beat,
                        page_id: last.page,
                        count: last.counts,
                    },
                },
            ],
        });
    });

    it("edit_cue moves a Facing cue onto that endless count and finds the turn it replaces there", async ({
        db,
        marchersAndPages: _,
    }) => {
        const last = await endOnLastPage(db);
        const call = agentCalls();
        const before = await call("set_facing", {
            performers: ["m_9"],
            facing: "side1",
            at: { page: last.page, count: last.counts - 1 },
        });
        const back = await call("set_facing", {
            performers: ["m_8"],
            facing: "back",
            at: { page: last.page, count: 1 },
        });
        // m_9's turn a count before the end is the same turn written apart: it gives way
        const moved = await call("edit_cue", {
            cue: cueIdOf(back),
            at: { page: last.page, count: last.counts },
            add_performers: ["m_9"],
        });
        expect(moved).toMatchObject({
            ok: true,
            target: { page: last.page, count: last.counts, beat: last.beat },
            changed: { cues: [cueIdOf(back)], removed_cues: [cueIdOf(before)] },
        });
        expect(await call("list_cues", {})).toMatchObject({
            cues: [
                {
                    id: cueIdOf(back),
                    at: { beat: last.beat, count: last.counts },
                    performers: ["m_8", "m_9"],
                },
            ],
        });
    });
});

describeDbTests("the cue tools on Position cues", (it) => {
    beforeEach(() => resetHistorySteps());

    /** Marchers 8 and 9 on rifles and 10 on a flag from beat 2, then `position` cues */
    async function guardShow(
        db: DbConnection,
        position: (
            beatAt: (index: number) => number,
        ) => Omit<NewCueArgs, "type">[],
    ) {
        const show = await showOf(db);
        const held = (key: string, marcherIds: number[]): NewCueArgs => ({
            type: "equipment",
            beatId: show.beatAt(2),
            value: `builtin:equipment.${key}`,
            marcherIds,
        });
        await transactionWithHistory(db, "test", (tx) =>
            createCuesInTransaction({
                tx,
                newCues: [
                    held("rifle", [8, 9]),
                    held("flag", [10]),
                    ...position(show.beatAt).map((cue) => ({
                        type: "position",
                        ...cue,
                    })),
                ],
            }),
        );
        const cues = (await getCues({ db })).filter(
            (c) => c.type === "position",
        );
        return { show, cues };
    }

    it("list_cues reads a position by its key and a toss with its number", async ({
        db,
        marchersAndPages: _,
    }) => {
        await guardShow(db, (beatAt) => [
            {
                beatId: beatAt(4),
                value: "builtin:rifle.rightFlat",
                marcherIds: [8],
            },
            {
                beatId: beatAt(10),
                value: "builtin:rifle.toss",
                settings: { turns: 5 },
                length: 3,
                marcherIds: [8],
            },
            // as a show saved before tosses had numbers stored a double
            {
                beatId: beatAt(18),
                value: "builtin:rifle.toss2",
                length: 2,
                marcherIds: [9],
            },
        ]);
        expect(
            (await agentCalls()("list_cues", { type: "position" })).cues,
        ).toMatchObject([
            {
                value: "rifle.rightFlat",
                lasting: true,
                length: null,
                toss_number: null,
            },
            {
                value: "rifle.toss",
                lasting: false,
                length: 3,
                toss_number: 5,
            },
            { value: "rifle.toss", length: 2, toss_number: 2 },
        ]);
    });

    it("edit_cue changes a toss's length, but never makes it lasting or longer than its room", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { cues } = await guardShow(db, (beatAt) => [
            {
                beatId: beatAt(10),
                value: "builtin:rifle.toss",
                settings: { turns: 5 },
                length: 3,
                marcherIds: [8],
            },
            {
                beatId: beatAt(15),
                value: "builtin:rifle.vertical",
                marcherIds: [8],
            },
        ]);
        const toss = cues[0]!;
        const edit = (length: number | null) =>
            agent(db, editCueCommand, { cue: toss.id, length });
        expect((await edit(null)).result).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "length",
        });
        expect((await edit(6)).result).toMatchObject({
            ok: false,
            code: "edit_refused",
            param: "length",
            expected: "at most 5",
        });
        expect((await getCues({ db })).find((c) => c.id === toss.id)).toEqual(
            toss,
        );
        expect((await edit(4)).result).toMatchObject({ ok: true });
        expect(
            (await getCues({ db })).find((c) => c.id === toss.id),
        ).toMatchObject({ length: 4, settings: { turns: 5 } });
    });

    it("edit_cue keeps a figure long enough to play once", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { cues } = await guardShow(db, (beatAt) => [
            {
                beatId: beatAt(10),
                value: "builtin:flag.cone",
                length: 4,
                marcherIds: [10],
            },
        ]);
        expect(
            (
                await agent(db, editCueCommand, {
                    cue: cues[0]!.id,
                    length: 2,
                })
            ).result,
        ).toMatchObject({
            ok: false,
            code: "edit_refused",
            param: "length",
            expected: "at least 4",
        });
    });

    it("edit_cue adds only performers who hold what the cue needs, and moves it only where they do", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { cues } = await guardShow(db, (beatAt) => [
            {
                beatId: beatAt(10),
                value: "builtin:rifle.toss",
                settings: { turns: 3 },
                length: 2,
                marcherIds: [8],
            },
        ]);
        const cue = cues[0]!.id;
        const before = await getCues({ db });
        expect(
            (await agent(db, editCueCommand, { cue, add_performers: [9, 10] }))
                .result,
        ).toMatchObject({
            ok: false,
            code: "edit_refused",
            param: "add_performers",
            ids: [10],
        });
        // Before beat 2 they don't have their rifles yet
        expect(
            (await agent(db, editCueCommand, { cue, at: { beat: 1 } })).result,
        ).toMatchObject({
            ok: false,
            code: "edit_refused",
            param: "at",
            ids: [8],
        });
        expect(await getCues({ db })).toEqual(before);
        expect(
            (await agent(db, editCueCommand, { cue, add_performers: [9] }))
                .result,
        ).toMatchObject({ ok: true });
        expect(
            (await getCues({ db })).find((c) => c.id === cue)!.marcherIds,
        ).toEqual([8, 9]);
    });

    it("edit_cue refuses to move a toss where there's no time to prepare it", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { cues } = await guardShow(db, (beatAt) => [
            {
                beatId: beatAt(10),
                value: "builtin:rifle.toss",
                settings: { turns: 2 },
                length: 2,
                marcherIds: [8],
            },
            {
                beatId: beatAt(18),
                value: "builtin:rifle.parallelToss",
                length: 2,
                marcherIds: [8],
            },
        ]);
        expect(
            (
                await agent(db, editCueCommand, {
                    cue: cues[1]!.id,
                    at: { beat: 12 },
                })
            ).result,
        ).toMatchObject({ ok: false, code: "edit_refused", param: "at" });
    });

    it("delete_cues deletes a Position cue", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { cues } = await guardShow(db, (beatAt) => [
            {
                beatId: beatAt(10),
                value: "builtin:rifle.spin",
                length: 2,
                marcherIds: [8],
            },
        ]);
        const gone = await agent(db, deleteCuesCommand, {
            cues: [cues[0]!.id],
        });
        expect(gone.result).toMatchObject({ ok: true });
        expect(
            (await getCues({ db })).filter((c) => c.type === "position"),
        ).toEqual([]);
    });
});
