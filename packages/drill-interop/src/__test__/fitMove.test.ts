import { describe, expect, it } from "vitest";
import { exactPointAt, TICKS_PER_BEAT } from "@openmarch/schema";
import { drillPathToExactPath } from "../motion/exactPath";
import { FIT_TOLERANCE_STEPS, fitMove, type MoveFit } from "../motion/fitMove";
import type { DrillPoint } from "../types";
import {
    cornersShow,
    freeCurveShow,
    halfArcShow,
    lateStartShow,
    midHoldShow,
    quarterArcShow,
    STEP,
    straightShow,
    threeQuarterArcShow,
    unevenArcShow,
    unevenGridShow,
} from "./threeDzShows";
import type { Synth3dShow } from "./threeDzWriter";

type Spu = { x: number; y: number };
const spu: Spu = { x: 1.6, y: 1.6 };

/** Marker 0's track over the show's one move, first count to last inclusive. */
function samplesOf(show: Synth3dShow): (DrillPoint | null)[] {
    const first = show.sets[0]!.count;
    const last = show.sets[show.sets.length - 1]!.count;
    return show.markers[0]!.track.slice(first, last + 1);
}

/** The worst distance, in steps, from the fitted path's replay to each count's sample. */
function replay(
    fit: MoveFit,
    samples: readonly (DrillPoint | null)[],
    stepsPerUnit: Spu,
): number {
    const counts = samples.length - 1;
    const exact = drillPathToExactPath(fit.path!, counts, (p) => [
        p.x * stepsPerUnit.x,
        p.y * stepsPerUnit.y,
    ])!;
    let worst = 0;
    samples.forEach((s, k) => {
        const [x, y] = exactPointAt(exact, k * TICKS_PER_BEAT);
        worst = Math.max(
            worst,
            Math.hypot(x - s!.x * stepsPerUnit.x, y - s!.y * stepsPerUnit.y),
        );
    });
    return worst;
}

/** A small, repeatable offset in -1..1 for sample `k` and axis `axis`. */
const jitter = (k: number, axis: number) =>
    Math.sin(12.9898 * (k + 1) + 78.233 * (axis + 1)) * 0.999;

