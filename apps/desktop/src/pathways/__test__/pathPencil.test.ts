import { afterEach, beforeEach, describe, expect, it } from "vitest";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import type { FieldPointer } from "@/field/editor/fieldEditor";
import { setShapeField } from "@/shapes/field/shapeField";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import { pathPenMode } from "../pathPenMode";
import { clearPath, usePathPenStore, type PathSession } from "../pathPenStore";
import type { PathTarget } from "../pathTarget";
import type { FollowDrag } from "../followDrag";
import { pathDrawWithNow, setPathDrawWith } from "../pathDrawWith";
import { pencilPoints, PENCIL_MIN_GAP_STEPS } from "../pencilStroke";

/**
 * The Pencil (drawing a path or a trail freehand): a press-and-drag's samples become a few smooth
 * points the path keeps, editable as the Pen's are; a click still places a corner.
 */

const fieldProperties =
    FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES;
const STEP = fieldProperties.pixelsPerStep;
const ZOOM = 2;
const X0 = 40 * STEP;
const Y0 = 30 * STEP;

const at = (x: number, y: number): FieldPointer => ({
    field: { x, y },
    screen: { x: x * ZOOM, y: y * ZOOM },
    button: 0,
    shift: false,
    alt: false,
    ctrl: false,
    meta: false,
    kind: "mouse",
});
const press = { isMac: false, reachesInside: () => true, onDot: () => true };
const session = (): PathSession => usePathPenStore.getState().session!;

/** Samples along a half circle of `radius` steps from `from`, bulging down, `n` of them */
function halfCircle(from: { x: number; y: number }, radius: number, n = 60) {
    const r = radius * STEP;
    const cx = from.x + r;
    return Array.from({ length: n + 1 }, (_, i) => {
        const a = Math.PI - (Math.PI * i) / n;
        return { x: cx + r * Math.cos(a), y: from.y + r * Math.sin(a) };
    });
}

/** A press at the first sample, a drag through the rest, and the release on the last */
function stroke(samples: readonly { x: number; y: number }[]) {
    const [first, ...rest] = samples;
    pathPenMode.press(at(first!.x, first!.y), press);
    for (const p of rest) pathPenMode.move(at(p.x, p.y));
    const last = samples.at(-1)!;
    pathPenMode.release(at(last.x, last.y), null);
}

function drawPath(to = { x: X0 + 40 * STEP, y: Y0 + 30 * STEP }) {
    const target: PathTarget = {
        timelineId: 1,
        transitionId: 1,
        marcherId: 1,
        start: 0,
        end: 16,
        from: { x: X0, y: Y0 },
        to,
        routeId: null,
        points: [],
        ends: null,
        group: null,
    };
    usePathPenStore.setState({
        session: {
            phase: "drawing",
            target,
            drill: "T1",
            points: [],
            pointer: null,
            selected: null,
            dragging: null,
            object: false,
            byRoute: false,
        },
    });
}

/** Three marchers in a level line two steps apart, the Follow tool open on them */
function openFollow() {
    const starts = new Map(
        [1, 2, 3].map((id, i) => [id, { x: X0 + 2 * i * STEP, y: Y0 }]),
    );
    const follow: FollowDrag = {
        window: { start: 9, end: 17 },
        ids: [1, 2, 3],
        order: [1, 2, 3],
        starts,
        grabbed: null,
        spacing: { kind: "keep" },
        ends: "trail",
        keep: null,
        step: STEP,
    };
    const members = follow.order.map((id) => ({
        marcherId: id,
        drill: `T${id}`,
        from: starts.get(id)!,
        to: starts.get(id)!,
    }));
    usePathPenStore.setState({
        session: {
            phase: "drawing",
            target: {
                timelineId: -1,
                transitionId: -1,
                marcherId: 3,
                start: 9,
                end: 17,
                from: starts.get(3)!,
                to: starts.get(3)!,
                routeId: null,
                points: [],
                ends: null,
                group: null,
                trail: { members, leaderId: 3, reverse: false },
            },
            drill: "3",
            points: [],
            pointer: null,
            selected: null,
            dragging: null,
            object: false,
            byRoute: false,
            follow,
        },
    });
    return starts;
}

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
    setShapeField(null);
    setPathDrawWith("pen");
});

