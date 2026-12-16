import { describe, expect, it } from "vitest";
import { routePath } from "@openmarch/core";
import { curveTool, lineTool } from "../lineTool";
import { arcTool } from "../../arc/arcTool";
import {
    isClosed,
    lineSegments,
    lineSpots,
    SMOOTH,
    type LineParams,
} from "../lineGeometry";
import { sketchLine } from "../lineSketch";
import type { ToolEnv } from "../../tool/toolKind";
import {
    finishPoints,
    openTool,
    pointerMove,
    press,
    release,
    removeLastPoint,
    type ToolState,
} from "../../tool/toolMachine";
import type { ShapeContext, XY } from "../../types";

/**
 * The Curve tool drawn by hand: a drag that keeps straight draws its bow, as before; once it
 * curves its stroke becomes the line's points by the path pen's own rule (`pencilPoints`), a
 * stroke back round to its start closes it, and a click still starts clicking points. The Line's
 * drags always draw a straight line (owner).
 */

const STEP = 10;
const half = STEP / 2;
const snapHalf = (v: number) => Math.round(v / half) * half;
const env: ToolEnv = {
    stepPx: STEP,
    snap: true,
    pull: true,
    constrain: false,
    gridSnap: (p) => ({ x: snapHalf(p.x), y: snapHalf(p.y) }),
    hitRadius: 3,
};
const ctx: ShapeContext = { stepPx: STEP, snapPoint: (p) => p };
const marchers = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
        id: i + 1,
        at: { x: 300 + i * 7, y: 300 },
        drillRank: i,
    }));

/** An S: two half circles of `r` steps, from `from` to the right */
function sCurve(from: XY, r = 6, n = 40): XY[] {
    const R = r * STEP;
    const up = Array.from({ length: n + 1 }, (_, i) => {
        const a = Math.PI - (Math.PI * i) / n;
        return { x: from.x + R + R * Math.cos(a), y: from.y - R * Math.sin(a) };
    });
    const down = Array.from({ length: n }, (_, i) => {
        const a = Math.PI - (Math.PI * (i + 1)) / n;
        return {
            x: from.x + 3 * R + R * Math.cos(a),
            y: from.y + R * Math.sin(a),
        };
    });
    return [...up, ...down];
}

/** A circle of `r` steps round `center`, starting and ending on its left */
function loop(center: XY, r = 8, n = 60): XY[] {
    const R = r * STEP;
    return Array.from({ length: n + 1 }, (_, i) => {
        const a = Math.PI + (2 * Math.PI * i) / n;
        return { x: center.x + R * Math.cos(a), y: center.y + R * Math.sin(a) };
    });
}

/** A straight line from `a` to `b`, with a hand's small wobble */
function wobbly(a: XY, b: XY): XY[] {
    return Array.from({ length: 41 }, (_, i) => ({
        x: a.x + ((b.x - a.x) * i) / 40,
        y: a.y + ((b.y - a.y) * i) / 40 + (i % 2 ? 3 : -3),
    }));
}

/** A press at the first sample, the pointer through the rest, and the release on the last */
function stroke(t: ToolState, samples: readonly XY[]) {
    t = pointerMove(t, samples[0]!, env);
    t = press(t, samples[0]!, env);
    for (const p of samples.slice(1)) t = pointerMove(t, p, env);
    return release(t, ctx, null);
}

