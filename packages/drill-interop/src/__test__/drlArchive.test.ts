import { describe, expect, it } from "vitest";
import { TextArchive, TextArchiveError } from "../drl/textArchive";
import { positionAt, walkBetween, isPlainWalk } from "../drl/drlPaths";
import type { DrlPathItem } from "../drl/drlDocument";
import { followGroups } from "../drl/drlShow";
import type { DrillPath } from "../types";

const archive = (body: string) =>
    new TextArchive(`22 serialization::archive 14 ${body}`);

describe("TextArchive", () => {
    it("reads ints, floats and length-prefixed strings, including empty and spaced ones", () => {
        const a = archive("7 -2.500000000e+00 0  11 hello world 3");
        expect(a.int()).toBe(7);
        expect(a.float()).toBe(-2.5);
        expect(a.string()).toBe("");
        expect(a.string()).toBe("hello world");
        expect(a.int()).toBe(3);
        expect(a.atEnd()).toBe(true);
    });

    it("reads a class header only on first use and hands out ids in order", () => {
        // Point (id 0, v2) twice, then a pointer to class 0 and a new named class 1.
        const a = archive(
            "0 2 1.0e+00 2.0e+00 3.0e+00 4.0e+00 0 5.0e+00 6.0e+00 1 4 Note 0 0 2 hi",
        );
        const point = (a: TextArchive) => [a.float(), a.float()];
        expect(a.object("Point", point)).toEqual([1, 2]);
        expect(a.object("Point", point)).toEqual([3, 4]);
        expect(a.pointer({ Point: point })).toEqual({
            className: "Point",
            value: [5, 6],
        });
        expect(a.pointer({ Note: (a) => a.string() })).toEqual({
            className: "Note",
            value: "hi",
        });
    });

    it("rejects tracked classes and unknown pointer ids", () => {
        expect(() => archive("1 0").object("X", () => 0)).toThrow(
            TextArchiveError,
        );
        expect(() => archive("5").pointer({ X: () => 0 })).toThrow(
            /unknown class id 5/,
        );
    });

    it("says it lost its place, not that a class is tracked, when a header can't be one", () => {
        expect(() => archive("7 21").object("Cast", () => 0)).toThrow(
            /Expected the header of class Cast/,
        );
    });

    it("rejects files that are not text archives", () => {
        expect(() => new TextArchive("12 not-a-text-file1")).toThrow(
            TextArchiveError,
        );
    });
});

const node = (x: number, y: number, t: number): DrlPathItem => ({
    kind: "node",
    at: { x, y },
    t,
});
const line: DrlPathItem = { kind: "line" };

describe("drl path geometry", () => {
    // An L: 3 units right over the first half, then 1 unit up over the second.
    const items = [node(0, 0, 0), line, node(3, 0, 0.5), line, node(3, 1, 1)];

    it("keeps an even pace between nodes", () => {
        expect(positionAt(items, 0.25)).toEqual({ x: 1.5, y: 0 });
        expect(positionAt(items, 0.75)).toEqual({ x: 3, y: 0.5 });
        expect(positionAt(items, 1)).toEqual({ x: 3, y: 1 });
    });

    it("cuts the piece walked between two moments and re-bases its times", () => {
        const walk = walkBetween(items, 0.25, 0.75);
        expect(walk.from).toEqual({ x: 1.5, y: 0 });
        expect(walk.segments).toEqual([
            { kind: "line", to: { x: 3, y: 0 }, at: 0.5 },
            { kind: "line", to: { x: 3, y: 0.5 }, at: 1 },
        ]);
    });

    it("joins straight runs at one pace and treats them as a plain move", () => {
        const straight = [
            node(0, 0, 0),
            line,
            node(1, 0, 0.5),
            line,
            node(2, 0, 1),
        ];
        const walk = walkBetween(straight, 0, 1);
        expect(walk.segments).toHaveLength(1);
        expect(isPlainWalk(walk)).toBe(true);
    });

    it("keeps a pause as a zero-length segment that takes time", () => {
        const pause = [
            node(0, 0, 0),
            line,
            node(0, 0, 0.5),
            line,
            node(2, 0, 1),
        ];
        const walk = walkBetween(pause, 0, 1);
        expect(walk.segments[0]).toMatchObject({ kind: "line", at: 0.5 });
        expect(isPlainWalk(walk)).toBe(false);
    });

    it("splits a cubic so both halves still trace the curve", () => {
        const curve: DrlPathItem[] = [
            node(0, 0, 0),
            { kind: "cubic", c1: { x: 0, y: 1 }, c2: { x: 1, y: 1 } },
            node(1, 0, 1),
        ];
        const mid = positionAt(curve, 0.5);
        expect(mid.x).toBeCloseTo(0.5, 3); // symmetric curve: half the length is the apex
        expect(mid.y).toBeCloseTo(0.75, 3);
        const first = walkBetween(curve, 0, 0.5);
        expect(first.segments).toHaveLength(1);
        expect(first.segments[0]!.kind).toBe("cubic");
        expect(first.segments[0]!.to.x).toBeCloseTo(0.5, 3);
    });
});

