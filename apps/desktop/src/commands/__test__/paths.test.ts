/* eslint-disable max-lines-per-function */
import { afterEach, expect } from "vitest";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import { getCurrentUndoGroup, performUndo } from "@/db-functions/history";
import { readStepReport } from "@/db-functions/historyReport";
import { resetHistorySteps } from "@/db-functions/historySteps";
import { createItems } from "@/db-functions/items";
import { getMarcherRowsIncludingItems } from "@/db-functions/marcher";
import { readAllShapeRecipes } from "@/db-functions/shapeRecipes";
import { readOrderForms } from "@/db-functions/rememberedOrder";
import { dbMarcherToMarcher } from "@/global/classes/Marcher";
import { queryClient } from "@/global/queryClient";
import { fieldPropertiesQueryOptions } from "@/hooks/queries/useFieldProperties";
import { allAgentTools } from "@/agents/agentTools";
import { openShow, showClosed, showOpened } from "@/agents/openShow";
import { runAgentCall } from "@/agents/runAgentCall";
import { showRevision } from "@/agents/showRevision";
import { useBasicLocksStore } from "@/timeline/basicLocks";
import { useEditorModeStore } from "@/stores/EditorModeStore";
import { useIsPlayingStore } from "@/stores/IsPlayingStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { readShowTiming } from "@/timeline/showTiming";
import { pageFlags } from "@/timeline/timelinePlayhead";
import {
    startTimelineResolver,
    stopTimelineResolver,
    timelineResolverSettled,
    useTimelineResolverStore,
} from "@/timeline/timelineStore";
import { setShapeField } from "@/shapes/field/shapeField";
import {
    invalidatePlacedBoxes,
    placedBoxesRead,
    usePlacedBoxStore,
} from "@/shapes/placed/placedBoxStore";
import {
    findGroupDrawTarget,
    findPathTarget,
    findTrailTarget,
} from "@/pathways/pathTarget";
import {
    clearPath,
    finishDrawing,
    removePath,
    setDrawnPoints,
    showPath,
    startDrawing,
    usePathPenStore,
} from "@/pathways/pathPenStore";
import { openFollowTool } from "@/pathways/followTool";
import { lineOf } from "@/pathways/followDrag";
import {
    currentContextSnapshot,
    issueContextToken,
} from "@/agents/contextToken";
import { usePreviewModeStore } from "@/stores/PreviewModeStore";
import { transactionWithHistory } from "@/db-functions/history";
import { createTimelinesInTransaction } from "@/db-functions/timelines";
import { createTimelineTransitionsInTransaction } from "@/db-functions/timelineTransitionsInTransaction";
import { createTimelineAssignmentsInTransaction } from "@/db-functions/timelineAssignments";
import {
    clearOrder,
    keepOrderSweep,
    reverseOrder,
} from "@/pathways/marcherOrderCommands";
import {
    cancelOrderSweep,
    openOrderSweep,
    updateOrderSweep,
} from "@/pathways/marcherOrderStore";
import { placePerformersCommand } from "../arrange";
import { placeShapeCommand } from "../placeShape";
import { setPathCommand, removePathCommand } from "../paths";
import { setMarcherOrderCommand } from "../marcherOrder";
import { setFollowCommand } from "../follow";
import { runCommand } from "../runCommand";
import type { CommandDefinition } from "../types";
import { isValidResult } from "../result";

/**
 * The path tools as agents call them (fork #1600, pathways), each against the person's own tool on
 * the same show: the person's write is made, read and undone, then the agent's, and both must make
 * one undo step with the same change report, the same rows and the same walk. The show is
 * `marchersAndPages`: Home and pages 1 to 6 of 8 counts each; page 1 is beats 1 to 9, page 2 is
 * beats 9 to 17.
 */

afterEach(() => {
    stopTimelineResolver();
    showClosed();
    clearPath();
    cancelOrderSweep();
    setShapeField(null);
    useBasicLocksStore.setState({ boxes: [], locked: new Map() });
    useTimelineSelectionStore.getState().reset();
    useEditorModeStore.setState({ mode: "expert" });
    useIsPlayingStore.setState({ isPlaying: false });
    usePreviewModeStore.setState({ isPreview: false });
    usePlacedBoxStore.setState({ recipes: [], ends: new Map() });
});

const resolver = () => useTimelineResolverStore.getState().resolver!;
const positionAt = (id: number, beat: number) =>
    resolver().positionAt(id, beat);

const pageStarting = async (db: DbConnection, start: number) =>
    pageFlags((await readShowTiming(db)).pages).find(
        (f) => f.range?.start === start,
    )!.page.id;

const homeOf = async (db: DbConnection) =>
    pageFlags((await readShowTiming(db)).pages).find((f) => !f.range)!.page.id;

const field = () => queryClient.fetchQuery(fieldPropertiesQueryOptions());

/** A spot in steps from the center front, in field units */
async function pixels(x_steps: number, y_steps: number) {
    const f = await field();
    return {
        x: f.centerFrontPoint.xPixels + x_steps * f.pixelsPerStep,
        y: f.centerFrontPoint.yPixels - y_steps * f.pixelsPerStep,
    };
}

const agent = <P extends Record<string, unknown>>(
    db: DbConnection,
    command: CommandDefinition<P>,
    params: unknown,
    dryRun = false,
) => runCommand(command, params, { surface: "agent", db, dryRun });

/** Runs a tool through the agent boundary: typed ids in, typed ids out */
async function agentCalls(tool: string, args: Record<string, unknown>) {
    const show = openShow() ?? showOpened("Show");
    const tools = new Map(allAgentTools().map((t) => [t.listing.name, t]));
    return (
        await runAgentCall(
            {
                callId: "c1",
                tool,
                args: { show: show.id, ...args },
                client: "Test Agent",
            },
            tools,
            new AbortController().signal,
        )
    ).result as Record<string, unknown>;
}

const m = (ids: readonly number[]) => ids.map((id) => `m_${id}`);

