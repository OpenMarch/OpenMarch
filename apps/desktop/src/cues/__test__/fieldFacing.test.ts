// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { DatabaseCue } from "@/db-functions/cues";
import { headingAt, type MarcherPlan } from "@/view3d/core/marchers/planner";
import { marcherCueInputs } from "@/view3d/core/marchers/cueInputs";
import { compileShowCues } from "../showCues";
import { facingAt, travelHeadings } from "@openmarch/core";
import {
    cueClockAtBeat,
    facingVector,
    writeFacingDirections,
} from "../fieldFacing";

/** Three trumpets over 16 counts. Beat 0 is the fixed first beat; counts 0–15 are ids 100–115. */
const MARCHERS = [1, 2, 3].map((id) => ({ id, section: "Trumpet" }));
const BEATS = [
    { id: 1, position: 0, duration: 0 },
    ...Array.from({ length: 16 }, (_, c) => ({
        id: 100 + c,
        position: c + 1,
        duration: 0.5,
    })),
];
const beatOf = (count: number) => 100 + count;

let nextId = 1;
const facing = (
    count: number,
    value: string,
    marcherIds: number[],
    extra: Partial<DatabaseCue> = {},
): DatabaseCue => ({
    id: nextId++,
    type: "facing",
    beatId: beatOf(count),
    value,
    settings: {},
    length: null,
    transition: null,
    marcherIds,
    label: null,
    notes: null,
    createdAt: "",
    updatedAt: "",
    ...extra,
});

/** Performer 1 turns to Back over 4 counts landing on count 8; 2 snaps to Side 2 on count 4. */
const show = compileShowCues(MARCHERS, BEATS, [
    facing(8, "builtin:facing.back", [1], { transition: 4 }),
    facing(4, "builtin:facing.side2", [2]),
]);
const clockAt = (beat: number) => cueClockAtBeat(BEATS, show.countOfBeat, beat);

describe("the field's count clock (#1316)", () => {
    it("starts count 0 at spec beat 1, after the zero-length beat 0", () => {
        expect(clockAt(0)).toBe(0);
        expect(clockAt(0.5)).toBe(0);
        expect(clockAt(1)).toBe(0);
        expect(clockAt(1.5)).toBe(0.5);
        expect(clockAt(9)).toBe(8);
    });

    it("runs on past the stored beats", () => {
        expect(clockAt(BEATS.length)).toBe(16);
        expect(clockAt(BEATS.length + 2.5)).toBe(18.5);
    });
});

/** The facing the field's caret shows for performer `id` at spec beat `beat`, in degrees. */
const degreesAt = (id: number, beat: number) =>
    facingAt(show.compiled, id, clockAt(beat));

describe("facing on the field (#1316)", () => {
    it("faces front before a performer's first cue, and with no cue at all", () => {
        expect(degreesAt(1, 2)).toBe(0);
        expect(degreesAt(3, 9)).toBe(0);
    });

    it("turns evenly through a transition and lands on the cue's count", () => {
        // the cue is on count 8, spec beat 9
        expect(degreesAt(1, 9)).toBe(180);
        expect(degreesAt(1, 15)).toBe(180);
        const mid = degreesAt(1, 7.5);
        expect(mid).toBeGreaterThan(0);
        expect(mid).toBeLessThan(180);
        // part way is between its neighbors
        expect(degreesAt(1, 7)).toBeLessThan(mid);
        expect(degreesAt(1, 8)).toBeGreaterThan(mid);
    });

    it("lands an instant cue on its count", () => {
        expect(degreesAt(2, 4.9)).toBe(0);
        expect(degreesAt(2, 5)).toBe(90);
    });

    it("agrees with the 3D View's headings at every count", () => {
        const K = 16;
        const positions = new Float64Array((K + 1) * 2);
        for (const id of [1, 2]) {
            const { heading } = marcherCueInputs(show.compiled, id, positions);
            for (let b = 1; b <= K; b++)
                expect(degreesAt(id, b) * (Math.PI / 180)).toBeCloseTo(
                    heading[b],
                    9,
                );
        }
    });
});

describe("drawing it", () => {
    it("points 0° at the audience (down the screen) and 90° at side 2 (screen right)", () => {
        const [fx, fy] = facingVector(0);
        expect(fx).toBeCloseTo(0);
        expect(fy).toBeCloseTo(1);
        const [sx, sy] = facingVector(90);
        expect(sx).toBeCloseTo(1);
        expect(sy).toBeCloseTo(0);
        const [bx, by] = facingVector(180);
        expect(bx).toBeCloseTo(0);
        expect(by).toBeCloseTo(-1);
    });

    it("writes a direction per id, front included, and zero for those that can't face", () => {
        const out = new Float32Array(6).fill(9);
        writeFacingDirections({
            compiled: show.compiled,
            ids: [1, 2, 3],
            clock: clockAt(9),
            include: (id) => id !== 2,
            out,
        });
        // 1 faces back (up the screen), 2 is left out, 3 faces front (down the screen)
        expect(out[0]).toBeCloseTo(0);
        expect(out[1]).toBeCloseTo(-1);
        expect([...out.slice(2, 4)]).toEqual([0, 0]);
        expect(out[4]).toBeCloseTo(0);
        expect(out[5]).toBeCloseTo(1);
    });
});