describe("fitMove", () => {
    it.each([
        ["straightShow", straightShow, "straight"],
        ["lateStartShow", lateStartShow, "paced"],
        ["midHoldShow", midHoldShow, "paced"],
        ["quarterArcShow", () => quarterArcShow(1), "arc"],
        ["quarterArcShow other way", () => quarterArcShow(-1), "arc"],
        ["halfArcShow", () => halfArcShow(1), "arc"],
        ["threeQuarterArcShow", threeQuarterArcShow, "arc"],
        ["unevenArcShow", unevenArcShow, "arc"],
        ["cornersShow", cornersShow, "corners"],
        ["freeCurveShow", freeCurveShow, "points"],
    ] as const)(
        "%s fits as %s and replays within 1/100 step at every count",
        (_n, make, rule) => {
            const samples = samplesOf(make());
            const fit = fitMove(samples, spu);
            expect(fit.rule).toBe(rule);
            expect(fit.worstGapSteps).toBeLessThanOrEqual(FIT_TOLERANCE_STEPS);
            if (fit.path) {
                const gap = replay(fit, samples, spu);
                expect(gap).toBeLessThanOrEqual(FIT_TOLERANCE_STEPS);
                expect(gap).toBeCloseTo(fit.worstGapSteps, 9);
            }
        },
    );

    it("a still marker fits as still with no path", () => {
        const samples = Array.from({ length: 9 }, () => ({ x: 3, y: -2 }));
        const fit = fitMove(samples, spu);
        expect(fit.rule).toBe("still");
        expect(fit.path).toBeUndefined();
        expect(fit.worstGapSteps).toBe(0);
    });

    it("straight and still carry no path", () => {
        expect(fitMove(samplesOf(straightShow()), spu).path).toBeUndefined();
    });

    it("a quarter arc is one arc segment; a three-quarter arc is two", () => {
        const quarter = fitMove(samplesOf(quarterArcShow(1)), spu).path!;
        expect(quarter.segments.map((s) => s.kind)).toEqual(["arc"]);
        expect(quarter.segments[0]!.at).toBe(1);
        const three = fitMove(samplesOf(threeQuarterArcShow()), spu).path!;
        expect(three.segments.map((s) => s.kind)).toEqual(["arc", "arc"]);
        expect(three.segments.map((s) => s.at)).toEqual([0.5, 1]);
        for (const s of three.segments) {
            if (s.kind !== "arc") throw new Error("not an arc");
            // each half sweeps 3/8 of a turn: bend = tan(sweep / 4) / 2
            expect(Math.abs(s.bend)).toBeCloseTo(
                Math.tan((3 * Math.PI) / 16) / 2,
                6,
            );
        }
    });

    it("the two arc directions have bends of opposite sign", () => {
        const bendOf = (dir: 1 | -1) => {
            const s = fitMove(samplesOf(quarterArcShow(dir)), spu).path!
                .segments[0]!;
            if (s.kind !== "arc") throw new Error("not an arc");
            return s.bend;
        };
        expect(Math.sign(bendOf(1))).toBe(-Math.sign(bendOf(-1)));
        expect(Math.abs(bendOf(1))).toBeCloseTo(Math.tan(Math.PI / 8) / 2, 6);
    });

    it("lateStartShow is a zero-length line to at=0.5 then a line to at=1", () => {
        const path = fitMove(samplesOf(lateStartShow()), spu).path!;
        expect(path.segments).toHaveLength(2);
        const [hold, walk] = path.segments;
        expect(hold).toMatchObject({ kind: "line", at: 0.5 });
        expect(hold!.to.x).toBeCloseTo(path.from.x, 9);
        expect(hold!.to.y).toBeCloseTo(path.from.y, 9);
        expect(walk).toMatchObject({ kind: "line", at: 1 });
        expect(walk!.to.x).toBeCloseTo(4 * STEP, 9);
    });

    it("cornersShow is two line segments meeting at (6 steps, 0) at at=0.5", () => {
        const path = fitMove(samplesOf(cornersShow()), spu).path!;
        expect(path.segments.map((s) => s.kind)).toEqual(["line", "line"]);
        const corner = path.segments[0]!;
        expect(corner.at).toBe(0.5);
        expect(corner.to.x).toBeCloseTo(6 * STEP, 9);
        expect(corner.to.y).toBeCloseTo(0, 9);
        expect(path.segments[1]!.at).toBe(1);
    });

    it("a null sample gives rule absent and no path", () => {
        const samples: (DrillPoint | null)[] = samplesOf(straightShow());
        samples[3] = null;
        const fit = fitMove(samples, spu);
        expect(fit.rule).toBe("absent");
        expect(fit.path).toBeUndefined();
    });

    it("a one-count move gives straight or still, never a path", () => {
        const moved = fitMove(
            [
                { x: 0, y: 0 },
                { x: 3, y: 1 },
            ],
            spu,
        );
        expect(moved.rule).toBe("straight");
        expect(moved.path).toBeUndefined();
        const stayed = fitMove(
            [
                { x: 1, y: 1 },
                { x: 1, y: 1 },
            ],
            spu,
        );
        expect(stayed.rule).toBe("still");
        expect(stayed.path).toBeUndefined();
    });

    it("unequal x and y step ratios never produce an arc segment", () => {
        const fit = fitMove(samplesOf(unevenGridShow()), { x: 1.6, y: 1.5 });
        expect(fit.path!.segments.every((s) => s.kind !== "arc")).toBe(true);
        expect(
            replay(fit, samplesOf(unevenGridShow()), { x: 1.6, y: 1.5 }),
        ).toBeLessThanOrEqual(FIT_TOLERANCE_STEPS);
    });

    it("a circle in steps on a grid with unequal step ratios still never produces an arc segment", () => {
        // A quarter circle of radius 8 steps, even pace over 16 counts, written in source units
        // of 1.6 steps across and 1.5 deep: round in steps, so only the ratio guard stops an arc
        const uneven: Spu = { x: 1.6, y: 1.5 };
        const samples = Array.from({ length: 17 }, (_, k) => {
            const angle = (Math.PI / 2) * (k / 16);
            return {
                x: (8 * Math.cos(angle)) / uneven.x,
                y: (8 * Math.sin(angle)) / uneven.y,
            };
        });
        const fit = fitMove(samples, uneven);
        expect(fit.path!.segments.every((s) => s.kind !== "arc")).toBe(true);
        expect(replay(fit, samples, uneven)).toBeLessThanOrEqual(
            FIT_TOLERANCE_STEPS,
        );
    });

    it("noise of 1/1000 step on a quarter arc still fits as arc", () => {
        const noise = STEP / 1000;
        const samples = samplesOf(quarterArcShow(1)).map((p, k) => ({
            x: p!.x + noise * jitter(k, 0),
            y: p!.y + noise * jitter(k, 1),
        }));
        const fit = fitMove(samples, spu);
        expect(fit.rule).toBe("arc");
        expect(replay(fit, samples, spu)).toBeLessThanOrEqual(
            FIT_TOLERANCE_STEPS,
        );
    });

    it("an arc with one sample 1/20 step off does not fit as arc and still replays within tolerance", () => {
        const samples = samplesOf(quarterArcShow(1)).map((p) => ({ ...p! }));
        // push count 5 outward, away from the center, by 1/20 step
        const p = samples[5]!;
        const r = Math.hypot(p.x, p.y);
        samples[5] = {
            x: p.x * (1 + STEP / 20 / r),
            y: p.y * (1 + STEP / 20 / r),
        };
        const fit = fitMove(samples, spu);
        expect(fit.rule).not.toBe("arc");
        expect(fit.path).toBeDefined();
        expect(replay(fit, samples, spu)).toBeLessThanOrEqual(
            FIT_TOLERANCE_STEPS,
        );
    });

    it("does not change the samples it is given", () => {
        const samples = samplesOf(threeQuarterArcShow());
        const before = JSON.stringify(samples);
        fitMove(samples, spu);
        expect(JSON.stringify(samples)).toBe(before);
    });
});
