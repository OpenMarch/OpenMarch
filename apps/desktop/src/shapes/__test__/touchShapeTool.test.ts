import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import type { FieldPointer } from "@/field/editor/fieldEditor";
import type { PointerKind } from "@/field/editor/pointerThresholds";
import { runAction } from "@/shortcuts/registry";
import { setShapeField } from "../field/shapeField";
import { shapeContextFor } from "../field/shapeFieldContext";
import { frameControls, shapeTargetAt } from "../frame/gestures";
import { boxTool } from "../box/boxTool";
import { drawBox } from "../box/boxGeometry";
import { lineTool } from "../line/lineTool";
import { ShapeToolKeys } from "../tool/ShapeToolKeys";
import {
    closeShapeTool,
    openShapeTool,
    useShapeToolStore,
} from "../tool/shapeToolStore";
import { shapeToolMode } from "../tool/shapeToolMode";
import { toolEnvFor } from "../tool/toolEnv";
import {
    finishPoints,
    openTool,
    pointerMove,
    press,
    release,
    type ToolState,
} from "../tool/toolMachine";
import type { XY } from "../types";

/**
 * The shape tool with a finger or pen (tablet 1.4): handles reach as far as the pointer's kind
 * does, while the knob stays drawn where a mouse's reach puts it; a press lost to a second finger
 * keeps the points already tapped; and Discard, the touch layout's Escape, throws the shape away.
 */

const fieldProperties =
    FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES;
const STEP = fieldProperties.pixelsPerStep;
const shapeField = {
    fieldProperties: () => fieldProperties,
    zoom: () => 1,
    marchers: () => [],
    drawn: () => new Map(),
};
const field = () => ({
    fieldProperties,
    zoom: () => 1,
    marchers: () => [],
    drawn: () => new Map(),
});
const marchers = Array.from({ length: 5 }, (_, i) => ({
    id: i + 1,
    at: { x: 300 + i * 7, y: 300 },
    drillRank: i,
}));
const A = { x: 30 * STEP, y: 20 * STEP };
const B = { x: 38 * STEP, y: 20 * STEP };
const C = { x: 38 * STEP, y: 26 * STEP };
const D = { x: 30 * STEP, y: 26 * STEP };

beforeEach(() => setShapeField(shapeField));

afterEach(() => {
    cleanup();
    closeShapeTool();
    setShapeField(null);
});

function click(t: ToolState, at: XY): ToolState {
    const env = toolEnvFor(field());
    t = pointerMove(t, at, env);
    t = press(t, at, env);
    return release(t, shapeContextFor(field()), { double: false });
}

/** A Line with A, B and C clicked, still being drawn */
function clicking(): ToolState {
    let t = openTool(lineTool, marchers);
    for (const p of [A, B, C]) t = click(t, p);
    return t;
}

const pointer = (at: XY, kind: PointerKind): FieldPointer => ({
    field: at,
    screen: at,
    button: 0,
    kind,
    shift: false,
    alt: false,
    ctrl: false,
    meta: false,
});
const modePress = { reachesInside: () => false, isMac: false };

const tool = () => useShapeToolStore.getState().tool;
const clickedPoints = () => {
    const g = tool()?.gesture;
    return g?.type === "points" ? g.points : null;
};

