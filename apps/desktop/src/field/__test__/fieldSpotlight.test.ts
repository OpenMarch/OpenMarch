import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
    OUTSIDE_SPOTLIGHT_OPACITY,
    outsideSpotlight,
    spotlightKeeper,
    spotlightOf,
    spotlightOpacity,
} from "../fieldSpotlight";
import { fieldSpotlightNow, useFieldSpotlight } from "../useFieldSpotlight";
import { useBoxSelectionStore } from "@/shapes/placed/boxSelectionStore";
import type { PlacedBox } from "@/shapes/placed/placedBox";
import {
    setPlacedPickSubject,
    stopPicking,
    togglePicking,
    type PickSubject,
} from "@/shapes/tool/pickByHand";
import {
    closeShapeTool,
    openShapeTool,
    updateTool,
} from "@/shapes/tool/shapeToolStore";
import { openTool } from "@/shapes/tool/toolMachine";
import { rowTool } from "@/shapes/__test__/fakeRowKind";
import { usePreviewModeStore } from "@/stores/PreviewModeStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";

/**
 * The field's spotlight (owner, 2026-12-04): while who goes where is picked by hand, only that
 * shape's marchers are in it, and it's gone the moment the session is, however it ends.
 */

const marchers = [3, 5, 8].map((id, i) => ({
    id,
    at: { x: 300 + i * 7, y: 300 },
    drillRank: i,
}));

/** An open shape, drawn, on marchers 3, 5 and 8 */
function openDrawnShape() {
    openShapeTool(openTool(rowTool, marchers), null, null);
    updateTool((t) => ({ ...t, params: {} as never }));
}

/** A placed shape (or a group: it's picked on the same way) selected, with these members */
function selectPlaced(ids: readonly number[]) {
    useBoxSelectionStore.setState({
        selected: { recipe: { id: 1 } } as unknown as PlacedBox,
    });
    const subject: PickSubject = {
        about: "placed",
        points: () => null,
        assignment: () => ids.map((_, i) => i),
        ids: () => ids,
        pair: () => false,
        undo: () => {},
        hand: () => false,
        layOut: () => false,
    };
    setPlacedPickSubject(() => subject);
}

const inSpotlight = () => {
    const spotlight = fieldSpotlightNow();
    return spotlight && [...spotlight.marchers].sort((a, b) => a - b);
};

afterEach(() => {
    stopPicking();
    setPlacedPickSubject(null);
    closeShapeTool();
    useBoxSelectionStore.setState({ selected: null });
    usePreviewModeStore.setState({ isPreview: false });
});

describe("the rule", () => {
    it("is the pick session's marchers while its shape is in sight, else nothing", () => {
        expect(spotlightOf({ picking: [1, 2], inSight: true })).toEqual([1, 2]);
        expect(spotlightOf({ picking: [1, 2], inSight: false })).toBeNull();
        expect(spotlightOf({ picking: null, inSight: true })).toBeNull();
    });

    it("steps back everyone outside it, and everything that is nobody's", () => {
        const spotlight = { marchers: new Set([1, 2]) };
        expect(outsideSpotlight(spotlight, 1)).toBe(false);
        expect(outsideSpotlight(spotlight, 3)).toBe(true);
        expect(spotlightOpacity(spotlight, 1)).toBe(1);
        expect(spotlightOpacity(spotlight, 3)).toBe(OUTSIDE_SPOTLIGHT_OPACITY);
        // Another shape's outline, a collision mark: no marcher to be inside it for
        expect(spotlightOpacity(spotlight)).toBe(OUTSIDE_SPOTLIGHT_OPACITY);
    });

    it("steps nothing back with no spotlight", () => {
        expect(outsideSpotlight(null, 3)).toBe(false);
        expect(spotlightOpacity(null, 3)).toBe(1);
        expect(spotlightOpacity(null)).toBe(1);
    });

    it("keeps the same spotlight for the same marchers, and a new one for others", () => {
        const keep = spotlightKeeper();
        const first = keep([1, 2]);
        expect(keep([2, 1])).toBe(first);
        expect(keep([1, 2, 3])).not.toBe(first);
        expect(keep(null)).toBeNull();
    });

    it("is faint but still there", () => {
        expect(OUTSIDE_SPOTLIGHT_OPACITY).toBeGreaterThanOrEqual(0.2);
        expect(OUTSIDE_SPOTLIGHT_OPACITY).toBeLessThanOrEqual(0.3);
    });
});

