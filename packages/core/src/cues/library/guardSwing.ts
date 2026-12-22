/**
 * The swing flags' Position values: a swing flag's positions, then its
 * circles and its toss. One set for a swing flag and for double swing
 * flags: a pair plays the moves with a flag in each hand, one following
 * the other, and throws the right one (the 3D View's `swing.ts`). Modern
 * color guard names (WGI and DCI), first takes (2026-12-21). The 6 ft flag's values don't
 * fit a swing flag: its poses are two hands on a long pole.
 */
import type { CueSettingField, CueValue, PerformerCarry } from "../types";
import { TOSS_TURNS, position, toss } from "./define";

const SWING: readonly PerformerCarry[] = ["swing"];

/** A swing toss's number, its whole turns in the air: 1 or 2 (a first take, 2026-12-19). */
export const SWING_TOSS_TURNS: Extract<CueSettingField, { kind: "number" }> = {
    ...TOSS_TURNS,
    max: 2,
};

export const values: readonly CueValue[] = [
    position("swing.down45", "Down 45", "Down 45", SWING),
    position("swing.up45", "Up 45", "Up 45", SWING),
    position("swing.side", "Side", "Side", SWING),
    position("swing.high", "High", "High", SWING),
    // once round in two counts: two circles
    toss("swing.circle", "Circle", "Circle", SWING, 4),
    toss("swing.reverseCircle", "Reverse circle", "Rev circ", SWING, 4),
    // across and back in two counts: twice
    toss("swing.lowSweep", "Low sweep", "Low sweep", SWING, 4),
    // over in two counts, back in two
    toss("swing.overTop", "Over the top", "Over top", SWING, 4),
    // thrown by its number, as the flag's toss is; caught in down 45
    toss("swing.toss", "Swing toss", "Toss", SWING, 1, {
        settings: [SWING_TOSS_TURNS],
    }),
];
