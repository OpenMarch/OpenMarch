// @vitest-environment node
import { describe, expect, it } from "vitest";
import { facingAt } from "@openmarch/core";
import type { DatabaseCue } from "@/db-functions/cues";
import { compileShowCues } from "@/cues/showCues";
import { cueClockAtBeat, writeFacingDirections } from "@/cues/fieldFacing";
import { marcherCueInputs } from "@/view3d/core/marchers/cueInputs";
import { turnedPoint, writeFigureTurns } from "../figures/figureTurn";
import { figuresDrawn } from "../figures/figureAtlas";

/** Two trumpets and a prop over 16 counts. Beat 0 is the fixed first beat; counts 0–15 are 100–115. */
const MARCHERS = [
    { id: 1, section: "Trumpet" },
    { id: 2, section: "Trumpet" },
    { id: 3, section: "Prop" },
];
const BEATS = [
    { id: 1, position: 0, duration: 0 },
    ...Array.from({ length: 16 }, (_, c) => ({
        id: 100 + c,
        position: c + 1,
        duration: 0.5,
    })),
];

const facingCue = (
    count: number,
    value: string,
    marcherIds: number[],
    transition: number | null,
): DatabaseCue => ({
    id: count * 10 + marcherIds[0],
    type: "facing",
    beatId: 100 + count,
    value,
    settings: {},
    length: null,
    transition,
    marcherIds,
    label: null,
    notes: null,
    createdAt: "",
    updatedAt: "",
});

/** Performer 1 turns to Back over 4 counts landing on count 8; 2 turns to Side 2 by count 4. */
const show = compileShowCues(MARCHERS, BEATS, [
    facingCue(8, "builtin:facing.back", [1], 4),
    facingCue(4, "builtin:facing.side2", [2], 2),
]);
const IDS = [1, 2, 3];
const clockAt = (beat: number) => cueClockAtBeat(BEATS, show.countOfBeat, beat);

/** What the field's facing carets read at spec beat `beat` (`FieldFacing.directions`). */
function caretDirections(beat: number): Float32Array {
    const out = new Float32Array(IDS.length * 2);
    writeFacingDirections({
        compiled: show.compiled,
        ids: IDS,
        clock: clockAt(beat),
        include: (id) => id !== 3,
        out,
    });
    return out;
}

/** Each figure's turn at `beat`, as the figures layer writes it. */
function figureTurns(beat: number): Float32Array {
    const out = new Float32Array(IDS.length * 2);
    writeFigureTurns(caretDirections(beat), out);
    return out;
}

/** Which way a turned figure's front (its picture's +y, as baked) points, in field degrees. */
function figureDegrees(turns: Float32Array, i: number): number {
    const [x, y] = turnedPoint(0, 1, turns[i * 2], turns[i * 2 + 1]);
    return (Math.atan2(x, y) * 180) / Math.PI;
}

const wrap = (degrees: number) => ((((degrees + 180) % 360) + 360) % 360) - 180;

describe("figures turn with facing (#1371)", () => {
    it("turn with the carets partway through a turn", () => {
        // count 5.5 of a turn from count 4 to count 8: spec beat 6.5
        const beat = 6.5;
        const degrees = facingAt(show.compiled, 1, clockAt(beat));
        expect(degrees).toBeGreaterThan(0);
        expect(degrees).toBeLessThan(180);
        const turns = figureTurns(beat);
        expect(wrap(figureDegrees(turns, 0))).toBeCloseTo(wrap(degrees), 4);
        // the very direction the caret points
        const carets = caretDirections(beat);
        expect(turns[0]).toBeCloseTo(carets[0], 6);
        expect(turns[1]).toBeCloseTo(carets[1], 6);
    });

    it("agree with the 3D View's heading at every count", () => {
        const positions = new Float64Array(17 * 2);
        for (const [i, id] of [1, 2].entries()) {
            const { heading } = marcherCueInputs(show.compiled, id, positions);
            for (let b = 1; b <= 16; b++) {
                const turns = figureTurns(b);
                // the 3D View faces (sin h, cos h) in (X, Z): side 2 is +X, the audience +Z
                const [x, y] = turnedPoint(
                    0,
                    1,
                    turns[i * 2],
                    turns[i * 2 + 1],
                );
                expect(x).toBeCloseTo(Math.sin(heading[b]), 6);
                expect(y).toBeCloseTo(Math.cos(heading[b]), 6);
            }
        }
    });

    it("face front as baked before any cue, and for a prop, which doesn't face", () => {
        const turns = figureTurns(2);
        expect(Array.from(turns)).toEqual([0, 1, 0, 1, 0, 1]);
        const none = new Float32Array(4);
        writeFigureTurns(null, none);
        expect(Array.from(none)).toEqual([0, 1, 0, 1]);
    });

    it("turn around the performer's spot, without mirroring", () => {
        // facing side 2 (90°, screen right): the front of the picture points screen right
        const [fx, fy] = turnedPoint(0, 1, 1, 0);
        expect(fx).toBeCloseTo(1);
        expect(fy).toBeCloseTo(0);
        // the picture's +x (the performer's left, toward side 2 when facing front) turns to the
        // back sideline (up the screen), still their left
        const [lx, ly] = turnedPoint(1, 0, 1, 0);
        expect(lx).toBeCloseTo(0);
        expect(ly).toBeCloseTo(-1);
        // the spot itself stays put, and distances keep
        expect(turnedPoint(0, 0, 0.6, 0.8)).toEqual([0, 0]);
        const [px, py] = turnedPoint(3, 4, 0.6, 0.8);
        expect(Math.hypot(px, py)).toBeCloseTo(5);
    });
});

describe("dots until a show's figures are baked (#1370)", () => {
    it("draws full dots, exactly as with Figures off, until the figures are ready", () => {
        const off = figuresDrawn("off", false);
        expect(off).toEqual({
            figures: false,
            dotsInstead: false,
            dotsUnder: false,
        });
        expect(figuresDrawn("figures", false)).toEqual(off);
        expect(figuresDrawn("withDots", false)).toEqual(off);
        expect(figuresDrawn("off", true)).toEqual(off);
    });

    it("then the figures appear, alone or under small dots", () => {
        expect(figuresDrawn("figures", true)).toEqual({
            figures: true,
            dotsInstead: true,
            dotsUnder: false,
        });
        expect(figuresDrawn("withDots", true)).toEqual({
            figures: true,
            dotsInstead: false,
            dotsUnder: true,
        });
    });
});