/** Puts marchers on spots (in steps) at the end of a page */
async function place(
    db: DbConnection,
    page: number,
    positions: { performer: number; x_steps: number; y_steps: number }[],
) {
    const outcome = await agent(db, placePerformersCommand, {
        positions,
        when: { page },
    });
    expect(outcome.result.ok, JSON.stringify(outcome.result)).toBe(true);
    await timelineResolverSettled();
}

/** A route's geometry without its point ids, which are random */
const shapeOfRoute = (geometry: string) => {
    const g = JSON.parse(geometry) as {
        points: { id: string }[];
    } & Record<string, unknown>;
    return {
        ...g,
        points: g.points.map(({ id: _id, ...p }) => p),
    };
};

const round = (value: unknown) =>
    JSON.parse(JSON.stringify(value), (_key, v: unknown) =>
        typeof v === "number" ? Math.round(v * 1e6) / 1e6 : v,
    ) as unknown;

/**
 * What the paths of the show are, without row ids: every lane by its move's beats and slot with
 * its route's geometry, every follow move's style and trail, the shapes and the line orders
 * saved, and where `ids` walk over pages 1 to 3 every quarter count
 */
async function pathState(db: DbConnection, ids: readonly number[]) {
    await timelineResolverSettled();
    const T = schema.timeline_transitions;
    const transitions = new Map(
        (await db.select().from(T).all()).map((t) => [t.id, t]),
    );
    const routes = new Map(
        (await db.select().from(schema.timeline_routes).all()).map((r) => [
            r.id,
            r,
        ]),
    );
    const beats = (id: number) => {
        const t = transitions.get(id)!;
        return `${t.start_beat}-${t.end_beat}`;
    };
    const lanes = (await db.select().from(schema.timeline_lanes).all())
        .map((l) => ({
            move: beats(l.transition_id),
            slot: l.slot_index,
            offset: [l.offset_x, l.offset_y],
            adjust: l.adjust,
            route: shapeOfRoute(routes.get(l.route_id)!.geometry),
        }))
        .sort((a, b) =>
            `${a.move}:${a.slot}`.localeCompare(`${b.move}:${b.slot}`),
        );
    const follows = [...transitions.values()]
        .filter((t) => t.path_style !== "direct" || t.route_id !== null)
        .map((t) => ({
            move: beats(t.id),
            style: t.path_style,
            params: t.path_params,
            order: t.order_mode,
            trail:
                t.route_id === null
                    ? null
                    : shapeOfRoute(routes.get(t.route_id)!.geometry),
        }))
        .sort((a, b) => a.move.localeCompare(b.move));
    const recipes = (await readAllShapeRecipes(db))
        .map(({ id: _id, timelineId: _t, members, ...recipe }) => ({
            ...recipe,
            members: [...members].sort((a, b) => a.marcherId - b.marcherId),
        }))
        .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    const orders = (await readOrderForms(db, ids)).map((f) =>
        JSON.stringify(f),
    );
    const walk = ids.map((id) =>
        Array.from({ length: 4 * 24 + 1 }, (_, i) => positionAt(id, 1 + i / 4)),
    );
    return round({
        lanes,
        follows,
        recipes,
        orders,
        routes: routes.size,
        walk,
    });
}

/**
 * Runs the person's edit, then undoes it and runs the agent's: both make one undo step with the
 * same change report and leave the same paths
 */
async function expectSameEdit(
    db: DbConnection,
    ids: readonly number[],
    person: () => Promise<unknown>,
    byAgent: () => Promise<Record<string, unknown>>,
) {
    const group = await getCurrentUndoGroup(db);
    await person();
    await timelineResolverSettled();
    expect(await getCurrentUndoGroup(db)).toBe(group + 1);
    const personReport = await readStepReport(db, "undo", group + 1);
    const personState = await pathState(db, ids);
    await performUndo(db);
    await timelineResolverSettled();
    clearPath();
    const before = await getCurrentUndoGroup(db);
    const result = await byAgent();
    expect(result.ok, JSON.stringify(result)).toBe(true);
    expect(await getCurrentUndoGroup(db)).toBe(before + 1);
    expect(await readStepReport(db, "undo", before + 1)).toEqual(personReport);
    expect(await pathState(db, ids)).toEqual(personState);
    return result;
}

/** The marchers' and props' drill numbers, as the pen names them */
async function drills(db: DbConnection) {
    return new Map(
        (await getMarcherRowsIncludingItems({ db })).map((r) => [
            r.id,
            `${r.drill_prefix}${r.drill_order}`,
        ]),
    );
}

/** The person's field, which the Follow tool reads its step from */
async function registerField(db: DbConnection) {
    const f = await field();
    const marchers = (await getMarcherRowsIncludingItems({ db })).map(
        dbMarcherToMarcher,
    );
    setShapeField({
        fieldProperties: () => f,
        zoom: () => 1,
        marchers: () => marchers,
        drawn: () => new Map(),
    });
}

/** The person's playhead on page 2's set, the start flag at its start */
function personOnPage2(
    pageBoxes: { start: number; end: number; name: string }[] = [],
) {
    useTimelineSelectionStore.setState({
        selection: { kind: "range", start: 9, end: 17 },
        playheadBeat: 17,
        startBeat: 9,
        pageBoxes,
    });
}

const POINTS = [
    { x_steps: -4, y_steps: 30 },
    { x_steps: 2, y_steps: 36, smooth: true },
    { x_steps: 8, y_steps: 30 },
];

/** A result as the agent reads it: its own fields only */
const plain = (value: unknown) => JSON.parse(JSON.stringify(value)) as unknown;

/**
 * A dry run of `params` says what the write says: the same refusal, or a success naming the same
 * marchers, writing nothing. A write that succeeds is undone after.
 */
async function expectDryRunAgrees<P extends Record<string, unknown>>(
    db: DbConnection,
    command: CommandDefinition<P>,
    params: unknown,
) {
    const group = await getCurrentUndoGroup(db);
    const dry = (await agent(db, command, params, true)).result;
    expect(await getCurrentUndoGroup(db)).toBe(group);
    const real = (await agent(db, command, params)).result;
    await timelineResolverSettled();
    if (real.ok) {
        expect(dry).toMatchObject({
            ok: true,
            dryRun: true,
            changed: { marchers: real.changed?.marchers },
        });
        await performUndo(db);
        await timelineResolverSettled();
    } else {
        expect(plain(dry)).toEqual(plain(real));
        expect(await getCurrentUndoGroup(db)).toBe(group);
    }
    return real;
}

