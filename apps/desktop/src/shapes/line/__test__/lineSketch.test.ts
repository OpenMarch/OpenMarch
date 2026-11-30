import { describe, expect, it } from "vitest";
import { curveTool, lineTool } from "../lineTool";
import { arcTool } from "../../arc/arcTool";
import { isClosed, lineSpots, SMOOTH, type LineParams } from "../lineGeometry";
import { sketchLine } from "../lineSketch";
import type { ToolEnv } from "../../tool/toolKind";
import {
    openTool,
    pointerMove,
    press,
    release,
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
    it("an S stroke is an open line through a handful of smooth points, its ends landed", () => {
        const from = { x: 100, y: 200 };
        const samples = sCurve(from);
        const p = sketchLine(from, samples, 8, env)!;
        expect(isClosed(p)).toBe(false);
        expect(p.points.length).toBeGreaterThan(4);
        expect(p.points.length).toBeLessThan(20);
        expect(p.points[0]).toMatchObject({ x: 100, y: 200, tension: 0 });
        const end = p.points.at(-1)!;
        expect(end.tension).toBe(0);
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
