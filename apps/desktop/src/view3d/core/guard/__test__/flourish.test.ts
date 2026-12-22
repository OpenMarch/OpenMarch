// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { Hold } from "../../instruments/holds";
import type { Vec3 } from "../../instruments/mesh";
import { GUARD_FAMILIES, guardMoveOf } from "../index";
import { sampleMove } from "../sample";
import { checkMove } from "./checkMove";

const degreesApart = (a: Vec3, b: Vec3) =>
    (Math.acos(
        Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])),
    ) *
        180) /
    Math.PI;

/** Figure eights a flourish of `length` counts turns: as many as fit at two counts each between its half-count ends. */
const figuresIn = (length: number) => Math.max(0, Math.floor((length - 1) / 2));

describe.each(["rifle", "sabre"] as const)(
    "a %s flourish fills its cue (sustained, 2026-12-19)",
    (family) => {
        const FLOURISH = guardMoveOf(`builtin:${family}.flourish`)!;
        const positions = Object.values(GUARD_FAMILIES[family].positions);
        const LENGTHS = [3, 4, 5, 6, 8];
        const STEP = 1 / 64;
        const point = (length: number, from: Hold, to: Hold, t: number) =>
            sampleMove(FLOURISH, { length, from, to }, t).hold.instrument
                .bellAxis;

        it("is marked as sustained; the counted spins are not", () => {
            expect(FLOURISH.fills).toBe(true);
            for (const move of Object.values(GUARD_FAMILIES[family].moves))
                if (move.id !== FLOURISH.id)
                    expect(move.fills, move.id).toBeUndefined();
        });

        it("never stands still between its ends, at 3, 4, 5, 6 and 8 counts", () => {
            for (const length of LENGTHS)
                for (const from of positions)
                    for (const to of positions)
                        for (
                            let t = 0.5;
                            t + 0.125 <= length - 0.5;
                            t += STEP
                        ) {
                            // an eighth of a count always moves the piece
                            const moved = degreesApart(
                                point(length, from, to, t),
                                point(length, from, to, t + 0.125),
                            );
                            expect(
                                moved,
                                `${length} counts, ${from.state} to ${to.state}, t=${t}`,
                            ).toBeGreaterThan(5);
                        }
        });

        it("turns the loops the cue implies: one figure eight per two counts between its ends, slowed to fit", () => {
            const from = positions[0];
            for (const length of LENGTHS) {
                // each loop of the eight passes point up once
                let tops = 0;
                let up = false;
                for (let t = 0.5; t <= length - 0.5; t += STEP) {
                    const now = point(length, from, from, t)[1] > 0.99;
                    if (now && !up) tops++;
                    up = now;
                }
                expect(tops, `${length} counts`).toBe(2 * figuresIn(length));
            }
            expect([3, 4, 5, 6, 8].map(figuresIn)).toEqual([1, 1, 2, 2, 3]);
        });

        it("changes in and out without turning if even one figure won't fit", () => {
            const [from, to] = positions;
            for (const length of [1, 2, 2.99]) {
                const at = (t: number) =>
                    sampleMove(FLOURISH, { length, from, to }, t);
                expect(at(-STEP).hold).toEqual(from);
                expect(at(length + STEP).hold).toEqual(to);
                for (let t = 0.5; t <= length - 0.5; t += 0.125)
                    expect(at(t)).toEqual(at(0.5));
            }
        });

        it("returns to the first key with zero turn rate as the change out starts", () => {
            const [from, to] = positions;
            // 32 counts share 31 counts among 15 figures. Multiplying
            // the rounded duration of one figure by 15 overshoots 31.
            for (const length of [4.5, 32, 256]) {
                const at = (t: number) =>
                    sampleMove(FLOURISH, { length, from, to }, t);
                expect(at(length - 0.5)).toEqual(at(0.5));
                expect(at(length - 0.5).turnRate).toBe(0);
            }
        });

        it("has the first key's grips at each join between figures", () => {
            const [from, to] = positions;
            for (const length of [8, 32, 256]) {
                const at = (t: number) =>
                    sampleMove(FLOURISH, { length, from, to }, t);
                const figures = figuresIn(length);
                for (let i = 1; i < figures; i++)
                    expect(at(0.5 + ((length - 1) * i) / figures).on).toEqual(
                        at(0.5).on,
                    );
            }
        });

        it("scales the pose timing and turn rate together through the last figure", () => {
            const [from, to] = positions;
            for (const length of [4.5, 4.99, 5, 8, 32, 256]) {
                const pace = (length - 1) / figuresIn(length);
                const at = (length: number, t: number) =>
                    sampleMove(FLOURISH, { length, from, to }, t);
                for (const fraction of [0.125, 0.5, 0.875]) {
                    const written = at(3, 0.5 + 2 * fraction);
                    const last = at(
                        length,
                        length - 0.5 - pace * (1 - fraction),
                    );
                    expect(last.hold.instrument.bellAxis).toEqual(
                        written.hold.instrument.bellAxis.map((v) =>
                            expect.closeTo(v, 8),
                        ),
                    );
                    expect(last.turnRate).toBeCloseTo(
                        (written.turnRate * 2) / pace,
                        8,
                    );
                }
            }
        });

        it("is never faster than its written pace", () => {
            const from = positions[0];
            const fastest = (length: number) => {
                let most = 0;
                for (let t = 0.5; t < length - 0.5; t += STEP)
                    most = Math.max(
                        most,
                        Math.abs(
                            sampleMove(FLOURISH, { length, from, to: from }, t)
                                .turnRate,
                        ),
                    );
                return most;
            };
            const written = fastest(3);
            for (const length of LENGTHS)
                expect(fastest(length), `${length} counts`).toBeLessThanOrEqual(
                    written + 1e-6,
                );
        });

        it("starts and ends its figures on the same key, and is in the position on the cue's clicks", () => {
            for (const length of LENGTHS)
                for (const from of positions)
                    for (const to of positions) {
                        const at = (t: number) =>
                            sampleMove(FLOURISH, { length, from, to }, t).hold;
                        const [first, last] = [
                            at(0.5).instrument,
                            at(length - 0.5).instrument,
                        ];
                        for (const k of ["origin", "bellAxis"] as const)
                            for (let i = 0; i < 3; i++)
                                expect(last[k][i]).toBeCloseTo(first[k][i], 6);
                        expect(at(0)).toEqual(from);
                        expect(at(length)).toEqual(to);
                        // and meets the next position without a break
                        expect(
                            degreesApart(
                                at(length - 1e-4).instrument.bellAxis,
                                to.instrument.bellAxis,
                            ),
                        ).toBeLessThan(0.1);
                    }
        });

        it("samples the same at a count whether played through or sought to", () => {
            const [from, to] = [positions[0], positions[positions.length - 1]];
            const times = Array.from({ length: 81 }, (_, i) => i / 10);
            const played = times.map((t) =>
                sampleMove(FLOURISH, { length: 8, from, to }, t),
            );
            const sought = [...times]
                .reverse()
                .map((t) => sampleMove(FLOURISH, { length: 8, from, to }, t))
                .reverse();
            expect(sought).toEqual(played);
        });

        it("passes the move checks at every length it fills", () => {
            for (const from of positions)
                for (const to of positions)
                    checkMove(FLOURISH, {
                        from,
                        to,
                        lengths: [3, 4, 5, 6, 7, 8],
                    });
        });
    },
);
