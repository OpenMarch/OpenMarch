import { afterEach, expect } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { eq, sql } from "drizzle-orm";
import type { PathParams, XY } from "@openmarch/core";
import { DbConnection, describeDbTests, schema } from "@/test/base";
import { keepFixturesInPageMode } from "@/test/timelineMode";
import { convertPagesToTimeline } from "@/test/convertPages";
import type Marcher from "@/global/classes/Marcher";
import { useSelectedMarchers } from "@/context/SelectedMarchersContext";
import {
    performRedo,
    performUndo,
    withTimelineWriteLock,
} from "@/db-functions/history";
import { dragTrail } from "@/db-functions/timelineTrailDrag";
import { moveMarchersInTarget } from "@/db-functions/timelineMoves";
import { editTrailPoints, removeTrail } from "@/db-functions/timelineTrails";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import type { FieldPointer } from "@/field/editor/fieldEditor";
import { setShapeField } from "@/shapes/field/shapeField";
import { runAction } from "@/shortcuts/registry";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import {
    startTimelineResolver,
    stopTimelineResolver,
    timelineResolverSettled,
    useTimelineResolverStore,
} from "@/timeline/timelineStore";
import {
    addPoint,
    clearPath,
    closePath,
    commitPoints,
    finishDrawing,
    openPath,
    startDrawing,
    usePathPenStore,
} from "../pathPenStore";
import { usePathPenActions } from "../usePathPen";
import { pathPenMode } from "../pathPenMode";
import { cancelFollowDrawing, grabEnd } from "../followDrag";
import { trailCornersOf } from "../trailCorners";

keepFixturesInPageMode("its tests convert the show themselves");

/**
 * A stored trail drawn again with the pen (Follow, points, Enter) keeps the corner the trail
 * before it left between two marchers (#1400, spec R-9″, ADR 0030), through the pen's own save.
 * Marchers 1 to 6 of the converted `marchersAndPages` show follow a trail round a corner on page 2,
 * then one straight on that was saved without the corner, as 0.2.2 saves it.
 */

const LINE = [1, 2, 3, 4, 5, 6];
const FIRST = { start: 9, end: 17 };
const SECOND = { start: 17, end: 33 };

const session = () => usePathPenStore.getState().session;
const resolver = () => useTimelineResolverStore.getState().resolver!;
const spots = (beat: number) =>
    LINE.map((m) => [...resolver().positionAt(m, beat)] as XY);
const versionOf = async (db: DbConnection) =>
    (await db
        .select({ version: sql<number>`user_version` })
        .from(sql`pragma_user_version`)
        .get())!.version;

const ZOOM = 2;
const pointer = ([x, y]: XY): FieldPointer => ({
    field: { x, y },
    screen: { x: x * ZOOM, y: y * ZOOM },
    button: 0,
    shift: false,
    alt: false,
    ctrl: false,
    meta: false,
    kind: "mouse",
});
/** A click on the field while drawing, through the pen's own press and release */
const clickField = (spot: XY, double = false) => {
    pathPenMode.press(pointer(spot), { isMac: false });
    pathPenMode.release(pointer(spot), { double, ownFirst: true });
};

