import { describe, expect, it } from "vitest";
import { lineTool } from "../lineTool";
import type { LineParams } from "../lineGeometry";
import { bestFitWith } from "../../bestFit";
import { boxTool } from "../../box/boxTool";
import { collisions } from "../../geometry/segments";
import { recipeOrderFields } from "../../placed/commitBox";
import { liveTargets, recalculatedTargets } from "../../placed/liveBox";
import {
    boxesAt,
    type PlacedBox,
    type PlacedRecipe,
} from "../../placed/placedBox";
import { placedOrderChoice, withPlacedOrder } from "../../placed/placedOrder";
import { placementOf } from "../../tool/shapePlacement";
import type { ToolEnv } from "../../tool/toolKind";
import {
    canRecalculate,
    clearPins,
    edit,
    openTool,
    orderChoice,
    orderRefusal,
    pinPairs,
    pointerMove,
    press,
    recalculate,
    release,
    setOrder,
    takeHandOrder,
    targetsOf,
    undo,
    type ToolState,
} from "../../tool/toolMachine";
import {
    NEW_SHAPE_ORDER,
    ORDER_CHOICES,
    assignSlots,
    choicesOn,
    crossings,
    halvesFlipped,
    orderChoiceOf,
    orderFields,
    orderOn,
    withPins,
    type AssignMarcher,
    type OrderChoice,
} from "../../assign";
import type { ShapeContext, XY } from "../../types";

/**
 * Who goes where's options, picking by hand and Swap (09-who-goes-where.md), driven through the
 * shape session with the real Line kind
 */

const STEP = 10;
const half = STEP / 2;
const snapHalf = (v: number) => Math.round(v / half) * half;
const env: ToolEnv = {
    stepPx: STEP,
    snap: true,
    constrain: false,
    gridSnap: (p) => ({ x: snapHalf(p.x), y: snapHalf(p.y) }),
    hitRadius: 3,
};
const ctx: ShapeContext = { stepPx: STEP, snapPoint: (p) => p };

/** A placed Line of `ids` along `y`, its first spot at the left */
function placedLine(id: number, ids: number[], y: number, x0 = 100): PlacedBox {
    const params: LineParams = {
        points: [
            { x: x0, y, tension: 0 },
            { x: x0 + 20 * (ids.length - 1), y, tension: 0 },
        ],
        spacing: { mode: "fit" },
    };
    const slots = lineTool.shape.generate(params, ids.length, ctx);
    const recipe: PlacedRecipe = {
        id,
        timelineId: 10,
        kind: "line",
        kindVersion: 2,
        params: { ...params, spots: ids.length },
        orderMode: "nearest",
        reverse: false,
        members: ids.map((marcherId, slot) => ({
            marcherId,
            slot,
            x: slots[slot]!.x,
            y: slots[slot]!.y,
        })),
    };
    const at = new Map(recipe.members.map((m) => [m.marcherId, m]));
    return boxesAt({
        recipes: [recipe],
        endBeatOf: () => 8,
        beat: 8,
        positionOf: (mid) => at.get(mid),
    })[0]!;
}

/** The marchers where `boxes` put them (or off to the side), in `ids` order */
function standing(
    boxes: readonly PlacedBox[],
    ids: number[],
    sections: Record<number, string> = {},
): AssignMarcher[] {
    const at = new Map(
        boxes.flatMap((b) => b.recipe.members.map((m) => [m.marcherId, m])),
    );
    return ids.map(
        (id, i): AssignMarcher => ({
            id,
            at: { x: at.get(id)?.x ?? 400 + 7 * id, y: at.get(id)?.y ?? 400 },
            drillRank: i,
            ...(sections[id] ? { section: sections[id] } : {}),
        }),
    );
}

/** A Line drawn from `from` to `to` on `marchers`: its first spot is at `from` */
function drawn(marchers: readonly AssignMarcher[], from: XY, to: XY) {
    let t = openTool(lineTool, marchers);
    t = press(t, from, env);
    t = pointerMove(t, to, env);
    return release(t, ctx);
}

