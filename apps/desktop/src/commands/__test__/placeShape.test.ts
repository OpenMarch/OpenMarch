/* eslint-disable max-lines-per-function */
import { afterEach, expect } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import {
    getCurrentUndoGroup,
    performRedo,
    performUndo,
} from "@/db-functions/history";
import { resetHistorySteps } from "@/db-functions/historySteps";
import { createItems } from "@/db-functions/items";
import { setLocked } from "@/db-functions/lockedItems";
import { getMarcherRowsIncludingItems } from "@/db-functions/marcher";
import {
    readAllShapeRecipes,
    type StoredShapeRecipe,
} from "@/db-functions/shapeRecipes";
import { dbMarcherToMarcher } from "@/global/classes/Marcher";
import { queryClient } from "@/global/queryClient";
import { fieldPropertiesQueryOptions } from "@/hooks/queries/useFieldProperties";
import { allAgentTools } from "@/agents/agentTools";
import { openShow, showClosed, showOpened } from "@/agents/openShow";
import { runAgentCall } from "@/agents/runAgentCall";
import { showRevision } from "@/agents/showRevision";
import {
    currentContextSnapshot,
    issueContextToken,
} from "@/agents/contextToken";
import { holdFromPreviousPage } from "@/db-functions/timelineHoldFromPrevious";
import { moveMarchersInTarget } from "@/db-functions/timelineMoves";
import { useBasicLocksStore } from "@/timeline/basicLocks";
import { usePlacedBoxStore } from "@/shapes/placed/placedBoxStore";
import type { PageBox } from "@/stores/TimelineSelectionStore";
import { useEditorModeStore } from "@/stores/EditorModeStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { readShowTiming } from "@/timeline/showTiming";
import { pageFlags } from "@/timeline/timelinePlayhead";
import {
    startTimelineResolver,
    stopTimelineResolver,
    timelineResolverSettled,
    useTimelineResolverStore,
} from "@/timeline/timelineStore";
import { arcTool } from "@/shapes/arc/arcTool";
import { NEW_SHAPE_ORDER, orderFields } from "@/shapes/assign";
import { boxTool } from "@/shapes/box/boxTool";
import type { BoxParams } from "@/shapes/box/boxGeometry";
import { circleTool } from "@/shapes/circle/circleTool";
import type { CircleParams } from "@/shapes/circle/circleGeometry";
import { isClosed, type LineParams } from "@/shapes/line/lineGeometry";
import { lineTool } from "@/shapes/line/lineTool";
import {
    marchersOnField,
    shapeContextFor,
} from "@/shapes/field/shapeFieldContext";
import { currentShapeField, setShapeField } from "@/shapes/field/shapeField";
import { toolEnvFor } from "@/shapes/tool/toolEnv";
import type { AnyToolKind, ToolEnv } from "@/shapes/tool/toolKind";
import {
    openTool,
    pointerMove,
    press,
    release,
    setOrder,
    type ToolState,
} from "@/shapes/tool/toolMachine";
import { groupMarchers } from "@/shapes/placed/groupMarchers";
import { placeShape } from "@/shapes/tool/useShapeToolActions";
import type { XY } from "@/shapes/types";
import { placeShapeCommand } from "../placeShape";
import { runCommand } from "../runCommand";
import { isValidResult } from "../result";

/**
 * Place a shape as an agent calls it (fork #1600, shapes step 1), and the person's Place of the
 * same shape on the same show for parity. The show is `marchersAndPages`: Home and pages 1 to 6
 * of 8 counts each; page 2's box is beats 9 to 17. Marchers 25 to 40 are the Mellophones.
 */

afterEach(() => {
    stopTimelineResolver();
    showClosed();
    setShapeField(null);
    useBasicLocksStore.setState({ boxes: [], locked: new Map() });
    useTimelineSelectionStore.getState().reset();
    useEditorModeStore.setState({ mode: "expert" });
    // What the person's field shows of placed shapes: the agent's checks never read it
    usePlacedBoxStore.setState({ recipes: [], ends: new Map() });
});

const IDS = [1, 2, 3, 4, 5, 6];

const positionAt = (marcherId: number, beat: number) =>
    useTimelineResolverStore.getState().resolver!.positionAt(marcherId, beat);

const pageAt = async (db: DbConnection, start: number) =>
    pageFlags((await readShowTiming(db)).pages).find(
        (f) => f.range?.start === start,
    )!.page.id;

const page2Of = (db: DbConnection) => pageAt(db, 9);

/** Home, the starting positions: the page with no counts before it */
const homeOf = async (db: DbConnection) =>
    pageFlags((await readShowTiming(db)).pages).find((f) => !f.range)!.page.id;

const fieldProperties = () =>
    queryClient.fetchQuery(fieldPropertiesQueryOptions());

const call = (tool: string, args: unknown) => ({
    callId: "c1",
    tool,
    args,
    client: "Test Agent",
});

/** Runs `place_shape` through the agent boundary: typed ids in, typed ids out */
async function agentPlaces(args: Record<string, unknown>) {
    // The show stays open between calls, so a context token read from it stays good
    const show = openShow() ?? showOpened("Show");
    const tools = new Map(allAgentTools().map((t) => [t.listing.name, t]));
    return (
        await runAgentCall(
            call("place_shape", { show: show.id, ...args }),
            tools,
            new AbortController().signal,
        )
    ).result as Record<string, unknown>;
}

/** The command's own result, integers inside */
const agent = (db: DbConnection, params: unknown, dryRun = false) =>
    runCommand(placeShapeCommand, params, { surface: "agent", db, dryRun });

/** Every marcher's spot at the end of page 2 */
const spotsAt17 = (ids: readonly number[]) =>
    ids.map((id) => positionAt(id, 17));

/** A recipe as compared: no row ids, members by marcher, numbers rounded */
const comparable = (recipes: readonly StoredShapeRecipe[]) =>
    JSON.parse(
        JSON.stringify(
            recipes.map(({ id: _, timelineId: __, members, ...recipe }) => ({
                ...recipe,
                members: [...members].sort((a, b) => a.marcherId - b.marcherId),
            })),
        ),
        (_key, value: unknown) =>
            typeof value === "number" ? Math.round(value * 1e6) / 1e6 : value,
    ) as unknown;

/**
 * The person's field, as the three.js field registers it: its properties, the show's marchers and
 * where they're drawn (at the playhead, the end of page 2)
 */
async function registerField(db: DbConnection) {
    const field = await fieldProperties();
    const marchers = (await getMarcherRowsIncludingItems({ db })).map(
        dbMarcherToMarcher,
    );
    setShapeField({
        fieldProperties: () => field,
        zoom: () => 1,
        marchers: () => marchers,
        drawn: (ids) =>
            new Map(
                ids.map((id) => {
                    const [x, y] = positionAt(id, 17);
                    return [id, { x, y }];
                }),
            ),
    });
    return field;
}

/** The person draws a shape with a drag on the field, as the open tool takes one */
function drawnByPerson(
    kind: AnyToolKind,
    ids: readonly number[],
    from: XY,
    to: XY,
    stepPx: number,
): ToolState {
    const half = stepPx / 2;
    const env: ToolEnv = {
        stepPx,
        snap: true,
        constrain: false,
        gridSnap: (p) => ({
            x: Math.round(p.x / half) * half,
            y: Math.round(p.y / half) * half,
        }),
        hitRadius: 3,
    };
    const field = currentShapeField()!;
    const ctx = shapeContextFor(field);
    let tool = openTool(kind, marchersOnField(field, ids));
    tool = press(tool, from, env);
    tool = pointerMove(tool, to, env);
    return release(tool, ctx);
}

/** A point in pixels as steps from the center front, as an agent gives it */
const stepsOf = (
    field: Awaited<ReturnType<typeof fieldProperties>>,
    p: XY,
) => ({
    x_steps: (p.x - field.centerFrontPoint.xPixels) / field.pixelsPerStep,
    y_steps: (field.centerFrontPoint.yPixels - p.y) / field.pixelsPerStep,
});

