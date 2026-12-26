import { afterEach, expect } from "vitest";
import { eq } from "drizzle-orm";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import {
    getCurrentUndoGroup,
    performRedo,
    performUndo,
    transactionWithHistory,
} from "@/db-functions/history";
import { queryClient } from "@/global/queryClient";
import { fieldPropertiesQueryOptions } from "@/hooks/queries/useFieldProperties";
import { useEditorModeStore } from "@/stores/EditorModeStore";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import { setSelectedMarchers } from "@/stores/SelectedMarchersStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { readShowTiming } from "@/timeline/showTiming";
import { pageFlags } from "@/timeline/timelinePlayhead";
import {
    startTimelineResolver,
    stopTimelineResolver,
    timelineResolverSettled,
    useTimelineResolverStore,
} from "@/timeline/timelineStore";
import {
    arrangePerformersCommand,
    movePerformersCommand,
    placePerformersCommand,
} from "../arrange";
import { runPositionEdit } from "../positionEdit";
import { runCommand } from "../runCommand";
import { isValidResult } from "../result";
import type { CommandContext } from "../types";
import { agentResult } from "@/agents/agentResults";
import { arrangeSelection } from "@/shortcuts/handlers/useAlignmentActionHandlers";
import { distributeAtInterval } from "@/utilities/CoordinateActions";

/**
 * Arrange, Move and Place as an agent calls them (fork #1600 phase 2), and Arrange as the person's
 * Align, Distribute, Flip and Round run it. The show is `marchersAndPages`: Home and pages 1 to 6
 * of 8 counts each; page 2's box is beats 9 to 17.
 */

const initialUiSettings = useUiSettingsStore.getState().uiSettings;

afterEach(() => {
    useUiSettingsStore.setState({ uiSettings: initialUiSettings });
    stopTimelineResolver();
    useTimelineSelectionStore.getState().reset();
    useEditorModeStore.setState({ mode: "expert" });
    setSelectedMarchers([]);
});

const positionAt = (marcherId: number, beat: number) =>
    useTimelineResolverStore.getState().resolver!.positionAt(marcherId, beat);

/** Page 2 (beats 9 to 17) by its id */
const page2Of = async (db: DbConnection) =>
    pageFlags((await readShowTiming(db)).pages).find(
        (f) => f.range?.start === 9,
    )!.page.id;

const agent = (
    db: DbConnection,
    command: Parameters<typeof runCommand>[0],
    params: unknown,
) => runCommand(command, params, { surface: "agent", db });