/** Marcher ids in the order of the spots they take, first spot to last */
function alongShape(t: ToolState): number[] {
    return [...targetsOf(t, ctx)]
        .sort((a, b) => a.slot - b.slot)
        .map((x) => x.id);
}

const picked = (t: ToolState, choice: OrderChoice) =>
    alongShape(setOrder(t, choice, ctx));

describe("who goes where's options", () => {
    const six = [1, 2, 3, 4, 5, 6];
    const line = placedLine(1, six, 100);
    const open = () =>
        drawn(
            withPlacedOrder(standing([line], six), [line]),
            { x: 100, y: 300 },
            { x: 200, y: 300 },
        );

    it("Inside out sends the middle of the line to the ends of the shape", () => {
        expect(picked(open(), "keep")).toEqual([1, 2, 3, 4, 5, 6]);
        expect(picked(open(), "inside")).toEqual([3, 2, 1, 6, 5, 4]);
    });

    it("flips each half and keeps an odd middle", () => {
        expect(halvesFlipped([1, 2, 3, 4, 5])).toEqual([2, 1, 3, 5, 4]);
        expect(halvesFlipped([1, 2])).toEqual([1, 2]);
    });

    it("Zipper merges two lines taking turns, and is offered only for two lines", () => {
        const a = placedLine(1, [1, 2, 3], 100);
        const b = placedLine(2, [4, 5, 6], 140);
        const marchers = withPlacedOrder(standing([a, b], six), [a, b]);
        expect(marchers.map((m) => m.lane)).toEqual([0, 0, 0, 1, 1, 1]);
        const t = drawn(marchers, { x: 100, y: 300 }, { x: 200, y: 300 });
        // Two lines open on a new shape's own, as any marchers with no one order do
        expect(t.order).toBe(NEW_SHAPE_ORDER);
        expect(orderRefusal(t.marchers, "zipper")).toBeNull();
        expect(orderRefusal(t.marchers, "keep")).toBe("twoLines");
        expect(picked(t, "zipper")).toEqual([1, 4, 2, 5, 3, 6]);
        expect(orderRefusal(open().marchers, "zipper")).toBe("notTwoLines");
    });

    it("Within sections keeps each section on a run of spots, and needs two sections", () => {
        const sections = { 1: "T", 2: "M", 3: "T", 4: "M", 5: "T", 6: "M" };
        const t = drawn(
            standing([], six, sections),
            { x: 100, y: 300 },
            { x: 200, y: 300 },
        );
        const order = picked(t, "sections");
        const runs = order.map((id) => sections[id as keyof typeof sections]);
        expect(runs.slice(0, 3).every((s) => s === runs[0])).toBe(true);
        expect(runs.slice(3).every((s) => s === runs[3])).toBe(true);
        expect(runs[0]).not.toBe(runs[3]);
        expect(orderRefusal(open().marchers, "sections")).toBe("oneSection");
    });

    it("stores the new options as their own order mode, and reads anything unknown as Least travel", () => {
        for (const choice of ["inside", "zipper", "sections"] as const) {
            const { orderMode, reverse } = orderFields(choice);
            expect(orderMode).toBe(choice);
            expect(orderChoiceOf(orderMode, reverse)).toBe(choice);
        }
        expect(orderChoiceOf("drill", false)).toBe("nearest");
    });

    it("keeps a placed shape's members on their spots when it's laid out again with a new option saved", () => {
        const placed = placedLine(3, six, 100);
        const saved = {
            ...placed,
            recipe: { ...placed.recipe, orderMode: "inside" },
        } as PlacedBox;
        const moved = liveTargets(saved, saved.params, ctx, true);
        expect(moved.members.map((m) => m.slot)).toEqual(
            placed.recipe.members.map((m) => m.slot),
        );
    });
});

/**
 * Best fit (2026-12-05; `bestFit.ts`): the option a new shape starts on. Its motivating move is a
 * line making a quarter turn onto a line at a right angle to it, where every answer travels the
 * same, so Least travel has nothing to choose by.
 */
