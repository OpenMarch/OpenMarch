// @vitest-environment node
/**
 * Spins that keep going until the next cue, and swing flags' own values, in the Position lane and
 * its commands.
 */
import { describe, expect, it } from "vitest";
import { cueLibraryValue } from "@openmarch/core";
import type { DatabaseCue } from "@/db-functions/cues";
import { compileShowCues } from "../showCues";
import { positionLane } from "../equipmentLane";
import {
    leastLengthFor,
    planPositionValue,
    positionAfter,
    positionAlready,
    positionValuesForAll,
    wholeLengthAt,
    whoFits,
} from "../position";

const RIFLE = 1;
const FLAG = 2;
const MARCHERS = [
    { id: RIFLE, section: "Rifle" },
    { id: FLAG, section: "Color Guard" },
];
/** 32 counts at 120 bpm: counts 0–31 are beat ids 100–131 */
const BEATS = [
    { id: 1, position: 0, duration: 0 },
    ...Array.from({ length: 32 }, (_, c) => ({
        id: 100 + c,
        position: c + 1,
        duration: 0.5,
    })),
];
const SPIN = "builtin:rifle.dropSpin";
const DOUBLE = "builtin:rifle.doubleTime";
const TOSS = "builtin:rifle.toss";
const VERTICAL = "builtin:rifle.vertical";
const RIGHT_FLAT = "builtin:rifle.rightFlat";

let nextId = 1;
const cue = (
    count: number,
    value: string,
    extra: Partial<DatabaseCue> = {},
): DatabaseCue => ({
    id: nextId++,
    type: "position",
    beatId: 100 + count,
    value,
    settings: {},
    length: null,
    transition: null,
    marcherIds: [RIFLE],
    label: null,
    notes: null,
    createdAt: "",
    updatedAt: "",
    ...extra,
});
const compile = (cues: DatabaseCue[]) => compileShowCues(MARCHERS, BEATS, cues);
const laneOf = (cues: DatabaseCue[]) => {
    const { compiled, usual, countOfBeat } = compile(cues);
    return positionLane({ compiled, cues, usual, countOfBeat }).rows[0]!.pieces;
};
const already = (cues: DatabaseCue[], valueId: string, count: number) =>
    positionAlready({
        compiled: compile(cues).compiled,
        valueId,
        marcherIds: [RIFLE],
        count,
    });

describe("a spin that keeps going until the next cue", () => {
    it("is its own bar in the lane, not where they stay after a catch", () => {
        const cues = [cue(2, VERTICAL), cue(8, SPIN), cue(16, RIGHT_FLAT)];
        expect(laneOf(cues).map((p) => [p.from, p.to, p.value])).toEqual([
            [0, 2, RIGHT_FLAT],
            [2, 8, VERTICAL],
            [8, 16, SPIN],
            [16, 32, RIGHT_FLAT],
        ]);
        expect(laneOf(cues).some((p) => p.caught)).toBe(false);
    });

    it("picks up again after a toss laid over it", () => {
        const cues = [
            cue(4, SPIN),
            cue(10, TOSS, { length: 2, settings: { turns: 4 } }),
        ];
        expect(
            laneOf(cues).map((p) => [p.from, p.to, p.value, p.cueId, p.short]),
        ).toEqual([
            [0, 4, RIGHT_FLAT, null, undefined],
            [4, 10, SPIN, cues[0].id, undefined],
            [10, 12, TOSS, cues[1].id, undefined],
            [12, 32, SPIN, cues[0].id, undefined],
        ]);
    });

    it("is marked too short only where it is", () => {
        // a flag's cone takes four counts: it has two after the pop
        const who = { marcherIds: [FLAG] };
        const cues = [
            cue(4, "builtin:flag.cone", who),
            cue(12, "builtin:flag.pop", { ...who, length: 1 }),
            cue(15, "builtin:flag.carry", who),
        ];
        const cones = laneOf(cues).filter((p) => p.cueId === cues[0].id);
        expect(cones.map((p) => [p.from, p.short])).toEqual([
            [4, undefined],
            [13, 4],
        ]);
    });

    it("leaves the position under it to be set again, which stops it", () => {
        const cues = [cue(2, VERTICAL), cue(8, SPIN)];
        expect(already(cues, VERTICAL, 6)).toBe(true);
        expect(already(cues, VERTICAL, 12)).toBe(false);
        // also the default, with no cue under it
        expect(already([], RIGHT_FLAT, 12)).toBe(true);
        expect(already([cue(8, SPIN)], RIGHT_FLAT, 12)).toBe(false);
        // and the spin itself can always be set
        expect(already(cues, SPIN, 12)).toBe(false);
    });

    it("is no position to be in, or to settle into", () => {
        const spinning = [cue(8, SPIN)];
        expect(positionAfter(compile(spinning).compiled, RIFLE, 12)).toBe(
            RIGHT_FLAT,
        );
        // a double time ending where a spin takes over is as long as with nothing after it
        const whole = (cues: DatabaseCue[]) => {
            const { compiled, countOfBeat } = compile(cues);
            return wholeLengthAt(compiled, {
                valueId: "builtin:rifle.leftSpin",
                marcherId: RIFLE,
                count: 8,
                under: { cues, countOfBeat },
            });
        };
        const vertical = cue(2, VERTICAL);
        expect(whole([vertical, cue(10, SPIN)])).toBe(whole([vertical]));
    });
});