describe("the shape tool's reach by pointer kind", () => {
    it("reaches a handle from 22 screen px with a finger, 14 with a pen, 10 with a mouse", () => {
        const env = (kind: PointerKind) =>
            toolEnvFor(field(), undefined, { kind });
        expect(env("mouse").hitRadius).toBe(10);
        expect(env("pen").hitRadius).toBe(14);
        expect(env("touch").hitRadius).toBe(22);
        // The knob's stem is a mouse's, whatever presses
        for (const kind of ["mouse", "pen", "touch"] as const)
            expect(env(kind).stemUnit).toBe(10);
    });

    it("takes a line's point with a finger 18 px off, where a mouse misses it", () => {
        const done = finishPoints(clicking(), shapeContextFor(field()));
        const n = done.marchers.length;
        const off = { x: B.x + 13, y: B.y - 13 };
        const targetFor = (kind: PointerKind) =>
            shapeTargetAt(
                lineTool,
                done.params,
                n,
                off,
                toolEnvFor(field(), undefined, { kind }),
            );
        expect(targetFor("touch")).toEqual({ type: "handle", key: "p1" });
        expect(targetFor("mouse")).not.toEqual({ type: "handle", key: "p1" });
    });

    it("draws the knob where a mouse's reach puts it, for a finger too", () => {
        const done = finishPoints(clicking(), shapeContextFor(field()));
        const n = done.marchers.length;
        const knobFor = (kind: PointerKind) =>
            frameControls(
                lineTool,
                done.params,
                n,
                toolEnvFor(field(), undefined, { kind }),
            ).knob;
        expect(knobFor("touch")).toEqual(knobFor("mouse"));
    });
});

describe("a finger's or pen's reach gives way to a move (#873)", () => {
    /** A straight Line from A to B, drawn */
    const straight = () => {
        let t = openTool(lineTool, marchers);
        for (const p of [A, B]) t = click(t, p);
        const done = finishPoints(t, shapeContextFor(field()));
        return { params: done.params, n: done.marchers.length };
    };
    const targetAt = (
        at: XY,
        kind: PointerKind,
        standing: readonly XY[] = [],
    ) => {
        const { params, n } = straight();
        return shapeTargetAt(lineTool, params, n, at, {
            ...toolEnvFor(field(), undefined, { kind }),
            pivotSnaps: () => standing,
        });
    };
    // On the line, 16 px in from its end: within a finger's reach of the end's handle, past a
    // mouse's
    const along = { x: A.x + 16, y: A.y };

    it("moves the line from a press on it beyond the handle as drawn", () => {
        expect(targetAt(along, "touch")).toEqual({ type: "move" });
        expect(targetAt(along, "pen")).toEqual({ type: "move" });
        expect(targetAt(along, "mouse")).toEqual({ type: "move" });
    });

    it("keeps the handle for a press on the handle as drawn", () => {
        const on = { x: A.x + 6, y: A.y };
        expect(targetAt(on, "touch")).toEqual({ type: "handle", key: "p0" });
        expect(targetAt(on, "mouse")).toEqual({ type: "handle", key: "p0" });
    });

    it("keeps the whole reach for a press off the line", () => {
        const off = { x: A.x - 13, y: A.y - 13 };
        expect(targetAt(off, "touch")).toEqual({ type: "handle", key: "p0" });
        // A mouse there misses the handle (and turns the line from past its end)
        expect(targetAt(off, "mouse")).not.toEqual({
            type: "handle",
            key: "p0",
        });
    });

    it("gives the handle up to a marcher the press lands on nearer than it", () => {
        const at = { x: A.x + 8, y: A.y + 2 };
        const standing = [{ x: A.x + 10, y: A.y }];
        expect(targetAt(at, "touch", standing)).not.toEqual({
            type: "handle",
            key: "p0",
        });
        // A mouse's handle wins within its reach, whatever stands there
        expect(targetAt(at, "mouse", standing)).toEqual({
            type: "handle",
            key: "p0",
        });
    });
});

