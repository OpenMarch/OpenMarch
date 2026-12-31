import { afterEach, describe, expect, it as plainIt } from "vitest";
import { createResolver, type XY } from "@openmarch/core";
import { DbConnection, describeDbTests } from "@/test/base";
import { keepFixturesInPageMode } from "@/test/timelineMode";
import { convertPagesToTimeline } from "@/test/convertPages";
import { readTimelineTables } from "@/timeline/timelineRows";
import { useTimelineResolverStore } from "@/timeline/timelineStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { dragTrail } from "@/db-functions/timelineTrailDrag";
import { removeTrail } from "@/db-functions/timelineTrails";
import { performUndo } from "@/db-functions/history";
import { boxPressSelection, canReachInside, enterBox } from "../boxSelection";
import { useBoxSelectionStore } from "../boxSelectionStore";
import {
    followPlacedBoxChanges,
    placedBoxesRead,
    readPlacedRecipes,
    usePlacedBoxStore,
} from "../placedBoxStore";
import { trailEndRecipeIds } from "../trailEnds";

keepFixturesInPageMode("its tests convert the show and drag out a trail");

/**
 * Fork #1101: a click on a marcher at a follow-the-leader trail's end picks that marcher. Dragging
 * out a trail saves its end spots as a shape (DL-11), and the field's press rule took a click on
 * any placed shape's member as a click on the whole shape.
 */

const WINDOW = { start: 9, end: 17 };

/** The stores the field's press rule reads, from the file as it is now, shown at `beat` */
async function showFile(db: DbConnection, beat: number) {
    usePlacedBoxStore.setState(await readPlacedRecipes(db));
    useTimelineResolverStore.setState({
        resolver: createResolver((await readTimelineTables(db)).snapshot),
    });
    useTimelineSelectionStore.setState({ cursorBeat: beat });
    useBoxSelectionStore.setState({ enabled: true, inside: null });
}

/** Marchers 1 to 4 follow marcher 4 out of their line at page 2's start, round one corner */
async function dragOutTrail(db: DbConnection) {
    await convertPagesToTimeline(db);
    const r = createResolver((await readTimelineTables(db)).snapshot);
    const at = (m: number) => r.positionAt(m, 9) as XY;
    const step = (at(2)[0] - at(1)[0]) / 2;
    const leader = at(4);
    const corner: XY = [leader[0], leader[1] - 10 * step];
    return await dragTrail({ db, window: WINDOW, marcherIds: [1, 2, 3, 4], leaderId: 4, points: [{ at: corner }], spacing: { kind: "keep" }, step, ends: "trail" }); // prettier-ignore
}

/** The recipes as the app has read them back, with the resolver rebuilt from the file */
async function readBack(db: DbConnection) {
    await placedBoxesRead();
    useTimelineResolverStore.setState({
        resolver: createResolver((await readTimelineTables(db)).snapshot),
    });
}

let stopFollowing: (() => void) | null = null;

afterEach(() => {
    stopFollowing?.();
    stopFollowing = null;
    usePlacedBoxStore.setState({
        recipes: [],
        ends: new Map(),
        trailEnds: new Set(),
    });
    useTimelineResolverStore.setState({ resolver: null });
    useTimelineSelectionStore.setState({ cursorBeat: null });
    useBoxSelectionStore.setState({
        enabled: false,
        inside: null,
        selected: null,
    });
});

describeDbTests("a click at a trail's end (#1101)", (it) => {
    it("picks the marcher, not the end shape; with the trail removed, the shape is selected whole again", async ({
        db,
        marchersAndPages: _,
    }) => {
        const result = await dragOutTrail(db);
        await showFile(db, WINDOW.end);
        // The end spots are a shape, and it's on the field at the trail's end
        const recipe = usePlacedBoxStore
            .getState()
            .recipes.find((r) => r.id === result.recipeId)!;
        expect(recipe.members.map((m) => m.marcherId).sort()).toEqual([
            1, 2, 3, 4,
        ]);

        // A plain click is the field's own: it selects marcher 2 alone
        expect(boxPressSelection(2, false, [])).toBeNull();
        // With the whole shape selected (Select shape), a click narrows to the marcher
        expect(boxPressSelection(2, false, [1, 2, 3, 4])).toBeNull();
        // $mod has nothing to reach inside
        expect(canReachInside(2)).toBe(false);

        // The same Line without the trail is a plain placed shape: a click takes it whole
        await removeTrail({ db, routeId: result.routeId });
        await showFile(db, WINDOW.end);
        expect(
            boxPressSelection(2, false, [])
                ?.slice()
                .sort((a, b) => a - b),
        ).toEqual([1, 2, 3, 4]);
        expect(canReachInside(2)).toBe(true);
    });

    it("Select only this marcher goes inside the end shape", async ({
        db,
        marchersAndPages: _,
    }) => {
        await dragOutTrail(db);
        await showFile(db, WINDOW.end);

        enterBox(2);
        expect(useBoxSelectionStore.getState().inside).not.toBeNull();
    });

    it("reads the trail ends again when Remove trail is undone", async ({
        db,
        marchersAndPages: _,
    }) => {
        stopFollowing = followPlacedBoxChanges();
        const result = await dragOutTrail(db);
        useTimelineSelectionStore.setState({ cursorBeat: WINDOW.end });
        useBoxSelectionStore.setState({ enabled: true, inside: null });

        await removeTrail({ db, routeId: result.routeId });
        await readBack(db);
        expect(boxPressSelection(2, false, [])).toHaveLength(4);

        await performUndo(db);
        await readBack(db);
        expect((await readPlacedRecipes(db)).trailEnds.size).toBe(1);
        expect(boxPressSelection(2, false, [])).toBeNull();
    });
});

describe("trailEndRecipeIds", () => {
    const trails = [{ timelineId: 10, marcherIds: [1, 2, 3] }];
    plainIt("a shape whose every member is in a trail of its move", () => {
        expect(
            trailEndRecipeIds(
                [
                    {
                        id: 1,
                        timelineId: 10,
                        members: [{ marcherId: 1 }, { marcherId: 2 }],
                    },
                ],
                trails,
            ),
        ).toEqual(new Set([1]));
    });
    plainIt(
        "not a shape with someone off the trail, one in another move, the homes' or an empty one",
        () => {
            expect(
                trailEndRecipeIds(
                    [
                        {
                            id: 1,
                            timelineId: 10,
                            members: [{ marcherId: 1 }, { marcherId: 9 }],
                        },
                        { id: 2, timelineId: 11, members: [{ marcherId: 1 }] },
                        {
                            id: 3,
                            timelineId: null,
                            members: [{ marcherId: 1 }],
                        },
                        { id: 4, timelineId: 10, members: [] },
                    ],
                    trails,
                ),
            ).toEqual(new Set());
        },
    );
});