const setUp = async (
    db: DbConnection,
    wrapper: (p: { children: React.ReactNode }) => React.JSX.Element,
) => {
    await convertPagesToTimeline(db);
    await startTimelineResolver(db);
    await timelineResolverSettled();
    const starts = spots(9);
    const step = (starts[1]![0] - starts[0]![0]) / 2;
    const corner: XY = [starts[5]![0] + 7 * step, starts[5]![1]];
    const turned: XY = [corner[0], corner[1] - 5 * step];
    const on: XY = [turned[0], turned[1] - 9 * step];
    const drag = (window: typeof FIRST, trail: XY[]) =>
        dragTrail({
            db,
            window,
            marcherIds: LINE,
            leaderId: 6,
            points: trail.map((at) => ({ at })),
            spacing: { kind: "keep" },
            step,
            ends: "trail",
        });
    const first = await drag(FIRST, [corner, turned]);
    await timelineResolverSettled();
    const { transitionId, routeId } = await drag(SECOND, [on]);
    const T = schema.timeline_transitions;
    // As 0.2.2 saved it
    await db
        .update(T)
        .set({ path_params: '{"waypoints":[],"ends":"along"}' })
        .where(eq(T.id, transitionId));
    await db.run(sql`PRAGMA user_version = 13`);
    stopTimelineResolver();
    await startTimelineResolver(db);
    await timelineResolverSettled();
    act(() => {
        useTimelineSelectionStore.setState({ playheadBeat: 25 });
    });
    setShapeField({
        fieldProperties: () =>
            FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES,
        zoom: () => ZOOM,
        marchers: () => [],
        drawn: () => new Map(),
    });
    const hook = renderHook(
        () => {
            usePathPenActions();
            return useSelectedMarchers()!;
        },
        { wrapper },
    );
    act(() => {
        hook.result.current.setSelectedMarchers(
            LINE.map(
                (id) =>
                    ({
                        id,
                        drill_number: `M${id}`,
                        type: "marcher",
                    }) as unknown as Marcher,
            ),
        );
    });
    await waitFor(() => expect(session()?.target.routeId).toBe(routeId));
    const kept = async () => {
        const row = await db
            .select()
            .from(T)
            .where(eq(T.id, transitionId))
            .get();
        return (JSON.parse(row!.path_params!) as PathParams).lineUp;
    };
    const route = async () => {
        const R = schema.timeline_routes;
        const row = await db.select().from(R).where(eq(R.id, routeId)).get();
        return JSON.parse(row!.geometry) as {
            from: XY;
            to: XY;
            points: { at: XY }[];
        };
    };
    const undoSteps = async () =>
        new Set(
            (await db.select().from(schema.history_undo).all()).map(
                (row) => row.history_group,
            ),
        ).size;
    /** How far anyone gets from the way on page 3: along to the corner, then across */
    const worst = async () => {
        await timelineResolverSettled();
        let off = 0;
        for (let b = 17; b <= 33; b += 0.25)
            for (const [x, y] of spots(b))
                off = Math.max(
                    off,
                    Math.min(Math.abs(y - corner[1]), Math.abs(x - corner[0])),
                );
        return off / step;
    };
    const drawAgain = async () => {
        act(() => void runAction("followTrail"));
        await waitFor(() => expect(session()?.phase).toBe("drawing"));
        expect(session()!.target.routeId).toBe(routeId);
        expect(session()!.follow ?? null).toBeNull();
    };
    const lineUp = [spots(17)[0], corner, turned];
    return { on, turned, lineUp, kept, worst, drawAgain, route, undoSteps, step, first, routeId }; // prettier-ignore
};

afterEach(() => {
    cleanup();
    act(() => clearPath());
    setShapeField(null);
    stopTimelineResolver();
});

