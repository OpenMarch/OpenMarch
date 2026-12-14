/* eslint-disable max-lines-per-function */
import { afterEach, beforeEach, expect, vi } from "vitest";
import { itemGeometryAt } from "@openmarch/core";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import { getCurrentUndoGroup, performUndo } from "@/db-functions/history";
import { resetHistorySteps } from "@/db-functions/historySteps";
import {
    createItems,
    getItemGeometry,
    getItems,
    setItemGeometry,
    updateItems,
} from "@/db-functions/items";
import type { ShowAsset } from "@/db-functions/showAssets";
import { agentResult } from "@/agents/agentResults";
import { allAgentTools } from "@/agents/agentTools";
import { showClosed, showOpened } from "@/agents/openShow";
import { runAgentCall } from "@/agents/runAgentCall";
import {
    beatIndexesById,
    itemOutlineChanges,
    outlineWriteBeat,
} from "@/items/itemOutlineTimeline";
import {
    libraryModels,
    proportionalSize,
    type ModelSide,
} from "@/showAssets/libraryModels";
import { showAssetRefValue } from "@/showAssets/ref";
import { useIsPlayingStore } from "@/stores/IsPlayingStore";
import { usePreviewModeStore } from "@/stores/PreviewModeStore";
import { readShowTiming } from "@/timeline/showTiming";
import { pageFlags } from "@/timeline/timelinePlayhead";
import { editPropsCommand } from "../editProps";
import { runCommand } from "../runCommand";
import { isValidResult } from "../result";

/**
 * Edit props as agents call it (council plan 2026-12-11). The show is `marchersAndPages`: Home and
 * pages 1 to 6 of 8 counts. The person's path is the Inspector's `ItemEditor`, driven here through
 * the helpers it writes with (`outlineWriteBeat`, `proportionalSize`), never hardcoded beats.
 */

/** The show's imported models, as `getShowAssets` reads them (a model needs files to import) */
const assets = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock("@/db-functions/showAssets", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/db-functions/showAssets")>()),
    getShowAssets: async () => assets.list,
}));

/** An imported model `sizeM` big, as the import stores it */
function modelAsset(
    id: string,
    sizeM: { width: number; depth: number; height: number },
): ShowAsset {
    return {
        id,
        versionHash: "a".repeat(64),
        kind: "model",
        name: id,
        parts: { model: "b".repeat(64), distant: "c".repeat(64) },
        sidecar: { sizeM, plan: {} },
        credits: {},
        createdAt: "2026-12-11 00:00:00",
    };
}

afterEach(() => {
    assets.list = [];
    showClosed();
    useIsPlayingStore.setState({ isPlaying: false });
    usePreviewModeStore.setState({ isPreview: false });
});

const agent = (db: DbConnection, params: unknown, dryRun = false) =>
    runCommand(editPropsCommand, params, { surface: "agent", db, dryRun });

/** The playhead beat of a page's count, as the timeline puts it there */
async function playheadAt(db: DbConnection, pageIndex: number, count: number) {
    const { pages } = await readShowTiming(db);
    const flag = pageFlags(pages)[pageIndex]!;
    return {
        page: flag.page.id,
        playhead: flag.range ? flag.range.start + count : 0,
    };
}

/**
 * What the Inspector's Outline fields write with the playhead on `playhead` (`ItemEditor`'s
 * `writeOutline`, and `writeSide` for a side): the Outline shown there with `patch` on it, on the
 * beat `outlineWriteBeat` picks, through the editor's own mutation (`setItemGeometry`). A side of
 * an imported model goes through `proportionalSize`, as `writeSide` does.
 */