/** Marcher `marcherId` taken over by a one-marcher move over `[start, end)`, on layer 1 */
const takeOver = (
    db: DbConnection,
    marcherId: number,
    start: number,
    end: number,
    point: [number, number],
) =>
    transactionWithHistory(db, "overlay", async (tx) => {
        const [t] = await createTimelinesInTransaction({
            tx,
            newTimelines: [{ startBeat: start, endBeat: end }],
            allowSharedRanges: true,
        });
        const [made] = await createTimelineTransitionsInTransaction({
            tx,
            newTransitions: [
                {
                    timelineId: t!.id,
                    slotCount: 1,
                    destination: { kind: "individual", points: [point] },
                },
            ],
        });
        await createTimelineAssignmentsInTransaction({
            tx,
            newAssignments: [
                {
                    marcherId,
                    transitionId: made!.id,
                    slotIndex: 0,
                    startBeat: start,
                    endBeat: end,
                    layer: 1,
                },
            ],
        });
    });

/**
 * The person's Follow with Keep end spots: the tool opened on page 2, Keep end spots picked, the
 * end it offers then grabbed (the last of the line where the move it follows into starts), and
 * `drawn` dragged out of it. Throws when the tool doesn't open or offers no end spots.
 */
async function personKeepsEndSpots(
    db: DbConnection,
    ids: readonly number[],
    drawn: { at: { x: number; y: number } }[],
) {
    personOnPage2();
    const refused = await openFollowTool(resolver(), ids, await drills(db), 17);
    if (refused) throw new Error(refused);
    const session = usePathPenStore.getState().session!;
    const follow = { ...session.follow!, ends: "keep" as const };
    if (!follow.keep) throw new Error("no end spots offered");
    const grabbed = lineOf(follow).order.at(-1)!;
    usePathPenStore.setState({
        session: { ...session, follow: { ...follow, grabbed }, points: drawn },
    });
    await finishDrawing();
    return { offeredAtStartFlag: session.target.trail!.leaderId, grabbed };
}

/** The same points as the pen draws them */
const penPoints = async (points: typeof POINTS) =>
    Promise.all(
        points.map(async (p) => ({
            at: await pixels(p.x_steps, p.y_steps),
            ...(p.smooth ? { tension: 1 } : {}),
        })),
    );