describe("Best fit", () => {
    const five = [1, 2, 3, 4, 5];
    /** Five marchers in a file down x = 150, two steps apart, marcher 1 at the back; no order */
    const file = (): AssignMarcher[] =>
        five.map((id, i) => ({
            id,
            at: { x: 150, y: 60 + 20 * i },
            drillRank: i,
        }));
    /** A Line drawn across the file's middle, two steps a spot, its first spot at the left */
    const quarterTurn = (marchers: readonly AssignMarcher[] = file()) =>
        drawn(marchers, { x: 110, y: 100 }, { x: 190, y: 100 });
    const walksOf = (t: ToolState) =>
        targetsOf(t, ctx).map((x) => ({ from: x.from, to: x.to }));
    const inOrder = (ids: readonly number[]) =>
        ids.join() === five.join() || ids.join() === [...five].reverse().join();

    it("is what a new shape opens on, unless its marchers have an order to keep", () => {
        expect(NEW_SHAPE_ORDER).toBe("fit");
        expect(quarterTurn().order).toBe("fit");
        // An order along a placed Line, or one set by hand, is still kept first
        const line = placedLine(1, five, 100);
        const ordered = withPlacedOrder(standing([line], five), [line]);
        expect(quarterTurn(ordered).order).toBe("keep");
        expect(takeHandOrder(quarterTurn(), [3, 1, 5, 2, 4], ctx).order).toBe(
            "keep",
        );
        // Once Least travel is picked, an order set afterwards doesn't take over
        const least = setOrder(quarterTurn(), "nearest", ctx);
        expect(takeHandOrder(least, [3, 1, 5, 2, 4], ctx).order).toBe(
            "nearest",
        );
    });

    it("turns a line a quarter turn in order, where Least travel has nothing to choose by", () => {
        const t = quarterTurn();
        expect(inOrder(alongShape(t))).toBe(true);
        expect(crossings(walksOf(t))).toBe(0);
        expect(collisions(walksOf(t), ctx.stepPx)).toBe(0);
        // Least travel: every answer travels the same, and the one it lands on folds the line
        expect(inOrder(picked(t, "nearest"))).toBe(false);
        // And back again
        const least = setOrder(t, "nearest", ctx);
        expect(alongShape(setOrder(least, "fit", ctx))).toEqual(alongShape(t));
    });

    it("counts collisions by the field's own step", () => {
        // 14 marchers on an arc turning onto a line two steps a spot: kept in order, four pairs
        // pass within a step of each other, one more than a quarter of them
        const marchers = Array.from({ length: 14 }, (_, i) => {
            const a = ((200 + (140 * i) / 13) * Math.PI) / 180;
            return {
                id: i + 1,
                at: {
                    x: 300 + 10 * STEP * Math.cos(a),
                    y: 300 + 10 * STEP * Math.sin(a),
                },
                drillRank: i,
            };
        });
        const slots: XY[] = marchers.map((_, i) => ({
            x: 440,
            y: 220 + 2 * STEP * i,
        }));
        const solved = (stepPx: number) =>
            assignSlots({
                kind: lineTool.shape,
                params: quarterTurn().params,
                slots,
                marchers,
                mode: "fit",
                ctx: { ...ctx, stepPx },
            });
        const from = marchers.map((m) => m.at);
        const passing = (spotOf: number[], within: number) =>
            collisions(
                spotOf.map((spot, i) => ({ from: from[i]!, to: slots[spot]! })),
                within,
            );
        for (const stepPx of [STEP, STEP / 2])
            expect(solved(stepPx)).toEqual(
                bestFitWith({ stepPx })(from, slots),
            );
        // On a field with a step half as long nobody is that near, and the turn in order is taken
        const inOrder = marchers.map((_, i) => i);
        expect(solved(STEP / 2)).toEqual(inOrder);
        expect(passing(inOrder, STEP / 2)).toBeLessThanOrEqual(3);
        expect(passing(inOrder, STEP)).toBe(4);
        expect(solved(STEP)).not.toEqual(inOrder);
    });

    it("turns a line at a tight interval the same as a wide one", () => {
        // On a field with a step twice as long the file stands one step apart, and neighbors
        // turning a quarter turn pass 0.7 of a step from each other. A collision goes by half the
        // interval there, so the turn is still taken, not skipped for least travel's fold.
        const t = quarterTurn();
        const slots = lineTool.shape.generate(t.params, 5, ctx);
        const solved = (stepPx: number) =>
            assignSlots({
                kind: lineTool.shape,
                params: t.params,
                slots,
                marchers: file(),
                mode: "fit",
                ctx: { ...ctx, stepPx },
            });
        expect(solved(2 * STEP)).toEqual(solved(STEP));
        expect(solved(4 * STEP)).toEqual(solved(STEP));
    });

    it("is listed on every kind, one with no order along it too", () => {
        expect(ORDER_CHOICES[0]).toBe("fit");
        expect(choicesOn(lineTool)).toBe(ORDER_CHOICES);
        expect(choicesOn(boxTool)).toEqual(["fit", "nearest"]);
        expect(orderOn(boxTool, "fit")).toBe("fit");
        expect(orderOn(boxTool, "nearest")).toBe("nearest");
        // A Line's own choices are still Least travel on a saved shape of another kind
        expect(orderOn(boxTool, "keep")).toBe("nearest");
        expect(orderRefusal(file(), "fit")).toBeNull();
    });

    it("lays out a box, and is saved with it", () => {
        let t = openTool(boxTool, file());
        t = press(t, { x: 200, y: 60 }, env);
        t = pointerMove(t, { x: 240, y: 100 }, env);
        t = release(t, ctx);
        expect(orderChoice(t)).toBe("fit");
        const slots = boxTool.shape.generate(t.params, 5, ctx);
        expect(targetsOf(t, ctx).map((x) => x.slot)).toEqual(
            bestFitWith({ stepPx: STEP })(
                file().map((m) => m.at),
                slots,
            ),
        );
        expect(placementOf(t, ctx)!.recipe).toMatchObject({
            orderMode: "fit",
            reverse: false,
        });
        const least = setOrder(t, "nearest", ctx);
        expect(orderChoice(least)).toBe("nearest");
        expect(placementOf(least, ctx)!.recipe.orderMode).toBe("nearest");
    });

    it("gives a box Best fit when its marchers' order would have opened a Line on Keep order", () => {
        const line = placedLine(1, five, 100);
        const ordered = withPlacedOrder(standing([line], five), [line]);
        const t = openTool(boxTool, ordered);
        expect(t.order).toBe("keep");
        expect(orderChoice(t)).toBe("fit");
        // A Line on the same marchers keeps their order
        expect(orderChoice(openTool(lineTool, ordered))).toBe("keep");
    });

    it("is kept by Recalculate", () => {
        const t = quarterTurn();
        // Moved six steps toward the front, everyone keeps their spot until Recalculate
        const points = (t.params as LineParams).points.map((p) => ({
            ...p,
            y: p.y + 60,
        }));
        const moved = edit(t, { ...(t.params as LineParams), points }, ctx);
        const again = canRecalculate(moved, ctx)
            ? recalculate(moved, ctx)
            : moved;
        expect(again.order).toBe("fit");
        const slots = lineTool.shape.generate(again.params, 5, ctx);
        expect(targetsOf(again, ctx).map((x) => x.slot)).toEqual(
            bestFitWith({ stepPx: STEP })(
                file().map((m) => m.at),
                slots,
            ),
        );
    });

    it("stores its own order mode, and reads back as itself", () => {
        expect(orderFields("fit")).toEqual({
            orderMode: "fit",
            reverse: false,
        });
        expect(orderChoiceOf("fit", false)).toBe("fit");
        // Best fit has no order to reverse: a reverse stored with it is ignored
        expect(orderChoiceOf("fit", true)).toBe("fit");
        // Anything unknown or missing is still Least travel, as older files expect
        for (const mode of ["", "drill", "bestFit", "FIT"])
            expect(orderChoiceOf(mode, false)).toBe("nearest");
    });

    /** A placed Line across the file's middle, saved as `orderMode`, marcher `ids[k]` on spot k */
    const placedAcross = (orderMode: string, ids = [3, 1, 5, 2, 4]) => {
        const placed = placedLine(7, ids, 100, 110);
        return {
            ...placed,
            recipe: { ...placed.recipe, orderMode },
        } as PlacedBox;
    };
    const origins = new Map(file().map((m) => [m.id, m.at]));
    const alongPlaced = (
        members: readonly { marcherId: number; slot: number }[],
    ) => [...members].sort((a, b) => a.slot - b.slot).map((m) => m.marcherId);

    it("is what Recalculate goes by on a placed shape saved with it", () => {
        const fit = placedAcross("fit");
        expect(placedOrderChoice(fit)).toBe("fit");
        expect(recipeOrderFields(fit, placedOrderChoice(fit))).toEqual({
            orderMode: "fit",
            reverse: false,
        });
        expect(
            inOrder(alongPlaced(recalculatedTargets(fit, ctx, origins)!)),
        ).toBe(true);
        // By the field's own step, as on an open shape: a longer one skips the turn
        const slots = lineTool.shape.generate(fit.params, 5, ctx);
        const from = fit.recipe.members.map((m) => origins.get(m.marcherId)!);
        for (const stepPx of [STEP, 2 * STEP])
            expect(
                liveTargets(
                    fit,
                    fit.params,
                    { ...ctx, stepPx },
                    true,
                    origins,
                ).members.map((m) => m.slot),
            ).toEqual(bestFitWith({ stepPx })(from, slots));
        // The same shape saved as Least travel, or by an older or newer build's word, isn't
        for (const mode of ["nearest", "drill"]) {
            const least = placedAcross(mode);
            expect(placedOrderChoice(least)).toBe("nearest");
            expect(recipeOrderFields(least, placedOrderChoice(least))).toEqual({
                orderMode: "nearest",
                reverse: false,
            });
        }
    });

    it("is saved on a placed box too, where a Line's own choices aren't", () => {
        let t = openTool(boxTool, file());
        t = press(t, { x: 200, y: 60 }, env);
        t = pointerMove(t, { x: 240, y: 100 }, env);
        t = release(t, ctx);
        const placement = placementOf(t, ctx)!;
        const at = new Map(placement.members.map((m) => [m.marcherId, m]));
        const box = boxesAt({
            recipes: [
                {
                    ...placement.recipe,
                    id: 9,
                    timelineId: 10,
                    members: placement.members,
                    params: JSON.parse(JSON.stringify(placement.recipe.params)),
                } as PlacedRecipe,
            ],
            endBeatOf: () => 8,
            beat: 8,
            positionOf: (mid) => at.get(mid),
        })[0]!;
        expect(placedOrderChoice(box)).toBe("fit");
        expect(recipeOrderFields(box, "fit").orderMode).toBe("fit");
        expect(recipeOrderFields(box, "nearest")).toEqual({
            orderMode: "nearest",
        });
        expect(recipeOrderFields(box, "keep")).toEqual({
            orderMode: "nearest",
        });
    });

    it("fills a placed Line with holes by least travel, keeping them", () => {
        const full = placedAcross("fit");
        const holed = {
            ...full,
            recipe: {
                ...full.recipe,
                members: full.recipe.members.filter((m) => m.slot !== 2),
            },
        } as PlacedBox;
        const laid = liveTargets(holed, holed.params, ctx, true, origins);
        expect(laid.spots).toBe(5);
        expect(laid.members).toHaveLength(4);
        expect(new Set(laid.members.map((m) => m.slot)).size).toBe(4);
    });
});