describeDbTests("place_shape", (it) => {
    it("places a circle where an agent says, as one undo step the person can edit like their own", async ({
        db,
        marchersAndPages: _,
    }) => {
        resetHistorySteps();
        await startTimelineResolver(db);
        const page2 = await page2Of(db);
        const field = await fieldProperties();
        const before = spotsAt17(IDS);
        const group = await getCurrentUndoGroup(db);

        const result = await agentPlaces({
            performers: IDS.map((id) => `m_${id}`),
            when: { page: `pg_${page2}` },
            shape: {
                kind: "circle",
                center: { x_steps: 0, y_steps: 40 },
                radius_steps: 6,
            },
        });
        expect(result).toMatchObject({
            ok: true,
            summary: "Placed 6 marchers in a circle.",
            target: { page: `pg_${page2}`, start_beat: 9, end_beat: 17 },
            changed: { marchers: IDS.map((id) => `m_${id}`) },
        });
        const recipes = await readAllShapeRecipes(db);
        expect(recipes).toHaveLength(1);
        expect((result.changed as { shapes: string[] }).shapes).toEqual([
            `sh_${recipes[0]!.id}`,
        ]);
        expect(recipes[0]).toMatchObject({
            kind: "circle",
            kindVersion: 2,
            // A new shape starts on `NEW_SHAPE_ORDER` (Best fit), as it does from the tool
            orderMode: orderFields(NEW_SHAPE_ORDER).orderMode,
            params: { spots: 6 },
        });
        expect(recipes[0]!.members.map((m) => m.marcherId).sort()).toEqual(IDS);
        // Exactly one step, and every marcher 6 steps from the center
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);
        await timelineResolverSettled();
        const center = {
            x: field.centerFrontPoint.xPixels,
            y: field.centerFrontPoint.yPixels - 40 * field.pixelsPerStep,
        };
        for (const [x, y] of spotsAt17(IDS))
            expect(Math.hypot(x - center.x, y - center.y)).toBeCloseTo(
                6 * field.pixelsPerStep,
            );
        // The person's own timeline never moved
        expect(useTimelineSelectionStore.getState().selection.kind).not.toBe(
            "range",
        );

        await performUndo(db);
        await timelineResolverSettled();
        expect(spotsAt17(IDS)).toEqual(before);
        expect(await readAllShapeRecipes(db)).toEqual([]);
    });

    it("the person's Place of a drawn circle and an agent's place_shape write the same spots and recipe", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await page2Of(db);
        const field = await registerField(db);
        const everyone = useTimelineResolverStore
            .getState()
            .resolver!.marcherIds();
        const before = spotsAt17(everyone);
        const step = field.pixelsPerStep;
        const centerFront = field.centerFrontPoint;

        // The person: page 2 selected, a circle dragged out on the field, Place
        useTimelineSelectionStore.getState().selectRange(9, 17);
        const tool = drawnByPerson(
            circleTool,
            IDS,
            {
                x: centerFront.xPixels + 8 * step,
                y: centerFront.yPixels - 30 * step,
            },
            {
                x: centerFront.xPixels + 13 * step,
                y: centerFront.yPixels - 31 * step,
            },
            step,
        );
        expect(tool.params).not.toBeNull();
        expect(await placeShape(tool, new QueryClient())).toBe(true);
        await timelineResolverSettled();
        const byPerson = spotsAt17(everyone);
        const personRecipe = comparable(await readAllShapeRecipes(db));
        expect(byPerson).not.toEqual(before);

        await performUndo(db);
        await timelineResolverSettled();
        expect(spotsAt17(everyone)).toEqual(before);

        // The agent: the same circle in steps, with the person's timeline somewhere else
        useTimelineSelectionStore.getState().reset();
        const drawn = tool.params as CircleParams;
        const result = await agentPlaces({
            performers: IDS.map((id) => `m_${id}`),
            when: { page: `pg_${page2}` },
            shape: {
                kind: "circle",
                center: stepsOf(field, drawn.center),
                spacing_steps: drawn.interval / step,
            },
        });
        expect(result).toMatchObject({ ok: true });
        await timelineResolverSettled();
        const byAgent = spotsAt17(everyone);
        byAgent.forEach(([x, y], i) => {
            expect(x).toBeCloseTo(byPerson[i]![0], 6);
            expect(y).toBeCloseTo(byPerson[i]![1], 6);
        });
        expect(comparable(await readAllShapeRecipes(db))).toEqual(personRecipe);
    });

    it("the person's Place of a drawn box and an agent's place_shape write the same spots and recipe", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await page2Of(db);
        const field = await registerField(db);
        const ids = [1, 2, 3, 4, 5, 6, 7];
        const everyone = useTimelineResolverStore
            .getState()
            .resolver!.marcherIds();
        const step = field.pixelsPerStep;
        const centerFront = field.centerFrontPoint;

        useTimelineSelectionStore.getState().selectRange(9, 17);
        const tool = drawnByPerson(
            boxTool,
            ids,
            {
                x: centerFront.xPixels - 4 * step,
                y: centerFront.yPixels - 30 * step,
            },
            {
                x: centerFront.xPixels + 4 * step,
                y: centerFront.yPixels - 34 * step,
            },
            step,
        );
        expect(tool.params).not.toBeNull();
        expect(await placeShape(tool, new QueryClient())).toBe(true);
        await timelineResolverSettled();
        const byPerson = spotsAt17(everyone);
        const personRecipe = comparable(await readAllShapeRecipes(db));
        await performUndo(db);
        await timelineResolverSettled();

        useTimelineSelectionStore.getState().reset();
        const drawn = tool.params as BoxParams;
        const result = await agentPlaces({
            performers: ids.map((id) => `m_${id}`),
            when: { page: `pg_${page2}` },
            shape: {
                kind: "box",
                center: stepsOf(field, drawn.center),
                columns: drawn.files,
                spacing_steps: drawn.across / step,
                depth_steps: drawn.deep / step,
            },
        });
        expect(result).toMatchObject({ ok: true });
        await timelineResolverSettled();
        const byAgent = spotsAt17(everyone);
        byAgent.forEach(([x, y], i) => {
            expect(x).toBeCloseTo(byPerson[i]![0], 6);
            expect(y).toBeCloseTo(byPerson[i]![1], 6);
        });
        expect(comparable(await readAllShapeRecipes(db))).toEqual(personRecipe);
    });

    it("places a whole section in a box, with rows checked against the count", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await page2Of(db);
        const mellophones = Array.from({ length: 16 }, (_, i) => 25 + i);
        const group = await getCurrentUndoGroup(db);
        expect(
            await agentPlaces({
                performers: { section: "Mellophone" },
                when: { page: `pg_${page2}` },
                shape: {
                    kind: "box",
                    center: { x_steps: -20, y_steps: 30 },
                    columns: 4,
                    rows: 5,
                },
            }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "shape.rows",
        });
        expect(
            await agentPlaces({
                performers: { section: "Sousaphone" },
                when: { page: `pg_${page2}` },
                shape: { kind: "box", center: { x_steps: 0, y_steps: 30 } },
            }),
        ).toMatchObject({
            ok: false,
            code: "not_found",
            param: "performers.section",
        });
        expect(await getCurrentUndoGroup(db)).toBe(group);

        const placed = await agentPlaces({
            performers: { section: "Mellophone" },
            when: { page: `pg_${page2}` },
            shape: {
                kind: "box",
                center: { x_steps: -20, y_steps: 30 },
                columns: 4,
                rows: 4,
                rotation_degrees: 90,
            },
        });
        expect(placed).toMatchObject({
            ok: true,
            summary: "Placed 16 marchers in a box.",
            changed: { marchers: mellophones.map((id) => `m_${id}`) },
        });
        const [recipe] = await readAllShapeRecipes(db);
        // The box's recipes are the block kind's (ADR 0006)
        expect(recipe).toMatchObject({
            kind: "block",
            params: { files: 4, spots: 16, rotation: Math.PI / 2 },
        });

        // Placing it again changes nothing and costs no step
        const after = await getCurrentUndoGroup(db);
        expect(
            await agentPlaces({
                performers: { section: "Mellophone" },
                when: { page: `pg_${page2}` },
                shape: {
                    kind: "box",
                    center: { x_steps: -20, y_steps: 30 },
                    columns: 4,
                    rotation_degrees: 90,
                },
            }),
        ).toMatchObject({
            ok: true,
            summary:
                "These marchers already stand in this shape here, so nothing changed.",
            changed: { marchers: [] },
        });
        expect(await getCurrentUndoGroup(db)).toBe(after);
    });

    it("sizes a section's shape for its unlocked marchers, and refuses a section that is all locked", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await page2Of(db);
        const mellophones = Array.from({ length: 16 }, (_, i) => 25 + i);
        const box = {
            performers: { section: "Mellophone" },
            when: { page: `pg_${page2}` },
            shape: { kind: "box", center: { x_steps: -20, y_steps: 30 } },
        };
        await setLocked({ db, marcherIds: [25, 26, 27, 28], locked: true });
        const lockedAt = spotsAt17([25, 26, 27, 28]);
        expect(await agentPlaces(box)).toMatchObject({
            ok: true,
            summary: "Placed 12 marchers in a box.",
            changed: { marchers: mellophones.slice(4).map((id) => `m_${id}`) },
        });
        const [recipe] = await readAllShapeRecipes(db);
        expect(recipe).toMatchObject({ params: { spots: 12 } });
        expect(recipe!.members).toHaveLength(12);
        await timelineResolverSettled();
        expect(spotsAt17([25, 26, 27, 28])).toEqual(lockedAt);

        await setLocked({ db, marcherIds: mellophones, locked: true });
        expect(await agentPlaces(box)).toMatchObject({
            ok: false,
            code: "locked",
            param: "performers.section",
        });
    });

    it("the same call twice in a row changes nothing the second time: no step, no second recipe", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await page2Of(db);
        const args = {
            performers: IDS.map((id) => `m_${id}`),
            when: { page: `pg_${page2}` },
            shape: {
                kind: "circle",
                center: { x_steps: 10, y_steps: 35 },
                spacing_steps: 3,
            },
        };
        const group = await getCurrentUndoGroup(db);
        // Back to back: nothing between the two calls reads the show or waits for the field
        const first = await agentPlaces(args);
        const again = await agentPlaces(args);
        expect(first).toMatchObject({ ok: true });
        expect(again).toMatchObject({
            ok: true,
            summary:
                "These marchers already stand in this shape here, so nothing changed.",
            changed: { marchers: [] },
        });
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);
        expect(await readAllShapeRecipes(db)).toHaveLength(1);
        // A dry run of it says the same, rather than what it would place
        const dry = await agent(
            db,
            { ...args, performers: IDS, when: { page: page2 } },
            true,
        );
        expect(dry.result).toMatchObject({
            ok: true,
            summary:
                "These marchers already stand in this shape here, so nothing changed.",
            changed: { marchers: [] },
        });
    });

    it("names marchers with big steps and spots off the field in warnings, by id", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await page2Of(db);
        const field = await fieldProperties();
        // Far past the side 2 end of the field: everyone walks too far, and stands off it
        const offX =
            (field.width - field.centerFrontPoint.xPixels) /
                field.pixelsPerStep +
            20;
        const result = await agentPlaces({
            performers: IDS.map((id) => `m_${id}`),
            when: { page: `pg_${page2}` },
            shape: {
                kind: "circle",
                center: { x_steps: offX, y_steps: 20 },
                spacing_steps: 2,
            },
        });
        expect(result).toMatchObject({ ok: true });
        const warnings = result.warnings as {
            code: string;
            ids: string[];
            message: string;
        }[];
        const codes = warnings.map((w) => w.code);
        expect(codes).toContain("off_field");
        expect(codes).toContain("big_steps");
        for (const warning of warnings) {
            expect(warning.message).not.toBe("");
            expect(warning.ids.length).toBeGreaterThan(0);
            for (const id of warning.ids) expect(id).toMatch(/^m_\d+$/);
        }
    });

    it("refuses bare numbers, unknown and locked performers, both sizes, and isolation, writing nothing", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await page2Of(db);
        const group = await getCurrentUndoGroup(db);
        const circle = {
            kind: "circle",
            center: { x_steps: 0, y_steps: 30 },
        };
        expect(
            await agentPlaces({
                performers: [1, 2],
                when: { page: `pg_${page2}` },
                shape: circle,
            }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "performers.0",
        });
        expect(
            await agentPlaces({
                performers: ["m_1", "m_9999"],
                when: { page: `pg_${page2}` },
                shape: circle,
            }),
        ).toMatchObject({
            ok: false,
            code: "not_found",
            param: "performers",
            ids: ["m_9999"],
        });
        expect(
            await agentPlaces({
                performers: ["m_1", "m_2"],
                when: { page: `pg_${page2}` },
                shape: { ...circle, radius_steps: 4, spacing_steps: 2 },
            }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "shape.radius_steps",
        });
        expect(
            await agentPlaces({
                performers: ["m_1", "m_2"],
                when: { page: 2 },
                shape: circle,
            }),
        ).toMatchObject({ ok: false, code: "invalid_params" });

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
            await agentPlaces({
                performers: ["m_1", `m_${item!.marcher_id}`],
                when: { page: `pg_${page2}` },
                shape: circle,
            }),
        ).toMatchObject({
            ok: false,
            code: "locked",
            param: "performers",
            ids: [`m_${item!.marcher_id}`],
        });

        useTimelineSelectionStore.setState({
            isolation: {
                timelineId: 1,
                start: 9,
                end: 17,
                restore: { startBeat: 0, playheadBeat: 0 },
            },
        });
        expect(
            await agentPlaces({
                performers: ["m_1", "m_2"],
                when: { page: `pg_${page2}` },
                shape: circle,
            }),
        ).toMatchObject({ ok: false, code: "edit_refused", param: "when" });
        expect(afterItem).toBeGreaterThan(group);
        expect(await getCurrentUndoGroup(db)).toBe(afterItem);
    });

    it("in Basic, names the marchers it left where they are, and refuses when that's everyone", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await page2Of(db);
        useEditorModeStore.setState({ mode: "basic" });
        useBasicLocksStore.setState({
            boxes: [{ start: 9, end: 17 } as PageBox],
            locked: new Map([[0, new Map([[1, "shape" as never]])]]),
        });
        const circle = {
            kind: "circle",
            center: { x_steps: 0, y_steps: 30 },
            spacing_steps: 3,
        };
        const group = await getCurrentUndoGroup(db);
        expect(
            await agentPlaces({
                performers: ["m_1"],
                when: { page: `pg_${page2}` },
                shape: circle,
            }),
        ).toMatchObject({
            ok: false,
            code: "edit_refused",
            param: "performers",
            ids: ["m_1"],
        });
        expect(await getCurrentUndoGroup(db)).toBe(group);
        const before1 = positionAt(1, 17);

        const partial = await agentPlaces({
            performers: ["m_1", "m_2", "m_3", "m_4"],
            when: { page: `pg_${page2}` },
            shape: circle,
        });
        expect(partial).toMatchObject({ ok: true });
        const warnings = partial.warnings as { code: string; ids: string[] }[];
        expect(warnings[0]).toMatchObject({
            code: "expert_moves_here",
            ids: ["m_1"],
        });
        // The shape's own checks are about the marchers that move
        for (const warning of warnings.slice(1))
            expect(warning.ids).not.toContain("m_1");
        expect(
            (partial.changed as { marchers: string[] }).marchers,
        ).not.toContain("m_1");
        await timelineResolverSettled();
        expect(positionAt(1, 17)).toEqual(before1);

        // The same call twice, back to back: m_1 still can't move, and the rest already stand
        // in the circle the second time, so nothing is written
        const placed = await getCurrentUndoGroup(db);
        const args = {
            performers: ["m_1", "m_2", "m_3", "m_4"],
            when: { page: `pg_${page2}` },
            shape: circle,
        };
        const first = await agentPlaces({
            ...args,
            shape: { ...circle, center: { x_steps: 8, y_steps: 30 } },
        });
        const again = await agentPlaces({
            ...args,
            shape: { ...circle, center: { x_steps: 8, y_steps: 30 } },
        });
        expect(first).toMatchObject({ ok: true });
        expect(again).toMatchObject({
            ok: true,
            summary:
                "These marchers already stand in this shape here, so nothing changed.",
            changed: { marchers: [] },
        });
        expect(await getCurrentUndoGroup(db)).toBe(placed + 1);
        // No second copy of the circle's recipe
        const params = (await readAllShapeRecipes(db)).map((r) =>
            JSON.stringify(r.params),
        );
        expect(new Set(params).size).toBe(params.length);
    });

    it("places at Home, and where the person's time selection is through a context token", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const field = await fieldProperties();
        const home = await homeOf(db);
        const circle = {
            kind: "circle",
            center: { x_steps: -10, y_steps: 25 },
            radius_steps: 5,
        };
        const atHome = await agentPlaces({
            performers: IDS.map((id) => `m_${id}`),
            when: { page: `pg_${home}` },
            shape: circle,
        });
        expect(atHome).toMatchObject({
            ok: true,
            target: { page: `pg_${home}` },
            changed: { marchers: IDS.map((id) => `m_${id}`) },
        });
        await timelineResolverSettled();
        const center = {
            x: field.centerFrontPoint.xPixels - 10 * field.pixelsPerStep,
            y: field.centerFrontPoint.yPixels - 25 * field.pixelsPerStep,
        };
        for (const id of IDS) {
            const [x, y] = positionAt(id, 0);
            expect(Math.hypot(x - center.x, y - center.y)).toBeCloseTo(
                5 * field.pixelsPerStep,
            );
        }

        // The person's selection, page 2, as get_context hands it out
        const page2 = await page2Of(db);
        expect(openShow()).not.toBeNull();
        useTimelineSelectionStore.getState().selectRange(9, 17);
        const token = issueContextToken(currentContextSnapshot());
        expect(
            await agentPlaces({
                performers: ["m_7", "m_8", "m_9"],
                when: { context: token },
                shape: { kind: "box", center: { x_steps: 20, y_steps: 30 } },
            }),
        ).toMatchObject({
            ok: true,
            target: { page: `pg_${page2}`, start_beat: 9, end_beat: 17 },
            changed: { marchers: ["m_7", "m_8", "m_9"] },
        });

        // The person moved on since: refused, saying what they have now, writing nothing
        const group = await getCurrentUndoGroup(db);
        const recipes = (await readAllShapeRecipes(db)).length;
        useTimelineSelectionStore.getState().selectHome();
        expect(
            await agentPlaces({
                performers: ["m_10", "m_11"],
                when: { context: token },
                shape: { kind: "box", center: { x_steps: 30, y_steps: 30 } },
            }),
        ).toMatchObject({
            ok: false,
            code: "context_changed",
            param: "when",
            current: { time: { kind: "home" } },
        });
        // Nothing selected: nowhere to place, so nothing is written
        useTimelineSelectionStore.getState().selectNothing();
        expect(
            await agentPlaces({
                performers: ["m_10", "m_11"],
                when: {
                    context: issueContextToken(currentContextSnapshot()),
                },
                shape: { kind: "box", center: { x_steps: 30, y_steps: 30 } },
            }),
        ).toMatchObject({ ok: false });
        expect(await getCurrentUndoGroup(db)).toBe(group);
        expect(await readAllShapeRecipes(db)).toHaveLength(recipes);
    });

    it("sizes a box from rows alone, and refuses rows or columns the count can't make", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await page2Of(db);
        const group = await getCurrentUndoGroup(db);
        const box = { kind: "box", center: { x_steps: -20, y_steps: 30 } };
        // Five rows of 16: four columns make four rows, not five
        expect(
            await agentPlaces({
                performers: { section: "Mellophone" },
                when: { page: `pg_${page2}` },
                shape: { ...box, rows: 5 },
            }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "shape.rows",
            expected: "rows that 16 performers fill, front to back",
        });
        // More columns than performers
        expect(
            await agentPlaces({
                performers: IDS.map((id) => `m_${id}`),
                when: { page: `pg_${page2}` },
                shape: { ...box, columns: 7 },
            }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "shape.columns",
            expected: "at most 6, the number of performers",
        });
        expect(await getCurrentUndoGroup(db)).toBe(group);

        expect(
            await agentPlaces({
                performers: { section: "Mellophone" },
                when: { page: `pg_${page2}` },
                shape: { ...box, rows: 2 },
            }),
        ).toMatchObject({ ok: true, summary: "Placed 16 marchers in a box." });
        const [recipe] = await readAllShapeRecipes(db);
        // Two rows of 16 are eight columns
        expect(recipe).toMatchObject({
            kind: "block",
            params: { files: 8, spots: 16 },
        });
    });

    it("a section that isn't a section name is refused as itself, never as a marcher id", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await page2Of(db);
        const refused = await agentPlaces({
            performers: { section: 123 },
            when: { page: `pg_${page2}` },
            shape: { kind: "circle", center: { x_steps: 0, y_steps: 30 } },
        });
        // Zod can't tell which form was meant: the whole parameter, with its forms
        expect(refused).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "performers",
            expected: "one of the forms the schema lists",
        });
        const empty = await agentPlaces({
            performers: { section: "" },
            when: { page: `pg_${page2}` },
            shape: { kind: "circle", center: { x_steps: 0, y_steps: 30 } },
        });
        expect(empty).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "performers.section",
            expected: "at least 1",
        });
        for (const result of [refused, empty])
            expect(JSON.stringify(result)).not.toContain("m_41");
    });

    it("warns of marchers too close together, by id", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await page2Of(db);
        const result = await agentPlaces({
            performers: IDS.map((id) => `m_${id}`),
            when: { page: `pg_${page2}` },
            shape: {
                kind: "circle",
                center: { x_steps: 0, y_steps: 30 },
                spacing_steps: 0.5,
            },
        });
        expect(result).toMatchObject({ ok: true });
        const close = (result.warnings as { code: string; ids: string[] }[])
            .filter((w) => w.code === "too_close")
            .flatMap((w) => w.ids);
        expect(close.sort()).toEqual(IDS.map((id) => `m_${id}`).sort());
    });

    it("refuses a shape only some of whose marchers are Held here, naming them, writing nothing", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page3 = await pageAt(db, 17);
        // m_1 and m_2 hold page 2's spots through page 3; m_3 and m_4 have page 3 to themselves
        expect(
            (
                await holdFromPreviousPage({
                    db,
                    pageBox: { start: 17, end: 25 },
                    marcherIds: [1, 2],
                })
            ).held,
        ).toEqual([1, 2]);
        await timelineResolverSettled();
        useEditorModeStore.setState({ mode: "basic" });
        const group = await getCurrentUndoGroup(db);
        const recipes = await readAllShapeRecipes(db);
        expect(
            await agentPlaces({
                performers: ["m_1", "m_2", "m_3", "m_4"],
                when: { page: `pg_${page3}` },
                shape: {
                    kind: "circle",
                    center: { x_steps: 0, y_steps: 30 },
                    spacing_steps: 3,
                },
            }),
        ).toMatchObject({
            ok: false,
            code: "edit_refused",
            param: "performers",
            ids: ["m_1", "m_2", "m_3", "m_4"],
        });
        expect(await getCurrentUndoGroup(db)).toBe(group);
        expect(await readAllShapeRecipes(db)).toEqual(recipes);
    });

    it("in Basic, names a marcher set on its spot that the shape can't list, its move at other counts", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await page2Of(db);
        // m_4 has a mid-page position Basic set at count 5 of page 2 (beat 13)
        useEditorModeStore.setState({ mode: "basic" });
        const [x, y] = positionAt(4, 13);
        await moveMarchersInTarget({
            db,
            target: { kind: "point", beat: 13, box: { start: 9, end: 17 } },
            moves: [{ marcherId: 4, x: x + 16, y }],
        });
        await timelineResolverSettled();
        useEditorModeStore.setState({ mode: "basic" });
        const result = await agentPlaces({
            performers: ["m_1", "m_2", "m_3", "m_4"],
            when: { page: `pg_${page2}` },
            shape: {
                kind: "circle",
                center: { x_steps: 0, y_steps: 30 },
                spacing_steps: 3,
            },
        });
        expect(result).toMatchObject({ ok: true });
        expect(
            (result.warnings as { code: string; ids: string[] }[]).find(
                (w) => w.code === "not_in_shape",
            ),
        ).toMatchObject({ ids: ["m_4"] });
    });

    it("a dry run writes nothing; a show changed mid-call is refused as stale", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await page2Of(db);
        const params = {
            performers: IDS,
            when: { page: page2 },
            shape: {
                kind: "circle",
                center: { x_steps: 0, y_steps: 30 },
            },
        };
        const group = await getCurrentUndoGroup(db);
        const dry = await agent(db, params, true);
        expect(isValidResult(dry.result)).toBe(true);
        expect(dry.result).toMatchObject({
            ok: true,
            dryRun: true,
            summary: "Would place 6 marchers in a circle.",
            changed: { marchers: IDS },
        });
        expect(await getCurrentUndoGroup(db)).toBe(group);

        // The show moved on after the call arrived: its revision then is an older one
        const stale = await placeShapeCommand.run(params as never, {
            db,
            surface: "agent",
            dryRun: false,
            committed: () => false,
            revisionAtStart: showRevision() - 1,
        });
        expect(stale).toMatchObject({ ok: false, code: "stale_revision" });
        expect(await getCurrentUndoGroup(db)).toBe(group);
        expect(await readAllShapeRecipes(db)).toEqual([]);
    });

    it("the person's Place of a drawn line and an agent's place_shape write the same spots and recipe", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await page2Of(db);
        const field = await registerField(db);
        const everyone = useTimelineResolverStore
            .getState()
            .resolver!.marcherIds();
        const step = field.pixelsPerStep;
        const centerFront = field.centerFrontPoint;

        useTimelineSelectionStore.getState().selectRange(9, 17);
        const tool = drawnByPerson(
            lineTool,
            IDS,
            {
                x: centerFront.xPixels - 10 * step,
                y: centerFront.yPixels - 28 * step,
            },
            {
                x: centerFront.xPixels + 10 * step,
                y: centerFront.yPixels - 36 * step,
            },
            step,
        );
        expect(tool.params).not.toBeNull();
        expect(await placeShape(tool, new QueryClient())).toBe(true);
        await timelineResolverSettled();
        const byPerson = spotsAt17(everyone);
        const personRecipe = comparable(await readAllShapeRecipes(db));
        await performUndo(db);
        await timelineResolverSettled();

        useTimelineSelectionStore.getState().reset();
        const drawn = tool.params as LineParams;
        const result = await agentPlaces({
            performers: IDS.map((id) => `m_${id}`),
            when: { page: `pg_${page2}` },
            shape: {
                kind: "line",
                start: stepsOf(field, drawn.points[0]!),
                end: stepsOf(field, drawn.points[1]!),
            },
        });
        expect(result).toMatchObject({
            ok: true,
            summary: "Placed 6 marchers in a line.",
        });
        await timelineResolverSettled();
        const byAgent = spotsAt17(everyone);
        byAgent.forEach(([x, y], i) => {
            expect(x).toBeCloseTo(byPerson[i]![0], 6);
            expect(y).toBeCloseTo(byPerson[i]![1], 6);
        });
        expect(comparable(await readAllShapeRecipes(db))).toEqual(personRecipe);
    });

    it("diagonal line between yard lines keeps measured: x matching the person's draw", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await page2Of(db);
        const field = await registerField(db);
        const everyone = useTimelineResolverStore
            .getState()
            .resolver!.marcherIds();
        const step = field.pixelsPerStep;
        const centerFront = field.centerFrontPoint;
        // -8 steps (45 yard line) to 0 steps (50 yard line), diagonal in y
        const from = {
            x: centerFront.xPixels - 8 * step,
            y: centerFront.yPixels - 20 * step,
        };
        const to = {
            x: centerFront.xPixels,
            y: centerFront.yPixels - 30 * step,
        };

        useTimelineSelectionStore.getState().selectRange(9, 17);
        const shapeField = currentShapeField()!;
        const personEnv = toolEnvFor(shapeField, undefined, { snapOn: false });
        let tool = openTool(lineTool, marchersOnField(shapeField, IDS));
        tool = press(tool, from, personEnv);
        tool = pointerMove(tool, to, personEnv);
        tool = release(tool, shapeContextFor(shapeField, false));
        expect(tool.params).not.toBeNull();
        expect((tool.params as LineParams).measured).toBe("x");
        expect(await placeShape(tool, new QueryClient())).toBe(true);
        await timelineResolverSettled();
        const byPerson = spotsAt17(everyone);
        const personRecipe = comparable(await readAllShapeRecipes(db));
        await performUndo(db);
        await timelineResolverSettled();

        useTimelineSelectionStore.getState().reset();
        const result = await agentPlaces({
            performers: IDS.map((id) => `m_${id}`),
            when: { page: `pg_${page2}` },
            shape: {
                kind: "line",
                start: { x_steps: -8, y_steps: 20 },
                end: { x_steps: 0, y_steps: 30 },
            },
        });
        expect(result).toMatchObject({ ok: true });
        await timelineResolverSettled();
        const byAgent = spotsAt17(everyone);
        byAgent.forEach(([x, y], i) => {
            expect(x).toBeCloseTo(byPerson[i]![0], 6);
            expect(y).toBeCloseTo(byPerson[i]![1], 6);
        });
        const recipes = await readAllShapeRecipes(db);
        expect((recipes[0]!.params as LineParams).measured).toBe("x");
        expect(comparable(recipes)).toEqual(personRecipe);
    });

    it("places a line from start, direction and spacing, and keeps order along an existing line", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await page2Of(db);
        const field = await fieldProperties();
        const step = field.pixelsPerStep;

        const first = await agentPlaces({
            performers: IDS.map((id) => `m_${id}`),
            when: { page: `pg_${page2}` },
            shape: {
                kind: "line",
                start: { x_steps: -10, y_steps: 20 },
                direction_degrees: 0,
                spacing_steps: 3,
            },
        });
        expect(first).toMatchObject({
            ok: true,
            summary: "Placed 6 marchers in a line.",
        });
        await timelineResolverSettled();
        const spots = spotsAt17(IDS);
        const xs = spots
            .map(([x]) => (x - field.centerFrontPoint.xPixels) / step)
            .sort((a, b) => a - b);
        expect(xs).toEqual([-10, -7, -4, -1, 2, 5]);
        for (const [, y] of spots) {
            expect((field.centerFrontPoint.yPixels - y) / step).toBeCloseTo(
                20,
                6,
            );
        }

        // Clear page 3 so the marchers carry page 2's line onto page 3; placing another line on
        // them keeps their line order (read from ctx.db, not UI store)
        const page3 = await pageAt(db, 17);
        const tools = new Map(allAgentTools().map((t) => [t.listing.name, t]));
        const show = openShow()!;
        await runAgentCall(
            call("clear_positions", {
                show: show.id,
                performers: IDS.map((id) => `m_${id}`),
                page: `pg_${page3}`,
            }),
            tools,
            new AbortController().signal,
        );
        await timelineResolverSettled();
        usePlacedBoxStore.setState({ recipes: [], ends: new Map() });
        const nextLine = await agentPlaces({
            performers: IDS.map((id) => `m_${id}`),
            when: { page: `pg_${page3}` },
            shape: {
                kind: "line",
                start: { x_steps: -10, y_steps: 30 },
                end: { x_steps: 5, y_steps: 30 },
            },
        });
        expect(nextLine).toMatchObject({ ok: true });
        const recipes = await readAllShapeRecipes(db);
        expect(recipes).toHaveLength(2);
        expect(recipes[1]!.orderMode).toBe("keep");

        // Refusals for invalid line combinations
        expect(
            await agentPlaces({
                performers: ["m_1", "m_2"],
                when: { page: `pg_${page2}` },
                shape: {
                    kind: "line",
                    start: { x_steps: 0, y_steps: 20 },
                    end: { x_steps: 4, y_steps: 20 },
                    direction_degrees: 0,
                },
            }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "shape.end",
        });
        expect(
            await agentPlaces({
                performers: ["m_1", "m_2"],
                when: { page: `pg_${page2}` },
                shape: {
                    kind: "line",
                    start: { x_steps: 0, y_steps: 20 },
                    end: { x_steps: 4, y_steps: 20 },
                    spacing_steps: 2,
                },
            }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "shape.spacing_steps",
        });
        expect(
            await agentPlaces({
                performers: ["m_1"],
                when: { page: `pg_${page2}` },
                shape: {
                    kind: "line",
                    start: { x_steps: 0, y_steps: 20 },
                    direction_degrees: 0,
                },
            }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "performers",
        });
        expect(
            await agentPlaces({
                performers: ["m_1", "m_2"],
                when: { page: `pg_${page2}` },
                shape: {
                    kind: "line",
                    start: { x_steps: 0, y_steps: 20 },
                    end: { x_steps: 0.1, y_steps: 20 },
                },
            }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "shape.end",
        });
    });

    it("the person's Place of a drawn arc and an agent's place_shape write the same spots and recipe", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await page2Of(db);
        const field = await registerField(db);
        const everyone = useTimelineResolverStore
            .getState()
            .resolver!.marcherIds();
        const step = field.pixelsPerStep;
        const centerFront = field.centerFrontPoint;

        useTimelineSelectionStore.getState().selectRange(9, 17);
        const tool = drawnByPerson(
            arcTool,
            IDS,
            {
                x: centerFront.xPixels - 8 * step,
                y: centerFront.yPixels - 28 * step,
            },
            {
                x: centerFront.xPixels + 8 * step,
                y: centerFront.yPixels - 28 * step,
            },
            step,
        );
        expect(tool.params).not.toBeNull();
        expect(await placeShape(tool, new QueryClient())).toBe(true);
        await timelineResolverSettled();
        const byPerson = spotsAt17(everyone);
        const personRecipe = comparable(await readAllShapeRecipes(db));
        await performUndo(db);
        await timelineResolverSettled();

        useTimelineSelectionStore.getState().reset();
        const drawn = tool.params as LineParams;
        const result = await agentPlaces({
            performers: IDS.map((id) => `m_${id}`),
            when: { page: `pg_${page2}` },
            shape: {
                kind: "arc",
                start: stepsOf(field, drawn.points[0]!),
                end: stepsOf(field, drawn.points[1]!),
            },
        });
        expect(result).toMatchObject({
            ok: true,
            summary: "Placed 6 marchers in an arc.",
        });
        await timelineResolverSettled();
        const byAgent = spotsAt17(everyone);
        byAgent.forEach(([x, y], i) => {
            expect(x).toBeCloseTo(byPerson[i]![0], 6);
            expect(y).toBeCloseTo(byPerson[i]![1], 6);
        });
        expect(comparable(await readAllShapeRecipes(db))).toEqual(personRecipe);
    });

    it("places an arc by center, radius and angles, with chord/circle ends, and refuses invalid arcs", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await page2Of(db);
        const field = await fieldProperties();
        const step = field.pixelsPerStep;

        const placed = await agentPlaces({
            performers: IDS.map((id) => `m_${id}`),
            when: { page: `pg_${page2}` },
            shape: {
                kind: "arc",
                center: { x_steps: 0, y_steps: 20 },
                radius_steps: 10,
                start_angle_degrees: -150,
                end_angle_degrees: -30,
            },
        });
        expect(placed).toMatchObject({
            ok: true,
            summary: "Placed 6 marchers in an arc.",
        });
        await timelineResolverSettled();
        const cx = field.centerFrontPoint.xPixels;
        const cy = field.centerFrontPoint.yPixels - 20 * step;
        for (const [x, y] of spotsAt17(IDS)) {
            expect(Math.hypot(x - cx, y - cy)).toBeCloseTo(10 * step, 4);
        }

        // Closed to chord
        const page3 = await pageAt(db, 17);
        const chord = await agentPlaces({
            performers: IDS.map((id) => `m_${id}`),
            when: { page: `pg_${page3}` },
            shape: {
                kind: "arc",
                start: { x_steps: -8, y_steps: 30 },
                end: { x_steps: 8, y_steps: 30 },
                sweep_degrees: 150,
                ends: "chord",
            },
        });
        expect(chord).toMatchObject({ ok: true });
        const recipes = await readAllShapeRecipes(db);
        expect(recipes[1]).toMatchObject({
            kind: "arc",
            params: { closed: true },
        });

        // Invalid arc forms
        expect(
            await agentPlaces({
                performers: ["m_1", "m_2"],
                when: { page: `pg_${page2}` },
                shape: {
                    kind: "arc",
                    start: { x_steps: -4, y_steps: 20 },
                    end: { x_steps: 4, y_steps: 20 },
                    center: { x_steps: 0, y_steps: 20 },
                },
            }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "shape.center",
        });
        expect(
            await agentPlaces({
                performers: ["m_1", "m_2"],
                when: { page: `pg_${page2}` },
                shape: {
                    kind: "arc",
                    start: { x_steps: -4, y_steps: 20 },
                    end: { x_steps: 4, y_steps: 20 },
                    sweep_degrees: 0,
                },
            }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "shape.sweep_degrees",
        });
        expect(
            await agentPlaces({
                performers: ["m_1", "m_2"],
                when: { page: `pg_${page2}` },
                shape: {
                    kind: "arc",
                    center: { x_steps: 0, y_steps: 20 },
                    radius_steps: 8,
                    start_angle_degrees: 0,
                    end_angle_degrees: 360,
                },
            }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "shape.end_angle_degrees",
        });
    });

    it("a closed line through points, Least travel: the person's clicks, menu pick and Place match place_shape, one step undone and redone", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await page2Of(db);
        const field = await registerField(db);
        const everyone = useTimelineResolverStore
            .getState()
            .resolver!.marcherIds();
        const step = field.pixelsPerStep;
        const at = (x: number, y: number): XY => ({
            x: field.centerFrontPoint.xPixels + x * step,
            y: field.centerFrontPoint.yPixels - y * step,
        });
        const square = [at(-8, 20), at(0, 20), at(0, 28), at(-8, 28)];

        // The person clicks the corners, then the first again to close, picks Least travel, Places
        useTimelineSelectionStore.getState().selectRange(9, 17);
        const ctx = shapeContextFor(currentShapeField()!);
        const env: ToolEnv = {
            stepPx: step,
            snap: false,
            constrain: false,
            gridSnap: (p) => p,
            hitRadius: 3,
        };
        const click = (t: ToolState, p: XY) =>
            release(press(pointerMove(t, p, env), p, env), ctx, {
                double: false,
            });
        let tool = openTool(
            lineTool,
            marchersOnField(currentShapeField()!, IDS),
        );
        for (const p of [...square, square[0]!]) tool = click(tool, p);
        tool = setOrder(tool, "nearest", ctx);
        expect(isClosed(tool.params as LineParams)).toBe(true);
        expect(await placeShape(tool, new QueryClient())).toBe(true);
        await timelineResolverSettled();
        const byPerson = spotsAt17(everyone);
        const personRecipe = comparable(await readAllShapeRecipes(db));
        await performUndo(db);
        await timelineResolverSettled();
        useTimelineSelectionStore.getState().reset();

        const group = await getCurrentUndoGroup(db);
        const result = await agentPlaces({
            performers: IDS.map((id) => `m_${id}`),
            when: { page: `pg_${page2}` },
            shape: {
                kind: "line",
                points: square.map((p) => stepsOf(field, p)),
                closed: true,
            },
            order: "least_travel",
        });
        expect(result).toMatchObject({ ok: true });
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);
        await timelineResolverSettled();
        const byAgent = spotsAt17(everyone);
        byAgent.forEach(([x, y], i) => {
            expect(x).toBeCloseTo(byPerson[i]![0], 6);
            expect(y).toBeCloseTo(byPerson[i]![1], 6);
        });
        expect(comparable(await readAllShapeRecipes(db))).toEqual(personRecipe);

        // Undo, redo, undo: one step each way
        const before = spotsAt17(everyone);
        await performUndo(db);
        await timelineResolverSettled();
        expect(await readAllShapeRecipes(db)).toHaveLength(0);
        await performRedo(db);
        await timelineResolverSettled();
        expect(spotsAt17(everyone)).toEqual(before);
        expect(comparable(await readAllShapeRecipes(db))).toEqual(personRecipe);
        await performUndo(db);
        await timelineResolverSettled();
        expect(await readAllShapeRecipes(db)).toHaveLength(0);

        // Refused: points with start, a closed line of 2 points, closed without points
        const refused = (shape: Record<string, unknown>) =>
            agentPlaces({
                performers: IDS.map((id) => `m_${id}`),
                when: { page: `pg_${page2}` },
                shape: { kind: "line", ...shape },
            });
        expect(
            await refused({
                start: { x_steps: 0, y_steps: 20 },
                points: [
                    { x_steps: 0, y_steps: 20 },
                    { x_steps: 4, y_steps: 20 },
                ],
            }),
        ).toMatchObject({ ok: false, param: "shape.points" });
        expect(
            await refused({
                points: [
                    { x_steps: 0, y_steps: 20 },
                    { x_steps: 4, y_steps: 20 },
                ],
                closed: true,
            }),
        ).toMatchObject({ ok: false, param: "shape.closed" });
        expect(
            await refused({
                start: { x_steps: 0, y_steps: 20 },
                end: { x_steps: 4, y_steps: 20 },
                closed: true,
            }),
        ).toMatchObject({ ok: false, param: "shape.closed" });
        // A repeated point counts once: 3 points, 2 different, can't close
        expect(
            await refused({
                points: [
                    { x_steps: 0, y_steps: 20 },
                    { x_steps: 4, y_steps: 20 },
                    { x_steps: 4, y_steps: 20 },
                ],
                closed: true,
            }),
        ).toMatchObject({ ok: false, param: "shape.closed" });
        expect(await readAllShapeRecipes(db)).toHaveLength(0);
    });

    it("keep_shape false places as the person's Shift+Enter does: same spots, no shape kept", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await page2Of(db);
        const field = await registerField(db);
        const everyone = useTimelineResolverStore
            .getState()
            .resolver!.marcherIds();
        const step = field.pixelsPerStep;
        const centerFront = field.centerFrontPoint;

        useTimelineSelectionStore.getState().selectRange(9, 17);
        const tool = drawnByPerson(
            circleTool,
            IDS,
            { x: centerFront.xPixels, y: centerFront.yPixels - 30 * step },
            {
                x: centerFront.xPixels + 4 * step,
                y: centerFront.yPixels - 30 * step,
            },
            step,
        );
        expect(await placeShape(tool, new QueryClient(), null, true)).toBe(
            true,
        );
        await timelineResolverSettled();
        const byPerson = spotsAt17(everyone);
        expect(await readAllShapeRecipes(db)).toHaveLength(0);
        await performUndo(db);
        await timelineResolverSettled();
        useTimelineSelectionStore.getState().reset();

        const p = tool.params as CircleParams;
        const result = await agentPlaces({
            performers: IDS.map((id) => `m_${id}`),
            when: { page: `pg_${page2}` },
            shape: {
                kind: "circle",
                center: stepsOf(field, p.center),
                spacing_steps: p.interval / step,
                rotation_degrees: (p.rotation * 180) / Math.PI,
            },
            keep_shape: false,
        });
        expect(result).toMatchObject({ ok: true });
        expect(
            (result.changed as Record<string, unknown>).shapes,
        ).toBeUndefined();
        await timelineResolverSettled();
        spotsAt17(everyone).forEach(([x, y], i) => {
            expect(x).toBeCloseTo(byPerson[i]![0], 6);
            expect(y).toBeCloseTo(byPerson[i]![1], 6);
        });
        expect(await readAllShapeRecipes(db)).toHaveLength(0);
    });

    it("orders a placement as the Who goes where menu does, and refuses an order the shape or performers don't fit", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await page2Of(db);
        const line = {
            kind: "line",
            start: { x_steps: -10, y_steps: 20 },
            end: { x_steps: 10, y_steps: 20 },
        };
        const placed = await agentPlaces({
            performers: IDS.map((id) => `m_${id}`),
            when: { page: `pg_${page2}` },
            shape: line,
            order: "within_sections",
        });
        // Marchers 1 to 6 are all one section here
        expect(placed).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "order",
        });
        expect(
            await agentPlaces({
                performers: IDS.map((id) => `m_${id}`),
                when: { page: `pg_${page2}` },
                shape: line,
                order: "inside_out",
            }),
        ).toMatchObject({ ok: false, param: "order" });
        expect(
            await agentPlaces({
                performers: IDS.map((id) => `m_${id}`),
                when: { page: `pg_${page2}` },
                shape: {
                    kind: "box",
                    center: { x_steps: 0, y_steps: 30 },
                    columns: 3,
                },
                order: "keep_order",
            }),
        ).toMatchObject({
            ok: false,
            param: "order",
            expected: expect.stringContaining("on this kind of shape"),
        });
        expect(await readAllShapeRecipes(db)).toHaveLength(0);

        // Reverse is saved as the line's order
        expect(
            await agentPlaces({
                performers: IDS.map((id) => `m_${id}`),
                when: { page: `pg_${page2}` },
                shape: line,
                order: "reverse_order",
            }),
        ).toMatchObject({ ok: true });
        const [recipe] = await readAllShapeRecipes(db);
        expect(recipe).toMatchObject({ orderMode: "keep", reverse: true });
    });

    it("keeps an order set by hand, as the person's Shape tool does", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await page2Of(db);
        const page1 = pageFlags((await readShowTiming(db)).pages).find(
            (f) => f.range?.end === 9,
        )!.page.id;
        const line = {
            kind: "line",
            start: { x_steps: -10, y_steps: 20 },
            end: { x_steps: 10, y_steps: 20 },
        };
        const keep = () =>
            agentPlaces({
                performers: IDS.map((id) => `m_${id}`),
                when: { page: `pg_${page2}` },
                shape: line,
                order: "keep_order",
            });
        // No order yet: refused, as the menu greys it out
        expect(await keep()).toMatchObject({ ok: false, param: "order" });
        const order = [...IDS].reverse();
        const show = openShow() ?? showOpened("Show");
        const tools = new Map(allAgentTools().map((t) => [t.listing.name, t]));
        const set = await runAgentCall(
            call("set_marcher_order", {
                show: show.id,
                action: "set",
                performers: order.map((id) => `m_${id}`),
                when: { page: `pg_${page1}` },
            }),
            tools,
            new AbortController().signal,
        );
        expect(set.result).toMatchObject({ ok: true });
        await timelineResolverSettled();
        expect(await keep()).toMatchObject({ ok: true });
        // The leader takes the line's first spot, the last its last
        const [recipe] = await readAllShapeRecipes(db);
        expect(recipe).toMatchObject({ orderMode: "keep" });
        const slotOf = new Map(
            recipe!.members.map((m) => [m.marcherId, m.slot]),
        );
        const slots = order.map((id) => slotOf.get(id)!);
        expect([...slots].sort((a, b) => a - b)).toEqual(slots);
    });

    it("groups performers where they stand as the person's Group does, one step undone and redone", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await page2Of(db);
        await registerField(db);
        const everyone = useTimelineResolverStore
            .getState()
            .resolver!.marcherIds();
        const before = spotsAt17(everyone);

        useTimelineSelectionStore.getState().selectRange(9, 17);
        await groupMarchers(IDS, new QueryClient());
        await timelineResolverSettled();
        const personRecipe = comparable(await readAllShapeRecipes(db));
        expect(personRecipe).toHaveLength(1);
        await performUndo(db);
        await timelineResolverSettled();
        useTimelineSelectionStore.getState().reset();

        const group = await getCurrentUndoGroup(db);
        const result = await agentPlaces({
            performers: IDS.map((id) => `m_${id}`),
            when: { page: `pg_${page2}` },
            shape: { kind: "group" },
        });
        expect(result).toMatchObject({
            ok: true,
            summary: "Grouped 6 marchers where they stand.",
            changed: { shapes: [expect.stringMatching(/^sh_\d+$/)] },
        });
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);
        await timelineResolverSettled();
        expect(spotsAt17(everyone)).toEqual(before);
        expect(comparable(await readAllShapeRecipes(db))).toEqual(personRecipe);

        // Again: they stand as that group already, so nothing is written
        expect(
            await agentPlaces({
                performers: IDS.map((id) => `m_${id}`),
                when: { page: `pg_${page2}` },
                shape: { kind: "group" },
            }),
        ).toMatchObject({ ok: true, changed: { marchers: [] } });
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);

        await performUndo(db);
        await timelineResolverSettled();
        expect(await readAllShapeRecipes(db)).toHaveLength(0);
        await performRedo(db);
        await timelineResolverSettled();
        expect(comparable(await readAllShapeRecipes(db))).toEqual(personRecipe);
        await performUndo(db);
        await timelineResolverSettled();
        expect(await readAllShapeRecipes(db)).toHaveLength(0);

        // One performer is no group; nor does a group take an order or keep_shape
        expect(
            await agentPlaces({
                performers: ["m_1"],
                when: { page: `pg_${page2}` },
                shape: { kind: "group" },
            }),
        ).toMatchObject({ ok: false, param: "performers" });
        expect(
            await agentPlaces({
                performers: ["m_1", "m_2"],
                when: { page: `pg_${page2}` },
                shape: { kind: "group" },
                order: "least_travel",
            }),
        ).toMatchObject({ ok: false, param: "order" });
        expect(
            await agentPlaces({
                performers: ["m_1", "m_2"],
                when: { page: `pg_${page2}` },
                shape: { kind: "group" },
                keep_shape: false,
            }),
        ).toMatchObject({ ok: false, param: "keep_shape" });
        expect(await readAllShapeRecipes(db)).toHaveLength(0);
    });

    it("places performers on any spots as one group the person can edit, the app picking who goes where", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await page2Of(db);
        const field = await registerField(db);
        const before = spotsAt17(IDS);
        // A "V", listed out of order
        const points = [
            { x_steps: 0, y_steps: 20 },
            { x_steps: -6, y_steps: 32 },
            { x_steps: 6, y_steps: 32 },
            { x_steps: -2, y_steps: 24 },
            { x_steps: 4, y_steps: 28 },
            { x_steps: -4, y_steps: 28 },
        ];
        const args = {
            performers: IDS.map((id) => `m_${id}`),
            when: { page: `pg_${page2}` },
            shape: { kind: "points", points },
        };
        const sorted = (spots: { x_steps: number; y_steps: number }[]) =>
            spots
                .map((p) => [
                    Math.round(p.x_steps * 1e6) / 1e6 + 0,
                    Math.round(p.y_steps * 1e6) / 1e6 + 0,
                ])
                .sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]!);
        const standing = () =>
            sorted(spotsAt17(IDS).map(([x, y]) => stepsOf(field, { x, y })));

        const group = await getCurrentUndoGroup(db);
        expect(
            (
                await agent(
                    db,
                    { ...args, performers: IDS, when: { page: page2 } },
                    true,
                )
            ).result,
        ).toMatchObject({ ok: true, dryRun: true, changed: { marchers: IDS } });
        expect(await getCurrentUndoGroup(db)).toBe(group);
        expect(await readAllShapeRecipes(db)).toHaveLength(0);

        expect(await agentPlaces(args)).toMatchObject({
            ok: true,
            summary: "Placed 6 marchers in a shape.",
            changed: { shapes: [expect.stringMatching(/^sh_\d+$/)] },
        });
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);
        await timelineResolverSettled();
        expect(standing()).toEqual(sorted(points));
        // Kept as a group, with the option that worked out who goes where
        const placed = await readAllShapeRecipes(db);
        expect(placed).toHaveLength(1);
        expect(placed[0]).toMatchObject({ kind: "group", orderMode: "fit" });
        expect(placed[0]!.members).toHaveLength(6);

        // Again: they stand in it already
        expect(await agentPlaces(args)).toMatchObject({
            ok: true,
            changed: { marchers: [] },
        });
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);

        await performUndo(db);
        await timelineResolverSettled();
        expect(spotsAt17(IDS)).toEqual(before);
        expect(await readAllShapeRecipes(db)).toHaveLength(0);
        await performRedo(db);
        await timelineResolverSettled();
        expect(standing()).toEqual(sorted(points));
        await performUndo(db);
        await timelineResolverSettled();
        expect(spotsAt17(IDS)).toEqual(before);

        // Least travel is picked as on any shape; without the shape, only the spots are left
        expect(
            await agentPlaces({
                ...args,
                order: "least_travel",
                keep_shape: false,
            }),
        ).toMatchObject({ ok: true });
        await timelineResolverSettled();
        expect(standing()).toEqual(sorted(points));
        expect(await readAllShapeRecipes(db)).toHaveLength(0);
        await performUndo(db);
        await timelineResolverSettled();

        // One spot each, and no order along spots that have none
        expect(
            await agentPlaces({
                ...args,
                shape: { kind: "points", points: points.slice(1) },
            }),
        ).toMatchObject({ ok: false, param: "shape.points" });
        expect(
            await agentPlaces({ ...args, order: "keep_order" }),
        ).toMatchObject({ ok: false, param: "order" });
        expect(spotsAt17(IDS)).toEqual(before);
    });

    it("works out who goes to which point by the order asked for, and keeps it on the shape", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page2 = await page2Of(db);
        const field = await registerField(db);
        const performers = IDS.map((id) => `m_${id}`);
        // From a line across the field on page 1 to a line up it on page 2, its spots shuffled
        await agentPlaces({
            performers,
            when: { page: `pg_${await pageAt(db, 1)}` },
            shape: {
                kind: "line",
                start: { x_steps: 0, y_steps: 20 },
                end: { x_steps: 20, y_steps: 20 },
            },
        });
        await timelineResolverSettled();
        const across = [...IDS].sort(
            (a, b) => positionAt(a, 9)[0] - positionAt(b, 9)[0],
        );
        const points = [22, 10, 30, 14, 26, 18].map((y_steps) => ({
            x_steps: 0,
            y_steps,
        }));
        const upTheLine = async (order?: string) => {
            expect(
                await agentPlaces({
                    performers,
                    when: { page: `pg_${page2}` },
                    shape: { kind: "points", points },
                    ...(order ? { order } : {}),
                }),
            ).toMatchObject({ ok: true });
            await timelineResolverSettled();
            const ys = across.map((id) => {
                const [x, y] = positionAt(id, 17);
                return Math.round(stepsOf(field, { x, y }).y_steps);
            });
            const walked = across.reduce((sum, id) => {
                const [ax, ay] = positionAt(id, 9);
                const [bx, by] = positionAt(id, 17);
                return sum + Math.hypot(bx - ax, by - ay);
            }, 0);
            const { orderMode } = (await readAllShapeRecipes(db)).find(
                (r) => r.kind === "group",
            )!;
            await performUndo(db);
            await timelineResolverSettled();
            return { ys, walked, orderMode };
        };
        const fit = await upTheLine();
        const least = await upTheLine("least_travel");
        // Best fit turns the line and keeps its neighbors; Least travel mixes them to walk less
        const up = [10, 14, 18, 22, 26, 30];
        expect([up, [...up].reverse()]).toContainEqual(fit.ys);
        expect(fit.orderMode).toBe("fit");
        expect(least.orderMode).toBe("nearest");
        expect(least.ys).not.toEqual(fit.ys);
        expect(least.walked).toBeLessThan(fit.walked);
    });
});
