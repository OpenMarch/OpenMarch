/**
 * The flag's Position values: its positions, then its spins and tosses.
 * Modern color guard names (owner, 2026-12-11). Carry is the default: it
 * was "set", and "port" is right shoulder; the ids a show stored for them
 * resolve through `CUE_VALUE_ALIASES` in `library.ts`.
 *
 * One toss, thrown by its number as the rifle's is: the cue's `turns`
 * setting, 1 to 4 on a flag. The single toss a show stored resolves to it
 * as a 1. A pop is a value of its own: it is not a numbered toss. The 45
 * toss takes the same number. The parallel toss takes 1 to 3 and is
 * caught in the overhead flat.
 */
import type { CueSettingField, CueValue, PerformerCarry } from "../types";
import { TOSS_TURNS, position, spin, toss } from "./define";

const FLAG: readonly PerformerCarry[] = ["flag"];

/** A flag toss's number, its whole turns in the air: 1 to 4 (a first take, 2026-12-12). */
export const FLAG_TOSS_TURNS: Extract<CueSettingField, { kind: "number" }> = {
    ...TOSS_TURNS,
    max: 4,
};

/** A flag parallel toss's number: 1 to 3 (a first take, 2026-12-14). */
export const FLAG_PARALLEL_TURNS: Extract<CueSettingField, { kind: "number" }> =
    { ...TOSS_TURNS, max: 3 };

export const values: readonly CueValue[] = [
    position("flag.carry", "Carry", "Carry", FLAG),
    position("flag.rightShoulder", "Right shoulder", "R shoulder", FLAG),
    position("flag.leftShoulder", "Left shoulder", "L shoulder", FLAG),
    position("flag.frontAngle", "Front angle", "Front", FLAG),
    position("flag.backAngle", "Back angle", "Back", FLAG),
    position("flag.rightAngle", "Right angle", "R angle", FLAG),
    position("flag.leftAngle", "Left angle", "L angle", FLAG),
    position("flag.flatRight", "Flat right", "Flat R", FLAG),
    position("flag.flatLeft", "Flat left", "Flat L", FLAG),
    position("flag.slam", "Slam", "Slam", FLAG),
    spin("flag.dropSpin", "Flag drop spin", "Drop", FLAG, 2),
    toss("flag.pop", "Pop toss", "Pop", FLAG, 1),
    toss("flag.toss", "Toss", "Toss", FLAG, 1, {
        settings: [FLAG_TOSS_TURNS],
    }),
    spin("flag.doubleTime", "Double time", "Double", FLAG, 2),
    // once round, or one swoop to each side, is four counts
    spin("flag.cone", "Cone", "Cone", FLAG, 4),
    spin("flag.carve", "Carve", "Carve", FLAG, 4),
    // half a count in, one eight, half a count out
    spin("flag.flutter", "Flutter", "Flutter", FLAG, 2),
    toss("flag.toss45", "45 toss", "45", FLAG, 1, {
        settings: [FLAG_TOSS_TURNS],
    }),
    position("flag.overheadFlat", "Overhead flat", "Overhead", FLAG),
    toss("flag.parallelToss", "Parallel toss", "Parallel", FLAG, 1, {
        settings: [FLAG_PARALLEL_TURNS],
    }),
];
