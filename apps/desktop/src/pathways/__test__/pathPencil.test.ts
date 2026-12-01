import { afterEach, beforeEach, describe, expect, it } from "vitest";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import type { FieldPointer } from "@/field/editor/fieldEditor";
import { setShapeField } from "@/shapes/field/shapeField";
import { pathPenMode } from "../pathPenMode";
import { clearPath, usePathPenStore, type PathSession } from "../pathPenStore";
import type { PathTarget } from "../pathTarget";
import type { FollowDrag } from "../followDrag";

/**
 * Drawing a path or a trail by hand: a press-and-drag stays straight while the hand does (a corner
 * where it's let go), and once it curves its samples become a few smooth points the path keeps,
 * editable as clicked ones are; a click still places a corner.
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
});

/** Samples along a straight line from `a` to `b`, with a hand's small wobble */
function straight(a: { x: number; y: number }, b: { x: number; y: number }) {
    return Array.from({ length: 41 }, (_, i) => ({
        x: a.x + ((b.x - a.x) * i) / 40,
        y:
            a.y +
            ((b.y - a.y) * i) / 40 +
            (i % 40 === 0 ? 0 : (i % 2 ? 0.3 : -0.3) * STEP),
    }));
}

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

describe("drawing by hand on the field", () => {
    it("a straight drag places one corner where it's let go", () => {
        drawPath();
        const to = { x: X0 + 12 * STEP, y: Y0 + 4 * STEP };
        stroke(straight({ x: X0, y: Y0 }, to));
        const s = session();
        expect(s.phase).toBe("drawing");
        expect(s.points).toHaveLength(1);
        expect(s.points[0]!.tension).toBeUndefined();
        expectNear([s.points[0]!.at], [to]);
    });

    it("a straight drag pressed away from the last point draws from where it was pressed", () => {
        drawPath();
        const from = { x: X0 + 6 * STEP, y: Y0 + 6 * STEP };
        const to = { x: X0 + 16 * STEP, y: Y0 + 6 * STEP };
        stroke(straight(from, to));
        expectNear(
            session().points.map((p) => p.at),
            [from, to],
        );
        expect(session().points.every((p) => !p.tension)).toBe(true);
    });

    it("a drag that curves draws the path freehand: smooth points, still drawing, ending on a corner", () => {
        drawPath();
        const samples = halfCircle({ x: X0, y: Y0 }, 8);
        stroke(samples);
        const s = session();
        expect(s.phase).toBe("drawing");
        expect(s.points.length).toBeGreaterThan(2);
        expect(s.points.slice(0, -1).every((p) => p.tension === 1)).toBe(true);
        // Its end is a corner, so a click after it draws a straight leg (owner)
        expect(s.points.at(-1)!.tension).toBeUndefined();
        // The stroke's end lands on the grid, as a click's corner does
        const end = s.points.at(-1)!.at;
        const want = samples.at(-1)!;
        expect(Math.hypot(end.x - want.x, end.y - want.y)).toBeLessThan(STEP);
        // A click after it adds a corner there (landed on the grid)
        const n = s.points.length;
        const c = { x: X0 + 30 * STEP, y: Y0 - 10 * STEP };
        pathPenMode.press(at(c.x, c.y), press);
        pathPenMode.release(at(c.x, c.y), { double: false });
        expect(session().points).toHaveLength(n + 1);
        const added = session().points.at(-1)!;
        expect(added.tension).toBeUndefined();
        expect(Math.hypot(added.at.x - c.x, added.at.y - c.y)).toBeLessThan(
            STEP,
        );
    });

    it("a click still places a corner, and a stroke carries on from it", () => {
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

    it("a lost stroke takes back what it drew", () => {
        drawPath();
        const samples = halfCircle({ x: X0, y: Y0 }, 8);
        pathPenMode.press(at(samples[0]!.x, samples[0]!.y), press);
        for (const p of samples.slice(1)) pathPenMode.move(at(p.x, p.y));
        pathPenMode.cancel();
        expect(session().points).toEqual([]);
    });

    it("Follow: a curving drag out of an end draws the trail freehand, that end leading", () => {
        const starts = openFollow();
        const left = starts.get(1)!;
        stroke(
            halfCircle(left, 6).map((p) => ({ x: p.x, y: 2 * left.y - p.y })),
        );
        const s = session();
        expect(s.follow!.grabbed).toBe(1);
        expect(s.target.trail!.leaderId).toBe(1);
        expect(s.points.length).toBeGreaterThan(2);
        expect(s.points.slice(0, -1).every((p) => p.tension === 1)).toBe(true);
        expect(s.points.at(-1)!.tension).toBeUndefined();
    });

    it("Follow: a straight drag out of an end places the trail's first corner", () => {
        const starts = openFollow();
        const left = starts.get(1)!;
        const to = { x: left.x - 8 * STEP, y: left.y + 8 * STEP };
        stroke(straight(left, to));
        const s = session();
        expect(s.follow!.grabbed).toBe(1);
        expect(s.points).toHaveLength(1);
        expect(s.points[0]!.tension).toBeUndefined();
    });
});
