import { describe, expect, it } from "vitest";
import type { GeometryChange } from "@openmarch/core";
import type { PositionSource } from "@/timeline/positionBuffer";
import { PIXELS_PER_METER } from "@/items/itemOutlines";
import { FieldMarchers } from "../fieldMarchers";
import { FieldItems } from "../fieldItems";

/** Marcher 1 is a performer at (0, 0); marcher 2 an item at (100, 50) */
const positions: PositionSource = {
    marcherIds: () => [1, 2],
    positionsAt(_beat, out) {
        out.set([0, 0, 100, 50]);
        return true;
    },
};

const change = (beat: number, patch: Partial<GeometryChange> = {}) =>
    ({
        beat,
        outlineType: "rectangle",
        width: 2,
        depth: 1,
        height: 0,
        rotation: 0,
        customOutline: null,
        transitionLength: 1,
        rollsOut: false,
        leadingEdge: null,
        ...patch,
    }) satisfies GeometryChange;

const setup = (
    changes: GeometryChange[] = [change(2)],
    hidden: number[] = [],
) => {
    const marchers = new FieldMarchers(positions);
    const items = new FieldItems(marchers);
    items.set({
        itemIds: new Set([2]),
        changes: new Map([[2, changes]]),
        hidden: new Set(hidden),
    });
    return { marchers, items };
};

const extent = (points: readonly { x: number; y: number }[]) => ({
    minX: Math.min(...points.map((p) => p.x)),
    maxX: Math.max(...points.map((p) => p.x)),
    minY: Math.min(...points.map((p) => p.y)),
    maxY: Math.max(...points.map((p) => p.y)),
});