describe("who goes where on a placed shape", () => {
    const six = [1, 2, 3, 4, 5, 6];
    /** A placed Line of the six further down the field, laid out in `ids` order */
    const placedAt = (ids: number[]) => placedLine(9, ids, 300);
    /** Marcher ids in the order of the spots they take, first spot to last */
    const along = (
        box: PlacedBox,
        choice: OrderChoice,
        sources?: AssignMarcher[],
    ) =>
        [
            ...liveTargets(
                box,
                box.params,
                ctx,
                true,
                undefined,
                choice,
                sources,
            ).members,
        ]
            .sort((a, b) => a.slot - b.slot)
            .map((m) => m.marcherId);

    it("lays out Inside out and Keep order from the Line they come from, as when drawn", () => {
        const from = placedLine(1, six, 100);
        const sources = withPlacedOrder(standing([from], six), [from]);
        // Placed by least travel in some other order
        const box = placedAt([2, 1, 4, 3, 6, 5]);
        expect(along(box, "inside", sources)).toEqual([3, 2, 1, 6, 5, 4]);
        expect(along(box, "keep", sources)).toEqual(six);
        expect(along(box, "reverse", sources)).toEqual([6, 5, 4, 3, 2, 1]);
        expect(orderRefusal(sources, "inside")).toBeNull();
    });

    it("zips two Lines they come from", () => {
        const a = placedLine(1, [1, 2, 3], 100);
        const b = placedLine(2, [4, 5, 6], 140);
        const sources = withPlacedOrder(standing([a, b], six), [a, b]);
        expect(along(placedAt(six), "zipper", sources)).toEqual([
            1, 4, 2, 5, 3, 6,
        ]);
    });

    it("keeps each section together", () => {
        const sections = { 1: "T", 2: "M", 3: "T", 4: "M", 5: "T", 6: "M" };
        const order = along(
            placedAt(six),
            "sections",
            standing([], six, sections),
        );
        const runs = order.map((id) => sections[id as keyof typeof sections]);
        expect(new Set(runs.slice(0, 3)).size).toBe(1);
        expect(new Set(runs.slice(3)).size).toBe(1);
    });

    it("keeps the shape's own order when nothing they come from has one", () => {
        const box = placedAt([2, 1, 4, 3, 6, 5]);
        const loose = standing([], six);
        expect(along(box, "keep", loose)).toEqual([2, 1, 4, 3, 6, 5]);
        expect(along(box, "reverse", loose)).toEqual([5, 6, 3, 4, 1, 2]);
        expect(along(box, "inside", loose)).toEqual([2, 1, 4, 3, 6, 5]);
    });

    it("leaves holes where they are", () => {
        const from = placedLine(1, [1, 2, 3, 4], 100);
        const sources = withPlacedOrder(standing([from], [1, 2, 3, 4]), [from]);
        const full = placedAt([4, 3, 2, 1, 5, 6]);
        // Spot 2 emptied: four members on spots 0, 1, 3 and 5
        const box: PlacedBox = {
            ...full,
            recipe: {
                ...full.recipe,
                members: full.recipe.members
                    .filter((m) => [0, 1, 3, 5].includes(m.slot))
                    .map((m, i) => ({ ...m, marcherId: [4, 3, 2, 1][i]! })),
            },
        };
        const out = liveTargets(
            box,
            box.params,
            ctx,
            true,
            undefined,
            "keep",
            sources,
        ).members;
        const slotOf = new Map(out.map((m) => [m.marcherId, m.slot]));
        expect([1, 2, 3, 4].map((id) => slotOf.get(id))).toEqual([0, 1, 3, 5]);
    });
});