it("2D and 3D follow the same path across 180°, hold, and turn 45° from the last heading", () => {
    const point: [number, number] = [0, 0];
    const positions = [0, 0];
    for (const heading of [null, 170, -170, null, null, null, null, null]) {
        if (heading !== null) {
            point[0] += Math.sin((heading * Math.PI) / 180);
            point[1] += Math.cos((heading * Math.PI) / 180);
        }
        positions.push(...point);
    }
    const cues = [
        facing(0, "builtin:facing.travel", [1]),
        facing(6, "builtin:facing.turnLeft", [1], { transition: 3 }),
    ];
    const sample = (count: number): [number, number] => {
        const i = Math.min(Math.floor(count), positions.length / 2 - 2);
        const at = (k: number) =>
            positions[i * 2 + k]! +
            (positions[i * 2 + 2 + k]! - positions[i * 2 + k]!) * (count - i);
        return [at(0), at(1)];
    };
    const beats = BEATS.slice(0, 9);
    const editor = compileShowCues(MARCHERS, beats, cues, [], undefined, () =>
        travelHeadings(8, sample, 0.01),
    );
    const window = compileShowCues(MARCHERS, beats, cues);
    const plan = marcherCueInputs(
        window.compiled,
        1,
        Float64Array.from(positions),
    );
    const expected = [170, 170, 190, 190, -170, -147.5, -125, -125];
    expected.forEach((angle, c) => {
        expect(facingAt(editor.compiled, 1, c)).toBeCloseTo(angle);
        expect((plan.heading[c + 1]! * 180) / Math.PI).toBeCloseTo(angle);
    });
    const playback = {
        headings: plan.heading,
        turnSpan: plan.turnSpan,
        travel: plan.travel,
    } as MarcherPlan;
    for (const [clock, angle] of [
        [1.99, 170],
        [2.01, 190],
        [4.5, -158.75],
    ]) {
        expect(facingAt(editor.compiled, 1, clock)).toBeCloseTo(angle);
        expect((headingAt(playback, clock + 1) * 180) / Math.PI).toBeCloseTo(
            angle,
        );
    }
});

it("starting travel during a hold looks ahead within the cue, and keeps the previous facing if there is no step", () => {
    const cues = [
        facing(0, "builtin:facing.back", [1, 2]),
        facing(3, "builtin:facing.travel", [1, 2]),
        facing(8, "builtin:facing.front", [1, 2]),
    ];
    // A step to side 2 before the cue; marcher 1 steps to side 1 on count 5; both step on after it
    const drill =
        (id: number) =>
        (count: number): [number, number] => [
            Math.min(count, 1) -
                (id === 1 ? Math.min(Math.max(count - 5, 0), 1) : 0) +
                Math.max(count - 8, 0),
            Math.max(count - 8, 0),
        ];
    const show = compileShowCues(MARCHERS, BEATS, cues, [], undefined, (id) =>
        travelHeadings(16, drill(id), 0.01),
    );
    expect(facingAt(show.compiled, 1, 3)).toBe(270);
    expect(facingAt(show.compiled, 1, 7)).toBe(270);
    expect(facingAt(show.compiled, 2, 3)).toBe(180);
    expect(facingAt(show.compiled, 2, 7)).toBe(180);
});

it("2D and 3D face the same way at every instant of a curve, and the feet still step straight ahead", () => {
    const counts = 16;
    const circle = (count: number): [number, number] => {
        const a = (count * Math.PI) / 8;
        return [Math.sin(a) * 5, -(1 - Math.cos(a)) * 5];
    };
    const beats = BEATS.slice(0, counts + 1);
    const cues = [facing(2, "builtin:facing.travel", [1])];
    const editor = compileShowCues(MARCHERS, beats, cues, [], undefined, () =>
        travelHeadings(counts, circle, 0.01),
    );
    const positions = Float64Array.from(
        Array.from({ length: counts + 1 }, (_, c) => circle(c)).flat(),
    );
    const plan = marcherCueInputs(
        compileShowCues(MARCHERS, beats, cues).compiled,
        1,
        positions,
        { pointAt: circle },
    );
    const playback = {
        headings: plan.heading,
        turnSpan: plan.turnSpan,
        travel: plan.travel,
    } as MarcherPlan;
    let last = headingAt(playback, 3);
    for (let clock = 2; clock < counts - 1; clock += 0.0625) {
        const body = headingAt(playback, clock + 1);
        expect((body * 180) / Math.PI).toBeCloseTo(
            facingAt(editor.compiled, 1, clock),
            6,
        );
        expect(Math.abs(body - last)).toBeLessThan(0.03);
        last = body;
    }
    // the step of count 5 goes straight from its start to its end
    const [a, b] = [circle(5), circle(6)];
    const step = Math.atan2(b[0] - a[0], b[1] - a[1]);
    expect(Math.cos(plan.travel!.stepHeading[6]! - step)).toBeCloseTo(1);
});

