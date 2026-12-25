import { describe, expect, it } from "vitest";
import { compileCues, facingAt, travelHeadings } from "../index";
import type { CueInput } from "../types";

type Point = readonly [number, number];
const RAD = Math.PI / 180;

/** Straight legs through `points`, one count each */
const legs =
    (...points: Point[]) =>
    (count: number): Point => {
        const k = Math.min(Math.floor(count), points.length - 2);
        const [a, b] = [points[k]!, points[k + 1]!];
        const u = count - k;
        return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
    };
/** A circle turning `degrees` a count, facing side 2 (90°) as it starts */
const circle =
    (degrees: number) =>
    (count: number): Point => {
        const a = degrees * count * RAD;
        return [Math.sin(a) * 10, -(1 - Math.cos(a)) * 10];
    };

const travelOf = (counts: number, point: (count: number) => Point) =>
    travelHeadings(counts, point, 0.01);

/** One marcher facing the direction of travel from count 0, then `after` */
const followed = (
    counts: number,
    point: (count: number) => Point,
    after: Partial<CueInput>[] = [],
) => {
    const cue = (over: Partial<CueInput>, i: number): CueInput => ({
        id: i + 1,
        type: "facing",
        beatId: 1,
        value: "builtin:facing.travel",
        settings: {},
        length: null,
        transition: null,
        marcherIds: [1],
        label: null,
        createdAt: `2026-12-22T00:00:0${i}Z`,
        ...over,
    });
    const travel = travelOf(counts, point);
    const compiled = compileCues({
        beats: Array.from({ length: counts }, (_, i) => ({
            id: i + 1,
            duration: 0.5,
        })),
        marchers: [{ id: 1, section: "Trumpet", carries: "winds" }],
        cues: [{}, ...after].map(cue),
        travelHeadings: () => travel,
    });
    return (count: number) => facingAt(compiled, 1, count);
};

describe("the direction of a path", () => {
    it("turns evenly around a circle, within each count as well as between them", () => {
        const path = travelOf(16, circle(22.5));
        for (let c = 0.25; c < 8; c += 0.0625)
            expect(
                Math.cos((path.headingAt(c)! - 90 - 22.5 * c) * RAD),
            ).toBeCloseTo(1, 8);
    });

    it("snaps at a square corner, exactly on its count", () => {
        const path = travelOf(2, legs([0, 0], [10, 0], [10, 10]));
        expect(path.headingAt(0.999)).toBeCloseTo(90);
        expect(path.headingAtEnd(0)).toBeCloseTo(90);
        expect(path.headingAt(1)).toBeCloseTo(0);
    });

    it("snaps at a slight corner too: how sharp it is doesn't matter", () => {
        const path = travelOf(
            2,
            legs([0, 0], [10, 0], [20, 10 * Math.tan(5 * RAD)]),
        );
        expect(path.headingAt(0.999)).toBeCloseTo(90);
        expect(path.headingAt(1)).toBeCloseTo(85);
    });

    it("goes round a corner between two counts within a quarter count, never facing across it", () => {
        // the corner at count 1.5
        const path = travelOf(3, (c) =>
            c < 1.5 ? [c * 10, 0] : [15, (c - 1.5) * 10],
        );
        expect(path.headingAt(1.3)).toBeCloseTo(90);
        expect(path.headingAt(1.7)).toBeCloseTo(0);
    });

    it("turns only through a rounded corner", () => {
        // straight for 2 counts, a quarter turn over 1, then straight
        const r = 20 / Math.PI;
        const path = travelOf(5, (c) => {
            if (c < 2) return [c * 10, 0];
            if (c > 3) return [20 + r, r + (c - 3) * 10];
            const a = (c - 2) * 90 * RAD;
            return [20 + r * Math.sin(a), r * (1 - Math.cos(a))];
        });
        expect(path.headingAt(1.8)).toBeCloseTo(90);
        expect(path.headingAt(2.5)).toBeCloseTo(45);
        expect(path.headingAt(3.2)).toBeCloseTo(0);
        let last = 90;
        for (let c = 1.5; c < 3.5; c += 0.02) {
            const at = path.headingAt(c)!;
            expect(last - at).toBeLessThan(3);
            last = at;
        }
    });

    it("smooths a hand's wobble, where the path keeps turning back", () => {
        const wobbly = travelOf(8, (c) => [
            c * 10,
            0.6 * Math.sin(c * 2 * Math.PI * 3),
        ]);
        for (let c = 0; c < 8; c += 0.05)
            expect(Math.abs(wobbly.headingAt(c)! - 90)).toBeLessThan(1);
    });

    it("samples only the counts it reads", () => {
        let reads = 0;
        const path = travelOf(400, (c) => {
            reads++;
            return circle(10)(c);
        });
        expect(reads).toBe(401);
        path.headingAt(200.5);
        expect(reads).toBeLessThan(401 + 30);
    });
});

describe("facing the direction of travel", () => {
    it("stays unwrapped over laps, without a jump", () => {
        const at = followed(32, circle(22.5));
        let last = at(0);
        for (let c = 0; c < 32; c += 0.05) {
            expect(Math.abs(at(c) - last)).toBeLessThan(2);
            last = at(c);
        }
        expect(at(31.9)).toBeCloseTo(90 + 22.5 * 31.9, 0);
    });

    it("holds the direction the path arrived in, not its last count's average", () => {
        const at = followed(12, (c) => circle(20)(Math.min(c, 8)));
        expect(at(7.999)).toBeCloseTo(250, 0);
        expect(at(8)).toBeCloseTo(at(7.999), 1);
        expect(at(11)).toBeCloseTo(at(8), 6);
        // after the cue, the same way within half a turn of the front
        expect(at(12)).toBeCloseTo(at(8) - 360, 6);
    });

    it("leaves the laps of the path out of the next cue's turn", () => {
        const at = followed(16, circle(45), [
            {
                beatId: 13,
                value: "builtin:facing.angle",
                settings: { degrees: 90 },
                transition: 5,
            },
        ]);
        const before = at(8 - 1e-6);
        const start = at(8);
        // the same way, however many times round they went
        expect(Math.cos(((before - start) * Math.PI) / 180)).toBeCloseTo(1, 3);
        for (let c = 8; c <= 12; c += 0.25)
            expect(Math.abs(at(c) - 90)).toBeLessThanOrEqual(270);
        expect(at(12)).toBe(90);
    });

    it("turns the next cue from where the path left them", () => {
        const at = followed(12, circle(10), [
            { beatId: 9, value: "builtin:facing.turnLeft", transition: 3 },
        ]);
        expect(at(6)).toBeCloseTo(at(5.999), 1);
        expect(at(8)).toBeCloseTo(at(6) + 45, 6);
    });
});
