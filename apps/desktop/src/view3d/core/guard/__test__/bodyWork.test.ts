// cspell:words plié
import { describe, expect, it } from "vitest";
import type { HornEvent } from "../../marchers/hornChannel";
import {
    bodyWorkAt,
    bodyWorkOf,
    effortOf,
    giveAt,
    givePlace,
    standingShare,
    SWAY_CLIP,
    swayAt,
    tossGives,
} from "../bodyWork";

const SPC = 0.5;
const toss = (
    release: number,
    length: number,
    over: Partial<HornEvent> = {},
): HornEvent => ({
    from: release - 1.5,
    to: release + length,
    state: "up",
    fromState: "up",
    work: { move: "rifle.toss", release, length, nudge: 0, turns: 5 },
    ...over,
});
const seconds = (count: number) => count * SPC;
const gives = (...events: HornEvent[]) => tossGives(events, seconds);
const range = (from: number, to: number, step = 1 / 64) =>
    Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) =>
        Math.min(from + i * step, to),
    );

describe("what the legs do about a toss", () => {
    const g = gives(toss(8, 4));

    it("sinks in the prep, stands tall at the release and gives after the catch", () => {
        expect(giveAt(g, seconds(6))).toBe(0);
        const prep = Math.max(
            ...range(6.5, 8).map((c) => giveAt(g, seconds(c))),
        );
        expect(prep).toBeGreaterThan(0.8);
        expect(giveAt(g, seconds(8))).toBeCloseTo(0, 6);
        expect(giveAt(g, seconds(8.25))).toBeLessThan(-0.2);
        expect(giveAt(g, seconds(12))).toBeCloseTo(0, 6);
        expect(giveAt(g, seconds(12.4))).toBeGreaterThan(0.6);
        expect(giveAt(g, seconds(15))).toBe(0);
    });

    it("leaves the arc of the piece alone: standing for the last half second before the catch", () => {
        for (const c of range(9.5, 12))
            expect(Math.abs(giveAt(g, seconds(c)))).toBeLessThan(0.02);
    });

    it("never jumps", () => {
        // tosses close behind each other, one cut short, and a slow one
        for (const plan of [
            g,
            gives(toss(8, 2), toss(10, 2), toss(13, 4)),
            gives(toss(8, 4, { to: 10 }), toss(11.5, 3)),
        ]) {
            let last = 0;
            for (const c of range(4, 20)) {
                const now = giveAt(plan, seconds(c));
                expect(Math.abs(now - last)).toBeLessThan(0.1);
                expect(Math.abs(now)).toBeLessThanOrEqual(1);
                last = now;
            }
        }
    });

    it("asks more of the legs the longer the piece is up, and nothing for a flick", () => {
        const deepest = (length: number) =>
            Math.max(
                ...range(6, 8).map((c) =>
                    giveAt(gives(toss(8, length)), seconds(c)),
                ),
            );
        expect(effortOf(0.4)).toBe(0);
        expect(deepest(2)).toBeGreaterThan(deepest(1));
        expect(deepest(4)).toBeGreaterThan(deepest(2));
        expect(gives(toss(8, 0.8 / SPC / 2))).toHaveLength(1);
        expect(tossGives([toss(8, 1)], (c) => c * 0.4)).toEqual([]);
    });

    it("stands again by the next release when one comes right behind the catch", () => {
        const two = gives(toss(8, 2), toss(11, 2));
        expect(giveAt(two, seconds(11))).toBeCloseTo(0, 2);
        // on the catch itself there is no time for any of it
        const none = gives(toss(8, 2), { ...toss(10, 2), from: 10 });
        none[1].prep = 0;
        for (const c of range(10, 11.9))
            expect(giveAt(none, seconds(c))).toBeLessThan(0.01);
    });

    it("keeps to seconds through changes of tempo: standing again by a release at another tempo", () => {
        // 80 up to count 12, then 180, and the other way round
        for (const [a, b] of [
            [80, 180],
            [180, 80],
        ]) {
            const at = (c: number) =>
                (Math.min(c, 12) * 60) / a + (Math.max(c - 12, 0) * 60) / b;
            const events = [toss(8, 4), toss(14, 4), toss(21, 4)];
            const { gives: all } = bodyWorkOf(events, "rifle", at);
            for (const [i, count] of [8, 14, 21].entries()) {
                expect(all[i].release).toBeCloseTo(at(count), 9);
                expect(all[i].caught).toBeCloseTo(at(count + 4), 9);
                expect(giveAt(all, at(count))).toBeCloseTo(0, 2);
            }
        }
    });

    it("has no catch to take when the toss is cut short, and none at all before its release", () => {
        const cut = gives(toss(8, 4, { to: 9 }));
        expect(cut[0].caught).toBeNull();
        expect(giveAt(cut, seconds(12.4))).toBe(0);
        expect(gives(toss(8, 4, { to: 7.5 }))).toEqual([]);
    });

    it("has nothing for a spin or a held position", () => {
        expect(
            gives({
                from: 0,
                to: 4,
                state: "up",
                fromState: "up",
                work: {
                    move: "rifle.dropSpin",
                    release: 0,
                    length: 4,
                    nudge: 0,
                },
            }),
        ).toEqual([]);
        expect(gives({ from: 0, to: 0, state: "up", fromState: null })).toEqual(
            [],
        );
    });
});