describeDbTests("path tools for agents", (it) => {
    it("the Follow tool doesn't open once it's no longer wanted", async ({
        db,
        marchersAndPages: _,
    }) => {
        resetHistorySteps();
        await startTimelineResolver(db);
        await registerField(db);
        personOnPage2();
        const open = async (wanted: boolean) =>
            openFollowTool(
                resolver(),
                [1, 2, 3],
                await drills(db),
                17,
                () => wanted,
            );
        usePathPenStore.setState({ session: null });
        expect(await open(false)).toBeNull();
        expect(usePathPenStore.getState().session).toBeNull();
        expect(await open(true)).toBeNull();
        expect(usePathPenStore.getState().session?.phase).toBe("drawing");
    });

    it("set_path gives one marcher the path the Path pen draws, as one undo step", async ({
        db,
        marchersAndPages: _,
    }) => {
        resetHistorySteps();
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        await place(db, page2, [{ performer: 1, x_steps: 10, y_steps: 30 }]);
        const drawn = await penPoints(POINTS);
        const names = await drills(db);

        const result = await expectSameEdit(
            db,
            [1],
            async () => {
                personOnPage2();
                const target = await findPathTarget(db, resolver(), 1, 17);
                startDrawing(target!, names.get(1)!);
                setDrawnPoints(drawn);
                await finishDrawing();
            },
            () =>
                agentCalls("set_path", {
                    performers: ["m_1"],
                    when: { page: `pg_${page2}` },
                    points: POINTS,
                }),
        );
        expect(result).toMatchObject({
            ok: true,
            summary: "Gave 1 marcher a path.",
            changed: { marchers: ["m_1"] },
            target: { page: `pg_${page2}` },
        });
        // It walks through the points it was given, and ends where it did
        expect(positionAt(1, 17)).toEqual(
            Object.values(await pixels(10, 30)) as [number, number],
        );

        // Drawn again the same: nothing changes, and no step is added
        const group = await getCurrentUndoGroup(db);
        expect(
            await agentCalls("set_path", {
                performers: ["m_1"],
                when: { page: `pg_${page2}` },
                points: POINTS,
            }),
        ).toMatchObject({ ok: true, changed: { marchers: [] } });
        expect(await getCurrentUndoGroup(db)).toBe(group);

        // Undo takes the path off again
        await performUndo(db);
        await timelineResolverSettled();
        expect(await db.select().from(schema.timeline_lanes).all()).toEqual([]);
    });

    it("set_path gives several marchers one group path, copies unless they are a placed shape, as the pen does", async ({
        db,
        marchersAndPages: _,
    }) => {
        resetHistorySteps();
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        const ids = [1, 2, 3];
        await place(
            db,
            page2,
            ids.map((performer, i) => ({
                performer,
                x_steps: 10 + 2 * i,
                y_steps: 30,
            })),
        );
        const drawn = await penPoints(POINTS);

        // Not a placed shape: each is left on its own copy
        await expectSameEdit(
            db,
            ids,
            async () => {
                personOnPage2();
                const target = await findGroupDrawTarget(
                    db,
                    resolver(),
                    ids,
                    new Map(),
                    17,
                );
                if ("kind" in target) throw new Error(target.kind);
                startDrawing(target, "3");
                setDrawnPoints(drawn);
                await finishDrawing();
            },
            () =>
                agentCalls("set_path", {
                    performers: m(ids),
                    when: { page: `pg_${page2}` },
                    points: POINTS,
                }),
        );
        expect(
            new Set(
                (await db.select().from(schema.timeline_lanes).all()).map(
                    (l) => l.route_id,
                ),
            ).size,
        ).toBe(3);
        await performUndo(db);
        await timelineResolverSettled();

        // A placed circle: one live group path. The person's field knows the shape; the agent's
        // command reads it from the show
        const circle = await agent(db, placeShapeCommand, {
            performers: ids,
            when: { page: page2 },
            shape: {
                kind: "circle",
                center: { x_steps: 10, y_steps: 30 },
                radius_steps: 4,
            },
        });
        expect(circle.result.ok, JSON.stringify(circle.result)).toBe(true);
        await timelineResolverSettled();
        const result = await expectSameEdit(
            db,
            ids,
            async () => {
                personOnPage2();
                invalidatePlacedBoxes();
                await placedBoxesRead();
                const target = await findGroupDrawTarget(
                    db,
                    resolver(),
                    ids,
                    new Map(),
                    17,
                );
                if ("kind" in target) throw new Error(target.kind);
                startDrawing(target, "3");
                setDrawnPoints(drawn);
                await finishDrawing();
            },
            async () => {
                usePlacedBoxStore.setState({ recipes: [], ends: new Map() });
                return agentCalls("set_path", {
                    performers: m(ids),
                    when: { page: `pg_${page2}` },
                    points: POINTS,
                });
            },
        );
        expect(result).toMatchObject({
            summary: "Gave 3 marchers a group path.",
            changed: { marchers: m(ids) },
        });
        expect(
            new Set(
                (await db.select().from(schema.timeline_lanes).all()).map(
                    (l) => l.route_id,
                ),
            ).size,
        ).toBe(1);
    });

    it("remove_path takes an own path and a group path off as Remove path does, naming who else lost it", async ({
        db,
        marchersAndPages: _,
    }) => {
        resetHistorySteps();
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        const ids = [1, 2, 3];
        await place(
            db,
            page2,
            ids.map((performer, i) => ({
                performer,
                x_steps: 10 + 2 * i,
                y_steps: 30,
            })),
        );
        const names = await drills(db);
        // Marcher 1 walks a path of its own
        expect(
            (
                await agent(db, setPathCommand, {
                    performers: [1],
                    when: { page: page2 },
                    points: POINTS,
                })
            ).result.ok,
        ).toBe(true);
        await timelineResolverSettled();
        const result = await expectSameEdit(
            db,
            [1],
            async () => {
                const target = await findPathTarget(db, resolver(), 1, 17);
                showPath(target!, names.get(1)!);
                await removePath();
            },
            () =>
                agentCalls("remove_path", {
                    performers: ["m_1"],
                    when: { page: `pg_${page2}` },
                }),
        );
        expect(result).toMatchObject({
            summary: "Removed the path of 1 marcher.",
            changed: { marchers: ["m_1"] },
        });
        expect(result.warnings).toBeUndefined();
        // Nothing left to remove: no step
        const group = await getCurrentUndoGroup(db);
        expect(
            await agentCalls("remove_path", {
                performers: ["m_1"],
                when: { page: `pg_${page2}` },
            }),
        ).toMatchObject({ ok: true, changed: { marchers: [] } });
        expect(await getCurrentUndoGroup(db)).toBe(group);

        // A live group path (a placed circle) goes for everyone on it
        await agent(db, placeShapeCommand, {
            performers: ids,
            when: { page: page2 },
            shape: {
                kind: "circle",
                center: { x_steps: 10, y_steps: 30 },
                radius_steps: 4,
            },
        });
        await timelineResolverSettled();
        expect(
            (
                await agent(db, setPathCommand, {
                    performers: ids,
                    when: { page: page2 },
                    points: POINTS,
                })
            ).result.ok,
        ).toBe(true);
        await timelineResolverSettled();
        const groupResult = await expectSameEdit(
            db,
            ids,
            async () => {
                personOnPage2();
                invalidatePlacedBoxes();
                await placedBoxesRead();
                const target = await findGroupDrawTarget(
                    db,
                    resolver(),
                    ids,
                    names,
                    17,
                );
                if ("kind" in target) throw new Error(target.kind);
                showPath(target, "3");
                await removePath();
            },
            () =>
                agentCalls("remove_path", {
                    performers: ["m_2"],
                    when: { page: `pg_${page2}` },
                }),
        );
        expect(groupResult).toMatchObject({
            changed: { marchers: m(ids) },
            warnings: [{ code: "others_on_path", ids: ["m_1", "m_3"] }],
        });
    });

    it("set_follow walks a line along a trail as the Follow tool does, and remove_path takes the trail off", async ({
        db,
        marchersAndPages: _,
    }) => {
        resetHistorySteps();
        await startTimelineResolver(db);
        await registerField(db);
        const page1 = await pageStarting(db, 1);
        const page2 = await pageStarting(db, 9);
        const ids = [1, 2, 3, 4];
        // A line two steps apart, marcher 4 at its right end, where page 2 starts
        await place(
            db,
            page1,
            ids.map((performer, i) => ({
                performer,
                x_steps: 2 * i,
                y_steps: 20,
            })),
        );
        const TRAIL = [
            { x_steps: 14, y_steps: 20 },
            { x_steps: 14, y_steps: 32 },
        ];
        const drawn = await penPoints(TRAIL);

        const result = await expectSameEdit(
            db,
            ids,
            async () => {
                personOnPage2();
                const refused = await openFollowTool(
                    resolver(),
                    ids,
                    await drills(db),
                    17,
                );
                expect(refused).toBeNull();
                const session = usePathPenStore.getState().session!;
                // The person presses marcher 4's end and drags the trail out of it
                usePathPenStore.setState({
                    session: {
                        ...session,
                        follow: { ...session.follow!, grabbed: 4 },
                        points: drawn,
                    },
                });
                await finishDrawing();
            },
            () =>
                agentCalls("set_follow", {
                    performers: m(ids),
                    when: { page: `pg_${page2}` },
                    trail: TRAIL,
                    leader: "m_4",
                }),
        );
        expect(result).toMatchObject({
            summary: "4 marchers follow the leader.",
            changed: { marchers: m(ids) },
        });
        expect(
            (result.changed as Record<string, string[]>).shapes,
        ).toHaveLength(1);
        // The leader ends where the trail does
        expect(positionAt(4, 17)).toEqual(
            Object.values(await pixels(14, 32)) as [number, number],
        );

        // The line again: refused, nothing written
        const group = await getCurrentUndoGroup(db);
        expect(
            await agentCalls("set_follow", {
                performers: m(ids),
                when: { page: `pg_${page2}` },
                trail: TRAIL,
            }),
        ).toMatchObject({ ok: false, code: "edit_refused" });
        expect(await getCurrentUndoGroup(db)).toBe(group);

        // Remove trail: everyone walks straight to the same end spots
        const names = await drills(db);
        const removed = await expectSameEdit(
            db,
            ids,
            async () => {
                const target = await findTrailTarget(
                    db,
                    resolver(),
                    ids,
                    names,
                    17,
                );
                showPath(target!, "4");
                await removePath();
            },
            () =>
                agentCalls("remove_path", {
                    performers: ["m_1"],
                    when: { page: `pg_${page2}` },
                }),
        );
        expect(removed).toMatchObject({
            changed: { marchers: m(ids) },
            warnings: [{ code: "others_on_path", ids: ["m_2", "m_3", "m_4"] }],
        });
    });

    it("set_follow with no leader named leads from the end the tool offers, and spaces evenly", async ({
        db,
        marchersAndPages: _,
    }) => {
        resetHistorySteps();
        await startTimelineResolver(db);
        await registerField(db);
        const page1 = await pageStarting(db, 1);
        const page2 = await pageStarting(db, 9);
        const ids = [1, 2, 3, 4];
        await place(
            db,
            page1,
            ids.map((performer, i) => ({
                performer,
                x_steps: 2 * i,
                y_steps: 20,
            })),
        );
        const TRAIL = [{ x_steps: 20, y_steps: 20 }];
        const drawn = await penPoints(TRAIL);
        await expectSameEdit(
            db,
            ids,
            async () => {
                personOnPage2();
                expect(
                    await openFollowTool(resolver(), ids, await drills(db), 17),
                ).toBeNull();
                const session = usePathPenStore.getState().session!;
                // The tool offers the last of the line as its leader
                const offered = session.target.trail!.leaderId;
                usePathPenStore.setState({
                    session: {
                        ...session,
                        follow: {
                            ...session.follow!,
                            grabbed: offered,
                            spacing: { kind: "even", steps: 3 },
                        },
                        points: drawn,
                    },
                });
                await finishDrawing();
            },
            () =>
                agentCalls("set_follow", {
                    performers: m(ids),
                    when: { page: `pg_${page2}` },
                    trail: TRAIL,
                    spacing_steps: 3,
                }),
        );
        // Even spacing too wide for the trail: refused, saying the limit
        await performUndo(db);
        await timelineResolverSettled();
        expect(
            await agentCalls("set_follow", {
                performers: m(ids),
                when: { page: `pg_${page2}` },
                trail: [{ x_steps: 8, y_steps: 20 }],
                spacing_steps: 50,
            }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "spacing_steps",
        });
        // A leader in the middle of the line, or not in it
        expect(
            await agentCalls("set_follow", {
                performers: m(ids),
                when: { page: `pg_${page2}` },
                trail: TRAIL,
                leader: "m_2",
            }),
        ).toMatchObject({ ok: false, code: "edit_refused", param: "leader" });
        expect(
            await agentCalls("set_follow", {
                performers: m(ids),
                when: { page: `pg_${page2}` },
                trail: TRAIL,
                leader: "m_9",
            }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "leader",
            ids: ["m_9"],
        });
        // Home has no counts to walk
        expect(
            await agentCalls("set_follow", {
                performers: m(ids),
                when: { page: `pg_${await homeOf(db)}` },
                trail: TRAIL,
            }),
        ).toMatchObject({ ok: false, code: "edit_refused", param: "when" });
    });

    it("set_marcher_order sets, reverses and clears a line's order as the person's order actions do", async ({
        db,
        marchersAndPages: _,
    }) => {
        resetHistorySteps();
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        const ids = [1, 2, 3, 4];
        await place(
            db,
            page2,
            ids.map((performer, i) => ({
                performer,
                x_steps: 2 * i,
                y_steps: 20,
            })),
        );
        const at = new Map(
            ids.map((id) => {
                const [x, y] = positionAt(id, 17);
                return [id, { x, y }];
            }),
        );

        // Set order: the person sweeps 3, 1, 4, 2
        const set = await expectSameEdit(
            db,
            ids,
            async () => {
                openOrderSweep({
                    ids,
                    at,
                    beat: 17,
                    before: null,
                    beforeGuessed: true,
                });
                updateOrderSweep({ picked: [3, 1, 4, 2] });
                await keepOrderSweep(null);
            },
            () =>
                agentCalls("set_marcher_order", {
                    action: "set",
                    performers: m([3, 1, 4, 2]),
                    when: { page: `pg_${page2}` },
                }),
        );
        expect(set).toMatchObject({
            summary: "Set the line's order.",
            changed: { marchers: m([3, 1, 4, 2]) },
        });
        // The same order again: nothing changes
        const group = await getCurrentUndoGroup(db);
        expect(
            await agentCalls("set_marcher_order", {
                action: "set",
                performers: m([3, 1, 4, 2]),
                when: { page: `pg_${page2}` },
            }),
        ).toMatchObject({ ok: true, changed: { marchers: [] } });
        expect(await getCurrentUndoGroup(db)).toBe(group);

        // Reverse: the tail leads
        const reversed = await expectSameEdit(
            db,
            ids,
            () => reverseOrder(ids, 17, at, null),
            () =>
                agentCalls("set_marcher_order", {
                    action: "reverse",
                    performers: m(ids),
                    when: { page: `pg_${page2}` },
                }),
        );
        expect(reversed).toMatchObject({
            changed: { marchers: m([2, 4, 1, 3]) },
        });

        // Clear: guessed again from where they stand
        await expectSameEdit(
            db,
            ids,
            () => clearOrder(ids, 17, null),
            () =>
                agentCalls("set_marcher_order", {
                    action: "clear",
                    performers: m(ids),
                    when: { page: `pg_${page2}` },
                }),
        );
        // Nothing left to clear: no step
        const cleared = await getCurrentUndoGroup(db);
        expect(
            await agentCalls("set_marcher_order", {
                action: "clear",
                performers: m(ids),
                when: { page: `pg_${page2}` },
            }),
        ).toMatchObject({ ok: true, changed: { marchers: [] } });
        expect(await getCurrentUndoGroup(db)).toBe(cleared);

        // Reverse with no order set: the guessed one, turned round
        await expectSameEdit(
            db,
            ids,
            () => reverseOrder(ids, 17, at, null),
            () =>
                agentCalls("set_marcher_order", {
                    action: "reverse",
                    performers: m(ids),
                    when: { page: `pg_${page2}` },
                }),
        );
    });

    it("refuses while playing, while a move is isolated, and for unknown, locked or moveless performers, writing nothing", async ({
        db,
        marchersAndPages: _,
    }) => {
        resetHistorySteps();
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        await place(db, page2, [{ performer: 1, x_steps: 10, y_steps: 30 }]);
        const when = { page: `pg_${page2}` };
        const calls: [string, Record<string, unknown>][] = [
            ["set_path", { performers: ["m_1"], when, points: POINTS }],
            ["remove_path", { performers: ["m_1"], when }],
            ["set_follow", { performers: ["m_1", "m_2"], when, trail: POINTS }],
            [
                "set_marcher_order",
                { action: "set", performers: ["m_1", "m_2"], when },
            ],
        ];

        useIsPlayingStore.setState({ isPlaying: true });
        for (const [tool, args] of calls)
            expect(await agentCalls(tool, args)).toMatchObject({
                ok: false,
                code: "playing",
            });
        useIsPlayingStore.setState({ isPlaying: false });

        useTimelineSelectionStore.setState({
            isolation: {
                timelineId: 1,
                start: 9,
                end: 17,
                restore: { startBeat: 0, playheadBeat: 0 },
            },
        });
        for (const [tool, args] of calls)
            expect(await agentCalls(tool, args)).toMatchObject({
                ok: false,
                code: "edit_refused",
                param: "when",
            });
        useTimelineSelectionStore.getState().reset();

        for (const [tool, args] of calls)
            expect(
                await agentCalls(tool, {
                    ...args,
                    performers: ["m_1", "m_999"],
                }),
            ).toMatchObject({
                ok: false,
                code: "not_found",
                param: "performers",
                ids: ["m_999"],
            });

        // Equipment stays where it was set down until it is unlocked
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
        for (const [tool, args] of calls)
            expect(
                await agentCalls(tool, {
                    ...args,
                    performers: ["m_1", `m_${item!.marcher_id}`],
                }),
            ).toMatchObject({
                ok: false,
                code: "locked",
                ids: [`m_${item!.marcher_id}`],
            });

        // Home: nobody has a move arriving there to draw a path on
        expect(
            await agentCalls("set_path", {
                performers: ["m_1"],
                when: { page: `pg_${await homeOf(db)}` },
                points: POINTS,
            }),
        ).toMatchObject({
            ok: false,
            code: "edit_refused",
            param: "performers",
            ids: ["m_1"],
        });
        expect(await getCurrentUndoGroup(db)).toBe(afterItem);
    });

    it("dry runs write nothing, and a show changed after the call arrived is refused", async ({
        db,
        marchersAndPages: _,
    }) => {
        resetHistorySteps();
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        await place(db, page2, [{ performer: 1, x_steps: 10, y_steps: 30 }]);
        const group = await getCurrentUndoGroup(db);
        const params = {
            performers: [1],
            when: { page: page2 },
            points: POINTS,
        };
        const dry = await agent(db, setPathCommand, params, true);
        expect(dry.result).toMatchObject({
            ok: true,
            dryRun: true,
            changed: { marchers: [1] },
        });
        expect(isValidResult(dry.result)).toBe(true);
        expect(
            (
                await agent(
                    db,
                    removePathCommand,
                    { performers: [1], when: { page: page2 } },
                    true,
                )
            ).result,
        ).toMatchObject({ ok: true, changed: { marchers: [] } });
        expect(
            (
                await agent(
                    db,
                    setMarcherOrderCommand,
                    {
                        action: "set",
                        performers: [1, 2],
                        when: { page: page2 },
                    },
                    true,
                )
            ).result,
        ).toMatchObject({ ok: true, dryRun: true });
        expect(await getCurrentUndoGroup(db)).toBe(group);

        for (const [command, p] of [
            [setPathCommand, params],
            [
                setMarcherOrderCommand,
                { action: "set", performers: [1, 2], when: { page: page2 } },
            ],
        ] as const) {
            const stale = await command.run(p as never, {
                db,
                surface: "agent",
                dryRun: false,
                committed: () => false,
                revisionAtStart: showRevision() - 1,
            });
            expect(stale).toMatchObject({ ok: false, code: "stale_revision" });
        }
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });
    it("set_follow with Keep end spots follows into the spots the line has, as the Follow tool does", async ({
        db,
        marchersAndPages: _,
    }) => {
        resetHistorySteps();
        await startTimelineResolver(db);
        await registerField(db);
        const page1 = await pageStarting(db, 1);
        const page2 = await pageStarting(db, 9);
        const ids = [1, 2, 3, 4];
        // A line where page 2 starts, and the end spots it has a line further back
        await place(
            db,
            page1,
            ids.map((performer, i) => ({
                performer,
                x_steps: 2 * i,
                y_steps: 20,
            })),
        );
        await place(
            db,
            page2,
            ids.map((performer, i) => ({
                performer,
                x_steps: 2 * i,
                y_steps: 40,
            })),
        );
        const TRAIL = [{ x_steps: 14, y_steps: 30 }];
        const drawn = await penPoints(TRAIL);
        const params = {
            performers: m(ids),
            when: { page: `pg_${page2}` },
            trail: TRAIL,
            ends: "keep",
        };
        const result = await expectSameEdit(
            db,
            ids,
            () => personKeepsEndSpots(db, ids, drawn),
            () => agentCalls("set_follow", params),
        );
        expect(result).toMatchObject({ changed: { marchers: m(ids) } });
        // Everyone ends on the spot they had
        for (const [i, id] of ids.entries())
            expect(positionAt(id, 17)).toEqual(
                Object.values(await pixels(2 * i, 40)) as [number, number],
            );

        // The line follows a trail now: Keep end spots again is refused as Follow refuses it when
        // it opens, not drawn again, and a dry run says the same
        const again = await expectDryRunAgrees(db, setFollowCommand, {
            performers: ids,
            when: { page: page2 },
            trail: [{ x_steps: 20, y_steps: 30 }],
            ends: "keep",
        });
        expect(again).toMatchObject({
            ok: false,
            code: "edit_refused",
            param: "performers",
        });
        expect(
            await expectDryRunAgrees(db, setFollowCommand, {
                performers: ids,
                when: { page: page2 },
                trail: [{ x_steps: 20, y_steps: 30 }],
            }),
        ).toMatchObject(plain(again) as Record<string, unknown>);
    });

    it("set_follow with Keep end spots and no leader leads from the end the tool offers over a move of several pages", async ({
        db,
        marchersAndPages: _,
    }) => {
        resetHistorySteps();
        await startTimelineResolver(db);
        await registerField(db);
        const page2 = await pageStarting(db, 9);
        const ids = [1, 2, 3, 4];
        await place(
            db,
            await homeOf(db),
            ids.map((performer, i) => ({
                performer,
                x_steps: 2 * i,
                y_steps: 20,
            })),
        );
        // One Expert move over pages 1 and 2 in which the line turns round: halfway, where page 2
        // starts, marcher 1 is at the right end instead of the left
        useTimelineSelectionStore.getState().selectRange(1, 17);
        const token = issueContextToken(currentContextSnapshot());
        const moved = await agent(db, placePerformersCommand, {
            positions: ids.map((performer, i) => ({
                performer,
                x_steps: 20 - 6 * i,
                y_steps: 20,
            })),
            when: { context: token },
        });
        expect(moved.result.ok, JSON.stringify(moved.result)).toBe(true);
        await timelineResolverSettled();
        useTimelineSelectionStore.getState().reset();
        expect(
            (await db.select().from(schema.timelines).all()).map(
                (t) => `${t.start_beat}-${t.end_beat}`,
            ),
        ).toContain("1-17");

        const TRAIL = [{ x_steps: 10, y_steps: 26 }];
        const drawn = await penPoints(TRAIL);
        let offered: { offeredAtStartFlag: number; grabbed: number } | null =
            null;
        await expectSameEdit(
            db,
            ids,
            async () => {
                offered = await personKeepsEndSpots(db, ids, drawn);
            },
            () =>
                agentCalls("set_follow", {
                    performers: m(ids),
                    when: { page: `pg_${page2}` },
                    trail: TRAIL,
                    ends: "keep",
                }),
        );
        // The end offered at the move's start isn't the one at the start flag: the test tells them
        // apart
        expect(offered!.grabbed).not.toBe(offered!.offeredAtStartFlag);
    });

    it("set_follow refuses Keep end spots when the line isn't in one move at the page's end, and its refusals name their parameter", async ({
        db,
        marchersAndPages: _,
    }) => {
        resetHistorySteps();
        await startTimelineResolver(db);
        await registerField(db);
        const page1 = await pageStarting(db, 1);
        const page2 = await pageStarting(db, 9);
        const ids = [1, 2, 3, 4];
        await place(
            db,
            page1,
            ids.map((performer, i) => ({
                performer,
                x_steps: 2 * i,
                y_steps: 20,
            })),
        );
        // Marcher 4 is in a move of its own over page 2: no move holds the whole line, so Follow
        // offers no end spots
        await place(
            db,
            page2,
            ids.map((performer, i) => ({
                performer,
                x_steps: 2 * i,
                y_steps: 40,
            })),
        );
        await takeOver(db, 4, 9, 17, [3, 3]);
        await timelineResolverSettled();
        personOnPage2();
        expect(
            await openFollowTool(resolver(), ids, await drills(db), 17),
        ).toBeNull();
        expect(usePathPenStore.getState().session!.follow!.keep).toBeNull();
        clearPath();
        useTimelineSelectionStore.getState().reset();
        const when = { page: page2 };
        const TRAIL = [{ x_steps: 14, y_steps: 30 }];
        expect(
            await expectDryRunAgrees(db, setFollowCommand, {
                performers: ids,
                when,
                trail: TRAIL,
                ends: "keep",
            }),
        ).toMatchObject({ ok: false, code: "edit_refused", param: "ends" });
        await performUndo(db);
        await timelineResolverSettled();

        // From trail: a dry run says what the write says, for a trail that is kept and for each
        // refusal, named by the parameter it comes from
        expect(
            await expectDryRunAgrees(db, setFollowCommand, {
                performers: ids,
                when,
                trail: TRAIL,
                leader: 4,
            }),
        ).toMatchObject({ ok: true, changed: { marchers: ids } });
        expect(
            await expectDryRunAgrees(db, setFollowCommand, {
                performers: ids,
                when,
                // Where the leader already stands: nothing to walk
                trail: [{ x_steps: 6, y_steps: 20 }],
                leader: 4,
            }),
        ).toMatchObject({ ok: false, code: "edit_refused", param: "trail" });
        expect(
            await expectDryRunAgrees(db, setFollowCommand, {
                performers: ids,
                when,
                trail: [{ x_steps: 8, y_steps: 20 }],
                leader: 4,
                spacing_steps: 50,
            }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "spacing_steps",
        });
        expect(
            await expectDryRunAgrees(db, setFollowCommand, {
                performers: ids,
                when,
                trail: TRAIL,
                leader: 2,
            }),
        ).toMatchObject({ ok: false, code: "edit_refused", param: "leader" });
    });

    it("a context with nothing selected is refused by every path tool, and Home is beat 0", async ({
        db,
        marchersAndPages: _,
    }) => {
        resetHistorySteps();
        await startTimelineResolver(db);
        await registerField(db);
        const page2 = await pageStarting(db, 9);
        const ids = [1, 2, 3];
        await place(
            db,
            page2,
            ids.map((performer, i) => ({
                performer,
                x_steps: 2 * i,
                y_steps: 20,
            })),
        );
        const group = await getCurrentUndoGroup(db);
        // The show the agent reads, before it reads the person's context
        if (!openShow()) showOpened("Show");
        useTimelineSelectionStore.getState().selectNothing();
        const none = { context: issueContextToken(currentContextSnapshot()) };
        const refusals = [];
        for (const [tool, args] of [
            ["set_path", { performers: m(ids), points: POINTS }],
            ["remove_path", { performers: m(ids) }],
            ["set_follow", { performers: m(ids), trail: POINTS }],
            ["set_marcher_order", { action: "set", performers: m(ids) }],
        ] as const) {
            const result = await agentCalls(tool, { ...args, when: none });
            expect(result, tool).toMatchObject({
                ok: false,
                code: "edit_refused",
            });
            refusals.push(result.reason);
        }
        // The same words from each: there's no page, not that Home has no counts
        expect(new Set(refusals).size).toBe(1);
        expect(await getCurrentUndoGroup(db)).toBe(group);

        // Home, by its page or by a context, is said about beat 0
        const orderAtHome = async (when: Record<string, unknown>) => {
            const result = await agentCalls("set_marcher_order", {
                action: "set",
                performers: m([3, 1, 2]),
                when,
            });
            expect(result.ok, JSON.stringify(result)).toBe(true);
            const forms = (await readOrderForms(db, ids)).map((f) =>
                JSON.stringify(f),
            );
            await performUndo(db);
            await timelineResolverSettled();
            return forms;
        };
        const byPage = await orderAtHome({ page: `pg_${await homeOf(db)}` });
        useTimelineSelectionStore.getState().selectHome();
        const byContext = await orderAtHome({
            context: issueContextToken(currentContextSnapshot()),
        });
        expect(byContext).toEqual(byPage);
        expect(byPage.length).toBeGreaterThan(0);
    });

    it("set_path refuses a marcher taken over at its move's start by the performers that named it, in a dry run too, and drawing a loose group path again changes nothing", async ({
        db,
        marchersAndPages: _,
    }) => {
        resetHistorySteps();
        await startTimelineResolver(db);
        const page2 = await pageStarting(db, 9);
        const ids = [1, 2, 3];
        await place(
            db,
            page2,
            ids.map((performer, i) => ({
                performer,
                x_steps: 10 + 2 * i,
                y_steps: 30,
            })),
        );

        // Each on their own copy, then the same again: no step, no new routes
        expect(
            await agentCalls("set_path", {
                performers: m(ids),
                when: { page: `pg_${page2}` },
                points: POINTS,
            }),
        ).toMatchObject({ ok: true, changed: { marchers: m(ids) } });
        const group = await getCurrentUndoGroup(db);
        const before = await pathState(db, ids);
        for (const dryRun of [true, false])
            expect(
                (
                    await agent(
                        db,
                        setPathCommand,
                        {
                            performers: ids,
                            when: { page: page2 },
                            points: POINTS,
                        },
                        dryRun,
                    )
                ).result,
            ).toMatchObject({ ok: true, changed: { marchers: [] } });
        expect(await getCurrentUndoGroup(db)).toBe(group);
        expect(await pathState(db, ids)).toEqual(before);
        await performUndo(db);
        await timelineResolverSettled();

        // Marcher 1 taken over from page 2's start to its third count
        await takeOver(db, 1, 9, 12, [3, 3]);
        await timelineResolverSettled();
        expect(
            await expectDryRunAgrees(db, setPathCommand, {
                performers: [1],
                when: { page: page2 },
                points: POINTS,
            }),
        ).toMatchObject({
            ok: false,
            code: "edit_refused",
            param: "performers",
            ids: [1],
        });
    });

    it("remove_path and set_follow are refused in Preview and when the show changed after the call arrived", async ({
        db,
        marchersAndPages: _,
    }) => {
        resetHistorySteps();
        await startTimelineResolver(db);
        await registerField(db);
        const page1 = await pageStarting(db, 1);
        const page2 = await pageStarting(db, 9);
        const ids = [1, 2, 3, 4];
        await place(
            db,
            page1,
            ids.map((performer, i) => ({
                performer,
                x_steps: 2 * i,
                y_steps: 20,
            })),
        );
        await place(db, page2, [{ performer: 1, x_steps: 10, y_steps: 30 }]);
        const drawn = await agent(db, setPathCommand, {
            performers: [1],
            when: { page: page2 },
            points: POINTS,
        });
        expect(drawn.result.ok).toBe(true);
        await timelineResolverSettled();
        const group = await getCurrentUndoGroup(db);
        const calls = [
            [removePathCommand, { performers: [1], when: { page: page2 } }],
            [
                setFollowCommand,
                {
                    performers: [2, 3, 4],
                    when: { page: page2 },
                    trail: [{ x_steps: 20, y_steps: 20 }],
                },
            ],
        ] as const;

        usePreviewModeStore.setState({ isPreview: true });
        for (const [command, p] of calls)
            expect((await agent(db, command, p)).result).toMatchObject({
                ok: false,
                code: "read_only_view",
            });
        usePreviewModeStore.setState({ isPreview: false });

        for (const [command, p] of calls) {
            const stale = await command.run(p as never, {
                db,
                surface: "agent",
                dryRun: false,
                committed: () => false,
                revisionAtStart: showRevision() - 1,
            });
            expect(stale).toMatchObject({ ok: false, code: "stale_revision" });
        }
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });
});
