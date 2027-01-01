import { describe, expect, it, vi } from "vitest";
import { createLabelAnchors } from "../labelAnchors";

describe("labelAnchors", () => {
    it("goes up only when a label moved off its spot, or back", () => {
        const store = createLabelAnchors();
        const listener = vi.fn();
        store.subscribe(listener);
        const spots = [1, 2, 3, 4];
        store.publish([1, 2, 3, 14], spots);
        expect(store.version).toBe(1);
        expect(store.movedAt(0)).toEqual({ x: 0, y: 0 });
        expect(store.movedAt(1)).toEqual({ x: 0, y: 10 });
        // The same again, and float noise
        store.publish([1, 2, 3, 14], spots);
        store.publish([1 + 1e-9, 2, 3, 14], spots);
        expect(store.version).toBe(1);
        store.publish(spots, spots);
        expect(store.version).toBe(2);
        expect(store.movedAt(1)).toEqual({ x: 0, y: 0 });
        expect(listener).toHaveBeenCalledTimes(2);
    });

    it("goes up when the marcher count changes under a moved label", () => {
        const store = createLabelAnchors();
        store.publish([1, 12, 3, 4, 5, 6], [1, 2, 3, 4, 5, 6]);
        store.publish([3, 4, 5, 6], [3, 4, 5, 6]);
        expect(store.version).toBe(2);
        expect(store.movedAt(0)).toEqual({ x: 0, y: 0 });
    });

    it("stays put while marchers walk with their labels in the same place", () => {
        const store = createLabelAnchors();
        store.publish([1, 2, 3, 14], [1, 2, 3, 4]);
        store.publish([6, 2, 8, 14], [6, 2, 8, 4]);
        expect(store.version).toBe(1);
        // The anchors as drawn still follow them
        expect(Array.from(store.current!)).toEqual([6, 2, 8, 14]);
    });

    it("keeps its own copy, since the layer writes its buffer in place", () => {
        const store = createLabelAnchors();
        const layerBuffer = new Float64Array([1, 2]);
        store.publish(layerBuffer, [1, 2]);
        layerBuffer[0] = 50;
        expect(store.current![0]).toBe(1);
    });

    it("moves nothing for marchers it has no anchors for", () => {
        const store = createLabelAnchors();
        expect(store.current).toBeNull();
        expect(store.movedAt(3)).toEqual({ x: 0, y: 0 });
    });

    it("forgets moved labels when cleared", () => {
        const store = createLabelAnchors();
        store.publish([1, 12], [1, 2]);
        store.clear();
        expect(store.current).toBeNull();
        expect(store.movedAt(0)).toEqual({ x: 0, y: 0 });
        expect(store.version).toBe(2);
        store.clear();
        expect(store.version).toBe(2);
    });

    it("stops telling a listener that unsubscribed", () => {
        const store = createLabelAnchors();
        const listener = vi.fn();
        store.subscribe(listener)();
        store.publish([1, 12], [1, 2]);
        expect(listener).not.toHaveBeenCalled();
    });
});
