import { afterEach, beforeEach, describe, expect, it } from "vitest";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import type { FieldPointer } from "@/field/editor/fieldEditor";
import { setShapeField } from "@/shapes/field/shapeField";
import { PATH_FIELD_MENU, drawingOf, pathPenMode } from "../pathPenMode";
import {
    addPoint,
    clearPath,
    closePath,
    openPath,
    selectPoint,
    setPathHidden,
    showPath,
    finishDrawing,
    startDrawing,
    usePathPenStore,
} from "../pathPenStore";
import type { PathTarget } from "../pathTarget";

/**
 * A stored path is shown quiet and made active on purpose (owner lab feedback on fork #674,
 * 2026-11-04; interaction system, rule 2): with its marcher selected it's drawn with no handles
 * and takes no press; one click on its line or Edit path makes it active; Escape makes it quiet
 * again, leaving it drawn; a right-click on its line offers the Path group.
 */

const fieldProperties =
    FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES;
const STEP = fieldProperties.pixelsPerStep;
const ZOOM = 2;

const target = (routeId: number | null, transitionId = 7): PathTarget => ({
    timelineId: 1,
    transitionId,
    marcherId: 3,
    start: 0,
    end: 8,
    from: { x: 0, y: 0 },
    to: { x: 8 * STEP, y: 0 },
    routeId,
    points: routeId === null ? [] : [{ id: "c1", at: [4 * STEP, 4 * STEP] }],
});

/** A press at field point (x, y) */
const at = (x: number, y: number, button = 0): FieldPointer => ({
    field: { x, y },
    screen: { x: x * ZOOM, y: y * ZOOM },
    button,
    shift: false,
    alt: false,
    ctrl: false,
    meta: false,
    kind: "mouse",
});

/** On the path's first leg, from (0, 0) to the corner */
const ON_LINE = at(2 * STEP, 2 * STEP);
/** Empty field inside the path's bend, a step from any leg */
const NEAR = at(4 * STEP, 2 * STEP);

const phase = () => usePathPenStore.getState().session?.phase ?? null;

beforeEach(() => {
    setShapeField({
        fieldProperties: () => fieldProperties,
        zoom: () => ZOOM,
        marchers: () => [],
        drawn: () => new Map(),
    });
});

afterEach(() => {
    clearPath();
    setPathHidden(false);
    setShapeField(null);
});

describe("a stored path, shown", () => {
    it("is drawn closed: the line and the marcher's ghost and end spot, no handles", () => {
        showPath(target(5), "T4");
        expect(phase()).toBe("closed");
        const drawing = drawingOf(usePathPenStore.getState().session)!;
        expect(drawing.outline).toEqual([
            { x: 0, y: 0 },
            { x: 4 * STEP, y: 4 * STEP },
            { x: 8 * STEP, y: 0 },
        ]);
        expect(drawing.handles).toEqual([]);
        expect(drawing.addHandles).toEqual([]);
        expect(drawing.rings).toEqual([{ x: 0, y: 0 }]);
        expect(drawing.spots).toEqual([{ x: 8 * STEP, y: 0 }]);
        // Opened, the corners and midpoints come
        openPath();
        const open = drawingOf(usePathPenStore.getState().session)!;
        expect(open.handles).toHaveLength(1);
        expect(open.addHandles).toHaveLength(2);
    });

    it("takes no press, keeps the field's menu open and the selection box its own", () => {
        showPath(target(5), "T4");
        expect(pathPenMode.claims(ON_LINE)).toBe(false);
        // Something to click, though (a click makes it active)
        expect(pathPenMode.cursorAt(ON_LINE)).toBe("pointer");
        expect(pathPenMode.cursorAt(NEAR)).toBeNull();
        expect(pathPenMode.ownsSelectionBox).toBe(false);
        expect(pathPenMode.blocksFieldMenu).toBe(false);
        expect(pathPenMode.gesture.always).toBe(false);
    });

    it("opens on one click on its line; a double-click does nothing more (interaction system, rule 2)", () => {
        showPath(target(5), "T4");
        expect(pathPenMode.takeClick(ON_LINE, false)).toBe(true);
        expect(phase()).toBe("open");
        expect(usePathPenStore.getState().session?.object).toBe(false);
        expect(pathPenMode.takeClick(ON_LINE, true)).toBe(true);
        expect(phase()).toBe("open");
    });

    it("leaves clicks on empty field near it to the field", () => {
        showPath(target(5), "T4");
        expect(pathPenMode.takeClick(NEAR, false)).toBe(false);
        expect(pathPenMode.takeClick(NEAR, true)).toBe(false);
        expect(phase()).toBe("closed");
    });

    it("offers Edit path and Remove path on a right-click on its line, and nothing off it", () => {
        showPath(target(5), "T4");
        expect(pathPenMode.openMenu(ON_LINE)).toBe(false);
        expect(pathPenMode.fieldMenuAt(ON_LINE)).toEqual(PATH_FIELD_MENU);
        expect(pathPenMode.fieldMenuAt(NEAR)).toBeNull();
    });
});