describe("FieldItems", () => {
    it("draws an item's Outline at its size in meters, around where the timeline has it", () => {
        const { marchers, items } = setup();
        marchers.fill(3);
        const [outline] = items.outlines();
        expect(outline.id).toBe(2);
        const box = extent(outline.points);
        expect(box.maxX - box.minX).toBeCloseTo(2 * PIXELS_PER_METER);
        expect(box.maxY - box.minY).toBeCloseTo(PIXELS_PER_METER);
        expect((box.minX + box.maxX) / 2).toBeCloseTo(100);
        expect((box.minY + box.maxY) / 2).toBeCloseTo(50);
    });

    it("turns each Outline half a turn about its center when the field is seen from the performers' side (#1265)", () => {
        // A triangle pointing up the field, so a half turn shows
        const triangle = change(0, {
            outlineType: "polygon",
            rotation: 30,
            customOutline: {
                points: [
                    { x: -0.5, y: 0.5 },
                    { x: 0.5, y: 0.5 },
                    { x: 0, y: -0.5 },
                ],
            },
        });
        const drawn = (viewTurn: number) => {
            const marchers = new FieldMarchers(positions);
            const items = new FieldItems(marchers, viewTurn);
            items.set({
                itemIds: new Set([2]),
                changes: new Map([[2, [triangle]]]),
                hidden: new Set(),
            });
            marchers.fill(1);
            return items.outlines()[0];
        };
        const front = drawn(0);
        const turned = drawn(180);
        expect(turned.geometry.rotation).toBe(210);
        // Every corner lands opposite where it was, across the Outline's center
        turned.points.forEach((p, i) => {
            expect(p.x).toBeCloseTo(200 - front.points[i].x);
            expect(p.y).toBeCloseTo(100 - front.points[i].y);
        });
    });

    it("draws an item before the count it was made on, as made (#1242)", () => {
        const { marchers, items } = setup();
        marchers.fill(1);
        expect(items.outlines()).toHaveLength(1);
        expect(marchers.hidden[1]).toBe(0);
    });

    it("draws nothing for an item the user hid, and the field can't hit it", () => {
        const { marchers, items } = setup([change(0)], [2]);
        marchers.fill(3);
        expect(items.outlines()).toEqual([]);
        expect(marchers.hidden[1]).toBe(1);
        expect(items.itemAt({ x: 100, y: 50 })).toBeNull();
    });

    it("follows the Outline changes at the beat drawn", () => {
        const { marchers, items } = setup([change(0), change(4, { width: 6 })]);
        marchers.fill(3);
        expect(items.outlines()[0].geometry.width).toBe(2);
        marchers.fill(4);
        expect(items.outlines()[0].geometry.width).toBe(6);
    });

    it("hits an item anywhere inside its Outline, not only at its center", () => {
        const { marchers, items } = setup([change(0, { width: 4, depth: 1 })]);
        marchers.fill(1);
        const halfWidth = 2 * PIXELS_PER_METER;
        expect(items.itemAt({ x: 100 + halfWidth - 1, y: 50 })).toBe(2);
        expect(items.itemAt({ x: 100 + halfWidth + 1, y: 50 })).toBeNull();
    });

    it("draws a size and turn being dragged instead of the stored one, until it's cleared", () => {
        const { marchers, items } = setup();
        marchers.fill(3);
        const { version } = items;
        items.setPreview(2, { width: 3, depth: 3, rotation: 45 });
        expect(items.version).toBeGreaterThan(version);
        expect(items.outlines()[0].geometry).toMatchObject({
            width: 3,
            depth: 3,
            rotation: 45,
        });
        items.setPreview(2, null);
        expect(items.outlines()[0].geometry.width).toBe(2);
    });

    it("tells items from performers", () => {
        const { items } = setup();
        expect(items.isItem(2)).toBe(true);
        expect(items.isItem(1)).toBe(false);
    });

    it("draws a newly hidden item no more, even for a listener that read it as it was told", () => {
        const { marchers, items } = setup([change(0)]);
        marchers.fill(3);
        expect(items.outlines()).toHaveLength(1);
        const seen: number[] = [];
        items.subscribe(() => seen.push(items.outlines().length));
        items.set({
            itemIds: new Set([2]),
            changes: new Map([[2, [change(0)]]]),
            hidden: new Set([2]),
        });
        expect(seen).toEqual([0]);
        expect(items.outlines()).toEqual([]);
        expect(items.itemAt({ x: 100, y: 50 })).toBeNull();
    });

    it("draws an item in its own color, and others in none", () => {
        const { marchers, items } = setup([change(0)]);
        marchers.fill(3);
        expect(items.outlines()[0].color).toBeNull();
        const red = { r: 220, g: 38, b: 38, a: 1 };
        items.set({
            itemIds: new Set([2]),
            changes: new Map([[2, [change(0)]]]),
            hidden: new Set(),
            colors: new Map([[2, red]]),
        });
        expect(items.outlines()[0].color).toEqual(red);
    });
});

describe("FieldItems for the front ensemble", () => {
    it("draws a locked pit instrument with its lock and its playing spot on the field side", () => {
        const marchers = new FieldMarchers(positions);
        const items = new FieldItems(marchers);
        items.set({
            itemIds: new Set([2]),
            changes: new Map([[2, [change(0)]]]),
            hidden: new Set(),
            locked: new Set([2]),
            models: new Map([[2, "pit/marimba-5.0"]]),
        });
        marchers.fill(1);
        const [outline] = items.outlines();
        expect(items.isLocked(2)).toBe(true);
        expect(items.isLocked(1)).toBe(false);
        expect(outline.locked).toBe(true);
        // Centered, toward the field (up the screen) from the item at (100, 50)
        expect(outline.playingSpot!.x).toBeCloseTo(100);
        expect(outline.playingSpot!.y).toBeLessThan(50 - PIXELS_PER_METER / 2);
    });

    it("gives no playing spot to an item with no model, or a speaker", () => {
        for (const models of [
            new Map<number, string>(),
            new Map([[2, "pit/speaker-tall"]]),
        ]) {
            const marchers = new FieldMarchers(positions);
            const items = new FieldItems(marchers);
            items.set({
                itemIds: new Set([2]),
                changes: new Map([[2, [change(0)]]]),
                hidden: new Set(),
                models,
            });
            marchers.fill(1);
            expect(items.outlines()[0].playingSpot).toBeNull();
            expect(items.outlines()[0].locked).toBe(false);
        }
    });
});