it("planning a long curve in 3D leaves its path to be read as it plays", () => {
    const counts = 400;
    const beats = Array.from({ length: counts + 1 }, (_, i) => ({
        ...BEATS[Math.min(i, 1)]!,
        id: i,
        index: i,
        position: i,
    }));
    const circle = (count: number): [number, number] => {
        const a = (count * Math.PI) / 16;
        return [Math.sin(a) * 5, -(1 - Math.cos(a)) * 5];
    };
    let reads = 0;
    const plan = marcherCueInputs(
        compileShowCues(MARCHERS, beats, [
            facing(2, "builtin:facing.travel", [1]),
        ]).compiled,
        1,
        Float64Array.from(
            Array.from({ length: counts + 1 }, (_, c) => circle(c)).flat(),
        ),
        {
            pointAt: (count) => {
                reads++;
                return circle(count);
            },
        },
    );
    expect(plan.travel).toBeDefined();
    // the counts around the cue's start and end, whatever the show's length
    expect(reads).toBeLessThan(100);
});

/** 16 counts of a circle, 22.5° a count, for performer 1 */
const lap = (count: number): [number, number] => {
    const a = (count * Math.PI) / 8;
    return [Math.sin(a) * 5, -(1 - Math.cos(a)) * 5];
};
/** Performer 1's 3D plan of `lap` with `cues`, as `headingAt` reads it */
const lapPlan = (cues: DatabaseCue[], path = lap) => {
    const inputs = marcherCueInputs(
        compileShowCues(MARCHERS, BEATS, cues).compiled,
        1,
        Float64Array.from(Array.from({ length: 17 }, (_, c) => path(c)).flat()),
        { pointAt: path },
    );
    return {
        headings: inputs.heading,
        turnSpan: inputs.turnSpan,
        travel: inputs.travel,
    } as MarcherPlan;
};
const degrees = (radians: number) => (radians * 180) / Math.PI;

it("3D keeps the way the path ends at the end of the show", () => {
    const cues = [facing(0, "builtin:facing.travel", [1])];
    const plan = lapPlan(cues);
    const end = degrees(headingAt(plan, 17 - 1e-6));
    expect(end).toBeCloseTo(450, 0);
    const past = degrees(headingAt(plan, 17));
    expect(
        Math.cos(headingAt(plan, 17) - headingAt(plan, 17 - 1e-6)),
    ).toBeCloseTo(1, 6);
    expect(((past % 360) + 360) % 360).toBeCloseTo(90, 0);
});

it("an instant turn out of the direction of travel snaps at the end of the count in 3D", () => {
    const plan = lapPlan([
        facing(0, "builtin:facing.travel", [1]),
        facing(4, "builtin:facing.front", [1]),
    ]);
    // count 4 is a quarter lap in: facing the back, then the front
    const before = headingAt(plan, 4.01);
    const during = headingAt(plan, 4.9);
    const after = headingAt(plan, 5);
    expect(Math.abs(Math.cos(during) - Math.cos(before))).toBeGreaterThan(0.1);
    expect(Math.cos(after)).toBeCloseTo(1, 6);
    expect(Math.cos(headingAt(plan, 5 - 1e-4))).toBeCloseTo(1, 3);
});

it("an instant turn out of a curve goes one way round, wherever the curve points", () => {
    // The same circle met a little further round each time, so some snaps cross the back
    for (let offset = 0; offset < 16; offset += 0.1) {
        const plan = lapPlan(
            [
                facing(0, "builtin:facing.travel", [1]),
                facing(8, "builtin:facing.front", [1]),
            ],
            (count) => lap(count + offset),
        );
        let last = headingAt(plan, 8);
        for (let c = 8; c <= 9; c += 0.005) {
            const now = headingAt(plan, c);
            // the difference a viewer sees, whole turns aside
            const jump = Math.acos(Math.min(1, Math.cos(now - last)));
            expect(degrees(jump)).toBeLessThan(8);
            last = now;
        }
    }
});