describe("a finger's handle and the marchers around it (#873)", () => {
    const env = (kind: PointerKind, standing: readonly XY[]) => ({
        ...toolEnvFor(field(), undefined, { kind }),
        pivotSnaps: () => standing,
    });
    const straight = () => {
        let t = openTool(lineTool, marchers);
        for (const p of [A, B]) t = click(t, p);
        const done = finishPoints(t, shapeContextFor(field()));
        return { params: done.params, n: done.marchers.length };
    };

    it("takes a box's corner from a press right on it, however the box is turned", () => {
        const drawn = drawBox(A, C, 16, toolEnvFor(field()))!;
        for (const degrees of [0, 17, 33, 61, 105, 222]) {
            const params = { ...drawn, rotation: (degrees * Math.PI) / 180 };
            for (const { key, at: corner } of boxTool.handles(params, 16)) {
                if (key.length !== 2) continue;
                // Its marcher stands on the corner, a rounding error off
                const standing = [{ x: corner.x + 1e-9, y: corner.y - 1e-9 }];
                for (const [dx, dy] of [
                    [4, 0],
                    [0, -4],
                    [-3, 3],
                    [2, 2],
                ] as const) {
                    const at = { x: corner.x + dx, y: corner.y + dy };
                    for (const kind of ["touch", "pen", "mouse"] as const)
                        expect(
                            shapeTargetAt(
                                boxTool,
                                params,
                                16,
                                at,
                                env(kind, standing),
                            ),
                        ).toEqual({ type: "handle", key });
                }
            }
        }
    });

    /** Where the line's left end's handle is drawn (the line keeps to the field's lines) */
    const leftEnd = (params: unknown, n: number) =>
        lineTool.handles(params as never, n).find((h) => h.key === "p0")!.at;

    it("takes a line's end from a press past it, with the end's marcher a rounding error off", () => {
        const { params, n } = straight();
        const end = leftEnd(params, n);
        const standing = [{ x: end.x - 1e-9, y: end.y + 1e-9 }];
        for (const at of [
            { x: end.x - 3, y: end.y },
            { x: end.x - 16, y: end.y + 10 },
        ])
            expect(
                shapeTargetAt(lineTool, params, n, at, env("touch", standing)),
            ).toEqual({ type: "handle", key: "p0" });
    });

    it("takes a line's end from a press past it, zoomed in so the line's body reaches further than a finger", () => {
        const zoom = 2.83;
        const zoomed = { ...field(), zoom: () => zoom };
        let t = openTool(lineTool, marchers);
        for (const p of [A, B]) t = click(t, p);
        const done = finishPoints(t, shapeContextFor(field()));
        const n = done.marchers.length;
        const end = leftEnd(done.params, n);
        // 16 px past the end and 10 px off the line, as the recording pressed it
        const at = { x: end.x - 16 / zoom, y: end.y - 10 / zoom };
        expect(
            shapeTargetAt(lineTool, done.params, n, at, {
                ...toolEnvFor(zoomed, undefined, { kind: "touch" }),
                pivotSnaps: () => [end],
            }),
        ).toEqual({ type: "handle", key: "p0" });
    });

    it("leaves the handle to a press near a marcher that isn't on the shape", () => {
        const { params, n } = straight();
        const end = leftEnd(params, n);
        // A faded marcher just past the line's end, which the open shape can't pick
        const at = { x: end.x - 20, y: end.y + 2 };
        const standing = [{ x: end.x - 22, y: end.y + 2 }];
        expect(
            shapeTargetAt(lineTool, params, n, at, env("touch", standing)),
        ).toEqual({ type: "handle", key: "p0" });
    });
});