describe("the weight under a swing flag", () => {
    const swing = (release: number, length: number): HornEvent => ({
        from: release,
        to: release + length + 1,
        state: "up",
        fromState: "up",
        work: { move: "swing.circle", release, length, nudge: 0 },
    });
    const tossed = (release: number, length: number): HornEvent => ({
        ...swing(release, length),
        from: release - 1,
        to: release + length,
        work: { move: "swing.toss", release, length, nudge: 0, turns: 1 },
    });
    const legs = (...events: HornEvent[]) =>
        bodyWorkOf(events, "swingFlag", seconds);

    it("goes from foot to foot with the flag, and stands before and after", () => {
        const { sways } = legs(swing(4, 8));
        const all = range(4, 12).map((c) => swayAt(sways, c));
        expect(Math.min(...all)).toBeLessThan(-0.4);
        expect(Math.max(...all)).toBeGreaterThan(0.2);
        for (const c of [0, 3.9, 4, 12, 14])
            expect(swayAt(sways, c)).toBeCloseTo(0, 9);
    });

    it("never jumps, a toss right behind it too, and does one thing at a time", () => {
        const work = legs(swing(4, 4), tossed(9, 3), swing(12, 4));
        expect(work.gives).toHaveLength(1);
        expect(work.sways.length).toBeGreaterThan(0);
        let last = bodyWorkAt(work, 0);
        for (const c of range(0, 20)) {
            const now = bodyWorkAt(work, c);
            if (now.kind === last.kind)
                expect(Math.abs(now.at - last.at)).toBeLessThan(0.1);
            // rows change only through standing
            else expect(Math.abs(now.at) + Math.abs(last.at)).toBeLessThan(0.1);
            last = now;
        }
    });

    it("goes round the same way for as long as a spin keeps on", () => {
        const long = legs(swing(0, 200)).sways;
        const short = legs(swing(0, 40)).sways;
        // no more of it is worked out for a longer one
        expect(long[0].at.length).toBe(short[0].at.length);
        for (const c of range(0, 30))
            expect(swayAt(long, c)).toBeCloseTo(swayAt(short, c), 9);
        for (const c of range(10, 40))
            expect(swayAt(long, 160 + c)).toBeCloseTo(swayAt(short, c), 9);
        let last = swayAt(long, 0);
        for (const c of range(0, 201)) {
            expect(Math.abs(swayAt(long, c) - last)).toBeLessThan(0.1);
            last = swayAt(long, c);
        }
    });

    it("is the swing flags' alone", () => {
        expect(bodyWorkOf([swing(4, 8)], "flag", seconds).sways).toEqual([]);
        const picked = [{ ...swing(4, 8), family: "swingFlag" as const }];
        expect(bodyWorkOf(picked, "flag", seconds).sways).toHaveLength(1);
    });
});

it("fades at the ends of a rest, so the legs are in the drill's step when it starts", () => {
    expect(standingShare(4, 4, 12)).toBe(0);
    expect(standingShare(8, 4, 12)).toBe(1);
    expect(standingShare(12, 4, 12)).toBe(0);
    expect(standingShare(0, -Infinity, Infinity)).toBe(1);
});

it("stands at the row's middle, and never wraps round its end", () => {
    expect(givePlace(0)).toBe(0.5);
    expect(givePlace(-2)).toBe(0);
    expect(givePlace(1)).toBeLessThan(1);
});