describeDbTests("position commands", (it) => {
    it("arrange lines marchers up at the end of the page an agent names, as one step", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page = await page2Of(db);
        const before = [8, 9, 10].map((id) => positionAt(id, 17));
        const group = await getCurrentUndoGroup(db);
        const outcome = await agent(db, arrangePerformersCommand, {
            performers: [8, 9, 10],
            // They stand side by side on page 2: a front-to-back line moves them
            op: "line_front_to_back",
            when: { page },
        });
        expect(isValidResult(outcome.result)).toBe(true);
        expect(outcome.result).toMatchObject({
            ok: true,
            target: { page, start_beat: 9, end_beat: 17 },
            changed: { marchers: [8, 9, 10] },
        });
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);
        await timelineResolverSettled();
        const averageX = before.reduce((sum, [x]) => sum + x, 0) / 3;
        for (const [i, id] of [8, 9, 10].entries()) {
            const [x, y] = positionAt(id, 17);
            expect(x).toBeCloseTo(averageX);
            expect(y).toBeCloseTo(before[i]![1]);
        }
        await performUndo(db);
        await timelineResolverSettled();
        expect(positionAt(8, 17)).toEqual(before[0]);
    });

    it("the person's Align runs the same command on their selection and timeline", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        useTimelineSelectionStore.getState().selectRange(9, 17);
        setSelectedMarchers([{ id: 8 }, { id: 9 }] as never);
        const [x8] = positionAt(8, 17);
        const [x9] = positionAt(9, 17);
        const outcome = await runCommand(
            arrangePerformersCommand,
            { op: "line_front_to_back" },
            { surface: "person", db },
        );
        expect(outcome.result).toMatchObject({
            ok: true,
            changed: { marchers: [8, 9] },
        });
        expect(positionAt(8, 17)[0]).toBeCloseTo((x8 + x9) / 2);
        expect(positionAt(9, 17)[0]).toBeCloseTo((x8 + x9) / 2);
    });

    it("move goes a number of steps toward a sideline or side; place puts them on exact spots", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page = await page2Of(db);
        const field = await queryClient.fetchQuery(
            fieldPropertiesQueryOptions(),
        );
        const [x, y] = positionAt(8, 17);
        expect(
            (
                await agent(db, movePerformersCommand, {
                    performers: [8],
                    toward: "front",
                    steps: 4,
                    when: { page },
                })
            ).result,
        ).toMatchObject({ ok: true, changed: { marchers: [8] } });
        await timelineResolverSettled();
        expect(positionAt(8, 17)[0]).toBeCloseTo(x);
        expect(positionAt(8, 17)[1]).toBeCloseTo(y + 4 * field.pixelsPerStep);

        expect(
            (
                await agent(db, placePerformersCommand, {
                    positions: [{ performer: 9, x_steps: -8, y_steps: 12 }],
                    when: { page },
                })
            ).result,
        ).toMatchObject({ ok: true, changed: { marchers: [9] } });
        await timelineResolverSettled();
        const [px, py] = positionAt(9, 17);
        expect(
            (px - field.centerFrontPoint.xPixels) / field.pixelsPerStep,
        ).toBeCloseTo(-8);
        expect(
            (field.centerFrontPoint.yPixels - py) / field.pixelsPerStep,
        ).toBeCloseTo(12);
    });

    it("refuses unknown marchers, a missing when, and lining up just one", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page = await page2Of(db);
        const group = await getCurrentUndoGroup(db);
        expect(
            (
                await agent(db, arrangePerformersCommand, {
                    performers: [8, 9999],
                    op: "line_side_to_side",
                    when: { page },
                })
            ).result,
        ).toMatchObject({ ok: false, code: "not_found", ids: [9999] });
        expect(
            (
                await agent(db, movePerformersCommand, {
                    performers: [8],
                    toward: "back",
                    steps: 2,
                })
            ).result,
        ).toMatchObject({ ok: false, code: "invalid_params", param: "when" });
        expect(
            (
                await agent(db, arrangePerformersCommand, {
                    performers: [8],
                    op: "space_side_to_side",
                    when: { page },
                })
            ).result,
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "performers",
        });
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });

    it("refusals reach the agent naming the right parameter, with prefixed ids", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page = await page2Of(db);
        const asAgentSees = async (
            command: Parameters<typeof runCommand>[0],
            params: unknown,
        ) =>
            agentResult(
                (await agent(db, command, params)).result,
                command.params,
            );
        expect(
            await asAgentSees(arrangePerformersCommand, {
                performers: [8, 9999],
                op: "line_front_to_back",
                when: { page },
            }),
        ).toMatchObject({
            ok: false,
            code: "not_found",
            param: "performers",
            ids: ["m_9999"],
        });
        expect(
            await asAgentSees(placePerformersCommand, {
                positions: [{ performer: 9999, x_steps: 0, y_steps: 0 }],
                when: { page },
            }),
        ).toMatchObject({
            ok: false,
            code: "not_found",
            param: "positions.performer",
            ids: ["m_9999"],
        });
        // A count, not an id's form: the command's own `expected` stands
        expect(
            await asAgentSees(arrangePerformersCommand, {
                performers: [8],
                op: "space_side_to_side",
                when: { page },
            }),
        ).toMatchObject({ expected: "at least 2 marchers or props" });
    });

    it("every op and direction does what its name says", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page = await page2Of(db);
        const field = await queryClient.fetchQuery(
            fieldPropertiesQueryOptions(),
        );
        const step = field.pixelsPerStep;
        const run = async (
            command: Parameters<typeof runCommand>[0],
            params: object,
        ) => {
            const { result } = await agent(db, command, {
                ...params,
                when: { page },
            });
            expect(result.ok, JSON.stringify(result)).toBe(true);
            await timelineResolverSettled();
        };
        // Moves: each direction from where 8 stands
        for (const [toward, dx, dy] of [
            ["back", 0, -2],
            ["side_1", -2, 0],
            ["side_2", 2, 0],
        ] as const) {
            const [x, y] = positionAt(8, 17);
            await run(movePerformersCommand, {
                performers: [8],
                toward,
                steps: 2,
            });
            expect(positionAt(8, 17)[0]).toBeCloseTo(x + dx * step);
            expect(positionAt(8, 17)[1]).toBeCloseTo(y + dy * step);
        }
        // Mirror side to side about a pivot: x' = 2·pivot − x
        await run(placePerformersCommand, {
            positions: [
                { performer: 8, x_steps: 2, y_steps: 10 },
                { performer: 9, x_steps: 6, y_steps: 10 },
            ],
        });
        await run(arrangePerformersCommand, {
            performers: [8, 9],
            op: "mirror_side_to_side",
            pivot: { x_steps: 0, y_steps: 0 },
        });
        const stepsOf = (id: number) => {
            const [x, y] = positionAt(id, 17);
            return [
                (x - field.centerFrontPoint.xPixels) / step,
                (field.centerFrontPoint.yPixels - y) / step,
            ];
        };
        expect(stepsOf(8)[0]).toBeCloseTo(-2);
        expect(stepsOf(9)[0]).toBeCloseTo(-6);
        // Space front to back: three marchers, the middle one halfway
        await run(placePerformersCommand, {
            positions: [
                { performer: 8, x_steps: 0, y_steps: 4 },
                { performer: 9, x_steps: 0, y_steps: 5 },
                { performer: 10, x_steps: 0, y_steps: 12 },
            ],
        });
        await run(arrangePerformersCommand, {
            performers: [8, 9, 10],
            op: "space_front_to_back",
        });
        expect(stepsOf(9)[1]).toBeCloseTo(8);
        // Round to the grid, to whole steps as the person's Coordinate rounding says
        useUiSettingsStore.setState((state) => ({
            uiSettings: {
                ...state.uiSettings,
                coordinateRounding: {
                    ...state.uiSettings.coordinateRounding,
                    nearestXSteps: 1,
                    nearestYSteps: 1,
                },
            },
        }));
        await run(placePerformersCommand, {
            positions: [{ performer: 8, x_steps: 1.4, y_steps: 3.6 }],
        });
        await run(arrangePerformersCommand, {
            performers: [8],
            op: "round_to_grid",
        });
        const [rx, ry] = stepsOf(8);
        expect(Math.abs(rx - Math.round(rx))).toBeLessThan(1e-3);
        expect(Math.abs(ry - Math.round(ry))).toBeLessThan(1e-3);
    });

    it("rotate turns them about a pivot as one step that undoes and redoes; the space ops take spacing_steps", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page = await page2Of(db);
        const field = await queryClient.fetchQuery(
            fieldPropertiesQueryOptions(),
        );
        const stepsOf = (id: number) => {
            const [x, y] = positionAt(id, 17);
            return [
                (x - field.centerFrontPoint.xPixels) / field.pixelsPerStep,
                (field.centerFrontPoint.yPixels - y) / field.pixelsPerStep,
            ];
        };
        const expectSteps = (id: number, x: number, y: number) => {
            const [sx, sy] = stepsOf(id);
            expect(sx).toBeCloseTo(x, 2);
            expect(sy).toBeCloseTo(y, 2);
        };
        const run = async (params: object) => {
            const { result } = await agent(db, arrangePerformersCommand, {
                ...params,
                when: { page },
            });
            expect(result.ok, JSON.stringify(result)).toBe(true);
            await timelineResolverSettled();
        };
        await agent(db, placePerformersCommand, {
            positions: [
                { performer: 8, x_steps: 0, y_steps: 4 },
                { performer: 9, x_steps: 4, y_steps: 4 },
            ],
            when: { page },
        });
        await timelineResolverSettled();
        // A quarter turn clockwise as drawn (front at the bottom) about 8: 9 goes toward the front
        const group = await getCurrentUndoGroup(db);
        await run({
            performers: [8, 9],
            op: "rotate",
            degrees: 90,
            pivot: { x_steps: 0, y_steps: 4 },
        });
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);
        expectSteps(8, 0, 4);
        expectSteps(9, 0, 0);
        await performUndo(db);
        await timelineResolverSettled();
        expectSteps(9, 4, 4);
        await performRedo(db);
        await timelineResolverSettled();
        expectSteps(9, 0, 0);
        await performUndo(db);
        await timelineResolverSettled();
        expectSteps(9, 4, 4);
        // A half turn about the side 1 edge of their box: 9 ends up on the other side of 8
        await run({
            performers: [8, 9],
            op: "rotate",
            degrees: 180,
            pivot: "side_1",
        });
        expectSteps(8, 0, 4);
        expectSteps(9, -4, 4);

        // N steps apart: the one nearest side 1 stays, the others follow toward side 2
        await agent(db, placePerformersCommand, {
            positions: [
                { performer: 8, x_steps: 3, y_steps: 4 },
                { performer: 9, x_steps: 0, y_steps: 6 },
                { performer: 10, x_steps: 10, y_steps: 2 },
            ],
            when: { page },
        });
        await timelineResolverSettled();
        const performers = [8, 9, 10];
        const spaced = {
            performers,
            op: "space_side_to_side",
            spacing_steps: 2,
        };
        const placed = await getCurrentUndoGroup(db);
        // A dry run writes nothing
        for (const params of [
            spaced,
            { performers, op: "rotate", degrees: 90 },
        ]) {
            const { result } = await runCommand(
                arrangePerformersCommand,
                { ...params, when: { page } },
                { surface: "agent", db, dryRun: true },
            );
            expect(result.ok).toBe(true);
        }
        expect(await getCurrentUndoGroup(db)).toBe(placed);
        expectSteps(8, 3, 4);
        await run(spaced);
        expect(await getCurrentUndoGroup(db)).toBe(placed + 1);
        expectSteps(9, 0, 6);
        expectSteps(8, 2, 4);
        expectSteps(10, 4, 2);
        for (const [step, x8] of [
            [performUndo, 3],
            [performRedo, 2],
            [performUndo, 3],
        ] as const) {
            await step(db);
            await timelineResolverSettled();
            expectSteps(8, x8, 4);
        }

        // Flips about a point of their box: its front edge, then its side 2 edge
        await run({ performers, op: "mirror_front_to_back", pivot: "front" });
        expectSteps(8, 3, 0);
        expectSteps(9, 0, -2);
        expectSteps(10, 10, 2);
        await run({ performers, op: "mirror_side_to_side", pivot: "side_2" });
        expectSteps(8, 17, 0);
        expectSteps(9, 20, -2);
        expectSteps(10, 10, 2);
    });

    it("the person's Distribute with the Steps box runs the same command on their selection", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page = await page2Of(db);
        await agent(db, placePerformersCommand, {
            positions: [
                { performer: 8, x_steps: 3, y_steps: 4 },
                { performer: 9, x_steps: 0, y_steps: 6 },
                { performer: 10, x_steps: 10, y_steps: 2 },
            ],
            when: { page },
        });
        await timelineResolverSettled();
        const field = await queryClient.fetchQuery(
            fieldPropertiesQueryOptions(),
        );
        const records = [8, 9, 10].map((id) => {
            const [x, y] = positionAt(id, 17);
            return { marcher_id: id, page_id: 0, x, y, notes: null };
        });
        // What the Steps box gives: 3 steps apart front to back, from the one nearest the back
        const expected = distributeAtInterval({
            marcherPages: records,
            axis: "y",
            steps: 3,
            fieldProperties: field,
        });
        useTimelineSelectionStore.getState().selectRange(9, 17);
        setSelectedMarchers([{ id: 8 }, { id: 9 }, { id: 10 }] as never);
        const group = await getCurrentUndoGroup(db);
        await arrangeSelection({
            op: "space_front_to_back",
            spacing_steps: 3,
        });
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);
        await timelineResolverSettled();
        for (const { marcher_id, x, y } of expected)
            expect(positionAt(marcher_id, 17)).toEqual([x, y]);
        // The Steps box has no upper limit, as before it ran through Arrange
        await arrangeSelection({
            op: "space_side_to_side",
            spacing_steps: 120,
        });
        expect(await getCurrentUndoGroup(db)).toBe(group + 2);
    });

    it("refuses degrees, spacing_steps and pivot where they don't belong, naming them", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page = await page2Of(db);
        const group = await getCurrentUndoGroup(db);
        for (const [params, param] of [
            [{ op: "rotate" }, "degrees"],
            [{ op: "line_side_to_side", degrees: 90 }, "degrees"],
            [{ op: "mirror_side_to_side", spacing_steps: 2 }, "spacing_steps"],
            [{ op: "rotate", degrees: 90, pivot: "middle" }, "pivot"],
            [{ op: "line_side_to_side", pivot: "center" }, "pivot"],
            [{ op: "space_front_to_back", pivot: "front" }, "pivot"],
            [
                { op: "round_to_grid", pivot: { x_steps: 0, y_steps: 4 } },
                "pivot",
            ],
        ] as const) {
            expect(
                (
                    await agent(db, arrangePerformersCommand, {
                        performers: [8, 9],
                        when: { page },
                        ...params,
                    })
                ).result,
            ).toMatchObject({ ok: false, code: "invalid_params", param });
        }
        expect(await getCurrentUndoGroup(db)).toBe(group);
    });

    it("an agent's edit isn't written when the show changed between its read and its write", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const page = await page2Of(db);
        const before = positionAt(8, 17);
        const ctx: CommandContext = {
            db,
            surface: "agent",
            dryRun: false,
            committed: () => false,
        };
        // (runCommand takes the revision when a call arrives; here the edit reads it itself)
        const result = await runPositionEdit(
            {
                marchers: [8],
                when: { page },
                // The person renames a marcher after the positions were read
                compute: async (records) => {
                    await transactionWithHistory(db, "rename", async (tx) => {
                        await tx
                            .update(schema.marchers)
                            .set({ name: "Moved on" })
                            .where(eq(schema.marchers.id, 1))
                            .run();
                    });
                    return records.map((r) => ({ ...r, x: r.x + 50 }));
                },
                summary: { done: "Done.", dryRun: "Would." },
                param: "marchers",
            },
            ctx,
        );
        expect(result).toMatchObject({ ok: false, code: "stale_revision" });
        await timelineResolverSettled();
        expect(positionAt(8, 17)).toEqual(before);
    });
});