describe("picking by hand on an open shape", () => {
    it("has no spotlight until picking starts: an open shape alone is the shape's fade", () => {
        openDrawnShape();
        expect(fieldSpotlightNow()).toBeNull();
    });

    it("puts the shape's marchers in it, and nobody once Done", () => {
        openDrawnShape();
        togglePicking();
        expect(inSpotlight()).toEqual([3, 5, 8]);
        expect(outsideSpotlight(fieldSpotlightNow(), 4)).toBe(true);
        stopPicking();
        expect(fieldSpotlightNow()).toBeNull();
    });

    it("ends with the shape: placed or discarded, or drawn again from nothing", () => {
        openDrawnShape();
        togglePicking();
        closeShapeTool();
        expect(fieldSpotlightNow()).toBeNull();

        openDrawnShape();
        togglePicking();
        expect(inSpotlight()).toEqual([3, 5, 8]);
        updateTool((t) => ({ ...t, params: null }));
        expect(fieldSpotlightNow()).toBeNull();
    });

    it("is off while the shape waits out of sight, and back with it", () => {
        openDrawnShape();
        togglePicking();
        usePreviewModeStore.setState({ isPreview: true });
        expect(fieldSpotlightNow()).toBeNull();
        usePreviewModeStore.setState({ isPreview: false });
        expect(inSpotlight()).toEqual([3, 5, 8]);

        const before = useTimelineSelectionStore.getState().playback;
        useTimelineSelectionStore.setState({ playback: {} as never });
        try {
            expect(fieldSpotlightNow()).toBeNull();
        } finally {
            useTimelineSelectionStore.setState({ playback: before });
        }
        expect(inSpotlight()).toEqual([3, 5, 8]);
    });
});

describe("picking by hand on a placed shape or a group", () => {
    it("has no spotlight while it's only selected", () => {
        selectPlaced([2, 4]);
        expect(fieldSpotlightNow()).toBeNull();
    });

    it("puts its members in it, and nobody once Done", () => {
        selectPlaced([2, 4]);
        togglePicking();
        expect(inSpotlight()).toEqual([2, 4]);
        expect(outsideSpotlight(fieldSpotlightNow(), 3)).toBe(true);
        togglePicking();
        expect(fieldSpotlightNow()).toBeNull();
    });

    it("is off as soon as the shape isn't selected, before the session is told", () => {
        selectPlaced([2, 4]);
        togglePicking();
        useBoxSelectionStore.setState({ selected: null });
        expect(fieldSpotlightNow()).toBeNull();
    });
});

describe("for components", () => {
    it("follows the session, and stays the same object while it goes on", () => {
        openDrawnShape();
        const { result, rerender } = renderHook(() => useFieldSpotlight());
        expect(result.current).toBeNull();

        act(() => {
            togglePicking();
        });
        const during = result.current;
        expect(during && [...during.marchers]).toEqual([3, 5, 8]);
        rerender();
        expect(result.current).toBe(during);

        act(() => {
            stopPicking();
        });
        expect(result.current).toBeNull();
    });

    it("is gone when the shape closes under the session", () => {
        openDrawnShape();
        const { result } = renderHook(() => useFieldSpotlight());
        act(() => {
            togglePicking();
        });
        expect(result.current).not.toBeNull();
        act(() => {
            closeShapeTool();
        });
        expect(result.current).toBeNull();
    });
});
