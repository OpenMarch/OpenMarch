import { describe, expect, it } from "vitest";
import { itemGeometryAt, type GeometryChange } from "../geometry";

const change = (
    beat: number,
    patch: Partial<GeometryChange> = {},
): GeometryChange => ({
    beat,
    outlineType: "rectangle",
    width: 2,
    depth: 1,
    height: 0.5,
    rotation: 0,
    customOutline: null,
    transitionLength: 1,
    rollsOut: false,
    leadingEdge: null,
    ...patch,
});

describe("itemGeometryAt", () => {
    it("has no geometry with no changes", () => {
        expect(itemGeometryAt([], 4)).toBeNull();
    });

    it("is on the field before its first change, as that change has it (#1242)", () => {
        const changes = [change(8, { transitionLength: 4 })];
        expect(itemGeometryAt(changes, 0)).toMatchObject({
            width: 2,
            progress: 1,
        });
        expect(itemGeometryAt(changes, 7.99)).toMatchObject({
            width: 2,
            progress: 1,
        });
        // The first change has nothing to ease from: it is in place on its count
        expect(itemGeometryAt(changes, 8)).toMatchObject({
            width: 2,
            progress: 1,
        });
    });

    it("takes the latest change at or before the count", () => {
        const changes = [change(0), change(10, { width: 6 })];
        expect(itemGeometryAt(changes, 9.5)?.width).toBe(2);
        expect(itemGeometryAt(changes, 10)?.width).toBe(6);
        expect(itemGeometryAt(changes, 40)?.width).toBe(6);
    });

    it("snaps on the click with a transition of 1", () => {
        const changes = [change(0), change(10, { width: 6 })];
        expect(itemGeometryAt(changes, 9.999)?.width).toBe(2);
        expect(itemGeometryAt(changes, 10)).toMatchObject({
            width: 6,
            progress: 1,
        });
    });

    it("changes at an even speed from the click of B - L + 1 to the click of B", () => {
        // Ends on 10, takes 5 counts: from the click of 6 to the click of 10
        const changes = [
            change(0, { width: 2, depth: 1, height: 0, rotation: 0 }),
            change(10, {
                width: 6,
                depth: 3,
                height: 1,
                rotation: 90,
                transitionLength: 5,
            }),
        ];
        expect(itemGeometryAt(changes, 6)).toMatchObject({
            width: 2,
            progress: 0,
        });
        // Halfway in time is halfway in size
        expect(itemGeometryAt(changes, 8)).toMatchObject({
            width: 4,
            depth: 2,
            height: 0.5,
            rotation: 45,
            progress: 0.5,
        });
        // Even speed, like a move (fork #1094): a quarter of the way in time is a quarter in size
        expect(itemGeometryAt(changes, 7)!.width).toBe(3);
        expect(itemGeometryAt(changes, 10)).toMatchObject({
            width: 6,
            progress: 1,
        });
    });

    it("turns through the raw angle, so a full spin is drawn", () => {
        const changes = [
            change(0, { rotation: 0 }),
            change(4, { rotation: 360, transitionLength: 5 }),
        ];
        expect(itemGeometryAt(changes, 2)?.rotation).toBe(180);
    });

    it("switches outline type, custom outline and roll-out when the transition starts", () => {
        const points = { points: [{ x: 0, y: 0 }] };
        const changes = [
            change(0),
            change(10, {
                outlineType: "freehand",
                customOutline: points,
                rollsOut: true,
                leadingEdge: "front",
                transitionLength: 5,
            }),
        ];
        expect(itemGeometryAt(changes, 5.9)).toMatchObject({
            outlineType: "rectangle",
            rollsOut: false,
        });
        expect(itemGeometryAt(changes, 6)).toMatchObject({
            outlineType: "freehand",
            customOutline: points,
            rollsOut: true,
            leadingEdge: "front",
        });
    });

    it("eases from wherever the item is when a transition starts inside another", () => {
        const changes = [
            change(0, { width: 0.5 }),
            change(10, { width: 10.5, transitionLength: 11 }), // clicks 0 to 10
            change(12, { width: 0.5, transitionLength: 7 }), // clicks 6 to 12
        ];
        const at6 = itemGeometryAt(changes.slice(0, 2), 6)!.width;
        // At 6 the third change takes over, starting from the second's eased width there
        expect(itemGeometryAt(changes, 6)?.width).toBeCloseTo(at6);
        expect(itemGeometryAt(changes, 12)?.width).toBe(0.5);
    });

    it("doesn't depend on the order changes come in", () => {
        const changes = [change(10, { width: 6 }), change(0)];
        expect(itemGeometryAt(changes, 4)?.width).toBe(2);
        expect(itemGeometryAt(changes, 12)?.width).toBe(6);
    });
});