describe("FieldItems for imported models", () => {
    /** A 2 × 1 m model: a rectangle from above, its front at +z */
    const library = new Map([
        [
            "library:a@b",
            {
                value: "library:a@b",
                modelHash: "m",
                distantHash: "d",
                sidecar: {
                    sizeM: { width: 2, height: 1, depth: 1 },
                    plan: {
                        outline: [
                            [-1000, -500, 1000, -500, 1000, 500, -1000, 500],
                        ],
                        details: [],
                    },
                } as never,
            },
        ],
    ]);
    const drawn = (width: number, depth: number, model = "library:a@b") => {
        const marchers = new FieldMarchers(positions);
        const items = new FieldItems(marchers);
        items.set({
            itemIds: new Set([2]),
            changes: new Map([[2, [change(0, { width, depth })]]]),
            hidden: new Set(),
            models: new Map([[2, model]]),
            library,
        });
        marchers.fill(1);
        return items.outlines()[0];
    };

    it("draws the model from above at its real size, its front toward the audience", () => {
        const { plan } = drawn(2, 1);
        const box = extent(plan!.outlines[0]);
        expect(box.maxX - box.minX).toBeCloseTo(2 * PIXELS_PER_METER);
        expect(box.maxY - box.minY).toBeCloseTo(1 * PIXELS_PER_METER);
        expect(plan!.front.y).toBeCloseTo(50 + 0.5 * PIXELS_PER_METER);
    });

    it("scales the model with its Outline, one factor for both sides", () => {
        const { plan } = drawn(4, 2);
        const box = extent(plan!.outlines[0]);
        expect(box.maxX - box.minX).toBeCloseTo(4 * PIXELS_PER_METER);
        expect(box.maxY - box.minY).toBeCloseTo(2 * PIXELS_PER_METER);
        // Stretched one way only: the model grows evenly, keeping the footprint's area
        const stretched = extent(drawn(8, 1).plan!.outlines[0]);
        expect(stretched.maxX - stretched.minX).toBeCloseTo(
            4 * PIXELS_PER_METER,
        );
        expect(stretched.maxY - stretched.minY).toBeCloseTo(
            2 * PIXELS_PER_METER,
        );
    });

    it("tells the handles to resize an imported model's prop evenly, and no other", () => {
        const marchers = new FieldMarchers(positions);
        const items = new FieldItems(marchers);
        items.set({
            itemIds: new Set([2]),
            changes: new Map([[2, [change(0)]]]),
            hidden: new Set(),
            models: new Map([[2, "library:a@b"]]),
            library,
        });
        marchers.fill(1);
        expect(items.frameOf(2)!.keepsProportions).toBe(true);
        // A resize scales the height from the stored width, not one being dragged
        items.setPreview(2, { width: 9, depth: 4.5, rotation: 0 } as never);
        expect(items.heightScalesFrom(2)).toBe(2);
        items.set({
            itemIds: new Set([2]),
            changes: new Map([[2, [change(0)]]]),
            hidden: new Set(),
            models: new Map([[2, "pit/marimba-5.0"]]),
            library,
        });
        expect(items.frameOf(2)!.keepsProportions).toBeUndefined();
    });

    it("hits a model on its silhouette, not the empty corner of its footprint", () => {
        // An L from above, 2 × 2 m: the top-right square meter is empty
        const lLibrary = new Map([
            [
                "library:l@b",
                {
                    ...library.get("library:a@b")!,
                    value: "library:l@b",
                    sidecar: {
                        sizeM: { width: 2, height: 1, depth: 2 },
                        plan: {
                            outline: [
                                [
                                    -1000, -1000, 0, -1000, 0, 0, 1000, 0, 1000,
                                    1000, -1000, 1000,
                                ],
                            ],
                            details: [],
                        },
                    } as never,
                },
            ],
        ]);
        const marchers = new FieldMarchers(positions);
        const items = new FieldItems(marchers);
        items.set({
            itemIds: new Set([2]),
            changes: new Map([[2, [change(0, { width: 2, depth: 2 })]]]),
            hidden: new Set(),
            models: new Map([[2, "library:l@b"]]),
            library: lLibrary,
        });
        marchers.fill(1);
        const m = PIXELS_PER_METER;
        // The empty corner, inside the footprint
        const corner = { x: 100 + 0.5 * m, y: 50 - 0.5 * m };
        expect(items.itemAt(corner)).toBeNull();
        expect(items.itemAt({ x: 100 - 0.5 * m, y: 50 + 0.5 * m })).toBe(2);
        // Just past the silhouette's inner edge: only with reach
        const nearEdge = { x: 100 + 0.5 * m, y: 50 - 2 };
        expect(items.itemAt(nearEdge)).toBeNull();
        expect(items.itemAt(nearEdge, () => true, 3)).toBe(2);
        expect(items.itemAt(corner, () => true, 3)).toBeNull();
    });

    it("gives a press on one item to it, not to a neighbor whose silhouette is near", () => {
        // Item 2 at (100, 50) and item 3 just right of it, both 2 × 1 m models
        const m = PIXELS_PER_METER;
        const marchers = new FieldMarchers({
            marcherIds: () => [2, 3],
            positionsAt(_beat, out) {
                out.set([100, 50, 100 + 2 * m + 2, 50]);
                return true;
            },
        });
        const items = new FieldItems(marchers);
        items.set({
            itemIds: new Set([2, 3]),
            changes: new Map([
                [2, [change(0)]],
                [3, [change(0)]],
            ]),
            hidden: new Set(),
            models: new Map([
                [2, "library:a@b"],
                [3, "library:a@b"],
            ]),
            library,
        });
        marchers.fill(1);
        // On item 2, 1 unit from its right edge and 3 from item 3's left edge
        const onTwo = { x: 100 + m - 1, y: 50 };
        expect(items.itemAt(onTwo, () => true, 5)).toBe(2);
        // Between them, nearer item 3: in reach of both, the topmost takes it
        expect(items.itemAt({ x: 100 + m + 1.5, y: 50 }, () => true, 5)).toBe(
            3,
        );
    });

    it("draws the Outline for a model the show doesn't have", () => {
        expect(drawn(2, 1, "library:gone@b").plan).toBeNull();
    });
});

