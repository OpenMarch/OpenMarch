/**
 * The rifle's Position values, in the order they were added (shows store
 * the ids, so a new one goes last): positions, tosses and spins.
 * Modern color guard names (owner, 2026-12-12): port arms and present were
 * military terms, and the ids a show stored for them resolve through
 * `CUE_VALUE_ALIASES` in `library.ts`.
 *
 * One toss (owner, 2026-12-12): it is thrown by its number, the cue's
 * `turns` setting, which sets how high it goes; its cue's length is the
 * counts from the release to the catch, a count unless the cue says. The
 * single and double toss a show stored resolve to it as a 1 and a 2.
 */
import type { CueSettingField, CueValue, PerformerCarry } from "../types";
import { TOSS_TURNS, position, spin, toss } from "./define";

const RIFLE: readonly PerformerCarry[] = ["rifle"];

/** A parallel toss's number, its whole turns in the air: 1 to 3. */
export const PARALLEL_TOSS_TURNS: Extract<CueSettingField, { kind: "number" }> =
    {
        ...TOSS_TURNS,
        max: 3,
    };

export const values: readonly CueValue[] = [
    position("rifle.rightFlat", "Right flat", "R flat", RIFLE),
    position("rifle.leftFlat", "Left flat", "L flat", RIFLE),
    position("rifle.vertical", "Vertical", "Vert", RIFLE),
    spin("rifle.dropSpin", "Rifle drop spin", "Drop", RIFLE, 2),
    toss("rifle.toss", "Toss", "Toss", RIFLE, 1, { settings: [TOSS_TURNS] }),
    position("rifle.rightShoulder", "Right shoulder", "Shoulder", RIFLE),
    spin("rifle.leftSpin", "Left spin", "L spin", RIFLE, 2),
    spin("rifle.doubleTime", "Double time", "Double", RIFLE, 2),
    spin("rifle.leftDoubleTime", "Left double time", "L double", RIFLE, 2),
    position("rifle.overheadFlat", "Overhead flat", "Overhead", RIFLE),
    // half a count into it, one figure eight of two counts, half a count out
    toss("rifle.flourish", "Rifle flourish", "Flourish", RIFLE, 3, {
        minLength: 3,
    }),
    toss("rifle.parallelToss", "Parallel toss", "Parallel", RIFLE, 1, {
        settings: [PARALLEL_TOSS_TURNS],
    }),
];