describe("follow-the-leader detection", () => {
    const path = (...pts: [number, number][]): DrillPath => ({
        from: { x: pts[0]![0], y: pts[0]![1] },
        segments: pts.slice(1).map(([x, y], i, all) => ({
            kind: "line" as const,
            to: { x, y },
            at: (i + 1) / all.length,
        })),
    });

    it("chains followers through the leader's starting spots", () => {
        // Three in a line along y=0, walking right then turning up at x=3.
        const paths = {
            tail: path([0, 0], [1, 0], [2, 0]),
            mid: path([1, 0], [2, 0], [3, 0]),
            lead: path([2, 0], [3, 0], [3, 1]),
        };
        const starts = {
            tail: { x: 0, y: 0 },
            mid: { x: 1, y: 0 },
            lead: { x: 2, y: 0 },
        };
        const [group] = followGroups(paths, starts);
        expect(group?.performerIds).toEqual(["tail", "mid", "lead"]);
        expect(group?.trail).toEqual([
            { x: 0, y: 0 },
            { x: 1, y: 0 },
            { x: 2, y: 0 },
            { x: 3, y: 0 },
            { x: 3, y: 1 },
        ]);
    });

    it("ignores performers whose paths only cross", () => {
        const paths = {
            a: path([0, 0], [2, 2], [4, 0]),
            b: path([0, 4], [2, 2], [4, 4]),
        };
        expect(
            followGroups(paths, { a: { x: 0, y: 0 }, b: { x: 0, y: 4 } }),
        ).toEqual([]);
    });
});

describe("follow-the-leader trails along curves", () => {
    it("marks the trail's points along a curve as smooth and its corners as corners", () => {
        const lead: DrillPath = {
            from: { x: 2, y: 0 },
            segments: [
                { kind: "line", to: { x: 3, y: 0 }, at: 0.5 },
                {
                    kind: "cubic",
                    c1: { x: 4, y: 0 },
                    c2: { x: 4, y: 1 },
                    to: { x: 4, y: 2 },
                    at: 1,
                },
            ],
        };
        const paths = {
            tail: {
                from: { x: 1, y: 0 },
                segments: [
                    { kind: "line" as const, to: { x: 2, y: 0 }, at: 0.5 },
                    { kind: "line" as const, to: { x: 3, y: 0 }, at: 1 },
                ],
            },
            lead,
        };
        const [group] = followGroups(paths, {
            tail: { x: 1, y: 0 },
            lead: { x: 2, y: 0 },
        });
        const trail = group!.trail;
        // corners where straight legs meet, smooth points along the curve, the end a corner
        const corner = (x: number, y: number) =>
            trail.find((p) => p.x === x && p.y === y);
        expect(corner(2, 0)?.smooth).toBeFalsy();
        expect(corner(3, 0)?.smooth).toBeFalsy();
        const along = trail.filter((p) => p.y > 0 && p.y < 2);
        expect(along.length).toBeGreaterThan(2);
        expect(along.every((p) => p.smooth)).toBe(true);
        expect(trail[trail.length - 1]).toMatchObject({ x: 4, y: 2 });
    });
});

describe("follow-the-leader trails along arcs", () => {
    it("samples an arc along its circle as smooth points", () => {
        // a quarter circle of radius 2 about (2, 2), from (2, 0) to (4, 2), after a straight leg
        const lead: DrillPath = {
            from: { x: 1, y: 0 },
            segments: [
                { kind: "line", to: { x: 2, y: 0 }, at: 0.25 },
                {
                    kind: "arc",
                    to: { x: 4, y: 2 },
                    bend: -Math.tan(Math.PI / 8) / 2,
                    at: 1,
                },
            ],
        };
        const tail: DrillPath = {
            from: { x: 0, y: 0 },
            segments: [{ kind: "line", to: { x: 1, y: 0 }, at: 1 }],
        };
        const [group] = followGroups(
            { tail, lead },
            { tail: { x: 0, y: 0 }, lead: { x: 1, y: 0 } },
        );
        const along = group!.trail.filter((p) => p.y > 1e-9 && p.y < 2);
        expect(along.length).toBeGreaterThan(2);
        expect(along.every((p) => p.smooth)).toBe(true);
        for (const p of along) {
            expect(Math.hypot(p.x - 2, p.y - 2)).toBeCloseTo(2, 9);
        }
        expect(group!.trail[group!.trail.length - 1]).toMatchObject({
            x: 4,
            y: 2,
        });
    });
});

describe("follow-the-leader trails along joined curves", () => {
    it("keeps the join between two curves smooth", () => {
        const lead: DrillPath = {
            from: { x: 1, y: 0 },
            segments: [
                {
                    kind: "cubic",
                    c1: { x: 2, y: 0 },
                    c2: { x: 3, y: 1 },
                    to: { x: 3, y: 2 },
                    at: 0.5,
                },
                {
                    kind: "cubic",
                    c1: { x: 3, y: 3 },
                    c2: { x: 2, y: 4 },
                    to: { x: 1, y: 4 },
                    at: 1,
                },
            ],
        };
        const paths = {
            tail: {
                from: { x: 0, y: 0 },
                segments: [
                    { kind: "line" as const, to: { x: 1, y: 0 }, at: 1 },
                ],
            },
            lead,
        };
        const [group] = followGroups(paths, {
            tail: { x: 0, y: 0 },
            lead: { x: 1, y: 0 },
        });
        const join = group!.trail.find((p) => p.x === 3 && p.y === 2);
        expect(join?.smooth).toBe(true);
        expect(group!.trail[group!.trail.length - 1]!.smooth).toBeFalsy();
    });
});
