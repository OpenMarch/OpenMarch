import { describe, expect, it } from "vitest";
import { routePath, routePolyline } from "@openmarch/core";
import { SMOOTH_ROUTE_MAX_POINTS, type XY } from "../smoothRoute";
import { fitSmoothRoute } from "./fixtures";

/** The distance from `p` to the nearest point of a polyline. */
function distanceToLine(p: XY, line: readonly XY[]): number {
    let best = Infinity;
    for (let i = 0; i + 1 < line.length; i++) {
        const [ax, ay] = line[i]!;
        const [bx, by] = line[i + 1]!;
        const dx = bx - ax;
        const dy = by - ay;
        const len2 = dx * dx + dy * dy;
        const u =
            len2 === 0
                ? 0
                : Math.max(
                      0,
                      Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / len2),
                  );
        best = Math.min(
            best,
            Math.hypot(p[0] - ax - u * dx, p[1] - ay - u * dy),
        );
    }
    return best;
}

describe("fitSmoothRoute", () => {
    it("fits an S-curve sampled every step in a few smooth points within a quarter step", () => {
        // One pixel per step
        const samples: XY[] = [];
        for (let x = 0; x <= 32; x++)
            samples.push([x, 4 * Math.sin((x * Math.PI) / 16)]);
        const inner = fitSmoothRoute(samples, 0.25);
        expect(inner).not.toBeNull();
        expect(inner!.length).toBeLessThanOrEqual(6);
        expect(inner!.every((p) => p.tension === 1)).toBe(true);
        const line = routePolyline(
            routePath(samples[0]!, inner!, samples[samples.length - 1]!),
        );
        for (const s of samples)
            expect(distanceToLine(s, line)).toBeLessThanOrEqual(0.25);
    });

    it("needs no points for a straight walk", () => {
        expect(
            fitSmoothRoute(
                [
                    [0, 0],
                    [1, 1],
                    [2, 2],
                ],
                0.25,
            ),
        ).toEqual([]);
    });

    it("gives up on a zigzag that would need more points than a route keeps", () => {
        // 20 teeth, each 2 steps tall and 2 steps wide
        const samples: XY[] = [];
        for (let i = 0; i <= 40; i++) samples.push([i, i % 2 === 0 ? 0 : 2]);
        expect(fitSmoothRoute(samples, 0.25)).toBeNull();
        expect(SMOOTH_ROUTE_MAX_POINTS).toBe(12);
    });
});