describe("Change to, with a spin", () => {
    const change = (
        from: Partial<DatabaseCue> & { value: string },
        to: string,
    ) => {
        const target = cue(8, from.value, from);
        const [edit] = planPositionValue({
            cues: [target],
            cueId: target.id,
            valueId: to,
            // two counts for a spin, a toss of one
            natural: (valueId) =>
                valueId === SPIN || valueId === DOUBLE
                    ? 2
                    : valueId === TOSS
                      ? 1
                      : null,
            relabelFor: () => null,
        }).modifiedCues;
        return edit!.length === undefined ? target.length : edit!.length;
    };

    it("gives a spin that replaces a toss or a position its usual length", () => {
        expect(change({ value: TOSS, length: 1 }, SPIN)).toBe(2);
        expect(change({ value: VERTICAL }, SPIN)).toBe(2);
    });

    it("keeps a length set by hand, and a spin going as another spin", () => {
        expect(change({ value: SPIN, length: 6 }, DOUBLE)).toBe(6);
        expect(change({ value: SPIN }, DOUBLE)).toBeNull();
    });

    it("makes a position that replaces a spin last, and a toss that does short", () => {
        expect(change({ value: SPIN, length: 2 }, VERTICAL)).toBeNull();
        expect(change({ value: SPIN }, TOSS)).toBe(1);
    });
});

describe("swing flags", () => {
    const handed = (item: string): DatabaseCue =>
        cue(4, `builtin:equipment.${item}`, {
            type: "equipment",
            marcherIds: [FLAG],
        });

    it.for(["swingFlag", "doubleSwingFlag"])(
        "%s takes its own values, and only those",
        (item) => {
            const { compiled } = compile([handed(item)]);
            const fits = (valueId: string, count: number) =>
                whoFits({ compiled, valueId, marcherIds: [FLAG], count });
            expect(fits("builtin:swing.circle", 8)).toEqual([FLAG]);
            expect(fits("builtin:flag.toss", 8)).toEqual([]);
            // before it, a 6 ft flag
            expect(fits("builtin:swing.circle", 2)).toEqual([]);
            expect(fits("builtin:flag.toss", 2)).toEqual([FLAG]);
        },
    );

    it("have nine values: four positions, four figures and a toss", () => {
        const ids = positionValuesForAll(["swing"]).map((v) => v.id);
        expect(ids).toHaveLength(9);
        expect(ids.every((id) => id.startsWith("builtin:swing."))).toBe(true);
    });

    it("keep a figure long enough to be drawn once", () => {
        const { compiled } = compile([handed("swingFlag")]);
        const least = (valueId: string) =>
            leastLengthFor(compiled, { valueId, marcherId: FLAG, count: 8 });
        expect(least("builtin:swing.circle")).toBe(2);
        expect(least("builtin:swing.reverseCircle")).toBe(2);
        expect(least("builtin:swing.lowSweep")).toBe(2);
        expect(least("builtin:swing.overTop")).toBe(4);
        expect(cueLibraryValue("builtin:swing.overTop")?.locked).not.toBe(true);
    });
});
