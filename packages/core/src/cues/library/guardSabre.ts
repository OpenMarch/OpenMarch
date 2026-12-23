/**
 * The sabre's Position values: its positions, then its spins and tosses.
 * Modern color guard names: "set" became right flat, the sabre's resting
 * position, and the id a show stored for it resolves through
 * `CUE_VALUE_ALIASES` in `library.ts`.
 *
 * Its tosses are thrown by their number, as the rifle's is (owner,
 * 2026-12-12): the hilt toss (`sabre.toss`) a 1 to a 10, the blade toss a
 * 1 to a 3.
 */
import type { CueSettingField, CueValue, PerformerCarry } from "../types";
import { TOSS_TURNS, position, spin, toss } from "./define";

const SABRE: readonly PerformerCarry[] = ["sabre"];

/** A blade toss's number, its whole turns in the air: 1 to 3. */
export const BLADE_TOSS_TURNS: Extract<CueSettingField, { kind: "number" }> = {
    ...TOSS_TURNS,
    max: 3,
};

export const values: readonly CueValue[] = [
    position("sabre.rightFlat", "Right flat", "R flat", SABRE),
    position("sabre.leftFlat", "Left flat", "L flat", SABRE),
    position("sabre.vertical", "Vertical", "Vert", SABRE),
    spin("sabre.dropSpin", "Sabre drop spin", "Drop", SABRE, 2),
    spin("sabre.leftSpin", "Sabre left spin", "Left", SABRE, 2),
    // half a count into it, one figure eight of two counts, half a count out
    toss("sabre.flourish", "Sabre flourish", "Flourish", SABRE, 3, {
        minLength: 3,
    }),
    toss("sabre.toss", "Hilt toss", "Hilt", SABRE, 1, {
        settings: [TOSS_TURNS],
    }),
    toss("sabre.bladeToss", "Blade toss", "Blade", SABRE, 1, {
        settings: [BLADE_TOSS_TURNS],
    }),
];