describe("dragging a handle with a pen or finger (#873)", () => {
    const done = () => finishPoints(clicking(), shapeContextFor(field()));
    const p1Of = (t: ToolState) =>
        lineTool
            .handles(t.params, t.marchers.length)
            .find((h) => h.key === "p1")!.at;
    /** Where the finished Line's point p1 (clicked at B) stands */
    const p1 = () => p1Of(done());
    /** p1 dragged from `grab` by `by`, as `kind` presses: where it lands */
    function dragP1(kind: PointerKind, grab: XY, by: XY, snapOn = false) {
        const env = toolEnvFor(field(), undefined, { kind, snapOn });
        let t = pointerMove(done(), grab, env);
        t = press(t, grab, env);
        expect(t.gesture).toMatchObject({ type: "handle", key: "p1" });
        t = pointerMove(t, { x: grab.x + by.x, y: grab.y + by.y }, env);
        return p1Of(t);
    }
    const by = { x: 4 * STEP, y: 2 * STEP };

    it("keeps the offset from the press: the point moves by the drag, not onto the finger or pen", () => {
        const from = p1();
        for (const [kind, off] of [
            ["touch", 13],
            ["pen", 9],
        ] as const) {
            const at = dragP1(kind, { x: from.x + off, y: from.y - off }, by);
            expect(at.x).toBeCloseTo(from.x + by.x);
            expect(at.y).toBeCloseTo(from.y + by.y);
        }
    });

    it("snaps where the point goes, as a press right on it would", () => {
        const from = p1();
        const nudge = { x: by.x + 2, y: by.y - 1 };
        const fromOn = dragP1("touch", from, nudge, true);
        const fromOff = dragP1(
            "touch",
            { x: from.x + 13, y: from.y - 13 },
            nudge,
            true,
        );
        expect(fromOff).toEqual(fromOn);
    });

    it("leaves a mouse as it was: the point goes to the pointer", () => {
        const from = p1();
        const grab = { x: from.x + 6, y: from.y - 6 };
        const at = dragP1("mouse", grab, by);
        expect(at.x).toBeCloseTo(grab.x + by.x);
        expect(at.y).toBeCloseTo(grab.y + by.y);
    });
});

describe("tapping a line's points", () => {
    it("keeps the points already down when a press is lost (a second finger lands to pan)", () => {
        openShapeTool(clicking(), null, null);
        act(() => {
            shapeToolMode.press(pointer(D, "touch"), modePress);
        });
        expect(tool()?.gesture).toMatchObject({
            type: "points",
            pressed: true,
        });
        act(() => {
            shapeToolMode.cancel();
        });
        expect(tool()?.gesture).toMatchObject({
            type: "points",
            pressed: false,
        });
        expect(clickedPoints()).toHaveLength(3);
        // Tapping goes on from there
        act(() => {
            shapeToolMode.press(pointer(D, "touch"), modePress);
            shapeToolMode.release(pointer(D, "touch"), {
                double: false,
                ownFirst: false,
            });
        });
        expect(clickedPoints()).toHaveLength(4);
    });

    it("goes back to before a drag that's lost, as Escape does", () => {
        openShapeTool(openTool(lineTool, marchers), null, null);
        act(() => {
            shapeToolMode.press(pointer(A, "touch"), modePress);
            shapeToolMode.move(pointer(B, "touch"));
        });
        expect(tool()?.gesture?.type).toBe("draw");
        act(() => {
            shapeToolMode.cancel();
        });
        expect(tool()?.gesture).toBeNull();
        expect(tool()?.params).toBeNull();
    });
});

describe("Discard (the touch layout's Escape)", () => {
    it("drops the points being tapped, and the tool stays armed", () => {
        openShapeTool(clicking(), null, null);
        renderHook(() => ShapeToolKeys());
        act(() => void runAction("shapeDiscard"));
        expect(tool()).not.toBeNull();
        expect(tool()?.gesture).toBeNull();
        expect(tool()?.params).toBeNull();
    });

    it("closes the tool with a shape drawn, placing nothing, even with a point selected", () => {
        const done = finishPoints(clicking(), shapeContextFor(field()));
        openShapeTool({ ...done, selected: "p1" }, null, null);
        renderHook(() => ShapeToolKeys());
        act(() => void runAction("shapeDiscard"));
        expect(tool()).toBeNull();
    });

    it("finishes and takes back points through the keys' own actions", () => {
        openShapeTool(clicking(), null, null);
        renderHook(() => ShapeToolKeys());
        act(() => void runAction("shapeRemoveLastPoint"));
        expect(clickedPoints()).toHaveLength(2);
        act(() => void runAction("applyShape"));
        expect(tool()?.gesture).toBeNull();
        expect(tool()?.params).not.toBeNull();
    });
});