describe("closing it", () => {
    it("Escape closes the open path, which stays drawn", () => {
        showPath(target(5), "T4");
        openPath();
        selectPoint("p0");
        closePath();
        const s = usePathPenStore.getState().session!;
        expect(s.phase).toBe("closed");
        expect(s.selected).toBeNull();
        expect(s.points).toHaveLength(1);
    });

    it("stays open while the playhead stays on its move, and closes when it leaves it", () => {
        showPath(target(5), "T4");
        openPath();
        // Read again on the same move (a save, the playhead moving within it)
        showPath(target(5), "T4");
        expect(phase()).toBe("open");
        // Another move of the marcher's
        showPath(target(6, 8), "T4");
        expect(phase()).toBe("closed");
    });

    it("a click on a path's own end spot with nothing placed closes the drawing at once", () => {
        startDrawing(target(5), "T4");
        void finishDrawing(null, true);
        // before anything else can happen: only a stored trail has something to look up first
        expect(usePathPenStore.getState().session!.phase).toBe("closed");
    });

    it("a drawing cancelled over a stored path shows that path again, closed; over none, nothing", () => {
        startDrawing(target(5), "T4");
        addPoint({ x: 1, y: 1 });
        closePath();
        const s = usePathPenStore.getState().session!;
        expect(s.phase).toBe("closed");
        expect(s.points.map((c) => c.id)).toEqual(["c1"]);
        startDrawing(target(null), "T4");
        closePath();
        expect(usePathPenStore.getState().session).toBeNull();
    });
});

/** Each point within half a step of the one wanted: a corner lands on the grid or a field line */
function expectNear(
    got: readonly { x: number; y: number }[],
    want: readonly { x: number; y: number }[],
) {
    expect(got).toHaveLength(want.length);
    got.forEach((p, i) =>
        expect(Math.hypot(p.x - want[i]!.x, p.y - want[i]!.y)).toBeLessThan(
            STEP / 2,
        ),
    );
}