describe("pencilPoints: a stroke becomes a few smooth points", () => {
    const from = { x: 0, y: 0 };

    it("a straight stroke is one smooth point at its end", () => {
        const samples = Array.from({ length: 40 }, (_, i) => ({
            x: i * 0.5 * STEP,
            y: 0,
        }));
        const points = pencilPoints(from, samples, STEP);
        expect(points).toHaveLength(1);
        expect(points[0]!.at).toEqual(samples.at(-1));
        expect(points[0]!.tension).toBe(1);
    });

    it("a curve keeps a handful of points, all smooth, none closer than the gap", () => {
        const samples = halfCircle(from, 8);
        const points = pencilPoints(from, samples, STEP);
        expect(points.length).toBeGreaterThan(2);
        expect(points.length).toBeLessThan(15);
        expect(points.every((p) => p.tension === 1)).toBe(true);
        expect(points.at(-1)!.at).toEqual(samples.at(-1));
        [from, ...points.map((p) => p.at)].reduce((a, b) => {
            expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(
                PENCIL_MIN_GAP_STEPS * STEP - 1e-9,
            );
            return b;
        });
    });

    it("a stroke that never leaves the start adds nothing", () => {
        const samples = [
            { x: 0.2 * STEP, y: 0.1 * STEP },
            { x: -0.3 * STEP, y: 0.4 * STEP },
        ];
        expect(pencilPoints(from, samples, STEP)).toEqual([]);
    });

    it("samples near the start are dropped, so a stroke begun on the last point carries on", () => {
        const samples = [
            { x: 0.1 * STEP, y: 0 },
            { x: 0.2 * STEP, y: 0 },
            { x: 10 * STEP, y: 0 },
        ];
        expect(pencilPoints(from, samples, STEP).map((p) => p.at)).toEqual([
            { x: 10 * STEP, y: 0 },
        ]);
    });
});

describe("the Pencil on the field", () => {
    it("Pen | Pencil is remembered in the UI settings, Pen by default", () => {
        expect(pathDrawWithNow()).toBe("pen");
        setPathDrawWith("pencil");
        expect(useUiSettingsStore.getState().uiSettings.pathDrawWith).toBe(
            "pencil",
        );
        expect(pathDrawWithNow()).toBe("pencil");
    });

    it("with the Pen a drag still makes one smooth point (unchanged)", () => {
        drawPath();
        stroke(halfCircle({ x: X0, y: Y0 }, 8));
        expect(session().points).toHaveLength(1);
    });

    it("with the Pencil a drag draws the path freehand: several smooth points, still drawing", () => {
        setPathDrawWith("pencil");
        drawPath();
        const samples = halfCircle({ x: X0, y: Y0 }, 8);
        stroke(samples);
        const s = session();
        expect(s.phase).toBe("drawing");
        expect(s.points.length).toBeGreaterThan(2);
        expect(s.points.every((p) => p.tension === 1)).toBe(true);
        // The stroke's end lands on the grid, as a click's corner does
        const end = s.points.at(-1)!.at;
        const want = samples.at(-1)!;
        expect(Math.hypot(end.x - want.x, end.y - want.y)).toBeLessThan(STEP);
    });

    it("with the Pencil a click still places a corner, and a second stroke carries on from it", () => {
        setPathDrawWith("pencil");
        drawPath();
        const corner = { x: X0 + 10 * STEP, y: Y0 };
        pathPenMode.press(at(corner.x, corner.y), press);
        pathPenMode.release(at(corner.x, corner.y), null);
        expect(session().points).toHaveLength(1);
        expect(session().points[0]!.tension).toBeUndefined();
        const placed = session().points[0]!;
        stroke(halfCircle(placed.at, 6));
        expect(session().points.length).toBeGreaterThan(2);
        expect(session().points[0]).toBe(placed);
    });

    it("a lost Pencil stroke takes back what it drew", () => {
        setPathDrawWith("pencil");
        drawPath();
        const samples = halfCircle({ x: X0, y: Y0 }, 8);
        pathPenMode.press(at(samples[0]!.x, samples[0]!.y), press);
        for (const p of samples.slice(1)) pathPenMode.move(at(p.x, p.y));
        pathPenMode.cancel();
        expect(session().points).toEqual([]);
    });

    it("Follow with the Pencil: the drag out of an end draws the trail freehand, that end leading", () => {
        setPathDrawWith("pencil");
        const starts = openFollow();
        const left = starts.get(1)!;
        stroke(
            halfCircle(left, 6).map((p) => ({ x: p.x, y: 2 * left.y - p.y })),
        );
        const s = session();
        expect(s.follow!.grabbed).toBe(1);
        expect(s.target.trail!.leaderId).toBe(1);
        expect(s.points.length).toBeGreaterThan(2);
        expect(s.points.every((p) => p.tension === 1)).toBe(true);
    });
});
