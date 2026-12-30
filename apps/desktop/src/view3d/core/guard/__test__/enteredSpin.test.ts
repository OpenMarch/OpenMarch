// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { Hold } from "../../instruments/holds";
import { guardMoveOf, holdOf } from "../index";
import { sampleMove } from "../sample";

/**
 * A spin that enters (`GuardMove.enters`) starts on its click out of the
 * position its first key is, and changes into it first out of any other.
 * "The same position" goes by the piece, the wrists and how the hands are
 * turned, and a turn is the same turn however it is written: 180 and -180
 * degrees are one.
 */
describe("a spin that enters knows its own position by the hands' turn, whichever way round it is written", () => {
    const SPIN = guardMoveOf("builtin:rifle.dropSpin")!;
    const HOME = holdOf("rifle", "rifle.rightFlat");
    const muzzle = (from: Hold, t: number) =>
        sampleMove(SPIN, { length: 2, from, to: from }, t).hold.instrument
            .bellAxis;

    it("is the rifle's drop spin out of right flat: turning from its first click", () => {
        expect(SPIN.enters).toBeGreaterThan(0);
        // a quarter count in, the muzzle has gone a quarter turn: it points down
        expect(muzzle(HOME, 0.25)[1]).toBeLessThan(-0.99);
    });

    it("starts as promptly when each hand's turn is written a whole turn round", () => {
        const round: Hold = {
            ...HOME,
            right: { ...HOME.right, handTurn: HOME.right.handTurn! - 360 },
            left: { ...HOME.left, handTurn: HOME.left.handTurn! + 360 },
        };
        for (const t of [0.125, 0.25, 0.5, 1.5])
            expect(muzzle(round, t)).toEqual(muzzle(HOME, t));
    });

    it("still takes a hold whose hands are turned another way for another position", () => {
        const turned: Hold = {
            ...HOME,
            right: { ...HOME.right, handTurn: HOME.right.handTurn! - 180 },
        };
        // it spends its first half count changing, so a quarter count in the rifle has not turned
        expect(muzzle(turned, 0.25)[1]).toBeGreaterThan(-0.2);
    });
});