describe("sketchLine: a stroke becomes a line", () => {
    it("draws the very curve the path pen draws through the same points (owner, 2026-12-01)", () => {
        const from = { x: 100, y: 200 };
        const p = sketchLine(from, sCurve(from), 8, env)!;
        const xy = (q: { x: number; y: number }): [number, number] => [
            q.x,
            q.y,
        ];
        const route = routePath(
            xy(p.points[0]!),
            p.points
                .slice(1, -1)
                .map((q) => ({ at: xy(q), tension: q.tension })),
            xy(p.points.at(-1)!),
        );
        const segments = lineSegments(p);
        expect(segments).toHaveLength(route.pieces.length);
        segments.forEach((seg, j) => {
            const piece = route.pieces[j]!;
            expect(seg.type).toBe(piece.kind);
            if (seg.type !== "cubic" || piece.kind !== "cubic") return;
            for (const [ours, theirs] of [
                [seg.c1, piece.c1],
                [seg.c2, piece.c2],
            ] as const) {
                expect(ours.x).toBeCloseTo(theirs[0], 9);
                expect(ours.y).toBeCloseTo(theirs[1], 9);
            }
        });
    });

    it("an S stroke is an open line through a handful of smooth points, its ends landed", () => {
        const from = { x: 100, y: 200 };
        const samples = sCurve(from);
        const p = sketchLine(from, samples, 8, env)!;
        expect(isClosed(p)).toBe(false);
        expect(p.points.length).toBeGreaterThan(4);
        expect(p.points.length).toBeLessThan(20);
        // Smooth ends, the way a path's ends bend (R-14)
        expect(p.points[0]).toMatchObject({ x: 100, y: 200, tension: SMOOTH });
        const end = p.points.at(-1)!;
        expect(end.tension).toBe(SMOOTH);
        expect(end.x % half).toBe(0);
        expect(end.y % half).toBe(0);
        expect(p.points.slice(1, -1).every((q) => q.tension === SMOOTH)).toBe(
            true,
        );
    });

    it("a stroke that comes back round to its start closes the line, every point smooth", () => {
        const samples = loop({ x: 200, y: 200 });
        const p = sketchLine(samples[0]!, samples, 8, env)!;
        expect(isClosed(p)).toBe(true);
        expect(p.points.length).toBeGreaterThan(4);
        expect(p.points.every((q) => q.tension === SMOOTH)).toBe(true);
        expect(lineSpots(p, 8)).toHaveLength(8);
    });

    /** Samples a unit apart along the corners given, the first included */
    const through = (...corners: XY[]) =>
        corners.slice(1).flatMap((b, k) => {
            const a = corners[k]!;
            const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y));
            return Array.from({ length: n }, (_, i) => ({
                x: a.x + ((b.x - a.x) * (i + 1)) / n,
                y: a.y + ((b.y - a.y) * (i + 1)) / n,
            }));
        });
    /** The closest two neighboring points come, round the ring when it's closed */
    const closest = (p: LineParams) => {
        const pts = isClosed(p) ? [...p.points, p.points[0]!] : p.points;
        return Math.min(
            ...pts
                .slice(1)
                .map((b, i) => Math.hypot(b.x - pts[i]!.x, b.y - pts[i]!.y)),
        );
    };

    it("its end landed on the grid still keeps a step from the point before (#1419)", () => {
        const from = { x: 0, y: 0 };
        // A corner kept a step from where the stroke ends, the end landing closer to it
        const samples = through(from, { x: 100, y: 0 }, { x: 107.4, y: 7.4 });
        const p = sketchLine(from, samples, 4, env)!;
        expect(isClosed(p)).toBe(false);
        expect(p.points.at(-1)).toMatchObject({ x: 105, y: 5 });
        expect(closest(p)).toBeGreaterThanOrEqual(STEP);
    });

    it("a closed stroke's last point keeps a step from its start (#1419)", () => {
        const from = { x: 0, y: 0 };
        const samples = through(
            from,
            { x: 100, y: 0 },
            { x: 100, y: 100 },
            { x: 0, y: 100 },
            { x: 0, y: 9 },
            { x: 12, y: 14 },
        );
        const p = sketchLine(from, samples, 8, env)!;
        expect(isClosed(p)).toBe(true);
        expect(closest(p)).toBeGreaterThanOrEqual(STEP);
    });

    it("a stroke that never gets a step away draws nothing", () => {
        const from = { x: 100, y: 100 };
        expect(
            sketchLine(
                from,
                [
                    { x: 103, y: 101 },
                    { x: 98, y: 104 },
                ],
                4,
                env,
            ),
        ).toBeUndefined();
    });
});