describe("an order set by hand", () => {
    it("opens Keep order on marchers with no placed Line, in the order set", () => {
        const ids = [1, 2, 3, 4, 5];
        let t = drawn(
            standing([], ids),
            { x: 100, y: 300 },
            { x: 200, y: 300 },
        );
        expect(t.order).toBe(NEW_SHAPE_ORDER);
        expect(orderRefusal(t.marchers, "keep")).toBe("noOrder");
        t = takeHandOrder(t, [3, 1, 5, 2, 4], ctx);
        expect(t.order).toBe("keep");
        expect(orderRefusal(t.marchers, "keep")).toBeNull();
        expect(alongShape(t)).toEqual([3, 1, 5, 2, 4]);
    });

    it("leaves marchers from a placed Line, or another set of marchers, alone", () => {
        const line = placedLine(1, [1, 2, 3], 100);
        const t = drawn(
            withPlacedOrder(standing([line], [1, 2, 3]), [line]),
            { x: 100, y: 300 },
            { x: 200, y: 300 },
        );
        expect(takeHandOrder(t, [3, 2, 1], ctx)).toBe(t);
        const loose = drawn(
            standing([], [1, 2, 3]),
            { x: 100, y: 300 },
            { x: 200, y: 300 },
        );
        expect(takeHandOrder(loose, [1, 2], ctx)).toBe(loose);
    });
});