describeDbTests("A stored trail drawn again with the pen (#1400)", (it) => {
    it("Follow, a point, Enter: keeps the corner, as it was drawn; its end spots stay; undo and redo", async ({
        db,
        wrapper,
        marchersAndPages: _,
    }) => {
        const { on, lineUp, kept, worst, drawAgain } = await setUp(db, wrapper);
        const ends = spots(33);
        const before = await worst();
        expect(before).toBeGreaterThan(0.25);
        expect(await versionOf(db)).toBe(13);

        await drawAgain();
        // The drawing starts along the line it will be saved with
        await waitFor(() =>
            expect(session()!.target.trail!.lineUp).toEqual(lineUp),
        );
        act(() => addPoint({ x: on[0], y: on[1] }));
        await act(async () => finishDrawing());
        expect(await kept()).toEqual(lineUp);
        expect(await versionOf(db)).toBe(28);
        expect(await worst()).toBeLessThan(1e-6);
        expect(spots(33)).toEqual(ends);

        await act(async () => {
            expect((await performUndo(db)).success).toBe(true);
        });
        expect(await kept()).toBeUndefined();
        expect(await worst()).toBeCloseTo(before, 9);
        await act(async () => {
            expect((await performRedo(db)).success).toBe(true);
        });
        expect(await kept()).toEqual(lineUp);
        expect(await worst()).toBeLessThan(1e-6);
    });

    it("a click on its end spot with nothing placed keeps the corner too, once", async ({
        db,
        wrapper,
        marchersAndPages: _,
    }) => {
        const { on, lineUp, kept, worst, drawAgain, route, undoSteps } =
            await setUp(db, wrapper);
        const ends = spots(33);
        const before = await worst();
        const drawn = await route();
        const steps = await undoSteps();

        // Enter with nothing placed is still Escape
        await drawAgain();
        await act(async () => finishDrawing());
        expect(session()!.phase).toBe("closed");
        expect(await kept()).toBeUndefined();
        expect(await undoSteps()).toBe(steps);

        // The second click of a double-click doesn't take it back
        await drawAgain();
        act(() => {
            clickField(on);
            clickField(on, true);
        });
        await waitFor(async () => expect(await kept()).toEqual(lineUp));
        await waitFor(() => expect(session()!.phase).toBe("closed"));
        expect(await versionOf(db)).toBe(28);
        expect(await worst()).toBeLessThan(1e-6);
        expect(spots(33)).toEqual(ends);
        const again = await route();
        expect([again.from, again.to, again.points.map((q) => q.at)]).toEqual([
            drawn.from,
            drawn.to,
            drawn.points.map((q) => q.at),
        ]);
        expect(await undoSteps()).toBe(steps + 1);

        // Nothing left to change: no edit
        await drawAgain();
        act(() => clickField(on));
        await waitFor(() => expect(session()!.phase).toBe("closed"));
        expect(await undoSteps()).toBe(steps + 1);

        await act(async () => {
            expect((await performUndo(db)).success).toBe(true);
        });
        expect(await kept()).toBeUndefined();
        expect(await worst()).toBeCloseTo(before, 9);
    });

    it("a straight stroke to its end spot keeps the corner as that click does", async ({
        db,
        wrapper,
        marchersAndPages: _,
    }) => {
        const { on, turned, lineUp, kept, drawAgain } = await setUp(
            db,
            wrapper,
        );
        await drawAgain();
        const along = (f: number): XY => [
            turned[0] + (on[0] - turned[0]) * f,
            turned[1] + (on[1] - turned[1]) * f,
        ];
        act(() => {
            pathPenMode.press(pointer(along(0.1)), { isMac: false });
            for (let f = 0.1; f <= 1; f += 0.02)
                pathPenMode.move(pointer(along(f)));
            pathPenMode.release(pointer(on), null);
        });
        await waitFor(async () => expect(await kept()).toEqual(lineUp));
    });

    it("a trail with a point on the way becomes the straight one that click draws", async ({
        db,
        wrapper,
        marchersAndPages: _,
    }) => {
        const { on, turned, lineUp, kept, worst, drawAgain, route, step, routeId } =
            await setUp(db, wrapper); // prettier-ignore
        const aside: XY = [on[0] + 2 * step, (on[1] + turned[1]) / 2];
        await act(async () =>
            editTrailPoints({
                db,
                routeId,
                points: [{ at: aside }, { at: on }],
            }),
        );
        expect(await worst()).toBeGreaterThan(1);
        await waitFor(() => expect(session()!.points).toHaveLength(2));
        await drawAgain();
        act(() => clickField(on));
        await waitFor(async () => expect(await kept()).toEqual(lineUp));
        expect((await route()).points.map((q) => q.at)).toEqual([on]);
        expect(await worst()).toBeLessThan(1e-6);
    });

    it("that click writes nothing when the line walks the same corner, also with its tail moved", async ({
        db,
        wrapper,
        marchersAndPages: _,
    }) => {
        const { on, turned, lineUp, kept, drawAgain, route, undoSteps, step } =
            await setUp(db, wrapper); // prettier-ignore
        const aside: XY = [on[0] + 2 * step, (on[1] + turned[1]) / 2];
        await drawAgain();
        // Clicked in the app: the leg the drawing shows to the end spot is saved too
        act(() => clickField(aside));
        const placed = session()!.points.map((q): XY => [q.at.x, q.at.y]);
        expect(placed).toHaveLength(1);
        act(() => clickField(on));
        await waitFor(async () => expect(await kept()).toEqual(lineUp));
        await waitFor(() => expect(session()!.phase).toBe("closed"));
        const bent = await route();
        expect(bent.points.map((q) => q.at)).toEqual([...placed, on]);
        expect(bent.to).toEqual(on);

        const tail = spots(17)[0]!;
        await act(async () => {
            await moveMarchersInTarget({
                db,
                target: { kind: "range", ...FIRST },
                moves: [{ marcherId: 1, x: tail[0] - step, y: tail[1] }],
            });
            await timelineResolverSettled();
        });
        const steps = await undoSteps();
        await drawAgain();
        act(() => clickField(on));
        await waitFor(() => expect(session()!.phase).toBe("closed"));
        expect(await route()).toEqual(bent);
        expect(await undoSteps()).toBe(steps);
    });

    it("a click that waits for another edit ends only its own drawing, and loses no points", async ({
        db,
        wrapper,
        marchersAndPages: _,
    }) => {
        const { on, turned, kept, drawAgain, undoSteps, step } = await setUp(
            db,
            wrapper,
        );
        const steps = await undoSteps();
        /** Clicks the end spot while an edit is being written, does `then`, and lets it finish */
        const clickWhileBusy = async (then: () => void) => {
            // The line it starts along has been read, so the click's look is what waits
            await waitFor(() => expect(session()!.replaced).toBeDefined());
            let done = () => {};
            const writing = new Promise<void>((resolve) => (done = resolve));
            const busy = withTimelineWriteLock(() => writing);
            act(() => clickField(on));
            act(then);
            await act(async () => {
                done();
                await busy;
                await waitFor(() =>
                    expect(usePathPenStore.getState().saving).toBe(false),
                );
            });
        };

        // Escape, then the same trail drawn again
        await drawAgain();
        await clickWhileBusy(() => {
            const { target } = session()!;
            closePath();
            startDrawing(target, "M6");
        });
        expect(session()!.phase).toBe("drawing");
        expect(await kept()).toBeUndefined();
        act(() => closePath());

        // A point placed and Enter: the drawing goes on
        await drawAgain();
        await clickWhileBusy(() => {
            addPoint({ x: on[0] + step, y: (on[1] + turned[1]) / 2 });
            void finishDrawing();
        });
        expect(session()).toMatchObject({ phase: "drawing" });
        expect(session()!.points).toHaveLength(1);
        expect(await undoSteps()).toBe(steps);
    });

    it("runs to where the leader ends now, once the end spots have moved on, never past them and back", async ({
        db,
        wrapper,
        marchersAndPages: _,
    }) => {
        const { on, turned, drawAgain, route, step } = await setUp(db, wrapper);
        const ends = spots(33);
        const moved: XY = [ends[5]![0], ends[5]![1] - 8 * step];
        await act(async () => {
            await moveMarchersInTarget({
                db,
                target: { kind: "range", ...SECOND },
                moves: LINE.map((marcherId, i) => ({
                    marcherId,
                    x: ends[i]![0],
                    y: ends[i]![1] - 8 * step,
                })),
            });
            await timelineResolverSettled();
        });
        await waitFor(() =>
            expect(session()!.target.trail!.members.at(-1)!.to).toEqual({
                x: moved[0],
                y: moved[1],
            }),
        );
        const stored = session()!.target.to;
        /** The farthest anyone walks back down the field, in steps */
        const back = async () => {
            await timelineResolverSettled();
            let most = 0;
            let low = spots(17).map(([, y]) => y);
            for (let b = 17; b <= 33; b += 0.125) {
                const now = spots(b).map(([, y]) => y);
                now.forEach((y, i) => (most = Math.max(most, y - low[i]!)));
                low = low.map((y, i) => Math.min(y, now[i]!));
            }
            return most / step;
        };

        // The drawing ends there, and Escape shows the trail as it's stored
        await drawAgain();
        expect(session()!.target.to).toEqual({ x: moved[0], y: moved[1] });
        act(() => closePath());
        expect(session()!.target.to).toEqual(stored);

        // A point on the leader's spot, one short of it, then one a hair past it
        const middle: XY = [on[0], (on[1] + turned[1]) / 2];
        for (const [placed, saved] of [
            [moved, [moved]],
            [middle, [middle, moved]],
            [[moved[0], moved[1] - 0.1], [[moved[0], moved[1] - 0.1]]],
        ] as [XY, XY[]][]) {
            await drawAgain();
            act(() => addPoint({ x: placed[0], y: placed[1] }));
            await act(async () => finishDrawing());
            expect((await route()).points.map((q) => q.at)).toEqual(saved);
            expect(await back()).toBeLessThan(0.02);
            await waitFor(() => expect(session()!.phase).toBe("closed"));
        }
    });

    it("a save that ends late leaves the drawing started since alone", async ({
        db,
        wrapper,
        marchersAndPages: _,
    }) => {
        const { on, turned, drawAgain, step } = await setUp(db, wrapper);
        await drawAgain();
        await waitFor(() => expect(session()!.replaced).toBeDefined());
        const saves: XY = [on[0], on[1] + step];
        act(() => addPoint({ x: saves[0], y: saves[1] }));
        let done = () => {};
        const writing = new Promise<void>((resolve) => (done = resolve));
        const busy = withTimelineWriteLock(() => writing);
        let saved!: Promise<void>;
        act(() => {
            saved = finishDrawing();
            const { target } = session()!;
            closePath();
            startDrawing(target, "M6");
            addPoint({ x: on[0] + step, y: (on[1] + turned[1]) / 2 });
        });
        await act(async () => {
            done();
            await busy;
            await saved;
        });
        expect(session()!.phase).toBe("drawing");
        expect(session()!.points).toHaveLength(1);

        // Escape from it shows what was saved, not the trail from before
        act(() => closePath());
        await waitFor(() => {
            expect(session()!.phase).toBe("closed");
            expect(session()!.points.map((q) => [q.at.x, q.at.y])).toEqual([
                saves,
                on,
            ]);
        });
    });

    it("starts along the line read for it, not one read for a drawing given up", async ({
        db,
        wrapper,
        marchersAndPages: _,
    }) => {
        const { lineUp, drawAgain, step } = await setUp(db, wrapper);
        await drawAgain();
        await waitFor(() =>
            expect(session()!.target.trail!.lineUp).toEqual(lineUp),
        );
        act(() => closePath());
        const { target } = session()!;
        const at4 = spots(17)[3]!;
        let done = () => {};
        const writing = new Promise<void>((resolve) => (done = resolve));
        const busy = withTimelineWriteLock(() => writing);
        await act(async () => {
            // Each waits its turn: this drawing's read, an edit that moves a marcher beside the
            // corner off it, then the next drawing's read
            startDrawing(target, "M6");
            closePath();
            const edit = moveMarchersInTarget({
                db,
                target: { kind: "range", ...FIRST },
                moves: [{ marcherId: 4, x: at4[0] - step, y: at4[1] - step }],
            });
            startDrawing(target, "M6");
            done();
            await Promise.all([busy, edit]);
            await withTimelineWriteLock(async () => {});
        });
        expect(session()!.phase).toBe("drawing");
        expect(session()!.replaced).toBe(target);
        expect(session()!.target.trail!.lineUp).toBeNull();
    });

    it("nor does a late save of the Follow tool's drag end the next one", async ({
        db,
        wrapper,
        marchersAndPages: _,
    }) => {
        const { on, turned, step, routeId } = await setUp(db, wrapper);
        await act(async () => {
            await removeTrail({ db, routeId });
            await timelineResolverSettled();
        });
        await waitFor(() => expect(session()).toBeNull());
        act(() => {
            useTimelineSelectionStore.setState({
                selection: { kind: "range", ...SECOND },
            });
        });
        act(() => void runAction("followTrail"));
        await waitFor(() => expect(session()?.follow).toBeTruthy());
        let done = () => {};
        const writing = new Promise<void>((resolve) => (done = resolve));
        const busy = withTimelineWriteLock(() => writing);
        let saved!: Promise<void>;
        act(() => {
            grabEnd(6);
            addPoint({ x: on[0], y: on[1] });
            saved = finishDrawing();
            cancelFollowDrawing();
            grabEnd(6);
            addPoint({ x: turned[0], y: turned[1] - 2 * step });
            addPoint({ x: turned[0] + step, y: turned[1] - 4 * step });
        });
        await act(async () => {
            done();
            await busy;
            await saved;
        });
        expect(session()!.follow!.grabbed).toBe(6);
        expect(session()!.points).toHaveLength(2);

        // Out of the tool, the trail saved meanwhile shows
        act(() => {
            cancelFollowDrawing();
            closePath();
        });
        await waitFor(() => expect(session()?.phase).toBe("closed"));
        expect(session()!.target.trail).toBeTruthy();
    });

    it("a save of the Follow tool's drag that fails after Escape leaves the tool open", async ({
        db,
        wrapper,
        marchersAndPages: _,
    }) => {
        const { routeId } = await setUp(db, wrapper);
        await act(async () => {
            await removeTrail({ db, routeId });
            await timelineResolverSettled();
        });
        await waitFor(() => expect(session()).toBeNull());
        act(() => {
            useTimelineSelectionStore.setState({
                selection: { kind: "range", ...SECOND },
            });
        });
        act(() => void runAction("followTrail"));
        await waitFor(() => expect(session()?.follow).toBeTruthy());
        /** A trail of no length, which is refused, finished while the show is busy */
        const refused = async (then: () => void) => {
            let done = () => {};
            const writing = new Promise<void>((resolve) => (done = resolve));
            const busy = withTimelineWriteLock(() => writing);
            let saved!: Promise<void>;
            act(() => {
                grabEnd(6);
                addPoint(session()!.target.from);
                saved = finishDrawing();
                then();
            });
            await act(async () => {
                done();
                await busy;
                await saved;
            });
        };
        await refused(() => cancelFollowDrawing());
        expect(session()?.follow).toBeTruthy();
        expect(session()!.follow!.grabbed).toBeNull();
        await refused(() => {});
        expect(session()).toBeNull();
    });

    it("a late save leaves the trail opened for editing since open", async ({
        db,
        wrapper,
        marchersAndPages: _,
    }) => {
        const { on, turned, drawAgain } = await setUp(db, wrapper);
        await drawAgain();
        let done = () => {};
        const writing = new Promise<void>((resolve) => (done = resolve));
        const busy = withTimelineWriteLock(() => writing);
        let saved!: Promise<void>;
        act(() => {
            addPoint({ x: on[0], y: (on[1] + turned[1]) / 2 });
            saved = finishDrawing();
            closePath();
            openPath();
        });
        expect(session()!.phase).toBe("open");
        await act(async () => {
            done();
            await busy;
            await saved;
            await timelineResolverSettled();
        });
        expect(session()!.phase).toBe("open");
        // what was saved shows
        await waitFor(() => expect(session()!.points).toHaveLength(2));
    });

    it("shows the turning counts it will be saved with", async ({
        db,
        wrapper,
        marchersAndPages: _,
    }) => {
        const { on, turned, lineUp, drawAgain, step } = await setUp(
            db,
            wrapper,
        );
        await drawAgain();
        await waitFor(() =>
            expect(session()!.target.trail!.lineUp).toEqual(lineUp),
        );
        const aside = { x: on[0] + 3 * step, y: (on[1] + turned[1]) / 2 };
        act(() => addPoint(aside));
        const counts = () =>
            trailCornersOf(session()!)!.corners.map((c) =>
                c.turns.map((t) => Number(t.count.toFixed(6))),
            );
        const drawn = counts();
        expect(drawn.length).toBeGreaterThan(1);
        await act(async () => finishDrawing());
        await waitFor(() => expect(session()!.points[0]!.id).toBeDefined());
        expect(session()!.phase).toBe("closed");
        expect(counts()).toEqual(drawn);
    });

    it("keeps a corner it has when the earlier trail is gone or a marcher has moved", async ({
        db,
        wrapper,
        marchersAndPages: _,
    }) => {
        const { on, lineUp, kept, worst, drawAgain, step, first } = await setUp(
            db,
            wrapper,
        );
        const redraw = async () => {
            await drawAgain();
            act(() => addPoint({ x: on[0], y: on[1] }));
            await act(async () => finishDrawing());
            await timelineResolverSettled();
        };
        await redraw();
        expect(await kept()).toEqual(lineUp);

        // Marcher 4, beside the corner, a quarter step off the line and back
        const at4 = spots(17)[3]!;
        const nudge = (by: number) =>
            act(async () => {
                await moveMarchersInTarget({
                    db,
                    target: { kind: "range", ...FIRST },
                    moves: [{ marcherId: 4, x: at4[0] + by, y: at4[1] }],
                });
                await timelineResolverSettled();
            });
        await nudge(0.25 * step);
        await redraw();
        expect(await kept()).toEqual(lineUp);
        await nudge(0);
        expect(await worst()).toBeLessThan(1e-6);

        await act(async () => {
            await removeTrail({ db, routeId: first.routeId });
        });
        await redraw();
        expect(await kept()).toEqual(lineUp);
        expect(await worst()).toBeLessThan(1e-6);
    });

    it("Escape shows the trail as it's stored; a point edit leaves its line as it was", async ({
        db,
        wrapper,
        marchersAndPages: _,
    }) => {
        const { on, turned, lineUp, kept, worst, drawAgain } = await setUp(
            db,
            wrapper,
        );
        const before = await worst();
        await drawAgain();
        await waitFor(() =>
            expect(session()!.target.trail!.lineUp).toEqual(lineUp),
        );
        act(() => closePath());
        expect(session()).toMatchObject({ phase: "closed" });
        expect(session()!.target.trail!.lineUp ?? null).toBeNull();

        act(() => void runAction("editPath"));
        expect(session()!.phase).toBe("open");
        const points = session()!.points;
        const middle = { x: on[0], y: (on[1] + turned[1]) / 2 };
        await act(async () =>
            commitPoints([{ at: middle }, ...points], points),
        );
        expect(await kept()).toBeUndefined();
        expect(await versionOf(db)).toBe(13);
        expect(await worst()).toBeCloseTo(before, 9);
    });
});