describe("finishing a drawing (review of #680)", () => {
    it("a double-click finishes with the points before it: its first click's corner goes (sim round 3)", () => {
        startDrawing(target(null), "T4");
        const click = (x: number, y: number, double: boolean) => {
            pathPenMode.press(at(x, y), { isMac: false });
            pathPenMode.release(at(x, y), { double, ownFirst: true });
        };
        click(2 * STEP, 4 * STEP, false);
        click(5 * STEP, 6 * STEP, false);
        click(5 * STEP, 6 * STEP, true);
        const points = usePathPenStore.getState().session?.points ?? [];
        expect(points).toHaveLength(1);
        expect(points[0]!.at.x).toBeCloseTo(2 * STEP);
    });

    it("a press on the last point that moves past the slop but under a step finishes", async () => {
        startDrawing(target(null), "T4");
        addPoint({ x: 4 * STEP, y: 4 * STEP });
        pathPenMode.press(at(4 * STEP, 4 * STEP), { isMac: false });
        pathPenMode.move(at(4.6 * STEP, 4 * STEP));
        expect(usePathPenStore.getState().session?.points).toHaveLength(1);
        pathPenMode.release(at(4.6 * STEP, 4 * STEP), null);
        await new Promise((r) => setTimeout(r, 0));
        const s = usePathPenStore.getState().session;
        expect(s?.phase ?? null).not.toBe("drawing");
        expect(s?.points.length ?? 0).toBeLessThanOrEqual(1);
    });

    it("a drag from the last point draws on from it, a corner where it's let go", () => {
        startDrawing(target(null), "T4");
        addPoint({ x: 4 * STEP, y: 4 * STEP });
        pathPenMode.press(at(4 * STEP, 4 * STEP), { isMac: false });
        pathPenMode.move(at(5 * STEP, 4 * STEP));
        pathPenMode.move(at(6 * STEP, 4 * STEP));
        pathPenMode.release(at(6 * STEP, 4 * STEP), null);
        const s = usePathPenStore.getState().session!;
        expect(s.phase).toBe("drawing");
        expectNear(
            s.points.map((p) => p.at),
            [
                { x: 4 * STEP, y: 4 * STEP },
                { x: 6 * STEP, y: 4 * STEP },
            ],
        );
    });

    it("a press on the end spot that drags past the slop finishes too", async () => {
        startDrawing(target(null), "T4");
        addPoint({ x: 4 * STEP, y: 4 * STEP });
        pathPenMode.press(at(8 * STEP, 0), { isMac: false });
        pathPenMode.move(at(8 * STEP, 2 * STEP));
        expect(usePathPenStore.getState().session?.points).toHaveLength(1);
        pathPenMode.release(at(8 * STEP, 2 * STEP), null);
        await new Promise((r) => setTimeout(r, 0));
        expect(usePathPenStore.getState().session?.phase ?? null).not.toBe(
            "drawing",
        );
    });

    it("a press-and-drag elsewhere draws from where it was pressed, corners at both ends", () => {
        startDrawing(target(null), "T4");
        addPoint({ x: 4 * STEP, y: 4 * STEP });
        pathPenMode.press(at(6 * STEP, 6 * STEP), { isMac: false });
        pathPenMode.move(at(8 * STEP, 6 * STEP));
        // The corner under the press is laid as soon as it's a drag
        expect(usePathPenStore.getState().session!.points).toHaveLength(2);
        pathPenMode.release(at(8 * STEP, 6 * STEP), null);
        const points = usePathPenStore.getState().session!.points;
        expectNear(
            points.map((p) => p.at),
            [
                { x: 4 * STEP, y: 4 * STEP },
                { x: 6 * STEP, y: 6 * STEP },
                { x: 8 * STEP, y: 6 * STEP },
            ],
        );
        expect(points.every((p) => !p.tension)).toBe(true);
    });
});

describe("shown by start flag positions' rules (owner, 2026-11-04)", () => {
    it("a closed path hidden by the paths level isn't drawn and takes no click or menu", () => {
        showPath(target(5), "T4");
        setPathHidden(true);
        expect(pathPenMode.drawing()).toBeNull();
        expect(pathPenMode.takeClick(ON_LINE, true)).toBe(false);
        expect(pathPenMode.fieldMenuAt(ON_LINE)).toBeNull();
        expect(phase()).toBe("closed");
        // N (or the setting) shows it again
        setPathHidden(false);
        expect(pathPenMode.drawing()).not.toBeNull();
        expect(pathPenMode.fieldMenuAt(ON_LINE)).toEqual(PATH_FIELD_MENU);
    });

    it("an open path, or one being drawn, shows whatever the level", () => {
        showPath(target(5), "T4");
        setPathHidden(true);
        // Edit path opens a hidden path, which then shows
        expect(openPath()).toBe(true);
        expect(pathPenMode.drawing()).not.toBeNull();
        closePath();
        expect(pathPenMode.drawing()).toBeNull();
        startDrawing(target(null), "T4");
        expect(pathPenMode.drawing()).not.toBeNull();
    });
});
