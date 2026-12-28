import { afterEach, expect } from "vitest";
import { DbConnection, describeDbTests } from "@/test/base";
import { readShowTiming } from "@/timeline/showTiming";
import {
    startTimelineResolver,
    stopTimelineResolver,
    timelineResolverSettled,
    useTimelineResolverStore,
} from "@/timeline/timelineStore";
import { performUndo } from "@/db-functions/history";
import { createLastPage, deletePages } from "@/db-functions/page";
import {
    moveMarchersInTarget,
    type TimelineEditTarget,
} from "@/db-functions/timelineMoves";
import {
    readAllShapeRecipes,
    saveShapeRecipeInTransaction,
} from "@/db-functions/shapeRecipes";
import { boxMembershipEdit } from "../placed/boxMembership";

/**
 * Placed boxes stay true to the field through coordinate edits
 * (docs/timeline/research/shapes/07-placed-boxes.md): moving every member moves the box, moving
 * some leaves holes, and an edit on a later page saves its own copy, all in the edit's undo step.
 */

afterEach(() => stopTimelineResolver());

const PAGE2 = { kind: "range", start: 9, end: 17 } as const;
const PAGE3 = { kind: "range", start: 17, end: 25 } as const;

const resolver = () => useTimelineResolverStore.getState().resolver!;

/** Pages 1–4, nobody moved yet */
const show = async (db: DbConnection) => {
    const pages = [...(await readShowTiming(db)).pages].sort(
        (a, b) => a.order - b.order,
    );
    await deletePages({
        db,
        pageIds: new Set(pages.filter((p) => p.order >= 2).map((p) => p.id)),
    });
    for (let i = 0; i < 3; i++) await createLastPage({ db, newPageCounts: 8 });
    await startTimelineResolver(db);
    return resolver().marcherIds().slice(0, 4);
};

/** A 2 × 2 box, 20 apart, its back-left marcher at (100, 40) */
const SPOTS = [
    { x: 100, y: 40 },
    { x: 120, y: 40 },
    { x: 100, y: 60 },
    { x: 120, y: 60 },
];
const BOX = {
    center: { x: 110, y: 50 },
    rotation: 0,
    files: 2,
    across: 20,
    deep: 20,
    pattern: "grid",
    shortRank: "center",
    shortRankAt: "back",
    spots: 4,
};