describe("FieldItems where several overlap", () => {
    /** Items 2, 3 and 4 of 2 x 1 m, 3 on top of 2 and 4 half a meter to the right of both */
    const stacked = (hidden: number[] = []) => {
        const m = PIXELS_PER_METER;
        const marchers = new FieldMarchers({
            marcherIds: () => [1, 2, 3, 4],
            positionsAt(_beat, out) {
                out.set([0, 0, 100, 50, 100, 50, 100 + 0.5 * m, 50]);
                return true;
            },
        });
        const items = new FieldItems(marchers);
        items.set({
            itemIds: new Set([2, 3, 4]),
            changes: new Map([2, 3, 4].map((id) => [id, [change(0)]])),
            hidden: new Set(hidden),
        });
        marchers.fill(1);
        return items;
    };

    it("lists every item under a point, the topmost first, as itemAt picks it", () => {
        const items = stacked();
        const middle = { x: 100, y: 50 };
        expect(items.itemsAt(middle)).toEqual([4, 3, 2]);
        expect(items.itemAt(middle)).toBe(4);
        // Left of the third one
        const left = { x: 100 - 0.75 * PIXELS_PER_METER, y: 50 };
        expect(items.itemsAt(left)).toEqual([3, 2]);
        expect(items.itemsAt({ x: 0, y: 0 })).toEqual([]);
    });

    it("leaves out the ones hidden and the ones not accepted", () => {
        const middle = { x: 100, y: 50 };
        expect(stacked([3]).itemsAt(middle)).toEqual([4, 2]);
        expect(stacked().itemsAt(middle, (id) => id !== 4)).toEqual([3, 2]);
    });
});