describe("the Curve tool drawn by hand, the Line kept straight", () => {
    const from = { x: 100, y: 200 };

    it("a Curve drag that keeps straight draws its bow, as before", () => {
        const samples = wobbly(from, { x: 260, y: 240 });
        const t = stroke(openTool(curveTool, marchers(8)), samples);
        let bow = openTool(curveTool, marchers(8));
        bow = pointerMove(bow, samples[0]!, env);
        bow = press(bow, samples[0]!, env);
        bow = pointerMove(bow, samples.at(-1)!, env);
        bow = release(bow, ctx, null);
        expect(t.params).toEqual(bow.params);
        expect(t.gesture).toBeNull();
    });

    it("a Curve drag that curves draws freehand, one undo step, the shape open to edit", () => {
        const t = stroke(openTool(curveTool, marchers(8)), sCurve(from));
        const p = t.params as LineParams;
        expect(p.points.length).toBeGreaterThan(4);
        expect(t.gesture).toBeNull();
        expect(t.past.length).toBe(1);
        expect(lineSpots(p, 8)).toHaveLength(8);
    });

    it("a fast zig-zag merged into one move still bends the stroke (#1430)", () => {
        let t = openTool(curveTool, marchers(8));
        t = pointerMove(t, from, env);
        t = press(t, from, env);
        // The browser merged the zig-zag into one move ending back on the straight line
        const end = { x: from.x + 20 * STEP, y: from.y };
        const merged = [
            { x: from.x + 5 * STEP, y: from.y + 4 * STEP },
            { x: from.x + 10 * STEP, y: from.y - 4 * STEP },
            end,
        ];
        const onlyEnd = pointerMove(t, end, env);
        expect(onlyEnd.gesture).toMatchObject({ bent: false });
        const all = pointerMove(t, end, env, merged);
        expect(all.gesture).toMatchObject({ bent: true });
        expect((all.gesture as { sketch: XY[] }).sketch).toEqual([
            from,
            ...merged,
        ]);
    });

    it("a Curve loop drawn back to its start is a closed line", () => {
        const samples = loop({ x: 200, y: 200 });
        const t = stroke(openTool(curveTool, marchers(10)), samples);
        expect(isClosed(t.params as LineParams)).toBe(true);
    });

    it("a click on the Curve still starts clicking points", () => {
        let t = openTool(curveTool, marchers(8));
        t = press(t, from, env);
        t = release(t, ctx, { double: false });
        expect(t.gesture?.type).toBe("points");
    });

    it.each([
        ["Line", lineTool],
        ["Arc", arcTool],
    ])(
        "the %s draws a curving drag as it does a straight one, from its press to its release",
        (_name, tool) => {
            const samples = sCurve(from);
            const drawn = stroke(openTool(tool, marchers(8)), samples);
            let straight = openTool(tool, marchers(8));
            straight = pointerMove(straight, samples[0]!, env);
            straight = press(straight, samples[0]!, env);
            straight = pointerMove(straight, samples.at(-1)!, env);
            straight = release(straight, ctx, null);
            expect(drawn.params).toEqual(straight.params);
        },
    );
});

/** A click at `at`: the pointer there, down and up */
function click(t: ToolState, at: XY) {
    t = pointerMove(t, at, env);
    t = press(t, at, env);
    return release(t, ctx, { double: false });
}

const pointsOf = (t: ToolState) =>
    t.gesture?.type === "points" ? t.gesture.points : [];