async function inspectorWrites(
    db: DbConnection,
    itemId: number,
    playhead: number,
    patch: Partial<Record<ModelSide, number>> & { transitionLength?: number },
) {
    const { beats } = await readShowTiming(db);
    const item = (await getItems({ db })).find((i) => i.id === itemId)!;
    const rows = await getItemGeometry({ db });
    const shown = itemGeometryAt(
        itemOutlineChanges({
            items: [item],
            geometry: rows,
            beatIndexes: beatIndexesById(beats),
        }).get(item.marcher_id) ?? [],
        playhead,
    )!;
    const writeBeat = outlineWriteBeat(beats, playhead)!;
    const existing = rows.find(
        (r) => r.item_id === item.id && r.beat_id === writeBeat.id,
    );
    const model = item.model
        ? libraryModels(assets.list as ShowAsset[]).get(item.model)
        : undefined;
    const sides = (["width", "depth", "height"] as const).filter(
        (side) => patch[side] !== undefined,
    );
    // One field commits at a time: `writeSide` for each side given, in the order typed
    let size = {};
    for (const side of sides)
        size = {
            ...size,
            ...((model &&
                proportionalSize(model.sidecar.sizeM, side, patch[side]!)) ?? {
                [side]: patch[side],
            }),
        };
    const g = size as Partial<Record<ModelSide, number>>;
    await setItemGeometry({
        db,
        itemId,
        beatId: writeBeat.id,
        geometry: {
            outlineType: shown.outlineType,
            customOutline: shown.customOutline ?? null,
            width: g.width ?? shown.width,
            depth: g.depth ?? shown.depth,
            height: g.height ?? shown.height,
            rotation: shown.rotation,
            transitionLength:
                patch.transitionLength ?? existing?.transition_length ?? 1,
            rollsOutFrom: shown.rollsOut ? shown.leadingEdge : null,
        },
    });
    return writeBeat;
}

let callSeq = 0;
const call = (tool: string, args: unknown) => ({
    callId: `ep_${++callSeq}`,
    tool,
    args,
    client: "Test Agent",
});

async function addItem(db: DbConnection, kind: "prop" | "equipment") {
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
                ...(kind === "prop" ? { surfaceType: "floor" as const } : {}),
                home: [100, 100],
                beatId: firstBeat!.id,
                geometry: { outlineType: "rectangle", width: 2, depth: 1 },
            },
        ],
    });
    return item!;
}

/** Everything the Inspector shows of the items, in the show file */
const itemsNow = async (db: DbConnection) =>
    JSON.stringify({
        items: (await getItems({ db })).map((i) => ({
            name: i.marcher.name,
            color: i.color,
            surface: i.surface_type,
            locked: i.locked,
        })),
        geometry: (await getItemGeometry({ db })).map((g) => ({
            item: g.item_id,
            beat: g.beat_id,
            width: g.width,
            depth: g.depth,
            height: g.height,
            transition: g.transition_length,
            rollsOut: g.rolls_out,
            edge: g.leading_edge,
        })),
    });