/** Places the box on page 2, like the Shape tool's Place, moved down by `dy` */
const place = async (db: DbConnection, ids: readonly number[], dy = 0) => {
    const spots = SPOTS.map((s) => ({ x: s.x, y: s.y + dy }));
    await moveMarchersInTarget({
        db,
        target: PAGE2,
        moves: ids.map((marcherId, i) => ({ marcherId, ...spots[i]! })),
        afterWrite: async (tx, timelineId) => {
            await saveShapeRecipeInTransaction({
                tx,
                timelineId,
                recipe: {
                    kind: "block",
                    kindVersion: 1,
                    params: {
                        ...BOX,
                        center: { x: BOX.center.x, y: BOX.center.y + dy },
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
};

/** A coordinate edit with box membership kept, as the app's edits do */
const edit = async (
    db: DbConnection,
    target: TimelineEditTarget & { kind: "range" },
    moves: { marcherId: number; x: number; y: number }[],
    trades?: ReadonlyMap<number, number>,
) => {
    const membership = boxMembershipEdit({
        moves,
        trades,
        beat: target.end,
        positionOf: (id) => {
            const [x, y] = resolver().positionAt(id, target.end);
            return { x, y };
        },
    });
    await moveMarchersInTarget({
        db,
        target,
        moves,
        afterWrite: membership.afterWrite,
    });
    await timelineResolverSettled();
    return membership.leaves;
};

describeDbTests("Placed box membership", (it) => {
    it("moving every member the same way moves the box", async ({
        db,
        marchersAndPages: _,
    }) => {
        const ids = await show(db);
        await place(db, ids);
        const [before] = await readAllShapeRecipes(db);
        const leaves = await edit(
            db,
            PAGE2,
            ids.map((marcherId, i) => ({
                marcherId,
                x: SPOTS[i]!.x + 10,
                y: SPOTS[i]!.y,
            })),
        );
        expect(leaves).toEqual([]);
        const after = await readAllShapeRecipes(db);
        expect(after).toHaveLength(1);
        expect(after[0]!.id).toBe(before!.id);
        expect(after[0]!.params).toMatchObject({ center: { x: 120, y: 50 } });
        expect(after[0]!.members.map((m) => m.x)).toEqual([110, 130, 110, 130]);
    });

    it("moving one member takes it out and leaves a hole, one undo step", async ({
        db,
        marchersAndPages: _,
    }) => {
        const ids = await show(db);
        await place(db, ids);
        const leaves = await edit(db, PAGE2, [
            { marcherId: ids[1]!, x: 300, y: 300 },
        ]);
        expect(leaves.map((l) => l.left)).toEqual([[ids[1]]]);
        const [after] = await readAllShapeRecipes(db);
        expect(after!.members.map((m) => m.marcherId)).toEqual([
            ids[0],
            ids[2],
            ids[3],
        ]);
        expect(after!.params).toMatchObject({ spots: 4 });

        await performUndo(db);
        await timelineResolverSettled();
        const [undone] = await readAllShapeRecipes(db);
        expect(undone!.members).toHaveLength(4);
        expect(resolver().positionAt(ids[1]!, PAGE2.end)).toEqual([120, 40]);
    });

    it("Basic: dragging one member back to where it started the page clears its move there, leaves a hole and offers to fill it", async ({
        db,
        marchersAndPages: _,
    }) => {
        const ids = await show(db);
        await place(db, ids);
        const [x, y] = resolver().positionAt(ids[1]!, PAGE2.start);
        const moves = [{ marcherId: ids[1]!, x, y }];
        const membership = boxMembershipEdit({
            moves,
            beat: PAGE2.end,
            positionOf: (id) => {
                const [px, py] = resolver().positionAt(id, PAGE2.end);
                return { x: px, y: py };
            },
        });
        const result = await moveMarchersInTarget({
            db,
            target: {
                kind: "point",
                beat: PAGE2.end,
                box: { start: PAGE2.start, end: PAGE2.end },
            },
            moves,
            afterWrite: membership.afterWrite,
        });
        await timelineResolverSettled();
        expect(result.cleared).toEqual([ids[1]]);
        expect(membership.leaves.map((l) => l.left)).toEqual([[ids[1]]]);
        const [after] = await readAllShapeRecipes(db);
        expect(after!.members.map((m) => m.marcherId)).toEqual([
            ids[0],
            ids[2],
            ids[3],
        ]);
        expect(after!.params).toMatchObject({ spots: 4 });
    });

    it("an edit on a later page copies the box there and leaves the earlier one", async ({
        db,
        marchersAndPages: _,
    }) => {
        const ids = await show(db);
        await place(db, ids);
        const [placed] = await readAllShapeRecipes(db);
        await edit(
            db,
            PAGE3,
            ids.map((marcherId, i) => ({
                marcherId,
                x: SPOTS[i]!.x,
                y: SPOTS[i]!.y + 20,
            })),
        );
        const after = await readAllShapeRecipes(db);
        expect(after).toHaveLength(2);
        expect(after.find((r) => r.id === placed!.id)).toEqual(placed);
        const copy = after.find((r) => r.id !== placed!.id)!;
        expect(copy.timelineId).not.toBe(placed!.timelineId);
        expect(copy.members.map((m) => m.y)).toEqual([60, 60, 80, 80]);
    });

    it("an edit on a later page that takes one member away offers no fill for a copy that kept no one", async ({
        db,
        marchersAndPages: _,
    }) => {
        const ids = await show(db);
        await place(db, ids);
        // Only the moved marcher is in page 3's move, so the copy there has none of the others
        const leaves = await edit(db, PAGE3, [
            { marcherId: ids[1]!, x: 300, y: 300 },
        ]);
        const stored = new Set(
            (await readAllShapeRecipes(db)).map((r) => r.id),
        );
        for (const leave of leaves) expect(stored).toContain(leave.recipeId);
        expect(leaves).toEqual([]);
    });

    it("an edit that touches no box writes nothing of its own", async ({
        db,
        marchersAndPages: _,
    }) => {
        const ids = await show(db);
        const leaves = await edit(db, PAGE2, [
            { marcherId: ids[0]!, x: 10, y: 10 },
        ]);
        expect(leaves).toEqual([]);
        expect(await readAllShapeRecipes(db)).toEqual([]);
    });

    /** Who stands on which spot of each stored shape, by slot */
    const bySlot = async (db: DbConnection) =>
        (await readAllShapeRecipes(db)).map((r) =>
            Object.fromEntries(r.members.map((m) => [m.slot, m.marcherId])),
        );

    /** `a` and `b` swap positions at page 2's end, as Swap does (#1699) */
    const swapAt = (db: DbConnection, a: number, b: number) => {
        const at = (id: number) => {
            const [x, y] = resolver().positionAt(id, PAGE2.end);
            return { x, y };
        };
        const [pa, pb] = [at(a), at(b)];
        return edit(
            db,
            PAGE2,
            [
                { marcherId: a, ...pb },
                { marcherId: b, ...pa },
            ],
            new Map([
                [a, b],
                [b, a],
            ]),
        );
    };

    it("a swap inside a shape trades the two spots and keeps it whole, one undo step", async ({
        db,
        marchersAndPages: _,
    }) => {
        const ids = await show(db);
        await place(db, ids);
        const [placed] = await readAllShapeRecipes(db);
        const leaves = await swapAt(db, ids[0]!, ids[3]!);
        expect(leaves).toEqual([]);
        const after = await readAllShapeRecipes(db);
        expect(after).toHaveLength(1);
        expect(after[0]!.id).toBe(placed!.id);
        expect(after[0]!.params).toEqual(placed!.params);
        expect(await bySlot(db)).toEqual([
            { 0: ids[3], 1: ids[1], 2: ids[2], 3: ids[0] },
        ]);
        // Every member still stands on its spot: the shape is shown
        for (const m of after[0]!.members)
            expect(resolver().positionAt(m.marcherId, PAGE2.end)).toEqual([
                m.x,
                m.y,
            ]);

        await performUndo(db);
        await timelineResolverSettled();
        expect(await readAllShapeRecipes(db)).toEqual([placed]);
        expect(resolver().positionAt(ids[0]!, PAGE2.end)).toEqual([100, 40]);
    });

    it("a swap with a marcher outside the shape: the outsider takes the place, the insider leaves", async ({
        db,
        marchersAndPages: _,
    }) => {
        const ids = await show(db);
        const outsider = resolver().marcherIds()[4]!;
        await place(db, ids);
        const [placed] = await readAllShapeRecipes(db);
        const leaves = await swapAt(db, ids[1]!, outsider);
        expect(leaves).toEqual([]);
        expect(await bySlot(db)).toEqual([
            { 0: ids[0], 1: outsider, 2: ids[2], 3: ids[3] },
        ]);

        await performUndo(db);
        await timelineResolverSettled();
        expect(await readAllShapeRecipes(db)).toEqual([placed]);
    });

    it("a swap between two shapes: each takes the other's place", async ({
        db,
        marchersAndPages: _,
    }) => {
        const ids = await show(db);
        const others = resolver().marcherIds().slice(4, 8);
        await place(db, ids);
        await place(db, others, 100);
        const placed = await readAllShapeRecipes(db);
        const leaves = await swapAt(db, ids[2]!, others[1]!);
        expect(leaves).toEqual([]);
        const after = await readAllShapeRecipes(db);
        expect(after.map((r) => r.id)).toEqual(placed.map((r) => r.id));
        expect(await bySlot(db)).toEqual([
            { 0: ids[0], 1: ids[1], 2: others[1], 3: ids[3] },
            { 0: others[0], 1: ids[2], 2: others[2], 3: others[3] },
        ]);

        await performUndo(db);
        await timelineResolverSettled();
        expect(await readAllShapeRecipes(db)).toEqual(placed);
    });

    it("a swap between two one-member groups keeps both", async ({
        db,
        marchersAndPages: _,
    }) => {
        const ids = await show(db);
        await place(db, [ids[0]!]);
        await place(db, [ids[1]!], 100);
        const placed = await readAllShapeRecipes(db);
        expect(placed).toHaveLength(2);
        const leaves = await swapAt(db, ids[0]!, ids[1]!);
        expect(leaves).toEqual([]);
        const after = await readAllShapeRecipes(db);
        expect(after).toHaveLength(2);
        expect(after.map((r) => r.members.map((m) => m.marcherId))).toEqual([
            [ids[1]],
            [ids[0]],
        ]);
    });

    /** `a` and `b` swap positions on page 3, where both stand as page 2 left them */
    const swapHeld = (db: DbConnection, a: number, b: number) => {
        const at = (id: number) => {
            const [x, y] = resolver().positionAt(id, PAGE3.end);
            return { x, y };
        };
        const [pa, pb] = [at(a), at(b)];
        return edit(
            db,
            PAGE3,
            [
                { marcherId: a, ...pb },
                { marcherId: b, ...pa },
            ],
            new Map([
                [a, b],
                [b, a],
            ]),
        );
    };

    it("a swap in a shape held from an earlier page copies no half a shape there", async ({
        db,
        marchersAndPages: _,
    }) => {
        const ids = await show(db);
        await place(db, ids);
        const placed = await readAllShapeRecipes(db);
        // Nobody else is in page 3's move, so a copy there could only hold the two swapped
        const leaves = await swapHeld(db, ids[0]!, ids[3]!);
        expect(leaves).toEqual([]);
        expect(await readAllShapeRecipes(db)).toEqual(placed);
    });

    it("a swap between held one-member groups copies both, each whole", async ({
        db,
        marchersAndPages: _,
    }) => {
        const ids = await show(db);
        await place(db, [ids[0]!]);
        await place(db, [ids[1]!], 100);
        const leaves = await swapHeld(db, ids[0]!, ids[1]!);
        expect(leaves).toEqual([]);
        const after = await readAllShapeRecipes(db);
        expect(after).toHaveLength(4);
        expect(
            after.slice(2).map((r) => r.members.map((m) => m.marcherId)),
        ).toEqual([[ids[1]], [ids[0]]]);
    });

    it("without the trade, the same swap still takes both out (a plain edit)", async ({
        db,
        marchersAndPages: _,
    }) => {
        const ids = await show(db);
        await place(db, ids);
        const leaves = await edit(db, PAGE2, [
            { marcherId: ids[0]!, ...SPOTS[3]! },
            { marcherId: ids[3]!, ...SPOTS[0]! },
        ]);
        expect(leaves.map((l) => l.left)).toEqual([[ids[0], ids[3]]]);
    });
});