describe("drawing on from clicked points (Curve)", () => {
    const a = { x: 100, y: 200 };
    const b = { x: 140, y: 200 };
    const clicked = (tool = curveTool) =>
        click(click(openTool(tool, marchers(8)), a), b);

    it("a drag that bends draws on freehand from the points, and clicking goes on after it", () => {
        let t = clicked();
        t = stroke(t, sCurve({ x: 180, y: 200 }));
        expect(t.gesture?.type).toBe("points");
        const after = pointsOf(t);
        expect(after.slice(0, 2)).toEqual([a, b]);
        // The press landed as a click would, then the stroke's points
        expect(after[2]).toEqual({ x: 180, y: 200 });
        expect(after.length).toBeGreaterThan(5);
        t = click(t, { x: 400, y: 300 });
        expect(pointsOf(t)).toHaveLength(after.length + 1);
        t = finishPoints(t, ctx);
        expect(t.gesture).toBeNull();
        expect((t.params as LineParams).points).toHaveLength(after.length + 1);
        expect(t.past.length).toBe(1);
    });

    it("a stroke ends on a corner, so a click after it draws a straight leg", () => {
        let t = stroke(clicked(), sCurve({ x: 180, y: 200 }));
        const n = pointsOf(t).length;
        t = click(t, { x: 400, y: 300 });
        const points = (
            t.gesture?.type === "points" ? t.gesture.drawn : t.params
        ) as LineParams;
        // The stroke's bends stay smooth, its end is a Corner, and the click after it is smooth
        expect(points.points[n - 2]!.tension).toBe(SMOOTH);
        expect(points.points[n - 1]!.tension).toBe(0);
        expect(points.points[n]!.tension).toBe(SMOOTH);
        expect(lineSegments(points)[n - 1]!.type).toBe("line");
    });

    it("a drag pressed on the last point carries on from it, no point added at the press", () => {
        const t = stroke(clicked(), sCurve(b));
        const after = pointsOf(t);
        expect(after.slice(0, 2)).toEqual([a, b]);
        expect(after[2]).not.toEqual(b);
        expect(after.length).toBeGreaterThan(4);
    });

    it("a drag that keeps straight adds one point where it's let go, as a click does", () => {
        const samples = wobbly({ x: 180, y: 200 }, { x: 260, y: 240 });
        const t = stroke(clicked(), samples);
        const end = samples.at(-1)!;
        expect(pointsOf(t)).toEqual([
            a,
            b,
            { x: snapHalf(end.x), y: snapHalf(end.y) },
        ]);
    });

    it("a stroke that ends back by the first point closes the line and finishes it", () => {
        const c = { x: 140, y: 240 };
        let t = click(clicked(), c);
        const back: XY[] = Array.from({ length: 31 }, (_, i) => {
            const u = i / 30;
            return {
                x: 140 - 40 * u,
                y: 240 - 40 * u + 15 * Math.sin(Math.PI * u),
            };
        });
        t = stroke(t, back);
        expect(t.gesture).toBeNull();
        expect(isClosed(t.params as LineParams)).toBe(true);
        expect(t.past.length).toBe(1);
    });

    it("taking back the last point takes back the whole stroke", () => {
        let t = stroke(clicked(), sCurve({ x: 180, y: 200 }));
        t = removeLastPoint(t, env);
        expect(pointsOf(t)).toEqual([a, b]);
        // The line ends at the last point left until the pointer moves, not where the stroke did
        expect(
            (t.params as LineParams).points.map(({ x, y }) => ({ x, y })),
        ).toEqual([a, b]);
        t = pointerMove(t, { x: 300, y: 260 }, env);
        expect((t.params as LineParams).points).toHaveLength(3);
        t = removeLastPoint(t, env);
        expect(pointsOf(t)).toEqual([a]);
    });

    it("the Line's drag between clicks still adds one point where it's let go", () => {
        const samples = sCurve({ x: 180, y: 200 });
        const t = stroke(clicked(lineTool), samples);
        expect(pointsOf(t)).toHaveLength(3);
    });
});