describeDbTests("edit_props", (it) => {
    beforeEach(() => resetHistorySteps());

    it("changes a prop's name, color, surface and lock as one undo step, and again changes nothing", async ({
        db,
        marchersAndPages: _,
    }) => {
        const prop = await addItem(db, "prop");
        const before = await itemsNow(db);
        const group = await getCurrentUndoGroup(db);
        const params = {
            props: [prop.marcher_id],
            name: "  Stage left riser ",
            color: "#ff8000",
            surface: "platform",
            locked: true,
        };
        const outcome = await agent(db, params);
        expect(isValidResult(outcome.result)).toBe(true);
        expect(outcome.result).toMatchObject({
            ok: true,
            summary: "Changed 1 prop.",
            changed: { props: [prop.marcher_id] },
        });
        expect(
            agentResult(outcome.result, editPropsCommand.params),
        ).toMatchObject({ changed: { props: [`m_${prop.marcher_id}`] } });
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);
        const [item] = await getItems({ db });
        expect(item).toMatchObject({
            color: "rgba(255, 128, 0, 1)",
            surface_type: "platform",
            locked: true,
            marcher: { name: "Stage left riser" },
        });

        const again = await agent(db, params);
        expect(again.result).toMatchObject({
            ok: true,
            summary: "Nothing changed: it was already that way.",
        });
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);

        await performUndo(db);
        expect(await itemsNow(db)).toBe(before);
    });

    it("writes what the Inspector writes", async ({
        db,
        marchersAndPages: _,
    }) => {
        const prop = await addItem(db, "prop");
        const before = await itemsNow(db);
        const { page: page2, playhead } = await playheadAt(db, 2, 1);
        const { beats } = await readShowTiming(db);
        expect(
            (
                await agent(db, {
                    props: [prop.marcher_id],
                    color: "rgba(0, 0, 255, 0.5)",
                    outline: {
                        at: { page: page2, count: 1 },
                        width_m: 4,
                        transition_counts: 2,
                        rolls_out_from: "front",
                    },
                })
            ).result,
        ).toMatchObject({
            ok: true,
            target: { page: page2, count: 1, beat: playhead },
        });
        const byCommand = await itemsNow(db);
        await performUndo(db);
        expect(await itemsNow(db)).toBe(before);

        // The person's path: ItemEditor's color picker, then its Outline fields with the playhead
        // on page 2's count 1, on the beat the editor writes there
        await updateItems({
            db,
            modifiedItems: [{ itemId: prop.id, color: "rgba(0, 0, 255, 0.5)" }],
        });
        await setItemGeometry({
            db,
            itemId: prop.id,
            beatId: outlineWriteBeat(beats, playhead)!.id,
            geometry: {
                outlineType: "rectangle",
                customOutline: null,
                width: 4,
                depth: 1,
                height: 0,
                rotation: 0,
                transitionLength: 2,
                rollsOutFrom: "front",
            },
        });
        expect(await itemsNow(db)).toBe(byCommand);
    });

    it("refuses performers, equipment colors and a roll-out off the floor, writing nothing", async ({
        db,
        marchersAndPages: _,
    }) => {
        const equipment = await addItem(db, "equipment");
        const prop = await addItem(db, "prop");
        const before = await itemsNow(db);
        expect(
            (await agent(db, { props: [1], locked: true })).result,
        ).toMatchObject({ ok: false, code: "not_found", ids: [1] });
        expect(
            (
                await agent(db, {
                    props: [equipment.marcher_id],
                    color: "#000000",
                })
            ).result,
        ).toMatchObject({
            ok: false,
            code: "edit_refused",
            ids: [equipment.marcher_id],
        });
        expect(
            (
                await agent(db, {
                    props: [prop.marcher_id],
                    surface: "obstacle",
                    outline: { at: { beat: 0 }, rolls_out_from: "back" },
                })
            ).result,
        ).toMatchObject({
            ok: false,
            code: "edit_refused",
            ids: [prop.marcher_id],
        });
        expect(
            (await agent(db, { props: [prop.marcher_id], color: "red" }))
                .result,
        ).toMatchObject({ ok: false, code: "invalid_params", param: "color" });
        expect(await itemsNow(db)).toBe(before);
        // Equipment's name and lock are the Inspector's too
        expect(
            (
                await agent(db, {
                    props: [equipment.marcher_id],
                    name: "Marimba",
                    locked: false,
                })
            ).result,
        ).toMatchObject({
            ok: true,
            changed: { props: [equipment.marcher_id] },
        });
    });
    it("writes Home's Outline on the beat the Inspector does, by beat 0 or Home's count 0, and list_props reads it", async ({
        db,
        marchersAndPages: _,
    }) => {
        const prop = await addItem(db, "prop");
        showOpened("Show");
        const tools = new Map(allAgentTools().map((t) => [t.listing.name, t]));
        const signal = new AbortController().signal;
        const home = await playheadAt(db, 0, 0);
        const before = await itemsNow(db);
        const widthListed = async () =>
            (
                (await runAgentCall(call("list_props", {}), tools, signal))
                    .result as { props: { id: string; width_m: number }[] }
            ).props.find((p) => p.id === `m_${prop.marcher_id}`)!.width_m;
        expect(await widthListed()).toBe(2);

        for (const at of [{ beat: 0 }, { page: home.page, count: 0 }]) {
            const outcome = await agent(db, {
                props: [prop.marcher_id],
                outline: { at, width_m: 4 },
            });
            expect(outcome.result).toMatchObject({
                ok: true,
                target: { beat: 0, page: home.page, count: 0 },
                changed: { props: [prop.marcher_id] },
            });
            // One Outline, on Home's own beat: the size the show starts with
            const { beats } = await readShowTiming(db);
            const rows = await getItemGeometry({ db });
            expect(rows.map((r) => [r.beat_id, r.width])).toEqual([
                [outlineWriteBeat(beats, home.playhead)!.id, 4],
            ]);
            expect(await widthListed()).toBe(4);
            const byCommand = await itemsNow(db);
            await performUndo(db);
            expect(await itemsNow(db)).toBe(before);

            // The person's path: the Inspector's Width with the playhead on Home
            await inspectorWrites(db, prop.id, home.playhead, { width: 4 });
            expect(await itemsNow(db)).toBe(byCommand);
            await performUndo(db);
            expect(await itemsNow(db)).toBe(before);
        }
    });

    it("sizes an imported model as the Inspector does: one side for a model that stands up, the footprint together for a flat one", async ({
        db,
        marchersAndPages: _,
    }) => {
        const standing = modelAsset("crate", { width: 2, depth: 1, height: 3 });
        const flat = modelAsset("tarp", { width: 2, depth: 1, height: 0 });
        assets.list = [standing, flat];
        const crate = await addItem(db, "prop");
        const tarp = await addItem(db, "prop");
        await updateItems({
            db,
            modifiedItems: [
                { itemId: crate.id, model: showAssetRefValue(standing) },
                { itemId: tarp.id, model: showAssetRefValue(flat) },
            ],
        });
        const { page, playhead } = await playheadAt(db, 2, 1);
        const at = { page, count: 1 };
        const base = await itemsNow(db);
        const group = await getCurrentUndoGroup(db);

        // More than one side: refused, naming the prop, writing nothing
        for (const [id, outline] of [
            [crate.marcher_id, { width_m: 4, height_m: 2 }],
            [crate.marcher_id, { width_m: 4, depth_m: 3 }],
            [tarp.marcher_id, { width_m: 4, depth_m: 3 }],
        ] as const) {
            const { result } = await agent(db, {
                props: [id],
                outline: { at, ...outline },
            });
            expect(result).toMatchObject({
                ok: false,
                code: "edit_refused",
                param: "props",
                ids: [id],
            });
        }
        expect(await itemsNow(db)).toBe(base);
        expect(await getCurrentUndoGroup(db)).toBe(group);

        for (const [item, outline, patch] of [
            // Standing: one side sets all three
            [crate, { width_m: 4 }, { width: 4 }],
            [crate, { height_m: 1.5 }, { height: 1.5 }],
            // Flat: width or depth sets the footprint; the height is its own, with it or alone
            [tarp, { width_m: 4, height_m: 0.5 }, { width: 4, height: 0.5 }],
            [tarp, { depth_m: 3 }, { depth: 3 }],
            [tarp, { height_m: 0.25 }, { height: 0.25 }],
        ] as const) {
            expect(
                (
                    await agent(db, {
                        props: [item.marcher_id],
                        outline: { at, ...outline },
                    })
                ).result,
            ).toMatchObject({
                ok: true,
                changed: { props: [item.marcher_id] },
            });
            const byCommand = await itemsNow(db);
            await performUndo(db);
            expect(await itemsNow(db)).toBe(base);
            await inspectorWrites(db, item.id, playhead, patch);
            expect(await itemsNow(db)).toBe(byCommand);
            // Undo the person's writes (one step per field), back to the start
            while ((await itemsNow(db)) !== base) await performUndo(db);
        }
        // What the crate got from its width: all three in proportion
        await agent(db, {
            props: [crate.marcher_id],
            outline: { at, width_m: 4 },
        });
        const { beats } = await readShowTiming(db);
        expect(
            (await getItemGeometry({ db })).find(
                (r) =>
                    r.item_id === crate.id &&
                    r.beat_id === outlineWriteBeat(beats, playhead)!.id,
            ),
        ).toMatchObject({ width: 4, depth: 2, height: 6 });
    });

    it("a value already shown changes nothing, as the Inspector's fields don't write it, and a dry run says so", async ({
        db,
        marchersAndPages: _,
    }) => {
        const prop = await addItem(db, "prop");
        const { page } = await playheadAt(db, 2, 1);
        const before = await itemsNow(db);
        const group = await getCurrentUndoGroup(db);
        // Page 2 shows the Home Outline: 2 by 1, instant, no roll-out
        const same = {
            props: [prop.marcher_id],
            outline: {
                at: { page, count: 1 },
                width_m: 2,
                depth_m: 1,
                transition_counts: 1,
                rolls_out_from: null,
            },
        };
        expect((await agent(db, same, true)).result).toMatchObject({
            ok: true,
            dryRun: true,
            summary: "Nothing changed: it was already that way.",
            changed: { props: [] },
        });
        expect((await agent(db, same)).result).toMatchObject({
            ok: true,
            summary: "Nothing changed: it was already that way.",
            changed: { props: [] },
        });
        expect(await itemsNow(db)).toBe(before);
        expect(await getCurrentUndoGroup(db)).toBe(group);
        // A change in a dry run says it would change, and writes nothing
        expect(
            (
                await agent(
                    db,
                    { ...same, outline: { ...same.outline, width_m: 3 } },
                    true,
                )
            ).result,
        ).toMatchObject({
            ok: true,
            dryRun: true,
            summary: "Would change 1 prop.",
            changed: { props: [prop.marcher_id] },
        });
        expect(await itemsNow(db)).toBe(before);
        // Smaller than the Inspector takes
        expect(
            (
                await agent(db, {
                    props: [prop.marcher_id],
                    outline: { at: { page, count: 1 }, width_m: 0.005 },
                })
            ).result,
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "outline.width_m",
        });
    });

    it("takes typed ids through the agent boundary and runs the shared checks: bare numbers, unknown pages, stale revisions, playing and Preview", async ({
        db,
        marchersAndPages: _,
    }) => {
        const prop = await addItem(db, "prop");
        const show = showOpened("Show");
        const tools = new Map(allAgentTools().map((t) => [t.listing.name, t]));
        const signal = new AbortController().signal;
        const { page } = await playheadAt(db, 2, 1);
        const run = (args: Record<string, unknown>) =>
            runAgentCall(
                call("edit_props", { show: show.id, ...args }),
                tools,
                signal,
            ).then((r) => r.result);
        const revisionOf = (result: unknown) =>
            (result as { show: { revision: number } }).show.revision;
        const before = await itemsNow(db);

        expect(
            await run({ props: [prop.marcher_id], locked: true }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "props.0",
        });
        expect(
            await run({
                props: [`m_${prop.marcher_id}`],
                outline: { at: { page: "pg_99999", count: 1 }, width_m: 3 },
            }),
        ).toMatchObject({
            ok: false,
            code: "not_found",
            param: "outline.at.page",
            ids: ["pg_99999"],
        });
        expect(
            await run({
                props: [`m_${prop.marcher_id}`],
                outline: { at: { page: `pg_${page}`, count: 99 }, width_m: 3 },
            }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "outline.at.count",
        });
        useIsPlayingStore.setState({ isPlaying: true });
        expect(
            await run({ props: [`m_${prop.marcher_id}`], locked: true }),
        ).toMatchObject({ ok: false, code: "playing" });
        useIsPlayingStore.setState({ isPlaying: false });
        usePreviewModeStore.setState({ isPreview: true });
        expect(
            await run({ props: [`m_${prop.marcher_id}`], locked: true }),
        ).toMatchObject({ ok: false, code: "read_only_view" });
        usePreviewModeStore.setState({ isPreview: false });
        expect(await itemsNow(db)).toBe(before);

        const read = await runAgentCall(
            call("get_show_summary", {}),
            tools,
            signal,
        );
        const done = await run({
            expect_revision: revisionOf(read.result),
            props: [`m_${prop.marcher_id}`],
            outline: { at: { page: `pg_${page}`, count: 1 }, width_m: 3 },
        });
        expect(done).toMatchObject({
            ok: true,
            changed: { props: [`m_${prop.marcher_id}`] },
            target: { page: `pg_${page}`, count: 1 },
        });
        // Its own write moved the revision: the old one is stale now
        expect(
            await run({
                expect_revision: revisionOf(read.result),
                props: [`m_${prop.marcher_id}`],
                locked: true,
            }),
        ).toMatchObject({ ok: false, code: "stale_revision" });
    });
});