describe("picking by hand", () => {
    const ids = [1, 2, 3, 4, 5];
    const line = placedLine(1, ids, 100);
    const open = () =>
        drawn(
            withPlacedOrder(standing([line], ids), [line]),
            { x: 100, y: 300 },
            { x: 200, y: 300 },
        );

    it("puts a picked marcher on its spot, the one bumped on the spot left, and goes By hand", () => {
        const t = open();
        expect(alongShape(t)).toEqual([1, 2, 3, 4, 5]);
        const next = pinPairs(t, [[0, 4]], ctx);
        expect(alongShape(next)).toEqual([5, 2, 3, 4, 1]);
        expect(next.order).toBe("hand");
        // Everyone is held where they now stand
        expect(next.pins).toHaveLength(5);
        const back = undo(next);
        expect(alongShape(back)).toEqual([1, 2, 3, 4, 5]);
        expect(back.order).toBe("keep");
    });

    it("makes no undo step for a pair already standing that way, once By hand", () => {
        const t = pinPairs(open(), [[0, 4]], ctx);
        expect(pinPairs(t, [[0, 4]], ctx)).toBe(t);
        // The first pick goes By hand even when it changes no spot: that's one step
        const first = open();
        const kept = pinPairs(first, [[0, first.assignment![0]!]], ctx);
        expect(kept.order).toBe("hand");
        expect(kept).not.toBe(first);
    });

    it("leaves By hand when an option is picked: who goes where is the option's again", () => {
        let t = pinPairs(open(), [[0, 4]], ctx);
        t = setOrder(t, "reverse", ctx);
        expect(t.order).toBe("reverse");
        expect(t.pins).toBeUndefined();
        expect(alongShape(t)).toEqual([5, 4, 3, 2, 1]);
    });

    it("keeps By hand through Recalculate; Clear hand picks goes back to a new shape's own", () => {
        let t = pinPairs(open(), [[0, 4]], ctx);
        expect(canRecalculate(t, ctx)).toBe(false);
        expect(recalculate(t, ctx)).toBe(t);
        t = clearPins(t, ctx);
        expect(t.pins).toBeUndefined();
        expect(t.order).toBe(NEW_SHAPE_ORDER);
    });

    it("lets later picks win over earlier ones", () => {
        const after = withPins(
            [0, 1, 2],
            [
                [0, 2],
                [1, 2],
            ],
            [
                { x: 0, y: 0 },
                { x: 10, y: 0 },
                { x: 20, y: 0 },
            ],
            [
                { x: 0, y: 0 },
                { x: 10, y: 0 },
                { x: 20, y: 0 },
            ],
        );
        expect(after.assignment[1]).toBe(2);
        expect(new Set(after.assignment).size).toBe(3);
    });

    it("trades two marchers' spots when one is picked for the other's spot, as one undo step", () => {
        const start = open();
        const t = pinPairs(start, [[0, start.assignment![2]!]], ctx);
        expect(alongShape(t)).toEqual([3, 2, 1, 4, 5]);
        expect(t.order).toBe("hand");
        expect(alongShape(undo(t))).toEqual([1, 2, 3, 4, 5]);
    });

    it("drops hand picks when a new shape is drawn", () => {
        let t = pinPairs(open(), [[0, 4]], ctx);
        t = press(t, { x: 100, y: 500 }, env);
        t = pointerMove(t, { x: 200, y: 500 }, env);
        t = release(t, ctx);
        expect(t.pins).toBeUndefined();
        expect(t.order).not.toBe("hand");
    });
});

describe("the readout", () => {
    it("counts walks that cross", () => {
        expect(
            crossings([
                { from: { x: 0, y: 0 }, to: { x: 10, y: 10 } },
                { from: { x: 10, y: 0 }, to: { x: 0, y: 10 } },
                { from: { x: 20, y: 0 }, to: { x: 20, y: 10 } },
            ]),
        ).toBe(1);
    });
});
